/** Project configuration normalisation and validation. Pure: no I/O. */

import { isValidPattern } from "./paths.js";

export const DEFAULT_REF = "master";
export const DEFAULT_INCLUDE = ["openspec/specs/**"];

/** Fill defaults and validate one project; returns either a value or a list of errors. */
export function normalizeProject(raw) {
  const errors = [];
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, errors: ["项目必须是对象"] };
  }

  const name = typeof raw.name === "string" ? raw.name.trim() : "";
  if (name === "") errors.push("项目名不能为空");

  const gitlab = typeof raw.gitlab === "string" ? raw.gitlab.trim() : "";
  if (gitlab === "") errors.push(`项目 ${name || "(未命名)"} 缺少 GitLab 路径`);

  const kbId = raw.kb_id;
  if (!Number.isInteger(kbId) || kbId <= 0) errors.push(`项目 ${name || "(未命名)"} 的 kb_id 必须是正整数`);

  const ref = typeof raw.ref === "string" && raw.ref.trim() !== "" ? raw.ref.trim() : DEFAULT_REF;
  if (typeof raw.ref === "string" && raw.ref.trim() === "") errors.push(`项目 ${name || "(未命名)"} 的分支不能为空`);

  const include = raw.include === undefined ? [...DEFAULT_INCLUDE] : raw.include;
  if (!Array.isArray(include) || include.length === 0) {
    errors.push(`项目 ${name || "(未命名)"} 的 include 必须是非空数组`);
  } else {
    for (const pattern of include) {
      if (!isValidPattern(pattern)) errors.push(`无法解析的目录表达式：${String(pattern)}`);
    }
  }

  const exclude = raw.exclude === undefined ? [] : raw.exclude;
  if (!Array.isArray(exclude)) {
    errors.push(`项目 ${name || "(未命名)"} 的 exclude 必须是数组`);
  } else {
    for (const pattern of exclude) {
      if (!isValidPattern(pattern)) errors.push(`无法解析的目录表达式：${String(pattern)}`);
    }
  }

  const enabled = raw.enabled === undefined ? true : raw.enabled;
  if (typeof enabled !== "boolean") errors.push(`项目 ${name || "(未命名)"} 的 enabled 必须是布尔值`);

  if (errors.length > 0) return { ok: false, errors };

  return {
    ok: true,
    value: { name, gitlab, kbId, ref, include: [...include], exclude: [...(exclude ?? [])], enabled },
  };
}

/** Normalise the whole file; duplicate project names are rejected. */
export function normalizeConfig(raw) {
  const list = raw?.projects;
  if (!Array.isArray(list)) return { ok: false, errors: ["配置缺少 projects 数组"] };

  const errors = [];
  const projects = [];
  const seen = new Set();
  for (const entry of list) {
    const result = normalizeProject(entry);
    if (!result.ok) {
      errors.push(...result.errors);
      continue;
    }
    if (seen.has(result.value.name)) {
      errors.push(`项目名重复：${result.value.name}`);
      continue;
    }
    seen.add(result.value.name);
    projects.push(result.value);
  }

  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, value: { projects } };
}

/** Serialise back to the on-disk shape (kb_id stays snake_case). */
export function toDisk(config) {
  return {
    projects: (config?.projects ?? []).map((project) => ({
      name: project.name,
      gitlab: project.gitlab,
      kb_id: project.kbId,
      ref: project.ref,
      include: project.include,
      exclude: project.exclude,
      enabled: project.enabled,
    })),
  };
}

/** Find a project by name; disabled projects are still returned, callers decide. */
export function findProject(config, name) {
  if (!name) return undefined;
  return (config?.projects ?? []).find((project) => project.name === name);
}

/** Projects that may run right now. */
export function enabledProjects(config) {
  return (config?.projects ?? []).filter((project) => project.enabled !== false);
}