/** Tool body for `spec_sync`, extracted so it is testable without the host. */

import { enabledProjects, findProject } from "./config.js";

/**
 * @param {object} deps
 * @param {() => Promise<{ok: boolean, value?: object, errors?: string[]}>} deps.loadConfig
 * @param {() => Promise<object>} deps.resolveCredentials
 * @param {(options: object) => Promise<{summary: string}>} deps.syncProject
 * @param {(query: {project?: string}) => unknown} deps.findJob
 * @param {(value: unknown) => string} deps.redact
 */
export function createSpecSyncRunner({ loadConfig, resolveCredentials, syncProject, findJob, redact }) {
  return async function run(args = {}) {
    try {
      const config = await loadConfig();
      if (!config.ok) throw new Error((config.errors ?? []).join("；"));

      let targets;
      if (args.project) {
        const found = findProject(config.value, args.project);
        if (!found) throw new Error(`未知项目：${args.project}`);
        if (found.enabled === false) throw new Error(`项目已停用：${args.project}`);
        targets = [found];
      } else {
        targets = enabledProjects(config.value);
      }
      if (args.ref) targets = targets.map((project) => ({ ...project, ref: args.ref }));
      if (targets.length === 0) return "没有启用的项目，未执行任何动作";

      if (args.target && !["all", "context0", "feishu"].includes(args.target)) {
        throw new Error(`未知同步目标：${args.target}（可选 all / context0 / feishu）`);
      }

      const credentials = await resolveCredentials({ projects: targets, target: args.target });
      const lines = [];
      for (const target of targets) {
        if (findJob?.({ project: target.name })) {
          lines.push(`${target.name}：已在执行中，跳过本次`);
          continue;
        }
        const result = await syncProject({
          project: target,
          apply: args.apply === true,
          ...(args.target ? { target: args.target } : {}),
          credentials,
        });
        lines.push(result.summary);
      }
      return lines.join("\n\n");
    } catch (error) {
      throw new Error(redact(error instanceof Error ? error.message : String(error)));
    }
  };
}