import { defineTool } from "@deepseek-ai/dsh-tools";

import * as io from "./io.js";
import { ApiError, createConsoleApi } from "./lib/api.js";
import { enabledProjects, findProject, normalizeConfig } from "./lib/config.js";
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

  const startRun = async ({ project, apply: applyMode }) => {
    const config = await io.readConfig(dataDir);
    if (!config.ok) throw new ApiError(400, config.errors.join("；"));
    const found = findProject(config.value, project);
    if (!found) throw new ApiError(404, `未知项目：${project}`);
    if (found.enabled === false) throw new ApiError(400, `项目已停用：${project}`);
    if (findJob({ project })) throw new ApiError(409, "该项目已在执行中");

    const jobId = `${project}:${Date.now()}`;
    const job = { jobId, project, apply: applyMode, state: "running", processed: 0, total: 0, summary: "" };
    jobs.set(jobId, job);

    void (async () => {
      try {
        const credentials = await io.resolveCredentials({ dataDir });
        const result = await io.syncProject({ project: found, apply: applyMode, credentials, dataDir });
        job.summary = result.summary;
        job.processed = result.plan.add.length + result.plan.update.length + result.plan.unchanged.length;
        job.total = job.processed;
        job.state = result.failed.length > 0 && applyMode ? "failed" : "succeeded";
        job.counts = {
          add: result.plan.add.length,
          update: result.plan.update.length,
          unchanged: result.plan.unchanged.length,
          remoteOnly: result.plan.remoteOnly.length,
        };
        if (applyMode && job.state === "succeeded") {
          const state = await io.readStateFile(dataDir);
          await io.writeStateFile(recordSuccess(state, { project, at: result.at, counts: job.counts }), dataDir);
        }
      } catch (error) {
        job.state = "failed";
        job.error = io.safeErrorOf?.(error) ?? (error instanceof Error ? error.message : String(error));
      }
    })();

    return { jobId, state: "running" };
  };

  const api = createConsoleApi({
    loadConfig: () => io.readConfig(dataDir),
    saveConfig: (config) => io.writeConfig(config, dataDir),
    readCredentials: () => io.readCredentials(dataDir),
    writeCredentials: (patch) => io.writeCredentials({ dataDir, ...patch }),
    clearCredential: (which) => io.clearCredential(which, { dataDir }),
    checkGitLab: async () => {
      try {
        const credentials = await io.resolveCredentials({ dataDir });
        const gitlab = io.createGitLab({ token: credentials.gitlabToken });
        const config = await io.readConfig(dataDir);
        const first = enabledProjects(config.ok ? config.value : { projects: [] })[0];
        if (!first) return { ok: false, errors: ["还没有可用的项目"] };
        await gitlab.listTree({ project: first.gitlab, ref: first.ref });
        return { ok: true };
      } catch (error) {
        return { ok: false, errors: [io.safeErrorOf?.(error) ?? String(error)] };
      }
    },
    checkContext0: async () => {
      try {
        const credentials = await io.resolveCredentials({ dataDir });
        const context0 = io.createContext0({ endpoint: credentials.endpoint, key: credentials.context0Key });
        const config = await io.readConfig(dataDir);
        const first = enabledProjects(config.ok ? config.value : { projects: [] })[0];
        if (!first) return { ok: false, errors: ["还没有可用的项目"] };
        await context0.listDocuments({ kbId: first.kbId });
        return { ok: true };
      } catch (error) {
        return { ok: false, errors: [io.safeErrorOf?.(error) ?? String(error)] };
      }
    },
    startRun,
    findJob,
    loadSchedule: async () => normalizeSchedule(await io.readScheduleFile(dataDir)),
    saveSchedule: async (schedule) => io.writeScheduleFile(normalizeSchedule(schedule), dataDir),
    timerAvailable: () => timerAvailable,
  });

  ctx.inject(["tools"], (scope) => {
    const runSpecSync = createSpecSyncRunner({
      loadConfig: () => io.readConfig(dataDir),
      resolveCredentials: () => io.resolveCredentials({ dataDir }),
      syncProject: (options) => io.syncProject({ ...options, dataDir }),
      findJob,
      redact: (value) => io.redactText(value),
    });

    scope.effect(
      () =>
        scope.tools.register(
          defineTool({
            name: "spec_sync",
            description:
              "Sync repository spec documents into a Context0 knowledge base by comparing the SHA-256 of raw file bytes with the server's content_hash. " +
              "Defaults to a dry run that writes nothing; pass apply:true to upload additions and updates. " +
              "Never deletes documents: entries that exist only in the knowledge base are reported as remote-only. " +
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