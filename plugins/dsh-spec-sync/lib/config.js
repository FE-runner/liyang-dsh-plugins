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

  const hasKbId = raw.kb_id !== undefined && raw.kb_id !== null && raw.kb_id !== "";
  const kbId = hasKbId ? raw.kb_id : null;
  if (hasKbId && (!Number.isInteger(kbId) || kbId <= 0)) {
    errors.push(`项目 ${name || "(未命名)"} 的 kb_id 必须是正整数`);
  }

  let feishu = null;
  if (raw.feishu !== undefined && raw.feishu !== null) {
    if (typeof raw.feishu !== "object" || Array.isArray(raw.feishu)) {
      errors.push(`项目 ${name || "(未命名)"} 的 feishu 必须是对象`);
    } else {
      const spaceId = typeof raw.feishu.space_id === "string" ? raw.feishu.space_id.trim() : "";
      const parentNodeToken = typeof raw.feishu.parent_node_token === "string" ? raw.feishu.parent_node_token.trim() : "";
      if (spaceId !== "" || parentNodeToken !== "") {
        if (spaceId === "") errors.push(`项目 ${name || "(未命名)"} 的 feishu.space_id 不能为空`);
        if (parentNodeToken === "") errors.push(`项目 ${name || "(未命名)"} 的 feishu.parent_node_token 不能为空`);
        if (spaceId !== "" && parentNodeToken !== "") feishu = { spaceId, parentNodeToken };
      }
    }
  }

  if (!hasKbId && !feishu && (raw.feishu === undefined || raw.feishu === null)) {
    errors.push(`项目 ${name || "(未命名)"} 的 kb_id 必须是正整数`);
  } else if (!hasKbId && !feishu) {
    errors.push(`项目 ${name || "(未命名)"} 至少需要配置 kb_id 或 feishu 目标`);
  }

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
    value: {
      name,
      gitlab,
      kbId,
      ...(feishu ? { feishu } : {}),
      ref,
      include: [...include],
      exclude: [...(exclude ?? [])],
      enabled,
    },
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

/** Serialise back to the on-disk shape (kb_id and feishu fields stay snake_case). */
export function toDisk(config) {
  return {
    projects: (config?.projects ?? []).map((project) => {
      const entry = {
        name: project.name,
        gitlab: project.gitlab,
        ...(project.kbId ? { kb_id: project.kbId } : {}),
        ...(project.feishu
          ? { feishu: { space_id: project.feishu.spaceId, parent_node_token: project.feishu.parentNodeToken } }
          : {}),
        ref: project.ref,
        include: project.include,
        exclude: project.exclude,
        enabled: project.enabled,
      };
      return entry;
    }),
  };
}

/** Extract a Feishu Wiki node_token from a full Wiki URL or a bare token. */
export function parseFeishuWikiToken(input) {
  const raw = typeof input === "string" ? input.trim() : "";
  if (raw === "") return null;
  try {
    const url = new URL(raw);
    const match = url.pathname.match(/\/wiki\/([A-Za-z0-9_-]+)/);
    if (match) return match[1];
  } catch {
    // Not a URL; fall through to bare token check.
  }
  if (/^[A-Za-z0-9_-]{8,}$/.test(raw)) return raw;
  return null;
}

/** Targets configured for one normalised project. */
export function projectTargets(project) {
  const targets = [];
  if (Number.isInteger(project?.kbId) && project.kbId > 0) targets.push("context0");
  if (project?.feishu?.spaceId && project?.feishu?.parentNodeToken) targets.push("feishu");
  return targets;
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