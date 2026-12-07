import { defineTool } from "@deepseek-ai/dsh-tools";

import * as io from "./io.js";
import { ApiError, createConsoleApi } from "./lib/api.js";
import { enabledProjects, findProject, normalizeConfig, parseFeishuWikiToken, projectTargets } from "./lib/config.js";
import { parseGitLabProject } from "./lib/gitlab.js";
import { createSpecSyncRunner } from "./lib/tool.js";
import {
  TICK_MS,
  lastSuccessOf,
  normalizeSchedule,
  recordSuccess,
  shouldTrigger,
} from "./lib/schedule.js";

export const name = "dsh-spec-sync";
export const inject = ["tools"];

/** Route prefix of the console's own JSON API. */
const ROUTE = "/dsh-spec-sync/api";

function json(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(body);
}

async function readJsonBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const text = Buffer.concat(chunks).toString("utf8");
  return text === "" ? {} : JSON.parse(text);
}

export function apply(ctx) {
  const dataDir = io.dataDirOf();
  /** jobId -> job; also indexed by project for refresh recovery. */
  const jobs = new Map();
  const timerAvailable = ctx.get?.("timer") !== undefined;

  const findJob = ({ jobId, project }) => {
    if (jobId) return jobs.get(jobId);
    if (!project) return undefined;
    for (const job of jobs.values()) {
      if (job.project === project && job.state === "running") return job;
    }
    return undefined;
  };

  const MAX_FINISHED_JOBS = 20;

  /** Keep the job table bounded: finished jobs are dropped oldest-first. */
  const pruneJobs = () => {
    const finished = [...jobs.values()].filter((job) => job.state !== "running");
    while (finished.length > MAX_FINISHED_JOBS) {
      const oldest = finished.shift();
      jobs.delete(oldest.jobId);
    }
  };

  /** Reserve a job slot; throws ApiError when the project is unknown, disabled or busy. */
  const beginJob = ({ project, apply: applyMode, config }) => {
    const found = findProject(config.value, project);
    if (!found) throw new ApiError(404, `未知项目：${project}`);
    if (found.enabled === false) throw new ApiError(400, `项目已停用：${project}`);
    if (findJob({ project })) throw new ApiError(409, "该项目已在执行中");
    const jobId = `${project}:${Date.now()}`;
    const job = { jobId, project, apply: applyMode, state: "running", phase: "scan", processed: 0, total: 0, summary: "" };
    jobs.set(jobId, job);
    return { job, project: found };
  };

  /**
   * Resolve or create the project's Wiki node.
   *
   * The configured root URL only identifies the target space; the project node
   * itself is created at the space's top level (no parent_node_token), so it
   * sits beside 「首页」 instead of being nested under the linked page.
   */
  const resolveFeishuTarget = async ({ name, create }) => {
    const stored = await io.readCredentials(dataDir);
    const appId = stored.feishuAppId || process.env.SPEC_SYNC_FEISHU_APP_ID;
    const appSecret = stored.feishuAppSecret || process.env.SPEC_SYNC_FEISHU_APP_SECRET;
    const rootUrl = stored.feishuRootUrl || process.env.SPEC_SYNC_FEISHU_ROOT_URL || "";
    if (!appId || !appSecret) {
      throw new ApiError(400, "请先配置飞书 App ID 与 App Secret");
    }
    const rootToken = parseFeishuWikiToken(rootUrl);
    if (!rootToken) {
      throw new ApiError(400, "请先在凭据区配置默认飞书 Wiki 根链接");
    }
    const feishu = io.createFeishu({ appId, appSecret, minWriteIntervalMs: 400 });
    const rootNode = await feishu.getWikiNode({ token: rootToken });
    if (!rootNode?.spaceId) {
      throw new ApiError(400, "无法解析默认飞书 Wiki 根链接，请确认链接有效且应用有知识空间权限");
    }
    const spaceId = rootNode.spaceId;
    // Top-level nodes only: the project node must not live under the linked page.
    const topLevel = await feishu.listWikiNodes({ spaceId, parentNodeToken: "" });
    const matched = topLevel.find((node) => node.title === name);
    if (matched) {
      return { space_id: spaceId, parent_node_token: matched.nodeToken, created: false };
    }
    if (!create) return { space_id: spaceId, parent_node_token: null, created: false };
    const created = await feishu.createWikiNode({ spaceId, parentNodeToken: "", title: name });
    return { space_id: spaceId, parent_node_token: created.nodeToken, created: true };
  };

  /** Run one job to completion. The console and the tool both go through here. */
  const executeJob = async ({ job, project: found, target: requestedTarget = "all" }) => {
    try {
      let projectToRun = found;
      if (!projectToRun.feishu && (requestedTarget === "all" || requestedTarget === "feishu")) {
        const stored = await io.readCredentials(dataDir);
        const rootUrl = stored.feishuRootUrl || process.env.SPEC_SYNC_FEISHU_ROOT_URL || "";
        if (rootUrl.trim() !== "") {
          const resolved = await resolveFeishuTarget({ name: projectToRun.name, create: true });
          projectToRun = {
            ...projectToRun,
            feishu: { spaceId: resolved.space_id, parentNodeToken: resolved.parent_node_token },
          };
          const currentConfig = await io.readConfig(dataDir);
          if (currentConfig.ok) {
            const updatedProjects = currentConfig.value.projects.map((item) =>
              item.name === projectToRun.name ? { ...item, feishu: projectToRun.feishu } : item,
            );
            await io.writeConfig({ projects: updatedProjects }, dataDir);
          }
        }
      }
      const configured = projectTargets(projectToRun);
      const requireContext0 = requestedTarget === "context0" || (requestedTarget === "all" && configured.includes("context0"));
      const requireFeishu = requestedTarget === "feishu" || (requestedTarget === "all" && configured.includes("feishu"));
      const credentials = await io.resolveCredentials({ dataDir, requireContext0, requireFeishu });
      const result = await io.syncProject({
        project: projectToRun,
        apply: job.apply,
        target: requestedTarget,
        credentials,
        dataDir,
        onProgress: ({ phase, processed, total }) => {
          job.phase = phase;
          job.processed = processed;
          job.total = total;
        },
      });
      job.summary = result.summary;
      job.counts = {
        add: result.plan.add.length,
        update: result.plan.update.length,
        unchanged: result.plan.unchanged.length,
        remoteOnly: result.plan.remoteOnly.length,
      };
      job.state = result.failed.length > 0 && job.apply ? "failed" : "succeeded";
      if (job.apply && job.state === "succeeded") {
        const state = await io.readStateFile(dataDir);
        await io.writeStateFile(recordSuccess(state, { project: job.project, at: result.at, counts: job.counts }), dataDir);
      }
      return result;
    } catch (error) {
      job.state = "failed";
      job.error = io.safeErrorOf(error);
      throw error;
    } finally {
      pruneJobs();
    }
  };

  const startRun = async ({ project, apply: applyMode }) => {
    const config = await io.readConfig(dataDir);
    if (!config.ok) throw new ApiError(400, config.errors.join("；"));
    const { job, project: found } = beginJob({ project, apply: applyMode, config });
    void executeJob({ job, project: found }).catch(() => {});
    return { jobId: job.jobId, state: "running" };
  };

  const api = createConsoleApi({
    loadConfig: () => io.readConfig(dataDir),
    saveConfig: (config) => io.writeConfig(config, dataDir),
    readCredentials: async () => {
      const stored = await io.readCredentials(dataDir);
      if (stored.endpoint) return stored;
      const endpoint = process.env.SPEC_SYNC_CONTEXT0_ENDPOINT || (await io.readCtxdb0Endpoint());
      return endpoint ? { ...stored, endpoint } : stored;
    },
    writeCredentials: (patch) => io.writeCredentials({ dataDir, ...patch }),
    clearCredential: (which) => io.clearCredential(which, { dataDir }),
    checkGitLab: async () => {
      try {
        const credentials = await io.resolveCredentials({ dataDir, requireContext0: false, requireFeishu: false });
        const config = await io.readConfig(dataDir);
        const first = enabledProjects(config.ok ? config.value : { projects: [] })[0];
        if (!first) return { ok: false, errors: ["还没有可用的项目"] };
        const target = parseGitLabProject(first.gitlab);
        if (!target.ok) return { ok: false, errors: [target.error] };
        const gitlab = io.createGitLab({ token: credentials.gitlabToken, apiBase: target.value.apiBase });
        await gitlab.listTree({ project: target.value.project, ref: first.ref });
        return { ok: true };
      } catch (error) {
        return { ok: false, errors: [io.safeErrorOf(error) ?? String(error)] };
      }
    },
    checkContext0: async () => {
      try {
        const credentials = await io.resolveCredentials({ dataDir, requireContext0: true, requireFeishu: false });
        const context0 = io.createContext0({ endpoint: credentials.endpoint, key: credentials.context0Key });
        const config = await io.readConfig(dataDir);
        const first = enabledProjects(config.ok ? config.value : { projects: [] }).find((item) => item.kbId);
        if (!first) return { ok: false, errors: ["还没有配置 Context0 的项目"] };
        await context0.listDocuments({ kbId: first.kbId });
        return { ok: true };
      } catch (error) {
        return { ok: false, errors: [io.safeErrorOf(error) ?? String(error)] };
      }
    },
    checkFeishu: async () => {
      try {
        const config = await io.readConfig(dataDir);
        const first = enabledProjects(config.ok ? config.value : { projects: [] }).find((item) => item.feishu);
        if (!first) return { ok: true, errors: [] };
        const credentials = await io.resolveCredentials({ dataDir, requireContext0: false, requireFeishu: true });
        const feishu = io.createFeishu({ appId: credentials.feishuAppId, appSecret: credentials.feishuAppSecret, minWriteIntervalMs: 400 });
        await feishu.listWikiNodes({
          spaceId: first.feishu.spaceId,
          parentNodeToken: first.feishu.parentNodeToken,
        });
        return { ok: true };
      } catch (error) {
        return { ok: false, errors: [io.safeErrorOf(error) ?? String(error)] };
      }
    },
    startRun,
    findJob,
    loadSchedule: async () => normalizeSchedule(await io.readScheduleFile(dataDir)),
    saveSchedule: async (schedule) => io.writeScheduleFile(normalizeSchedule(schedule), dataDir),
    timerAvailable: () => timerAvailable,
    resolveKnowledgeBase: async ({ name, create, description }) => {
      const stored = await io.readCredentials(dataDir);
      const key = stored.context0Key || process.env.SPEC_SYNC_CONTEXT0_KEY;
      const endpoint = stored.endpoint || process.env.SPEC_SYNC_CONTEXT0_ENDPOINT || (await io.readCtxdb0Endpoint());
      if (!key || !endpoint) {
        throw new ApiError(400, "请先配置 Context0 Key 与 Endpoint");
      }
      const context0 = io.createContext0({ endpoint, key });
      const bases = await context0.listBases();
      const matched = bases.find((base) => base.name === name);
      if (matched) return { kb_id: matched.id, name: matched.name, created: false };
      if (!create) return { kb_id: null, name, created: false };
      const created = await context0.createBase({ name, description });
      return { kb_id: created.id, name: created.name, created: true };
    },
    resolveFeishuTarget,
    setupFeishu: async ({ rootUrl }) => {
      const stored = await io.readCredentials(dataDir);
      const appId = stored.feishuAppId || process.env.SPEC_SYNC_FEISHU_APP_ID;
      const appSecret = stored.feishuAppSecret || process.env.SPEC_SYNC_FEISHU_APP_SECRET;
      const effectiveRootUrl = rootUrl || stored.feishuRootUrl || process.env.SPEC_SYNC_FEISHU_ROOT_URL || "";
      if (!appId || !appSecret) {
        throw new ApiError(400, "请先保存飞书 App ID 与 App Secret");
      }
      const rootToken = parseFeishuWikiToken(effectiveRootUrl);
      if (!rootToken) {
        throw new ApiError(400, "请先填写有效的默认飞书 Wiki 根链接");
      }
      return io.setupFeishuAccess({ appId, appSecret, rootToken });
    },
  });

  ctx.inject(["tools"], (scope) => {
    const runSpecSync = createSpecSyncRunner({
      loadConfig: () => io.readConfig(dataDir),
      resolveCredentials: ({ projects = [], target = "all" } = {}) => {
        const allTargets = new Set(projects.flatMap((item) => projectTargets(item)));
        const requireContext0 = target === "context0" || (target === "all" && allTargets.has("context0"));
        const requireFeishu = target === "feishu" || (target === "all" && allTargets.has("feishu"));
        return io.resolveCredentials({ dataDir, requireContext0, requireFeishu });
      },
      // Tool runs share the console's job table, so the per-project mutual
      // exclusion and the progress view apply to them too.
      syncProject: async ({ project, apply, target: requestedTarget }) => {
        const config = await io.readConfig(dataDir);
        if (!config.ok) throw new ApiError(400, config.errors.join("；"));
        const { job, project: found } = beginJob({ project: project.name, apply, config });
        // The caller may override the branch; beginJob re-reads the stored
        // project, so the override has to be merged back explicitly.
        const target = project.ref && project.ref !== found.ref ? { ...found, ref: project.ref } : found;
        return executeJob({ job, project: target, target: requestedTarget });
      },
      findJob,
      redact: (value) => io.redactText(value),
    });

    scope.effect(
      () =>
        scope.tools.register(
          defineTool({
            name: "spec_sync",
            description:
              "Sync repository spec documents into Context0 and/or Feishu Wiki by comparing the SHA-256 of raw file bytes with stored content hashes. " +
              "Defaults to a dry run that writes nothing; pass apply:true to upload additions and updates. " +
              "Never deletes documents: entries that exist only remotely are reported as remote-only. " +
              "Projects, credentials and the default scope live in $DSH_HOME/dsh-spec-sync/.",
            parameters: {
              project: {
                type: "string",
                description: "Project name from projects.json; omit to run every enabled project.",
              },
              apply: {
                type: "boolean",
                description: "Defaults to false: report only. Set true to upload additions and updates.",
              },
              ref: { type: "string", description: "Override the configured branch for this call." },
              target: {
                type: "string",
                description: "Target backend: all (default, follows project config), context0, or feishu.",
              },
            },
            output: {
              schema: { type: "text" },
              render: (_args, value) => [{ type: "text", text: String(value) }],
            },
            async execute(args) {
              return runSpecSync(args);
            },
          }),
        ),
      "dsh-spec-sync: spec_sync tool",
    );
  });

  ctx.inject(["webServer", "connection"], (web) => {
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
              json(res, status, { ok: false, error: io.redactText(error instanceof Error ? error.message : String(error)) });
            }
          },
        }),
      "dsh-spec-sync: console route",
    );
  });

  // In-host schedule: runs only while this host process is alive. The timer
  // service presence is the capability probe; without it the schedule degrades.
  ctx.effect(() => {
    if (!timerAvailable) {
      ctx.logger?.warn?.("dsh-spec-sync: timer service unavailable, schedule disabled");
      return () => {};
    }
    const tick = async () => {
      try {
        const config = await io.readConfig(dataDir);
        if (!config.ok) return;
        const schedule = normalizeSchedule(await io.readScheduleFile(dataDir));
        const state = await io.readStateFile(dataDir);
        for (const project of enabledProjects(config.value)) {
          const decision = shouldTrigger({
            schedule,
            lastSuccessAt: lastSuccessOf(state, project.name),
            running: findJob({ project: project.name }) !== undefined,
          });
          if (!decision.run) continue;
          try {
            await startRun({ project: project.name, apply: true });
          } catch {
            // A rejected start (already running) is not an error worth logging.
          }
        }
      } catch (error) {
        ctx.logger?.warn?.(`dsh-spec-sync: schedule tick failed: ${io.redactText(String(error))}`);
      }
    };
    const id = setInterval(tick, TICK_MS);
    if (typeof id.unref === "function") id.unref();
    return () => clearInterval(id);
  }, "dsh-spec-sync: schedule");
}