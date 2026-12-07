/** Path rules, external ids and upload folders. Pure: no I/O, no host services. */

/** Patterns this matcher understands: literal segments, `*` (one segment part) and `**`. */
const UNSUPPORTED = /[[\]{}]/;

/**
 * Whether `pattern` can be parsed by {@link toRegExp}. This is the single
 * definition of "valid include pattern" used by both the console and the run.
 */
export function isValidPattern(pattern) {
  if (typeof pattern !== "string") return false;
  const trimmed = pattern.trim();
  if (trimmed === "") return false;
  if (UNSUPPORTED.test(trimmed)) return false;
  return !trimmed.startsWith("/");
}

/** Compile a supported pattern into an anchored RegExp. Throws on unsupported input. */
export function toRegExp(pattern) {
  if (!isValidPattern(pattern)) throw new Error(`unsupported pattern: ${String(pattern)}`);
  const source = pattern.trim();
  let out = "";
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (char === "*") {
      if (source[index + 1] === "*") {
        out += ".*";
        index += 1;
      } else {
        out += "[^/]*";
      }
      continue;
    }
    if (char === "/") {
      out += "/";
      continue;
    }
    out += char.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${out}$`);
}

/** First pattern that matches `path`, or undefined. */
export function matchAny(path, patterns) {
  for (const pattern of patterns ?? []) {
    if (toRegExp(pattern).test(path)) return pattern;
  }
  return undefined;
}

/** Whether `path` belongs to the sync scope described by include/exclude. */
export function inScope(path, { include, exclude } = {}) {
  if (!isMarkdown(path)) return false;
  if (matchAny(path, exclude ?? []) !== undefined) return false;
  return matchAny(path, include ?? []) !== undefined;
}

export function isMarkdown(path) {
  return typeof path === "string" && path.toLowerCase().endsWith(".md");
}

/** The stable identity used by the knowledge base: the repository-relative path. */
export function externalIdOf(path) {
  return path;
}

/** Parent directory of `path`; used as the upload folder. */
export function folderPathOf(path) {
  const slash = path.lastIndexOf("/");
  return slash === -1 ? "" : path.slice(0, slash);
}

/** Upload title: the file name without its `.md` extension (the directory tree carries the path). */
export function titleOf(path) {
  const name = path.slice(path.lastIndexOf("/") + 1);
  return name.replace(/\.md$/i, "");
}

/** Keep only in-scope markdown paths, sorted for deterministic output. */
export function selectFiles(paths, scope) {
  return (paths ?? []).filter((path) => inScope(path, scope)).slice().sort();
}

/** Scope for one project: its include list plus the patterns that are always excluded. */
export function scopeOfProject(project) {
  const include = project?.include ?? [];
  const exclude = [...(project?.exclude ?? []), "openspec/changes/**", "**/archive/**"];
  return { include, exclude };
}