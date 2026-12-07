/** The only I/O layer: GitLab, Context0, credentials, run logs. */

import { createHash } from "node:crypto";
import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

import { normalizeConfig, toDisk } from "./lib/config.js";
import { DEFAULT_API_BASE, parseGitLabProject } from "./lib/gitlab.js";
import { folderPathOf, inScope, scopeOfProject, titleOf } from "./lib/paths.js";
import { planSync } from "./lib/plan.js";
import { detailLine, detailRecord, formatSummary, redact, safeError } from "./lib/report.js";

const RETRYABLE = new Set([429, 500, 502, 503, 504]);

export class SyncError extends Error {
  constructor(message, { status = 0, code = "sync-error" } = {}) {
    super(redact(message));
    this.name = "SyncError";
    this.status = status;
    this.code = code;
  }
}

/** Data directory of the plugin; every user file lives here. */
export function dataDirOf(env = process.env) {
  const home = env.DSH_HOME ?? join(homedir(), ".dsh");
  return join(home, "dsh-spec-sync");
}

export function sha256Hex(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Run `worker` over `items` with at most `limit` in flight; results keep input order. */
export async function mapLimit(items, limit, worker) {
  const list = [...items];
  const results = new Array(list.length);
  let cursor = 0;
  const size = Math.max(1, Math.min(Number(limit) || 1, list.length || 1));
  const runners = Array.from({ length: size }, async () => {
    while (cursor < list.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await worker(list[index], index);
    }
  });
  await Promise.all(runners);
  return results;
}

/** Fetch with retry on rate limits and transient server errors. */
export async function requestWithRetry({
  fetchImpl = globalThis.fetch,
  url,
  init,
  attempts = 3,
  baseDelayMs = 200,
  sleep = defaultSleep,
} = {}) {
  let lastError;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      const response = await fetchImpl(url, init);
      if (response.ok) return response;
      if (!RETRYABLE.has(response.status) || attempt === attempts - 1) {
        throw new SyncError(`请求失败（HTTP ${response.status}）`, { status: response.status, code: "http" });
      }
      lastError = new SyncError(`请求失败（HTTP ${response.status}）`, { status: response.status, code: "http" });
    } catch (error) {
      if (error instanceof SyncError && !RETRYABLE.has(error.status)) throw error;
      lastError = error;
      if (attempt === attempts - 1) break;
    }
    await sleep(baseDelayMs * 2 ** attempt);
  }
  throw lastError instanceof SyncError ? lastError : new SyncError(safeError(lastError), { code: "network" });
}

export function createGitLab({ token, fetchImpl = globalThis.fetch, apiBase = DEFAULT_API_BASE, sleep } = {}) {
  const headers = { "PRIVATE-TOKEN": token };

  async function call(path) {
    const response = await requestWithRetry({ fetchImpl, url: `${apiBase}${path}`, init: { headers }, sleep });
    return response;
  }

  return {
    /** Every blob path under `ref`, following GitLab's x-next-page pagination. */
    async listTree({ project, ref }) {
      const encoded = encodeURIComponent(project);
      const paths = [];
      let page = 1;
      for (;;) {
        const response = await call(
          `/projects/${encoded}/repository/tree?ref=${encodeURIComponent(ref)}&recursive=true&per_page=100&page=${page}`,
        );
        const entries = await response.json();
        for (const entry of entries ?? []) {
          if (entry.type === "blob") paths.push(entry.path);
        }
        const next = response.headers?.get?.("x-next-page");
        if (!next) break;
        page = Number(next);
        if (!Number.isFinite(page) || page <= 0) break;
      }
      return paths;
    },

    /** Raw bytes of one file, exactly as stored in the repository. */
    async readRaw({ project, path, ref }) {
      const encoded = encodeURIComponent(project);
      const encodedPath = encodeURIComponent(path);
      const response = await call(
        `/projects/${encoded}/repository/files/${encodedPath}/raw?ref=${encodeURIComponent(ref)}`,
      );
      return new Uint8Array(await response.arrayBuffer());
    },
  };
}

export function createContext0({ endpoint, key, fetchImpl = globalThis.fetch, sleep } = {}) {
  const headers = { Authorization: `Bearer ${key}` };

  async function call(path, init = {}) {
    return requestWithRetry({
      fetchImpl,
      url: `${endpoint}${path}`,
      init: { ...init, headers: { ...headers, ...(init.headers ?? {}) } },
      sleep,
    });
  }

  return {
    /** Every accessible knowledge base, all pages merged. */
    async listBases() {
      const bases = [];
      let page = 0;
      for (;;) {
        const response = await call(`/v1/knowledge/bases?page=${page}&size=100`);
        const body = await response.json();
        if (body?.code !== 0) throw new SyncError(`获取知识库列表失败：${body?.msg ?? "未知错误"}`, { code: "context0" });
        const data = body.data ?? {};
        for (const item of data.content ?? []) {
          bases.push({ id: Number(item.id), name: String(item.name ?? "") });
        }
        const totalPages = Number(data.total_pages ?? 1);
        if (!Number.isFinite(totalPages) || page + 1 >= totalPages) break;
        page += 1;
      }
      return bases;
    },

    /** Create a new knowledge base (with wiki and graph enabled by default) and return its id and name. */
    async createBase({ name, description = "", wikiEnabled = true, graphEnabled = true }) {
      const response = await call("/v1/knowledge/bases", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name, description, wiki_enabled: wikiEnabled, graph_enabled: graphEnabled }),
      });
      const body = await response.json().catch(() => ({}));
      if (body?.code !== 0 || !body?.data?.id) {
        throw new SyncError(`新建知识库失败：${body?.msg ?? "未知错误"}`, { code: "context0-create" });
      }
      return { id: Number(body.data.id), name: String(body.data.name ?? name) };
    },

    /** Direct child folders under `parentId` (or root when null), all pages merged. */
    async listFolders({ kbId, parentId = null }) {
      const folders = [];
      let page = 0;
      const parentQuery = parentId === null ? "" : `&parent_id=${encodeURIComponent(parentId)}`;
      for (;;) {
        const response = await call(`/v1/knowledge/bases/${kbId}/folders?page=${page}&size=100${parentQuery}`);
        const body = await response.json();
        if (body?.code !== 0) throw new SyncError(`获取目录列表失败：${body?.msg ?? "未知错误"}`, { code: "context0" });
        const data = body.data ?? {};
        for (const item of data.content ?? []) {
          folders.push({
            id: Number(item.id),
            parentId: item.parent_id === null || item.parent_id === undefined ? null : Number(item.parent_id),
            name: String(item.name ?? ""),
          });
        }
        const totalPages = Number(data.total_pages ?? 1);
        if (!Number.isFinite(totalPages) || page + 1 >= totalPages) break;
        page += 1;
      }
      return folders;
    },

    /** Create one folder under `parentId` (or at root when null). */
    async createFolder({ kbId, name, parentId = null }) {
      const payload = parentId === null ? { name } : { name, parent_id: parentId };
      const response = await call(`/v1/knowledge/bases/${kbId}/folders`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = await response.json().catch(() => ({}));
      if (body?.code !== 0 || !body?.data?.id) {
        throw new SyncError(`新建目录失败：${body?.msg ?? "未知错误"}`, { code: "context0-folder" });
      }
      return {
        id: Number(body.data.id),
        parentId: body.data.parent_id === null || body.data.parent_id === undefined ? null : Number(body.data.parent_id),
        name: String(body.data.name ?? name),
      };
    },

    /** Place a document into a folder. */
    async placeDocument({ kbId, documentId, folderId, expectedFolderId = null }) {
      const response = await call(`/v1/knowledge/bases/${kbId}/folders/placement`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          document_id: documentId,
          folder_id: folderId,
          expected_folder_id: expectedFolderId,
        }),
      });
      const body = await response.json().catch(() => ({}));
      if (body?.code !== undefined && body.code !== 0) {
        throw new SyncError(`归档目录失败：${body.msg ?? "未知错误"}`, { code: "context0-placement" });
      }
      return body.data ?? body;
    },

    /** Every document of one knowledge base, all pages merged. */
    async listDocuments({ kbId }) {
      const documents = [];
      let page = 0;
      for (;;) {
        const response = await call(`/v1/knowledge/bases/${kbId}/documents?page=${page}&size=100`);
        const body = await response.json();
        if (body?.code !== 0) throw new SyncError(`知识库列表失败：${body?.msg ?? "未知错误"}`, { code: "context0" });
        const data = body.data ?? {};
        for (const item of data.content ?? []) {
          documents.push({ external_id: item.external_id, content_hash: item.content_hash, id: item.id });
        }
        const totalPages = Number(data.total_pages ?? 1);
        if (!Number.isFinite(totalPages) || page + 1 >= totalPages) break;
        page += 1;
      }
      return documents;
    },

    /** Multipart upload idempotent on external_id. */
    async upload({ kbId, externalId, folderPath, title, bytes }) {
      const form = new FormData();
      form.set("file", new Blob([bytes]), `${title || "spec"}.md`);
      form.set("title", title ?? "");
      form.set("external_id", externalId);
      form.set("folder_path", folderPath ?? "");
      const response = await call(`/v1/knowledge/bases/${kbId}/documents/upload`, { method: "POST", body: form });
      const body = await response.json().catch(() => ({}));
      if (body?.code !== undefined && body.code !== 0) {
        throw new SyncError(`上传失败：${body.msg ?? "未知错误"}`, { code: "context0-upload" });
      }
      return body.data ?? body;
    },
  };
}

/** Default Context0 endpoint from local ctxdb0 config, if present. */
export async function readCtxdb0Endpoint(configPath = join(homedir(), ".ctxdb0", "plugin", "config.json")) {
  try {
    const raw = await readFile(configPath, "utf8");
    const parsed = JSON.parse(raw);
    const active = parsed?.active_profile;
    const endpoint = parsed?.profiles?.[active]?.endpoint;
    if (typeof endpoint !== "string") return undefined;
    const trimmed = endpoint.trim().replace(/\/+$/, "");
    return trimmed === "" ? undefined : trimmed;
  } catch {
    return undefined;
  }
}

/** Read the operator-editable credential file, if present. */
export async function readCredentials(dataDir = dataDirOf()) {
  try {
    const raw = await readFile(join(dataDir, "credentials.json"), "utf8");
    const parsed = JSON.parse(raw);
    return {
      gitlabToken: parsed.gitlab_token ?? undefined,
      context0Key: parsed.context0_key ?? undefined,
      endpoint: parsed.endpoint ?? undefined,
    };
  } catch {
    return {};
  }
}

/** Write credentials with mode 0600; empty strings keep the previous value. */
export async function writeCredentials({ dataDir = dataDirOf(), gitlabToken, context0Key, endpoint } = {}) {
  const current = await readCredentials(dataDir);
  const next = {
    gitlab_token: gitlabToken === undefined || gitlabToken === "" ? current.gitlabToken : gitlabToken,
    context0_key: context0Key === undefined || context0Key === "" ? current.context0Key : context0Key,
    endpoint: endpoint === undefined || endpoint === "" ? current.endpoint : endpoint,
  };
  await mkdir(dataDir, { recursive: true });
  const file = join(dataDir, "credentials.json");
  await writeFile(file, `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 });
  await chmod(file, 0o600);
  return {
    gitlabToken: next.gitlab_token,
    context0Key: next.context0_key,
    endpoint: next.endpoint,
  };
}

/** Clear one stored credential. */
export async function clearCredential(which, { dataDir = dataDirOf() } = {}) {
  const current = await readCredentials(dataDir);
  const next = { ...current };
  if (which === "gitlab") delete next.gitlabToken;
  if (which === "context0") delete next.context0Key;
  const file = join(dataDir, "credentials.json");
  await writeFile(
    file,
    `${JSON.stringify(
      { gitlab_token: next.gitlabToken, context0_key: next.context0Key, endpoint: next.endpoint },
      null,
      2,
    )}\n`,
    { mode: 0o600 },
  );
  await chmod(file, 0o600);
  return next;
}

/** Resolution order: credential file, environment, host credential service, then local ctxdb0 endpoint. */
export async function resolveCredentials({
  dataDir = dataDirOf(),
  env = process.env,
  hostLookup,
  fallbackEndpoint = () => readCtxdb0Endpoint(),
} = {}) {
  const stored = await readCredentials(dataDir);
  let gitlabToken = stored.gitlabToken;
  let context0Key = stored.context0Key;
  let endpoint = stored.endpoint;
  const used = new Set();
  if (gitlabToken || context0Key) used.add("file");

  if (!gitlabToken && env.SPEC_SYNC_GITLAB_TOKEN) {
    gitlabToken = env.SPEC_SYNC_GITLAB_TOKEN;
    used.add("env");
  }
  if (!context0Key && env.SPEC_SYNC_CONTEXT0_KEY) {
    context0Key = env.SPEC_SYNC_CONTEXT0_KEY;
    used.add("env");
  }
  if (!endpoint && env.SPEC_SYNC_CONTEXT0_ENDPOINT) endpoint = env.SPEC_SYNC_CONTEXT0_ENDPOINT;

  if ((!gitlabToken || !context0Key) && typeof hostLookup === "function") {
    const fromHost = await hostLookup();
    if (!gitlabToken && fromHost?.gitlabToken) {
      gitlabToken = fromHost.gitlabToken;
      used.add("host");
    }
    if (!context0Key && fromHost?.context0Key) {
      context0Key = fromHost.context0Key;
      used.add("host");
    }
    if (!endpoint && fromHost?.endpoint) endpoint = fromHost.endpoint;
  }

  if (!endpoint && fallbackEndpoint !== undefined) {
    endpoint = typeof fallbackEndpoint === "function" ? await fallbackEndpoint() : fallbackEndpoint;
  }

  if (!gitlabToken || !context0Key || !endpoint) {
    throw new SyncError("未配置凭据（GitLab Token / Context0 Key / Endpoint）", { code: "no-credentials" });
  }
  const source = used.size === 0 ? "none" : used.size === 1 ? [...used][0] : "mixed";
  return { gitlabToken, context0Key, endpoint, source };
}

export async function readConfig(dataDir = dataDirOf()) {
  try {
    const raw = await readFile(join(dataDir, "projects.json"), "utf8");
    return normalizeConfig(JSON.parse(raw));
  } catch {
    return { ok: false, errors: ["配置不存在或无法解析"] };
  }
}

export async function writeConfig(config, dataDir = dataDirOf()) {
  const normalized = normalizeConfig(toDisk(config));
  if (!normalized.ok) throw new SyncError(`配置校验失败：${normalized.errors.join("；")}`, { code: "invalid-config" });
  await mkdir(dataDir, { recursive: true });
  await writeFile(join(dataDir, "projects.json"), `${JSON.stringify(toDisk(normalized.value), null, 2)}\n`);
  return normalized.value;
}

/** Append one redacted JSON Lines record to the run log. */
export async function appendRunLog(line, { dataDir = dataDirOf(), at = new Date().toISOString() } = {}) {
  const dir = join(dataDir, "logs");
  await mkdir(dir, { recursive: true });
  const file = join(dir, `${at.replace(/[:.]/g, "-")}.jsonl`);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, redact(line), { flag: "a" });
  return file;
}

/**
 * Full run for one project: tree, raw contents, plan, optional upload, read-back, report.
 * Nothing is written when `apply` is false.
 */
export async function syncProject({
  project,
  apply = false,
  credentials,
  fetchImpl = globalThis.fetch,
  dataDir = dataDirOf(),
  concurrency = 4,
  log = true,
  now = new Date().toISOString(),
  onProgress,
} = {}) {
  const creds = credentials ?? (await resolveCredentials({ dataDir }));
  const target = parseGitLabProject(project.gitlab);
  if (!target.ok) throw new SyncError(target.error, { code: "gitlab-address" });
  const gitlab = createGitLab({ token: creds.gitlabToken, fetchImpl, apiBase: target.value.apiBase });
  const context0 = createContext0({ endpoint: creds.endpoint, key: creds.context0Key, fetchImpl });

  const scope = scopeOfProject(project);
  const tree = await gitlab.listTree({ project: target.value.project, ref: project.ref });
  const wanted = tree.filter((path) => inScope(path, scope));

  const report = (phase, processed, total) => {
    try {
      onProgress?.({ phase, processed, total });
    } catch {
      // A broken progress consumer must never fail the run.
    }
  };

  const failed = [];
  const remote = [];
  let scanned = 0;
  report("scan", 0, wanted.length);
  await mapLimit(wanted, concurrency, async (path) => {
    try {
      const bytes = await gitlab.readRaw({ project: target.value.project, path, ref: project.ref });
      remote.push({ path, hash: sha256Hex(bytes), bytes });
    } catch (error) {
      failed.push({ path, reason: error });
    } finally {
      scanned += 1;
      report("scan", scanned, wanted.length);
    }
  });
  remote.sort((left, right) => left.path.localeCompare(right.path));
  // Bytes already fetched for hashing are reused for upload: upload what was verified.
  const bytesByPath = new Map(remote.map((entry) => [entry.path, entry.bytes]));

  const documents = await context0.listDocuments({ kbId: project.kbId });
  const scopedDocs = documents.filter((doc) => doc.external_id && inScope(doc.external_id, scope));
  const plan = planSync({ remote, server: scopedDocs });

  if (apply && (plan.add.length > 0 || plan.update.length > 0)) {
    const uploads = [...plan.add, ...plan.update];

    // Pre-create nested folders once per unique directory path, loading each parent
    // level lazily because Context0's folder list only returns direct children.
    const folderIds = new Map();
    const dirPaths = [...new Set(uploads.map((item) => folderPathOf(item.path)).filter(Boolean))].sort();
    if (dirPaths.length > 0) {
      try {
        const byParentAndName = new Map();
        const loadedParents = new Set();
        const ensureLoaded = async (parentId) => {
          const key = parentId ?? "root";
          if (loadedParents.has(key)) return;
          loadedParents.add(key);
          const children = await context0.listFolders({ kbId: project.kbId, parentId });
          for (const folder of children) {
            byParentAndName.set(`${folder.parentId ?? "root"}\0${folder.name}`, folder.id);
          }
        };
        for (const dirPath of dirPaths) {
          let parentId = null;
          for (const segment of dirPath.split("/").filter(Boolean)) {
            await ensureLoaded(parentId);
            const key = `${parentId ?? "root"}\0${segment}`;
            let id = byParentAndName.get(key);
            if (id === undefined) {
              const created = await context0.createFolder({ kbId: project.kbId, name: segment, parentId });
              id = created.id;
              byParentAndName.set(key, id);
            }
            parentId = id;
          }
          if (parentId !== null) folderIds.set(dirPath, parentId);
        }
      } catch {
        // Hosts or mocks without the folder API still succeed with flat uploads.
      }
    }

    let uploaded = 0;
    const placements = [];
    report("upload", 0, uploads.length);
    await mapLimit(uploads, concurrency, async (item) => {
      try {
        const bytes = bytesByPath.get(item.path) ?? (await gitlab.readRaw({ project: target.value.project, path: item.path, ref: project.ref }));
        const folderPath = folderPathOf(item.path);
        const uploadedDoc = await context0.upload({
          kbId: project.kbId,
          externalId: item.path,
          folderPath,
          title: titleOf(item.path),
          bytes,
        });
        const folderId = folderIds.get(folderPath);
        const docId = Number(uploadedDoc?.id);
        if (folderId !== undefined && Number.isInteger(docId) && docId > 0) {
          placements.push({ docId, folderId });
        }
      } catch (error) {
        failed.push({ path: item.path, reason: error });
      } finally {
        uploaded += 1;
        report("upload", uploaded, uploads.length);
      }
    });

    // Place documents sequentially to avoid concurrent tree_revision conflicts.
    for (const { docId, folderId } of placements) {
      try {
        await context0.placeDocument({ kbId: project.kbId, documentId: docId, folderId, expectedFolderId: null });
      } catch {
        // Already placed or host without placement endpoint.
      }
    }

    // Read back: the uploaded hash must now equal the local hash, once.
    const after = await context0.listDocuments({ kbId: project.kbId });
    const byId = new Map(after.map((doc) => [doc.external_id, doc.content_hash]));
    for (const item of uploads) {
      if (failed.some((entry) => entry.path === item.path)) continue;
      if (byId.get(item.path) !== item.hash) {
        try {
          await context0.upload({
            kbId: project.kbId,
            externalId: item.path,
            folderPath: folderPathOf(item.path),
            title: titleOf(item.path),
            bytes: bytesByPath.get(item.path) ?? (await gitlab.readRaw({ project: target.value.project, path: item.path, ref: project.ref })),
          });
        } catch (error) {
          failed.push({ path: item.path, reason: error });
        }
        const confirmed = new Map((await context0.listDocuments({ kbId: project.kbId })).map((doc) => [doc.external_id, doc.content_hash]));
        if (confirmed.get(item.path) !== item.hash) {
          throw new SyncError("哈希口径不匹配：上传后回读内容仍不一致，已停止本轮写库", { code: "hash-mismatch" });
        }
      }
    }
  }

  const summary = formatSummary(plan, { project: project.name, mode: apply ? "apply" : "dry-run", failed });
  if (log) {
    await appendRunLog(
      detailLine(detailRecord(plan, { project: project.name, mode: apply ? "apply" : "dry-run", at: now, failed })),
      { dataDir, at: now },
    );
  }

  return {
    project: project.name,
    mode: apply ? "apply" : "dry-run",
    plan: { add: plan.add, update: plan.update, unchanged: plan.unchanged, remoteOnly: plan.remoteOnly },
    failed,
    summary,
    at: now,
  };
}


/** Read `schedule.json` as stored; callers normalise the shape. */
export async function readScheduleFile(dataDir = dataDirOf()) {
  try {
    return JSON.parse(await readFile(join(dataDir, "schedule.json"), "utf8"));
  } catch {
    return {};
  }
}

export async function writeScheduleFile(schedule, dataDir = dataDirOf()) {
  await mkdir(dataDir, { recursive: true });
  await writeFile(join(dataDir, "schedule.json"), `${JSON.stringify(schedule, null, 2)}\n`);
  return schedule;
}

/** Read `state.json` (per-project last success and last counts). */
export async function readStateFile(dataDir = dataDirOf()) {
  try {
    return JSON.parse(await readFile(join(dataDir, "state.json"), "utf8"));
  } catch {
    return { projects: {} };
  }
}

export async function writeStateFile(state, dataDir = dataDirOf()) {
  await mkdir(dataDir, { recursive: true });
  await writeFile(join(dataDir, "state.json"), `${JSON.stringify(state, null, 2)}\n`);
  return state;
}

/** Redaction helpers re-exported so the host layer never imports report internals. */
export const redactText = (value) => redact(value);
export const safeErrorOf = (error) => safeError(error);
