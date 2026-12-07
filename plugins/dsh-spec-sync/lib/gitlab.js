/** GitLab project address parsing. Pure: no I/O. */

export const DEFAULT_API_BASE = "https://gitlab.com/api/v4";

const HTTP_SCHEME = /^https?:\/\//i;
const ANY_SCHEME = /^[a-z][a-z0-9+.-]*:\/\//i;

/**
 * Accept a full repository URL or a bare `group/repo` path.
 *
 * A full URL also fixes the API root, so self-hosted GitLab works without a
 * second setting; the path is what the repository API needs as the project id.
 */
export function parseGitLabProject(input) {
  const raw = typeof input === "string" ? input.trim() : "";
  if (raw === "") return { ok: false, error: "GitLab 路径不能为空" };

  let apiBase = DEFAULT_API_BASE;
  let path = raw;

  if (ANY_SCHEME.test(raw)) {
    if (!HTTP_SCHEME.test(raw)) return { ok: false, error: "GitLab 地址仅支持 http(s)" };
    let url;
    try {
      url = new URL(raw);
    } catch {
      return { ok: false, error: "无法解析 GitLab 地址" };
    }
    if (url.hostname === "") return { ok: false, error: "GitLab 地址缺少主机名" };
    apiBase = `${url.protocol}//${url.host}/api/v4`;
    path = url.pathname;
  }

  try {
    path = decodeURIComponent(path);
  } catch {
    // Keep the original text; the API layer still encodes it once.
  }

  path = path.replace(/^\/+/, "").replace(/\/+$/, "").replace(/\.git$/i, "").replace(/\/+$/, "");

  if (path === "") return { ok: false, error: "GitLab 路径缺少 group/repo" };
  if (/[\s?#]/.test(path)) return { ok: false, error: "GitLab 路径不能包含空白、查询串或片段" };

  const segments = path.split("/");
  if (segments.length < 2 || segments.some((segment) => segment === "")) {
    return { ok: false, error: "GitLab 路径需为 group/repo" };
  }

  return {
    ok: true,
    value: { apiBase, project: path, name: segments[segments.length - 1] },
  };
}