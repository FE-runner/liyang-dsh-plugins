/** Console API surface: pure logic behind the route. No HTTP, no host services. */

import { normalizeConfig, toDisk } from "./config.js";
import { DEFAULT_SCHEDULE } from "./schedule.js";

export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

function asClientError(error) {
  if (error instanceof ApiError) return error;
  return new ApiError(400, error instanceof Error ? error.message : String(error));
}

/**
 * Build the operations the console calls. Every dependency is injected so the
 * module stays pure and testable.
 *
 * @param {object} deps
 * @param {() => Promise<{ok: boolean, value?: object, errors?: string[]}>} deps.loadConfig
 * @param {(config: object) => Promise<object>} deps.saveConfig
 * @param {() => Promise<{gitlabToken?: string, context0Key?: string, endpoint?: string}>} deps.readCredentials
 * @param {(patch: object) => Promise<object>} deps.writeCredentials
 * @param {(which: string) => Promise<object>} deps.clearCredential
 * @param {() => Promise<{ok: boolean, errors?: string[]}>} deps.checkGitLab
 * @param {() => Promise<{ok: boolean, errors?: string[]}>} deps.checkContext0
 * @param {(options: object) => Promise<object>} deps.startRun
 * @param {(query: object) => object} deps.findJob
 * @param {() => Promise<object>} deps.loadSchedule
 * @param {(schedule: object) => Promise<object>} deps.saveSchedule
 * @param {() => boolean} deps.timerAvailable
 */
export function createConsoleApi({
  loadConfig,
  saveConfig,
  readCredentials,
  writeCredentials,
  clearCredential,
  checkGitLab,
  checkContext0,
  checkFeishu,
  startRun,
  findJob,
  loadSchedule,
  saveSchedule,
  timerAvailable,
  resolveKnowledgeBase,
  resolveFeishuTarget,
  setupFeishu,
}) {
  return {
    async get() {
      const loaded = await loadConfig();
      const credentials = await readCredentials();
      const schedule = (await loadSchedule?.()) ?? DEFAULT_SCHEDULE;
      return {
        projects: loaded.ok ? toDisk(loaded.value).projects : [],
        configErrors: loaded.ok ? [] : loaded.errors ?? [],
        credentials: {
          gitlabTokenConfigured: Boolean(credentials.gitlabToken),
          context0KeyConfigured: Boolean(credentials.context0Key),
          endpoint: credentials.endpoint ?? "",
          feishuAppIdConfigured: Boolean(credentials.feishuAppId),
          feishuAppSecretConfigured: Boolean(credentials.feishuAppSecret),
          feishuRootUrl: credentials.feishuRootUrl ?? "",
        },
        schedule: { ...DEFAULT_SCHEDULE, ...schedule },
        timerAvailable: timerAvailable ? timerAvailable() : false,
      };
    },

    async set(body) {
      const patch = body ?? {};
      if (patch.projects === undefined && patch.schedule === undefined) {
        throw new ApiError(400, "没有可保存的内容");
      }

      if (patch.projects !== undefined) {
        if (!Array.isArray(patch.projects)) throw new ApiError(400, "projects 必须是数组");
        const creds = await readCredentials();
        const hasDefaultFeishuRoot = Boolean(creds?.feishuRootUrl && creds.feishuRootUrl.trim() !== "");
        const prepared = [];
        for (const entry of patch.projects) {
          if (entry === null || typeof entry !== "object" || Array.isArray(entry)) {
            prepared.push(entry);
            continue;
          }
          const next = { ...entry };
          delete next.feishuEnabled;
          const hasKbId = Number.isInteger(next.kb_id) && next.kb_id > 0;
          const hasFeishu = Boolean(
            next.feishu &&
              typeof next.feishu === "object" &&
              typeof next.feishu.space_id === "string" &&
              next.feishu.space_id.trim() !== "" &&
              typeof next.feishu.parent_node_token === "string" &&
              next.feishu.parent_node_token.trim() !== "",
          );
          if (hasDefaultFeishuRoot && !hasFeishu && typeof resolveFeishuTarget === "function") {
            const name = typeof next.name === "string" ? next.name.trim() : "";
            if (name !== "") {
              try {
                const resolved = await resolveFeishuTarget({ name, create: true });
                next.feishu = {
                  space_id: resolved.space_id,
                  parent_node_token: resolved.parent_node_token,
                };
              } catch (error) {
                throw asClientError(error);
              }
            }
          }
          const finalHasFeishu = Boolean(
            next.feishu &&
              typeof next.feishu === "object" &&
              typeof next.feishu.space_id === "string" &&
              next.feishu.space_id.trim() !== "" &&
              typeof next.feishu.parent_node_token === "string" &&
              next.feishu.parent_node_token.trim() !== "",
          );
          if (!hasKbId && !finalHasFeishu && typeof resolveKnowledgeBase === "function") {
            const name = typeof next.name === "string" ? next.name.trim() : "";
            if (name !== "") {
              try {
                const resolved = await resolveKnowledgeBase({
                  name,
                  create: true,
                  description: typeof next.gitlab === "string" && next.gitlab.trim() !== ""
                    ? `由 dsh-spec-sync 同步（${next.gitlab.trim()}）`
                    : "",
                });
                next.kb_id = resolved.kb_id;
              } catch (error) {
                throw asClientError(error);
              }
            }
          }
          prepared.push(next);
        }
        const normalized = normalizeConfig({ projects: prepared });
        if (!normalized.ok) throw new ApiError(400, normalized.errors.join("；"));
        try {
          await saveConfig(normalized.value);
        } catch (error) {
          throw asClientError(error);
        }
      }

      if (patch.schedule !== undefined) {
        const schedule = {
          enabled: Boolean(patch.schedule?.enabled),
          intervalHours: Number(patch.schedule?.intervalHours ?? DEFAULT_SCHEDULE.intervalHours),
        };
        if (!Number.isFinite(schedule.intervalHours) || schedule.intervalHours <= 0) {
          throw new ApiError(400, "间隔小时数必须是正数");
        }
        try {
          await saveSchedule?.(schedule);
        } catch (error) {
          throw asClientError(error);
        }
      }

      // Read back and report what is actually stored, not what was requested.
      const stored = await this.get();
      return stored;
    },

    async test() {
      const gitlab = await checkGitLab();
      const context0 = await checkContext0();
      const result = {
        gitlab: { ok: Boolean(gitlab.ok), errors: gitlab.errors ?? [] },
        context0: { ok: Boolean(context0.ok), errors: context0.errors ?? [] },
      };
      if (typeof checkFeishu === "function") {
        const feishu = await checkFeishu();
        result.feishu = { ok: Boolean(feishu.ok), errors: feishu.errors ?? [] };
      }
      return result;
    },

    async run(body) {
      const project = typeof body?.project === "string" ? body.project : "";
      if (project === "") throw new ApiError(400, "必须指定项目");
      const apply = body?.apply === true;
      try {
        return await startRun({ project, apply });
      } catch (error) {
        throw asClientError(error);
      }
    },

    async status(body) {
      const job = findJob?.({ jobId: body?.jobId, project: body?.project });
      if (!job) return { state: "none" };
      return job;
    },

    async clearCredential(body) {
      const which = body?.which;
      if (which !== "gitlab" && which !== "context0" && which !== "feishu") {
        throw new ApiError(400, "未知的凭据类型");
      }
      await clearCredential(which);
      return this.get();
    },

    async credentials(body) {
      const patch = body ?? {};
      try {
        await writeCredentials(patch);
        if (patch.feishuRootUrl === "") {
          const loaded = await loadConfig();
          if (loaded.ok && loaded.value.projects.some((p) => p.feishu && p.kbId)) {
            const cleaned = loaded.value.projects.map((p) => (p.kbId ? { ...p, feishu: undefined } : p));
            await saveConfig({ projects: cleaned });
          }
        }
      } catch (error) {
        throw asClientError(error);
      }
      return this.get();
    },

    async resolveKb(body) {
      const name = typeof body?.name === "string" ? body.name.trim() : "";
      if (name === "") throw new ApiError(400, "项目名不能为空");
      const create = body?.create === true;
      const description = typeof body?.description === "string" ? body.description.trim() : "";
      if (typeof resolveKnowledgeBase !== "function") {
        throw new ApiError(501, "当前宿主不支持自动匹配知识库");
      }
      try {
        return await resolveKnowledgeBase({ name, create, description });
      } catch (error) {
        throw asClientError(error);
      }
    },

    async setupFeishu(body) {
      if (typeof setupFeishu !== "function") {
        throw new ApiError(501, "当前宿主不支持飞书一键授权");
      }
      try {
        return await setupFeishu({ rootUrl: typeof body?.rootUrl === "string" ? body.rootUrl.trim() : "" });
      } catch (error) {
        throw asClientError(error);
      }
    },
  };
}