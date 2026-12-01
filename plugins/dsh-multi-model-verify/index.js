import { defineTool } from "@deepseek-ai/dsh-tools";

import {
  ROLES,
  ROLE_LABEL,
  VERIFY_COMMAND,
  VERIFY_HELP,
  blindMapping,
  buildAnalystPrompt,
  buildReviewerPrompt,
  formatPresetView,
  formatRoute,
  formatVerification,
  parseRoute,
  parseVerifyCommand,
  sameModel,
  sameRoute,
  textOf,
  verificationKey,
} from "./lib/core.js";
import { ApiError, createSettingsApi } from "./lib/api.js";
import { clearPreset, loadPreset, presetPath, savePreset } from "./lib/preset.js";

export const name = "dsh-multi-model-verify";
export const inject = ["tools"];

const DEFAULT_PROVIDER = "spawn";
/** Route prefix of the settings page's own JSON API. */
const ROUTE = "/dsh-multi-model-verify/api";

function routeOf(value) {
  if (!value || typeof value.provider !== "string" || typeof value.model !== "string") return undefined;
  return value.reasoningEffort === undefined
    ? { provider: value.provider, model: value.model }
    : { provider: value.provider, model: value.model, reasoningEffort: value.reasoningEffort };
}

/** The route this conversation is currently running on. */
function currentRoute(agent) {
  const projections = agent.ctx.get("sessionProjections");
  const state = projections?.stateOf?.(agent.session, "modelSelection");
  for (const candidate of [state?.lastUsed, state?.pending, agent.options]) {
    const route = routeOf(candidate);
    if (route) return route;
  }
  const defaults = agent.ctx.get("agentDefaultModel");
  return routeOf(defaults?.currentSelection?.());
}

/** First catalog model that differs from `exclude`; the fallback second analyst. */
async function pickOtherModel(agent, rootCtx, exclude) {
  const llm = agent.ctx.get("llm") ?? rootCtx.get("llm");
  if (llm === undefined) return undefined;
  for (const provider of llm.listProviders?.() ?? []) {
    let models = [];
    try {
      models = await llm.listModels(provider.id);
    } catch {
      continue;
    }
    for (const model of models ?? []) {
      const route = { provider: provider.id, model: model.id };
      if (!sameRoute(route, exclude)) return route;
    }
  }
  return undefined;
}

/** Human-readable reason for one failed child or run. */
function explain(error, signal) {
  if (signal?.aborted) return "调用被取消";
  return error instanceof Error ? error.message : String(error);
}

async function runChild(subagents, providerName, parent, route, promptText, { label, signal }) {
  const activation = await subagents.startActivation({
    provider: providerName,
    label,
    prompt: [{ type: "text", text: promptText }],
    parent,
    signal,
    agentOptions: route,
    delivery: "caller",
  });
  try {
    const result = await activation.result;
    return {
      text: textOf(result.output),
      stopReason: result.stopReason,
      ...(result.diagnostic === undefined ? {} : { diagnostic: result.diagnostic }),
    };
  } finally {
    await activation.dispose().catch(() => {});
  }
}

function json(res, status, body) {
  if (res.headersSent) return;
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
}

async function readJsonBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const text = Buffer.concat(chunks).toString("utf8");
  if (!text.trim()) return {};
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new ApiError(400, "请求体不是合法 JSON");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new ApiError(400, "请求体必须是 JSON 对象");
  return parsed;
}

/** Every provider/model the Host catalog offers, for the settings page pickers. */
async function listModelRoutes(ctx) {
  const llm = ctx.get("llm");
  if (llm === undefined) return [];
  const routes = [];
  for (const provider of llm.listProviders?.() ?? []) {
    let models = [];
    try {
      models = await llm.listModels(provider.id);
    } catch {
      continue;
    }
    for (const model of models ?? []) routes.push({ provider: provider.id, model: model.id });
  }
  return routes;
}

/** Present one result in the tool card; the text itself is shared with `/lyhx-multi_model_verify`. */
function render(result) {
  return [{ type: "text", text: formatVerification(result) }];
}

/**
 * Resolve one route per role: call argument, then preset, then fallbacks.
 * @returns {Promise<{ routes: Record<string, object>, warnings: string[], error?: string }>}
 */
async function resolveRoutes(agent, rootCtx, preset, args) {
  const routes = {};
  const warnings = [];
  for (const role of ROLES) routes[role] = parseRoute(args[role]) ?? parseRoute(preset[role]);

  if (routes.analyst1 === undefined) {
    routes.analyst1 = currentRoute(agent);
    if (routes.analyst1 === undefined) return { routes, warnings, error: "无法确定分析员 1 的路由：本会话没有选定模型，请在调用中指定 analyst1。" };
    warnings.push("分析员 1 未预设，已使用本会话当前模型。");
  }
  if (routes.analyst2 === undefined) {
    const other = await pickOtherModel(agent, rootCtx, routes.analyst1);
    routes.analyst2 = other ?? routes.analyst1;
    warnings.push(
      other === undefined
        ? "分析员 2 未预设且没有第二个可用模型，两路使用同一模型，交叉验证价值下降。"
        : `分析员 2 未预设，已自动选择 ${formatRoute(other)}。`,
    );
  }
  if (routes.reviewer === undefined) {
    routes.reviewer = currentRoute(agent) ?? routes.analyst1;
    warnings.push("审核员未预设，已使用本会话当前模型。");
  }
  if (sameModel(routes.analyst1, routes.analyst2)) {
    warnings.push("两位分析员使用同一 provider/model（思考强度可以不同）；盲评只能发现表述差异，不能消除同模型盲点。");
  }
  if (sameModel(routes.reviewer, routes.analyst1) || sameModel(routes.reviewer, routes.analyst2)) {
    warnings.push("审核员与其中一位分析员使用同一模型，裁决可能偏向该模型的结论。");
  }
  return { routes, warnings };
}

/**
 * Run one full verification: two analysts in parallel, then the reviewer over
 * their anonymous reports. Shared by the tool and the `/lyhx-multi_model_verify` command so
 * both entries resolve routes and report failures the same way. A run has no time
 * budget: it lasts until the models finish or the caller cancels, so it can never
 * abandon children that a retry would then start again.
 * @param {{ subagents: object, agent: object, rootCtx: object,
 *   args: { task: string, blind?: boolean } & Record<string, unknown>,
 *   outerSignal?: AbortSignal }} input
 * @returns {Promise<{ error: string } | Record<string, unknown>>} the result object.
 */
/** How long finished artifacts stay reusable by an identical later request. */
const REUSE_TTL_MS = 15 * 60_000;
/** Cap on remembered verifications, oldest evicted first. */
const REUSE_MAX_ENTRIES = 20;

/** Identity -> finished artifacts: analyst reports, and the arbitration once it exists. */
const reuseCache = new Map();
/** Identity -> the run still in flight, so a duplicate request joins it. */
const inflightRuns = new Map();

/** Fresh cache entry, or `undefined` once it is older than the reuse window. */
function cacheEntry(key) {
  const entry = reuseCache.get(key);
  if (entry === undefined) return undefined;
  if (Date.now() - entry.at > REUSE_TTL_MS) {
    reuseCache.delete(key);
    return undefined;
  }
  return entry;
}

/** Remember artifacts, dropping the least recently finished entries past the cap. */
function cacheStore(key, artifacts) {
  reuseCache.set(key, { ...artifacts, at: Date.now() });
  while (reuseCache.size > REUSE_MAX_ENTRIES) {
    let oldestKey;
    let oldestAt = Infinity;
    for (const [candidate, entry] of reuseCache) {
      if (entry.at < oldestAt) {
        oldestAt = entry.at;
        oldestKey = candidate;
      }
    }
    if (oldestKey === undefined) break;
    reuseCache.delete(oldestKey);
  }
}

/** Age of reused artifacts, in whole minutes, never below one. */
function ageMinutes(entry) {
  return Math.max(1, Math.round((Date.now() - entry.at) / 60_000));
}

/**
 * Run one full verification: two analysts in parallel, then the reviewer over
 * their anonymous reports. Shared by the tool and the `/lyhx-multi_model_verify`
 * command so both entries resolve routes and report failures the same way.
 *
 * A run has no time budget: it lasts until the models finish or the caller
 * cancels. A request with the same identity never pays twice — an in-flight run
 * is joined and finished artifacts are reused for a short window — unless the
 * caller passes `fresh`.
 * @param {{ subagents: object, agent: object, rootCtx: object,
 *   args: { task: string, blind?: boolean, fresh?: boolean } & Record<string, unknown>,
 *   outerSignal?: AbortSignal }} input
 * @returns {Promise<{ error: string } | Record<string, unknown>>} the result object.
 */
async function runVerification({ subagents, agent, rootCtx, args, outerSignal }) {
  let preset;
  try {
    preset = loadPreset();
  } catch (error) {
    return { error: error.message };
  }
  const resolved = await resolveRoutes(agent, rootCtx, preset, args);
  if (resolved.error !== undefined) return { error: resolved.error };
  const { routes, warnings } = resolved;

  const providerName = typeof preset.subagentProvider === "string" && preset.subagentProvider ? preset.subagentProvider : DEFAULT_PROVIDER;
  const provider = subagents.getProvider?.(providerName);
  if (provider === undefined) return { error: `子 Agent 后端 ${providerName} 未注册，无法启动分析。` };
  if (!provider.capabilities?.agentOptions) return { error: `子 Agent 后端 ${providerName} 不支持指定模型，无法执行多模型验证。` };

  const blind = args.blind ?? true;
  const key = verificationKey({ provider: providerName, task: args.task, routes, blind });

  const pending = inflightRuns.get(key);
  if (pending !== undefined) {
    const joined = await pending;
    if (joined.error !== undefined) return joined;
    return { ...joined, warnings: [...joined.warnings, "本次接入的是正在运行的同一验证，没有新起子 Agent。"] };
  }

  const cached = args.fresh === true ? undefined : cacheEntry(key);
  const run = executeVerification({ subagents, providerName, agent, routes, warnings, task: args.task, blind, key, cached, signal: outerSignal });
  inflightRuns.set(key, run);
  try {
    return await run;
  } finally {
    if (inflightRuns.get(key) === run) inflightRuns.delete(key);
  }
}

/**
 * Do the actual work for one identity, reusing whatever the cache already holds
 * and storing partial progress so a failed reviewer does not cost the analysts too.
 */
async function executeVerification({ subagents, providerName, agent, routes, warnings, task, blind, key, cached, signal }) {
  const notes = [];
  try {
    const mapping = blind ? blindMapping() : { X: "analyst1", Y: "analyst2" };
    const analystPrompt = buildAnalystPrompt(task);
    const reports = {};

    const missing = ["analyst1", "analyst2"].filter((role) => cached?.reports?.[role] === undefined);
    const settled = await Promise.allSettled(
      missing.map((role) =>
        runChild(subagents, providerName, agent, routes[role], analystPrompt, {
          label: role === "analyst1" ? "analyst-1" : "analyst-2",
          signal,
        }),
      ),
    );
    for (const [index, role] of missing.entries()) {
      const outcome = settled[index];
      // A cancelled call is not a role failure: report the cancellation itself.
      if (signal?.aborted) return { error: explain(undefined, signal) };
      if (outcome.status === "rejected") return { error: `${ROLE_LABEL[role]}执行失败：${explain(outcome.reason, signal)}` };
      if (outcome.value.stopReason !== "completed") {
        const detail = outcome.value.diagnostic === undefined ? "" : `：${outcome.value.diagnostic}`;
        return { error: `${ROLE_LABEL[role]}未正常完成（${outcome.value.stopReason}）${detail}` };
      }
      if (!outcome.value.text) return { error: `${ROLE_LABEL[role]}没有返回任何文本结论` };
      reports[role] = outcome.value.text;
    }
    for (const role of ["analyst1", "analyst2"]) {
      if (reports[role] === undefined && cached?.reports?.[role] !== undefined) reports[role] = cached.reports[role];
    }
    if (missing.length < 2) notes.push(`复用了 ${ageMinutes(cached)} 分钟前完成的分析结果，未重新调用对应模型。`);

    // Store before the reviewer runs: a reviewer failure must not throw the analysts away.
    cacheStore(key, { reports, arbitration: cached?.arbitration });

    let arbitration;
    if (cached?.arbitration !== undefined) {
      arbitration = cached.arbitration;
      notes.push(`复用了 ${ageMinutes(cached)} 分钟前完成的裁决，未重新调用审核员。`);
    } else {
      let verdict;
      try {
        verdict = await runChild(
          subagents,
          providerName,
          agent,
          routes.reviewer,
          buildReviewerPrompt(task, { X: reports[mapping.X], Y: reports[mapping.Y] }),
          { label: "reviewer", signal },
        );
      } catch (error) {
        return { error: `审核员执行失败：${explain(error, signal)}；两位分析员的结果已保留，重发同一任务会复用它们` };
      }
      if (verdict.stopReason !== "completed" || !verdict.text) {
        const detail = verdict.diagnostic === undefined ? "" : `：${verdict.diagnostic}`;
        return { error: `审核员未产出裁决（${verdict.stopReason}）${detail}；两位分析员的结果已保留，重发同一任务会复用它们` };
      }
      arbitration = verdict.text;
      cacheStore(key, { reports, arbitration });
    }

    const used = {};
    for (const role of ROLES) used[role] = formatRoute(routes[role]);
    return {
      blind,
      reveal: mapping,
      routes: used,
      reports: { X: reports[mapping.X], Y: reports[mapping.Y] },
      arbitration,
      warnings: notes.length ? [...warnings, ...notes] : warnings,
    };
  } catch (error) {
    return { error: explain(error, signal) };
  }
}
export function apply(ctx) {
  ctx.inject(["subagents"], (sub) => {
    const subagents = sub.subagents;

    sub.effect(
      () =>
        sub.tools.register(
          defineTool({
            name: "multi_model_verify",
            description:
              "Analyse one task twice with two different models, then have a third model audit and arbitrate the two reports, returning the arbitration with every route used. " +
              "Both analysts receive the identical prompt; the reviewer sees anonymous report labels, so it cannot favour a known model. " +
              "Routes come from the saved preset, then this conversation's current model. " +
              "Use it when an answer must be trusted (formal audit, high-risk decision, external delivery, sign-off) or when one model's blind spots are likely (spec compliance, code review, security, requirements). " +
              "Not for deterministic lookups or for executing changes.",
            parameters: {
              task: {
                type: "string",
                required: true,
                description: "The complete analysis task and the expected output shape; both analysts receive exactly this text.",
              },
              analyst1: { type: "string", description: "Route for analyst 1 as `provider/model[:effort]`; overrides the preset for this call only." },
              analyst2: { type: "string", description: "Route for analyst 2 as `provider/model[:effort]`; overrides the preset for this call only." },
              reviewer: { type: "string", description: "Route for the reviewer as `provider/model[:effort]`; overrides the preset for this call only." },
              blind: {
                type: "boolean",
                description: "Defaults to true: the reviewer sees anonymous labels and the mapping is returned with the result. Set false only when the reviewer must know which model wrote which report.",
              },
              fresh: {
                type: "boolean",
                description: "Ignore results reused from an identical earlier request and call all three models again. Use it when the task refers to material that changed since the previous run.",
              },
            },
            output: { schema: { type: "json" }, render: (_args, value) => render(value) },
            async execute(args, exec) {
              const agent = exec.agent;
              if (agent === undefined) throw new Error("multi_model_verify 需要由 Agent 调用");
              return runVerification({ subagents, agent, rootCtx: ctx, args, outerSignal: exec.signal });
            },
          }),
          "dsh-multi-model-verify: multi_model_verify tool",
        ),
    );

    sub.effect(
      () =>
        sub.tools.register(
          defineTool({
            name: "multi_model_verify_preset",
            description:
              "Read, change, or clear the saved analyst and reviewer routes for multi_model_verify, so later calls need no arguments. " +
              "The preset is stored once for the whole DSH home, so every session and workspace reuses it.",
            parameters: {
              action: {
                type: "string",
                required: true,
                enum: ["get", "set", "clear"],
                description: "get reads the saved preset; set writes the fields given in this call; clear removes the whole preset.",
              },
              analyst1: { type: "string", description: "Route for analyst 1 as `provider/model[:effort]`." },
              analyst2: { type: "string", description: "Route for analyst 2 as `provider/model[:effort]`." },
              reviewer: { type: "string", description: "Route for the reviewer as `provider/model[:effort]`." },
              subagentProvider: { type: "string", description: "Registered subagent backend that supports per-child model selection; normally `spawn`." },
            },
            output: { schema: { type: "json" }, render: (_args, value) => [{ type: "text", text: JSON.stringify(value, null, 2) }] },
            async execute(args) {
              try {
                if (args.action === "get") return { preset: loadPreset(), path: presetPath() };
                if (args.action === "clear") return { cleared: clearPreset(), path: presetPath() };
                const patch = {};
                for (const field of ROLES) if (args[field] !== undefined) patch[field] = args[field];
                if (args.subagentProvider !== undefined) patch.subagentProvider = args.subagentProvider;
                if (Object.keys(patch).length === 0) return { error: "set 未提供任何要修改的字段" };
                return { preset: savePreset(patch), path: presetPath() };
              } catch (error) {
                return { error: error.message };
              }
            },
          }),
          "dsh-multi-model-verify: multi_model_verify_preset tool",
        ),
    );
  });

  // The slash command is a second entry to the same verification: it runs in the
  // receiving agent's tree without creating a model turn, so the task text reaches
  // both analysts exactly as the human typed it. Preset edits reuse savePreset and
  // clearPreset, so the page, the tools, and this command share one validated store.
  ctx.inject(["subagents", "commands"], (scoped) => {
    const subagents = scoped.subagents;
    scoped.effect(
      () =>
        scoped.commands.register({
          name: VERIFY_COMMAND,
          description: "两个模型并排分析同一任务，第三个模型匿名盲评裁决（预设与设置页共用）",
          input: { hint: "<任务文本>；--help 看完整用法" },
          async handler(invocation) {
            const parsed = parseVerifyCommand(invocation.rawInput);
            if (parsed.kind === "error") return { kind: "error", text: parsed.message };
            if (parsed.kind === "help") return { kind: "success", text: VERIFY_HELP };
            if (parsed.kind === "preset" || parsed.kind === "preset-set" || parsed.kind === "preset-clear") {
              try {
                if (parsed.kind === "preset-clear") {
                  const removed = clearPreset();
                  return { kind: "success", text: removed ? "预设已删除。" : "没有可删除的预设。" };
                }
                if (parsed.kind === "preset-set") savePreset(parsed.patch);
                return { kind: "success", text: formatPresetView(loadPreset(), presetPath()) };
              } catch (error) {
                return { kind: "error", text: error.message };
              }
            }
            const result = await runVerification({
              subagents,
              agent: invocation.agent,
              rootCtx: ctx,
              args: { ...parsed.overrides, task: parsed.task },
              outerSignal: invocation.signal,
            });
            return { kind: result.error === undefined ? "success" : "error", text: formatVerification(result) };
          },
        }),
      "dsh-multi-model-verify: verify command",
    );
  });

  // The settings page reads and writes the same preset through this route, so the
  // page and the tools share one validated store.
  ctx.inject(["webServer", "connection"], (web) => {
    const api = createSettingsApi({
      loadPreset,
      savePreset,
      clearPreset,
      presetPath,
      listRoutes: () => listModelRoutes(ctx),
    });
    web.effect(
      () =>
        web.webServer.register({
          kind: "prefix",
          path: ROUTE,
          handler: async (req, res) => {
            if (web.connection.requestRejection(req) !== undefined) {
              json(res, 403, { ok: false, error: "forbidden" });
              return;
            }
            if (req.method !== "POST") {
              json(res, 405, { ok: false, error: "method not allowed" });
              return;
            }
            const method = new URL(req.url ?? "/", "http://dsh.internal").pathname.slice(ROUTE.length + 1);
            if (!Object.hasOwn(api, method)) {
              json(res, 404, { ok: false, error: `unknown method ${method}` });
              return;
            }
            try {
              const body = await readJsonBody(req);
              json(res, 200, { ok: true, value: await api[method](body) });
            } catch (error) {
              const status = error instanceof ApiError ? error.status : 500;
              json(res, status, { ok: false, error: error instanceof Error ? error.message : String(error) });
            }
          },
        }),
      "dsh-multi-model-verify: settings page route",
    );
  });
}