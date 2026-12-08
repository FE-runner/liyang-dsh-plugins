/** The only I/O layer: GitLab, Context0, credentials, run logs. */

import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

import { normalizeConfig, projectTargets, toDisk } from "./lib/config.js";
import { DEFAULT_API_BASE, parseGitLabProject } from "./lib/gitlab.js";
import { folderPathOf, inScope, scopeOfProject, titleOf } from "./lib/paths.js";
import { splitMarkdownTables } from "./lib/markdown-tables.js";
import { planSync } from "./lib/plan.js";
import { detailLine, detailRecord, formatSummary, redact, safeError } from "./lib/report.js";

const RETRYABLE = new Set([429, 500, 502, 503, 504]);

/** Business error codes that mean "slow down", even though they arrive as HTTP 400. */
const RETRYABLE_CODES = new Set([99991400, 99991401]);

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

/** Best-effort server message from a non-OK response body, for actionable errors. */
async function errorDetailOf(response) {
  try {
    if (typeof response?.text !== "function") return "";
    const text = await response.text();
    if (!text) return "";
    try {
      const body = JSON.parse(text);
      const message = body?.msg ?? body?.message ?? body?.error?.message ?? body?.error_msg ?? "";
      const code = body?.code ?? body?.error?.code ?? "";
      if (message) return code !== "" ? `${message}（code ${code}）` : String(message);
    } catch {
      return text.slice(0, 200).trim();
    }
  } catch {
    return "";
  }
  return "";
}

/** Fetch with retry on rate limits and transient server errors. */
export async function requestWithRetry({
  fetchImpl = globalThis.fetch,
  url,
  init,
  attempts = 3,
  baseDelayMs = 200,
  maxDelayMs = 8000,
  sleep = defaultSleep,
} = {}) {
  let lastError;
  let retryAfterMs = 0;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      const response = await fetchImpl(url, init);
      if (response.ok) return response;
      const detail = await errorDetailOf(response);
      const message = `请求失败（HTTP ${response.status}）${detail ? `：${detail}` : ""}`;
      // Feishu and other gateways may state their own backoff window.
      const retryAfter = Number(response.headers?.get?.("retry-after"));
      if (Number.isFinite(retryAfter) && retryAfter > 0) retryAfterMs = retryAfter * 1000;
      // Some gateways signal throttling with HTTP 400 plus a business code,
      // so the status alone is not enough to decide whether to retry.
      const throttled = !RETRYABLE.has(response.status) && /code (9999140[01])/.test(detail);
      if ((!RETRYABLE.has(response.status) && !throttled) || attempt === attempts - 1) {
        throw new SyncError(message, { status: response.status, code: throttled ? "throttled" : "http" });
      }
      lastError = new SyncError(message, { status: response.status, code: "http" });
    } catch (error) {
      if (error instanceof SyncError && error.code !== "throttled" && !RETRYABLE.has(error.status)) throw error;
      // A reset caused by the request body itself is deterministic: retrying
      // sends the same bytes and gets the same reset.
      if (error?.cause?.code === "ECONNRESET") {
        const detail = safeError(error);
        throw new SyncError(`${detail}（ECONNRESET）`, { code: "payload-rejected" });
      }
      lastError = error;
      if (attempt === attempts - 1) break;
    }
    await sleep(Math.min(retryAfterMs || baseDelayMs * 2 ** attempt, maxDelayMs));
    retryAfterMs = 0;
  }
  if (lastError instanceof SyncError) throw lastError;
  const causeCode = lastError?.cause?.code ?? lastError?.code ?? "";
  const detail = safeError(lastError);
  throw new SyncError(causeCode ? `${detail}（${causeCode}）` : detail, { code: "network" });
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

export const DEFAULT_FEISHU_API_BASE = "https://open.feishu.cn/open-apis";

/** Feishu Open API client for Wiki space + Docx synchronization (app_id/app_secret). */
export function createFeishu({
  appId,
  appSecret,
  apiBase = DEFAULT_FEISHU_API_BASE,
  fetchImpl = globalThis.fetch,
  sleep = defaultSleep,
  /** Minimum gap between write calls; keeps us under Feishu's write quota. */
  minWriteIntervalMs = 0,
} = {}) {
  let cachedToken = null;
  let expiresAt = 0;
  let lastWriteAt = 0;
  let writeChain = Promise.resolve();

  /** Serialise write calls with a minimum spacing so throttling never triggers. */
  const throttleWrite = async () => {
    if (minWriteIntervalMs <= 0) return;
    const wait = Math.max(0, lastWriteAt + minWriteIntervalMs - Date.now());
    if (wait > 0) await sleep(wait);
    lastWriteAt = Date.now();
  };
  const isWrite = (init) => {
    const method = String(init?.method ?? "GET").toUpperCase();
    return method !== "GET" && method !== "HEAD";
  };

  async function getToken() {
    if (cachedToken && Date.now() < expiresAt) return cachedToken;
    const response = await requestWithRetry({
      fetchImpl,
      url: `${apiBase}/auth/v3/tenant_access_token/internal`,
      init: {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ app_id: appId, app_secret: appSecret }),
      },
      sleep,
    });
    const body = await response.json().catch(() => ({}));
    if (body?.code !== 0 || !body?.tenant_access_token) {
      throw new SyncError(`飞书鉴权失败：${body?.msg ?? "未知错误"}`, { code: "feishu-auth" });
    }
    cachedToken = body.tenant_access_token;
    const expireSeconds = Number(body.expire ?? 7200);
    expiresAt = Date.now() + Math.max(60, expireSeconds - 300) * 1000;
    return cachedToken;
  }

  async function call(path, init = {}) {
    const token = await getToken();
    if (isWrite(init) && minWriteIntervalMs > 0) {
      // Queue writers so concurrent documents do not race past the quota.
      const queued = writeChain.then(throttleWrite);
      writeChain = queued.catch(() => {});
      await queued;
    }
    const response = await requestWithRetry({
      fetchImpl,
      url: `${apiBase}${path}`,
      init: {
        ...init,
        headers: {
          Authorization: `Bearer ${token}`,
          ...(init.headers ?? {}),
        },
      },
      // Feishu throttles writes aggressively; retry more and back off further.
      attempts: 6,
      baseDelayMs: 500,
      maxDelayMs: 8000,
      sleep,
    });
    const body = await response.json().catch(() => ({}));
    if (body?.code !== undefined && body.code !== 0) {
      throw new SyncError(`飞书接口失败（${body.code}）：${body.msg ?? "未知错误"}`, { code: "feishu-api" });
    }
    return body.data ?? {};
  }

  return {
    /** List direct child wiki nodes under parentNodeToken, all pages merged. */
    async listWikiNodes({ spaceId, parentNodeToken }) {
      const items = [];
      let pageToken = "";
      for (;;) {
        const query = new URLSearchParams({ page_size: "50" });
        if (parentNodeToken) query.set("parent_node_token", parentNodeToken);
        if (pageToken) query.set("page_token", pageToken);
        const data = await call(`/wiki/v2/spaces/${encodeURIComponent(spaceId)}/nodes?${query.toString()}`);
        for (const item of data.items ?? []) {
          items.push({
            nodeToken: item.node_token,
            objToken: item.obj_token,
            objType: item.obj_type,
            title: String(item.title ?? ""),
            hasChild: Boolean(item.has_child),
          });
        }
        if (!data.has_more || !data.page_token) break;
        pageToken = data.page_token;
      }
      return items;
    },

    /**
     * Create a docx node in the given wiki space.
     * An empty `parentNodeToken` creates a top-level node (sibling of the space home page).
     */
    async createWikiNode({ spaceId, parentNodeToken, title }) {
      const payload = { obj_type: "docx", node_type: "origin", title };
      if (parentNodeToken) payload.parent_node_token = parentNodeToken;
      const data = await call(`/wiki/v2/spaces/${encodeURIComponent(spaceId)}/nodes`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const node = data.node ?? {};
      if (!node.node_token || !node.obj_token) {
        throw new SyncError("创建飞书知识库节点失败：缺少 node_token 或 obj_token", { code: "feishu-node" });
      }
      return {
        nodeToken: node.node_token,
        objToken: node.obj_token,
        objType: node.obj_type ?? "docx",
        title: String(node.title ?? title),
      };
    },

    /** Fetch metadata of one wiki node; returns null when not found / deleted. */
    async getWikiNode({ token }) {
      try {
        const data = await call(`/wiki/v2/spaces/get_node?token=${encodeURIComponent(token)}`);
        const node = data.node;
        if (!node?.node_token) return null;
        return {
          spaceId: node.space_id ? String(node.space_id) : "",
          nodeToken: node.node_token,
          objToken: node.obj_token,
          objType: node.obj_type,
          title: String(node.title ?? ""),
        };
      } catch {
        return null;
      }
    },

    /** Convert markdown text to Feishu docx blocks via official convert API. */
    async convertMarkdown(markdown) {
      const data = await call("/docx/v1/documents/blocks/convert", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ content_type: "markdown", content: markdown }),
      });
      return {
        firstLevelBlockIds: data.first_level_block_ids ?? [],
        blocks: data.blocks ?? [],
      };
    },

    /**
     * Replace the body of an existing docx document with converted markdown blocks.
     *
     * Feishu's descendant API cannot create table blocks (31) or table cells (32),
     * so tables are created through the children API first and their cell contents
     * are then inserted into the created cells. Large bodies are inserted in batches
     * to stay under the per-call limits.
     */
    async replaceDocumentMarkdown({ documentId, markdown }) {
      const docPath = `/docx/v1/documents/${encodeURIComponent(documentId)}`;
      const blockPath = `${docPath}/blocks`;

      const listChildren = async (blockId) => {
        const data = await call(`${blockPath}/${encodeURIComponent(blockId)}/children?page_size=500`);
        return data.items ?? [];
      };
      const insertDescendant = async ({ parentBlockId, childrenIds, descendants, index }) => {
        if (childrenIds.length === 0) return;
        await call(`${blockPath}/${encodeURIComponent(parentBlockId)}/descendant`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ children_id: childrenIds, descendants, index }),
        });
      };
      const deleteChildren = async (blockId, count) => {
        if (count <= 0) return;
        await call(`${blockPath}/${encodeURIComponent(blockId)}/children/batch_delete`, {
          method: "DELETE",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ start_index: 0, end_index: count }),
        });
      };

      // Clear the existing body; batch_delete is bounded per call, so loop until empty.
      for (let round = 0; round < 20; round += 1) {
        const children = await listChildren(documentId);
        if (children.length === 0) break;
        await deleteChildren(documentId, Math.min(children.length, 200));
      }

      const trimmed = String(markdown ?? "");
      if (trimmed.trim() === "") return { blockCount: 0 };

      // Feishu refuses tables over 9x9, so wide/long tables are split first.
      const converted = await this.convertMarkdown(splitMarkdownTables(trimmed));
      if (converted.firstLevelBlockIds.length === 0 || converted.blocks.length === 0) {
        return { blockCount: 0 };
      }

      const byId = new Map(converted.blocks.map((block) => [block.block_id, block]));
      const subtree = (id) => {
        const out = [];
        const stack = [id];
        while (stack.length > 0) {
          const current = stack.pop();
          const block = byId.get(current);
          if (!block) continue;
          out.push(block);
          for (const child of block.children ?? []) stack.push(child);
        }
        return out;
      };

      // Top-level blocks in order, bounded so each descendant call stays small.
      // Split a list of top-level ids into insertable batches. Everything is
      // consumed: a single oversized block keeps its own batch instead of being dropped.
      const groupsOf = (ids, limit = 500) => {
        const groups = [];
        let current = { childrenIds: [], descendants: [] };
        for (const id of ids) {
          const blocks = subtree(id);
          if (current.descendants.length > 0 && current.descendants.length + blocks.length > limit) {
            groups.push(current);
            current = { childrenIds: [], descendants: [] };
          }
          current.childrenIds.push(id);
          current.descendants.push(...blocks);
        }
        if (current.childrenIds.length > 0) groups.push(current);
        return groups;
      };

      let index = 0;
      let pending = [];
      let pendingSize = 0;      const flush = async () => {
        if (pending.length === 0) return;
        for (const group of groupsOf(pending)) {
          await insertDescendant({
            parentBlockId: documentId,
            childrenIds: group.childrenIds,
            descendants: group.descendants,
            index,
          });
          index += group.childrenIds.length;
        }
        pending = [];
        pendingSize = 0;
      };

      for (const topId of converted.firstLevelBlockIds) {
        const block = byId.get(topId);
        if (!block) continue;
        if (block.block_type === 31) {
          await flush();
          const cells = block.children ?? [];
          const created = await call(`${blockPath}/${encodeURIComponent(documentId)}/children`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              index,
              children: [
                {
                  block_type: 31,
                  table: {
                    // Only sizes are accepted on creation; column_width/merge_info
                    // from the convert response are rejected as invalid params.
                    property: {
                      row_size: Number(block.table?.property?.row_size ?? 1),
                      column_size: Number(block.table?.property?.column_size ?? 1),
                    },
                  },
                },
              ],
            }),
          });
          const tableBlock = (created.children ?? [])[0];
          if (!tableBlock?.block_id) {
            throw new SyncError("创建飞书表格块失败：响应缺少 block_id", { code: "feishu-table" });
          }
          const createdCells = tableBlock.table?.cells ?? tableBlock.children ?? [];
          // Cells are independent targets, so fill them concurrently; each cell is
          // still one call because nested cell content cannot be created inline.
          const cellTasks = [];
          for (let cellIndex = 0; cellIndex < cells.length; cellIndex += 1) {
            const cellBlock = byId.get(cells[cellIndex]);
            const targetCell = createdCells[cellIndex];
            if (!cellBlock || !targetCell) continue;
            const cellChildren = cellBlock.children ?? [];
            if (cellChildren.length === 0) continue;
            cellTasks.push({ targetCell, groups: groupsOf(cellChildren) });
          }
          await mapLimit(cellTasks, 2, async ({ targetCell, groups }) => {
            let cellIndex = 0;
            for (const group of groups) {
              await insertDescendant({
                parentBlockId: targetCell,
                childrenIds: group.childrenIds,
                descendants: group.descendants,
                index: cellIndex,
              });
              cellIndex += group.childrenIds.length;
            }
          });
          index += 1;
          continue;
        }

        const size = subtree(topId).length;
        if (pendingSize > 0 && pendingSize + size > 500) await flush();
        pending.push(topId);
        pendingSize += size;
      }
      await flush();

      return { blockCount: converted.blocks.length };
    },

    /** Get bot info (including open_id) for this self-built app. */
    async getBotInfo() {
      const token = await getToken();
      const response = await requestWithRetry({
        fetchImpl,
        url: `${apiBase}/bot/v3/info`,
        init: { headers: { Authorization: `Bearer ${token}` } },
        sleep,
      });
      const body = await response.json().catch(() => ({}));
      if (body?.code !== 0 || !body?.bot?.open_id) {
        throw new SyncError(`获取机器人信息失败：${body?.msg ?? "未知错误"}`, { code: "feishu-bot" });
      }
      return { openId: body.bot.open_id, appName: body.bot.app_name ?? "" };
    },
  };
}

/**
 * One-click Feishu setup:
 * 1) Verify app auth & get bot open_id
 * 2) If app cannot read the root wiki node, try using local `lark-cli --as user`
 *    to resolve space_id and add the bot as a wiki space member (admin/member)
 * 3) Re-verify getWikiNode and return authUrl for missing scopes if needed.
 */
export async function setupFeishuAccess({
  appId,
  appSecret,
  rootToken,
  fetchImpl = globalThis.fetch,
  execImpl = execFileAsync,
} = {}) {
  const authUrl = `https://open.feishu.cn/app/${encodeURIComponent(appId)}/auth`;
  const requiredScopes = ["wiki:wiki", "docx:document", "docx:document.block:convert"];
  const feishu = createFeishu({ appId, appSecret, fetchImpl });

  // Step 1: check if app already has access to the root wiki node.
  const existingNode = await feishu.getWikiNode({ token: rootToken });
  if (existingNode?.spaceId) {
    return {
      ok: true,
      memberAdded: false,
      spaceId: existingNode.spaceId,
      nodeToken: existingNode.nodeToken,
      authUrl,
      requiredScopes,
      message: "应用已拥有目标知识空间权限，可直接保存并同步。",
    };
  }

  // Step 2: get bot open_id so we can add it as a wiki space member.
  let bot;
  try {
    bot = await feishu.getBotInfo();
  } catch (error) {
    return {
      ok: false,
      memberAdded: false,
      authUrl,
      requiredScopes,
      message: `无法获取应用机器人信息（${safeError(error)}），请先在飞书开放平台开启机器人能力并开通权限。`,
    };
  }

  // Step 3: use local lark-cli (--as user) to resolve space_id and add bot member.
  let spaceId = "";
  let memberAdded = false;
  try {
    const { stdout: nodeOut } = await execImpl("lark-cli", [
      "api",
      "GET",
      "/open-apis/wiki/v2/spaces/get_node",
      "--params",
      JSON.stringify({ token: rootToken }),
      "--as",
      "user",
    ]);
    const nodeJson = JSON.parse(nodeOut);
    spaceId = String(nodeJson?.data?.node?.space_id ?? nodeJson?.node?.space_id ?? "");
    if (!spaceId) {
      throw new Error(nodeJson?.error?.message ?? "无法通过 lark-cli 解析知识空间 ID");
    }

    const { stdout: addOut } = await execImpl("lark-cli", [
      "api",
      "POST",
      `/open-apis/wiki/v2/spaces/${encodeURIComponent(spaceId)}/members`,
      "--params",
      JSON.stringify({ need_notification: false }),
      "--as",
      "user",
      "--data",
      JSON.stringify({ member_type: "openid", member_id: bot.openId, member_role: "admin" }),
    ]);
    const addJson = JSON.parse(addOut);
    if (addJson?.ok === false && addJson?.error) {
      throw new Error(addJson.error.message ?? "添加知识空间成员失败");
    }
    memberAdded = true;
  } catch (error) {
    return {
      ok: false,
      memberAdded: false,
      spaceId,
      authUrl,
      requiredScopes,
      message: `自动添加知识空间成员失败（${safeError(error)}）。请在飞书知识库设置中手动添加应用「${bot.appName || appId}」为成员，并确认已开通应用权限。`,
    };
  }

  // Step 4: re-verify app access after adding member.
  const verified = await feishu.getWikiNode({ token: rootToken });
  if (verified?.spaceId) {
    return {
      ok: true,
      memberAdded,
      spaceId: verified.spaceId,
      nodeToken: verified.nodeToken,
      authUrl,
      requiredScopes,
      message: `已自动将应用「${bot.appName || appId}」加入知识空间并验证通过，现在可以保存并同步了。`,
    };
  }

  return {
    ok: false,
    memberAdded,
    spaceId,
    authUrl,
    requiredScopes,
    message: `已将应用「${bot.appName || appId}」加入知识空间，但应用仍无法读取节点，请点击打开飞书开放平台确认已开通并发布权限：${requiredScopes.join("、")}。`,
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
      feishuAppId: parsed.feishu_app_id ?? undefined,
      feishuAppSecret: parsed.feishu_app_secret ?? undefined,
      feishuRootUrl: parsed.feishu_root_url ?? undefined,
    };
  } catch {
    return {};
  }
}

/** Write credentials with mode 0600; empty strings keep the previous value. */
export async function writeCredentials({
  dataDir = dataDirOf(),
  gitlabToken,
  context0Key,
  endpoint,
  feishuAppId,
  feishuAppSecret,
  feishuRootUrl,
} = {}) {
  const current = await readCredentials(dataDir);
  const next = {
    gitlab_token: gitlabToken === undefined || gitlabToken === "" ? current.gitlabToken : gitlabToken,
    context0_key: context0Key === undefined || context0Key === "" ? current.context0Key : context0Key,
    endpoint: endpoint === undefined || endpoint === "" ? current.endpoint : endpoint,
    feishu_app_id: feishuAppId === undefined || feishuAppId === "" ? current.feishuAppId : feishuAppId,
    feishu_app_secret: feishuAppSecret === undefined || feishuAppSecret === "" ? current.feishuAppSecret : feishuAppSecret,
    feishu_root_url: feishuRootUrl === undefined ? current.feishuRootUrl : feishuRootUrl === "" ? undefined : feishuRootUrl,
  };
  await mkdir(dataDir, { recursive: true });
  const file = join(dataDir, "credentials.json");
  await writeFile(file, `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 });
  await chmod(file, 0o600);
  return {
    gitlabToken: next.gitlab_token,
    context0Key: next.context0_key,
    endpoint: next.endpoint,
    feishuAppId: next.feishu_app_id,
    feishuAppSecret: next.feishu_app_secret,
    feishuRootUrl: next.feishu_root_url,
  };
}

/** Clear one stored credential. */
export async function clearCredential(which, { dataDir = dataDirOf() } = {}) {
  const current = await readCredentials(dataDir);
  const next = { ...current };
  if (which === "gitlab") delete next.gitlabToken;
  if (which === "context0") delete next.context0Key;
  if (which === "feishu") {
    delete next.feishuAppId;
    delete next.feishuAppSecret;
  }
  const file = join(dataDir, "credentials.json");
  await writeFile(
    file,
    `${JSON.stringify(
      {
        gitlab_token: next.gitlabToken,
        context0_key: next.context0Key,
        endpoint: next.endpoint,
        feishu_app_id: next.feishuAppId,
        feishu_app_secret: next.feishuAppSecret,
        feishu_root_url: next.feishuRootUrl,
      },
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
  requireContext0 = true,
  requireFeishu = false,
} = {}) {
  const stored = await readCredentials(dataDir);
  let gitlabToken = stored.gitlabToken;
  let context0Key = stored.context0Key;
  let endpoint = stored.endpoint;
  let feishuAppId = stored.feishuAppId;
  let feishuAppSecret = stored.feishuAppSecret;
  const used = new Set();
  if (gitlabToken || context0Key || feishuAppId || feishuAppSecret) used.add("file");

  if (!gitlabToken && env.SPEC_SYNC_GITLAB_TOKEN) {
    gitlabToken = env.SPEC_SYNC_GITLAB_TOKEN;
    used.add("env");
  }
  if (!context0Key && env.SPEC_SYNC_CONTEXT0_KEY) {
    context0Key = env.SPEC_SYNC_CONTEXT0_KEY;
    used.add("env");
  }
  if (!endpoint && env.SPEC_SYNC_CONTEXT0_ENDPOINT) endpoint = env.SPEC_SYNC_CONTEXT0_ENDPOINT;
  if (!feishuAppId && env.SPEC_SYNC_FEISHU_APP_ID) {
    feishuAppId = env.SPEC_SYNC_FEISHU_APP_ID;
    used.add("env");
  }
  if (!feishuAppSecret && env.SPEC_SYNC_FEISHU_APP_SECRET) {
    feishuAppSecret = env.SPEC_SYNC_FEISHU_APP_SECRET;
    used.add("env");
  }

  if ((!gitlabToken || !context0Key || !feishuAppId || !feishuAppSecret) && typeof hostLookup === "function") {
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
    if (!feishuAppId && fromHost?.feishuAppId) {
      feishuAppId = fromHost.feishuAppId;
      used.add("host");
    }
    if (!feishuAppSecret && fromHost?.feishuAppSecret) {
      feishuAppSecret = fromHost.feishuAppSecret;
      used.add("host");
    }
  }

  if (!endpoint && fallbackEndpoint !== undefined) {
    endpoint = typeof fallbackEndpoint === "function" ? await fallbackEndpoint() : fallbackEndpoint;
  }

  const missing = [];
  if (!gitlabToken) missing.push("GitLab Token");
  if (requireContext0 && (!context0Key || !endpoint)) missing.push("Context0 Key / Endpoint");
  if (requireFeishu && (!feishuAppId || !feishuAppSecret)) missing.push("飞书 App ID / App Secret");

  if (missing.length > 0) {
    throw new SyncError(`未配置凭据（${missing.join(" / ")}）`, { code: "no-credentials" });
  }
  const source = used.size === 0 ? "none" : used.size === 1 ? [...used][0] : "mixed";
  return { gitlabToken, context0Key, endpoint, feishuAppId, feishuAppSecret, source };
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

/** Read `feishu-state.json` mapping (project/space/parent -> path -> { nodeToken, objToken, contentHash }). */
export async function readFeishuState(dataDir = dataDirOf()) {
  try {
    const parsed = JSON.parse(await readFile(join(dataDir, "feishu-state.json"), "utf8"));
    return parsed && typeof parsed === "object" ? parsed : { scopes: {} };
  } catch {
    return { scopes: {} };
  }
}

export async function writeFeishuState(state, dataDir = dataDirOf()) {
  await mkdir(dataDir, { recursive: true });
  await writeFile(join(dataDir, "feishu-state.json"), `${JSON.stringify(state, null, 2)}\n`);
  return state;
}

function feishuScopeKey(project) {
  return `${project.name}::${project.feishu.spaceId}::${project.feishu.parentNodeToken}`;
}

function resolveRunTargets(project, requestedTarget = "all") {
  const configured = projectTargets(project);
  if (configured.length === 0) {
    throw new SyncError(`项目 ${project.name} 未配置任何同步目标`, { code: "no-target" });
  }
  if (!requestedTarget || requestedTarget === "all") return configured;
  if (!configured.includes(requestedTarget)) {
    throw new SyncError(`项目 ${project.name} 未配置目标：${requestedTarget}`, { code: "target-not-configured" });
  }
  return [requestedTarget];
}

/**
 * Context0 sits behind a gateway that resets the connection when the uploaded
 * body matches a security rule (e.g. a spec quoting `../../etc/passwd`).
 * The reset carries no HTTP status, so explain it instead of "fetch failed".
 */
function explainUploadFailure(error) {
  if (error?.code === "payload-rejected") {
    return new SyncError(
      `${safeError(error)}：该文档内容被 Context0 服务端安全策略拒绝（连接被重置）。` +
        "常见触发是规格里引用了路径穿越样式（如 ../../etc/passwd）；可用项目的 exclude 排除该文件，或联系 Context0 管理员放行。",
      { code: "payload-rejected" },
    );
  }
  return error;
}

async function syncToContext0({
  project,
  apply,
  context0,
  gitlab,
  gitlabProject,
  scope,
  remote,
  bytesByPath,
  scanFailed,
  concurrency,
  report,
}) {
  const failed = [...scanFailed];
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
        const bytes = bytesByPath.get(item.path) ?? (await gitlab.readRaw({ project: gitlabProject, path: item.path, ref: project.ref }));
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
        failed.push({ path: item.path, reason: explainUploadFailure(error) });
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
            bytes: bytesByPath.get(item.path) ?? (await gitlab.readRaw({ project: gitlabProject, path: item.path, ref: project.ref })),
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

  return {
    plan: { add: plan.add, update: plan.update, unchanged: plan.unchanged, remoteOnly: plan.remoteOnly },
    failed,
  };
}

async function syncToFeishu({
  project,
  apply,
  feishu,
  gitlab,
  gitlabProject,
  scope,
  remote,
  bytesByPath,
  scanFailed,
  dataDir,
  now,
  report,
}) {
  const failed = [...scanFailed];
  const state = await readFeishuState(dataDir);
  const scopeKey = feishuScopeKey(project);
  const storedFiles = { ...(state.scopes?.[scopeKey] ?? {}) };
  const server = Object.entries(storedFiles)
    .filter(([path]) => inScope(path, scope))
    .map(([path, entry]) => ({ external_id: path, content_hash: entry.contentHash }));
  const plan = planSync({ remote, server });

  if (apply && (plan.add.length > 0 || plan.update.length > 0)) {
    const uploads = [...plan.add, ...plan.update];
    const { spaceId, parentNodeToken } = project.feishu;

    // Cache wiki children by parent token so folder nodes are created once per segment.
    // A per-parent lock keeps concurrent documents from creating the same folder twice.
    const childrenByParent = new Map();
    const parentLocks = new Map();
    const withParentLock = async (key, worker) => {
      const previous = parentLocks.get(key) ?? Promise.resolve();
      let release;
      const current = new Promise((resolve) => {
        release = resolve;
      });
      parentLocks.set(key, previous.then(() => current));
      await previous;
      try {
        return await worker();
      } finally {
        release();
      }
    };

    const ensureChildren = async (parentToken) =>
      withParentLock(parentToken ?? "root", async () => {
        if (!childrenByParent.has(parentToken)) {
          const list = await feishu.listWikiNodes({ spaceId, parentNodeToken: parentToken });
          const byTitle = new Map();
          for (const node of list) {
            if (!byTitle.has(node.title)) byTitle.set(node.title, node);
          }
          childrenByParent.set(parentToken, byTitle);
        }
        return childrenByParent.get(parentToken);
      });

    const ensureFolderNode = async (dirPath) => {
      let currentParent = parentNodeToken;
      for (const segment of String(dirPath ?? "").split("/").filter(Boolean)) {
        const siblings = await ensureChildren(currentParent);
        let node = siblings.get(segment);
        if (!node) {
          node = await withParentLock(currentParent ?? "root", async () => {
            const existing = siblingOf(currentParent, segment);
            if (existing) return existing;
            const created = await feishu.createWikiNode({ spaceId, parentNodeToken: currentParent, title: segment });
            childrenByParent.get(currentParent)?.set(segment, created);
            return created;
          });
        }
        currentParent = node.nodeToken;
      }
      return currentParent;
    };

    const siblingOf = (parentToken, title) => childrenByParent.get(parentToken)?.get(title);

    let uploaded = 0;
    report("upload:feishu", 0, uploads.length);
    // Two documents in flight: Feishu throttles docx writes to a few requests per
    // second, so this fills the quota without triggering 429 storms.
    await mapLimit(uploads, 2, async (item) => {
      try {
        const bytes = bytesByPath.get(item.path) ?? (await gitlab.readRaw({ project: gitlabProject, path: item.path, ref: project.ref }));
        const markdown = Buffer.from(bytes).toString("utf8");
        const existing = storedFiles[item.path];
        let nodeToken = existing?.nodeToken;
        let objToken = existing?.objToken;

        if (nodeToken && objToken) {
          const alive = await feishu.getWikiNode({ token: nodeToken });
          if (!alive) {
            nodeToken = undefined;
            objToken = undefined;
          } else {
            objToken = alive.objToken || objToken;
          }
        }

        if (!nodeToken || !objToken) {
          const parentToken = await ensureFolderNode(folderPathOf(item.path));
          const title = titleOf(item.path);
          await ensureChildren(parentToken);
          const node = await withParentLock(parentToken ?? "root", async () => {
            const existing = siblingOf(parentToken, title);
            if (existing) return existing;
            const created = await feishu.createWikiNode({ spaceId, parentNodeToken: parentToken, title });
            childrenByParent.get(parentToken)?.set(title, created);
            return created;
          });
          nodeToken = node.nodeToken;
          objToken = node.objToken;
        }

        await feishu.replaceDocumentMarkdown({ documentId: objToken, markdown });
        storedFiles[item.path] = {
          nodeToken,
          objToken,
          contentHash: item.hash,
          updatedAt: now,
        };
      } catch (error) {
        failed.push({ path: item.path, reason: error });
      } finally {
        uploaded += 1;
        report("upload:feishu", uploaded, uploads.length);
      }
    });

    await writeFeishuState(
      {
        ...state,
        scopes: {
          ...(state.scopes ?? {}),
          [scopeKey]: storedFiles,
        },
      },
      dataDir,
    );
  }

  return {
    plan: { add: plan.add, update: plan.update, unchanged: plan.unchanged, remoteOnly: plan.remoteOnly },
    failed,
  };
}

/**
 * Full run for one project: tree, raw contents, plan, optional upload, read-back, report.
 * Supports Context0, Feishu Wiki, or dual-write depending on project configuration.
 * Nothing is written when `apply` is false.
 */
export async function syncProject({
  project,
  apply = false,
  target: requestedTarget = "all",
  credentials,
  fetchImpl = globalThis.fetch,
  dataDir = dataDirOf(),
  concurrency = 4,
  log = true,
  now = new Date().toISOString(),
  onProgress,
} = {}) {
  const activeTargets = resolveRunTargets(project, requestedTarget);
  const needContext0 = activeTargets.includes("context0");
  const needFeishu = activeTargets.includes("feishu");
  const creds =
    credentials ??
    (await resolveCredentials({
      dataDir,
      requireContext0: needContext0,
      requireFeishu: needFeishu,
    }));
  const target = parseGitLabProject(project.gitlab);
  if (!target.ok) throw new SyncError(target.error, { code: "gitlab-address" });
  const gitlab = createGitLab({ token: creds.gitlabToken, fetchImpl, apiBase: target.value.apiBase });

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

  const scanFailed = [];
  const remote = [];
  let scanned = 0;
  report("scan", 0, wanted.length);
  await mapLimit(wanted, concurrency, async (path) => {
    try {
      const bytes = await gitlab.readRaw({ project: target.value.project, path, ref: project.ref });
      remote.push({ path, hash: sha256Hex(bytes), bytes });
    } catch (error) {
      scanFailed.push({ path, reason: error });
    } finally {
      scanned += 1;
      report("scan", scanned, wanted.length);
    }
  });
  remote.sort((left, right) => left.path.localeCompare(right.path));
  // Bytes already fetched for hashing are reused for upload: upload what was verified.
  const bytesByPath = new Map(remote.map((entry) => [entry.path, entry.bytes]));

  const multiTarget = activeTargets.length > 1;
  const targetResults = {};
  const summaries = [];
  const allFailed = [];
  const mode = apply ? "apply" : "dry-run";

  for (const dest of activeTargets) {
    try {
      let outcome;
      if (dest === "context0") {
        if (!creds.context0Key || !creds.endpoint) {
          throw new SyncError("未配置凭据（Context0 Key / Endpoint）", { code: "no-credentials" });
        }
        const context0 = createContext0({ endpoint: creds.endpoint, key: creds.context0Key, fetchImpl });
        outcome = await syncToContext0({
          project,
          apply,
          context0,
          gitlab,
          gitlabProject: target.value.project,
          scope,
          remote,
          bytesByPath,
          scanFailed,
          concurrency,
          report,
        });
      } else if (dest === "feishu") {
        if (!creds.feishuAppId || !creds.feishuAppSecret) {
          throw new SyncError("未配置凭据（飞书 App ID / App Secret）", { code: "no-credentials" });
        }
        const feishu = createFeishu({
          appId: creds.feishuAppId,
          appSecret: creds.feishuAppSecret,
          fetchImpl,
          // Feishu throttles docx writes to a few requests per second.
          minWriteIntervalMs: 400,
        });
        outcome = await syncToFeishu({
          project,
          apply,
          feishu,
          gitlab,
          gitlabProject: target.value.project,
          scope,
          remote,
          bytesByPath,
          scanFailed,
          dataDir,
          now,
          report,
        });
      }
      const label = multiTarget ? dest : undefined;
      const targetSummary = formatSummary(outcome.plan, { project: project.name, target: label, mode, failed: outcome.failed });
      targetResults[dest] = { ...outcome, summary: targetSummary };
      summaries.push(targetSummary);
      allFailed.push(...outcome.failed);
      if (log) {
        await appendRunLog(
          detailLine(detailRecord(outcome.plan, { project: project.name, target: label, mode, at: now, failed: outcome.failed })),
          { dataDir, at: now },
        );
      }
    } catch (error) {
      if (!multiTarget) throw error;
      // In dual-write mode, isolate target failures so the other target still completes.
      const reason = safeError(error);
      targetResults[dest] = { error: reason, failed: [{ path: dest, reason: error }] };
      summaries.push(`${project.name} [${dest}] ${mode === "apply" ? "执行" : "试运行"}失败：${reason}`);
      allFailed.push({ path: dest, reason: error });
    }
  }

  const primary = targetResults.context0?.plan
    ? targetResults.context0
    : targetResults.feishu?.plan
      ? targetResults.feishu
      : { plan: { add: [], update: [], unchanged: [], remoteOnly: [] } };

  return {
    project: project.name,
    mode,
    plan: primary.plan,
    targets: targetResults,
    failed: allFailed,
    summary: summaries.join("\n\n"),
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
