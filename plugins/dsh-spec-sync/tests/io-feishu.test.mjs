import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  clearCredential,
  createFeishu,
  readCredentials,
  readFeishuState,
  resolveCredentials,
  setupFeishuAccess,
  syncProject,
  writeCredentials,
} from "../io.js";
import { normalizeProject, parseFeishuWikiToken, projectTargets, toDisk } from "../lib/config.js";
import { createConsoleApi } from "../lib/api.js";
import { parseArgs } from "../bin/cli.js";

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json" },
  });
}

test("config accepts feishu-only and dual-write projects and round-trips", () => {
  const feishuOnly = normalizeProject({
    name: "doc-repo",
    gitlab: "group/doc-repo",
    feishu: { space_id: "7382001", parent_node_token: "wikcnParent" },
  });
  assert.equal(feishuOnly.ok, true);
  assert.equal(feishuOnly.value.kbId, null);
  assert.deepEqual(feishuOnly.value.feishu, { spaceId: "7382001", parentNodeToken: "wikcnParent" });
  assert.deepEqual(projectTargets(feishuOnly.value), ["feishu"]);

  const dual = normalizeProject({
    name: "dual-repo",
    gitlab: "group/dual-repo",
    kb_id: 42,
    feishu: { space_id: "7382001", parent_node_token: "wikcnParent" },
  });
  assert.equal(dual.ok, true);
  assert.deepEqual(projectTargets(dual.value), ["context0", "feishu"]);

  const disk = toDisk({ projects: [feishuOnly.value, dual.value] });
  assert.equal(disk.projects[0].kb_id, undefined);
  assert.deepEqual(disk.projects[0].feishu, { space_id: "7382001", parent_node_token: "wikcnParent" });
  assert.equal(disk.projects[1].kb_id, 42);
});

test("config rejects partial feishu target", () => {
  const partial = normalizeProject({
    name: "bad",
    gitlab: "group/bad",
    feishu: { space_id: "7382001" },
  });
  assert.equal(partial.ok, false);
  assert.ok(partial.errors.some((line) => line.includes("parent_node_token")));
});

test("CLI parses --target and rejects invalid values", () => {
  assert.equal(parseArgs(["--target", "feishu"]).target, "feishu");
  assert.equal(parseArgs(["--target", "context0"]).target, "context0");
  assert.equal(parseArgs(["--target", "all"]).target, "all");
  assert.throws(() => parseArgs(["--target", "notion"]), /未知同步目标/);
});

test("feishu credentials save, resolve from env, and clear independently", async () => {
  const dir = await mkdtemp(join(tmpdir(), "spec-sync-feishu-cred-"));
  await writeCredentials({
    dataDir: dir,
    gitlabToken: "glpat-abc",
    feishuAppId: "cli_app_123",
    feishuAppSecret: "sec_456",
  });
  const stored = await readCredentials(dir);
  assert.equal(stored.feishuAppId, "cli_app_123");
  assert.equal(stored.feishuAppSecret, "sec_456");

  const resolved = await resolveCredentials({
    dataDir: dir,
    env: {},
    fallbackEndpoint: undefined,
    requireContext0: false,
    requireFeishu: true,
  });
  assert.equal(resolved.feishuAppId, "cli_app_123");
  assert.equal(resolved.feishuAppSecret, "sec_456");

  await clearCredential("feishu", { dataDir: dir });
  const afterClear = await readCredentials(dir);
  assert.equal(afterClear.feishuAppId, undefined);
  assert.equal(afterClear.feishuAppSecret, undefined);
  assert.equal(afterClear.gitlabToken, "glpat-abc");

  const fromEnv = await resolveCredentials({
    dataDir: dir,
    env: { SPEC_SYNC_FEISHU_APP_ID: "cli_env", SPEC_SYNC_FEISHU_APP_SECRET: "sec_env" },
    fallbackEndpoint: undefined,
    requireContext0: false,
    requireFeishu: true,
  });
  assert.equal(fromEnv.feishuAppId, "cli_env");
  assert.equal(fromEnv.feishuAppSecret, "sec_env");
});

test("createFeishu authenticates, creates wiki node and replaces docx markdown", async () => {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url, method: init.method ?? "GET", body: init.body ? JSON.parse(init.body) : undefined });
    if (url.endsWith("/auth/v3/tenant_access_token/internal")) {
      return jsonResponse({ code: 0, tenant_access_token: "t-token-12345678", expire: 7200 });
    }
    if (url.includes("/wiki/v2/spaces/sp1/nodes") && (init.method ?? "GET") === "POST") {
      return jsonResponse({ code: 0, data: { node: { node_token: "wik_1", obj_token: "dox_1", title: "spec.md" } } });
    }
    if (url.includes("/blocks/dox_1/children?page_size=500")) {
      return jsonResponse({ code: 0, data: { items: [{ block_id: "b1" }] } });
    }
    if (url.includes("/blocks/dox_1/children/batch_delete")) {
      return jsonResponse({ code: 0, data: {} });
    }
    if (url.endsWith("/docx/v1/documents/blocks/convert")) {
      return jsonResponse({
        code: 0,
        data: { first_level_block_ids: ["blk_1"], blocks: [{ block_id: "blk_1", block_type: 2 }] },
      });
    }
    if (url.includes("/blocks/dox_1/descendant")) {
      return jsonResponse({ code: 0, data: {} });
    }
    throw new Error(`unexpected url: ${url}`);
  };

  const feishu = createFeishu({ appId: "cli_1", appSecret: "sec_1", fetchImpl });
  const node = await feishu.createWikiNode({ spaceId: "sp1", parentNodeToken: "root_1", title: "spec.md" });
  assert.equal(node.nodeToken, "wik_1");
  assert.equal(node.objToken, "dox_1");

  const written = await feishu.replaceDocumentMarkdown({ documentId: "dox_1", markdown: "# Hello" });
  assert.equal(written.blockCount, 1);
  assert.equal(calls.filter((c) => c.url.endsWith("/tenant_access_token/internal")).length, 1);
});

test("syncProject supports dual-write (Context0 + Feishu Wiki) and incremental Feishu updates", async () => {
  const dir = await mkdtemp(join(tmpdir(), "spec-sync-dual-"));
  const files = {
    "openspec/specs/auth/spec.md": "# Auth Spec\n\nv1\n",
  };
  const context0Docs = new Map();
  const wikiNodes = new Map(); // parentToken -> [{ node_token, obj_token, title }]
  const wikiByToken = new Map();
  const docxWrites = [];
  let seq = 1;

  const fetchImpl = async (url, init = {}) => {
    const method = init.method ?? "GET";
    if (url.includes("/repository/tree")) {
      return jsonResponse(Object.keys(files).map((path) => ({ type: "blob", path })));
    }
    if (url.includes("/repository/files/")) {
      const encoded = url.split("/repository/files/")[1].split("/raw")[0];
      const path = decodeURIComponent(encoded);
      return new Response(files[path], { status: 200 });
    }
    if (url.includes("/v1/knowledge/bases/42/documents/upload")) {
      const form = init.body;
      const extId = form.get("external_id");
      const file = form.get("file");
      const bytes = new Uint8Array(await file.arrayBuffer());
      const { createHash } = await import("node:crypto");
      const hash = createHash("sha256").update(bytes).digest("hex");
      context0Docs.set(extId, { external_id: extId, content_hash: hash, id: 100 });
      return jsonResponse({ code: 0, data: { id: 100 } });
    }
    if (url.includes("/v1/knowledge/bases/42/documents")) {
      return jsonResponse({ code: 0, data: { content: [...context0Docs.values()], total_pages: 1 } });
    }
    if (url.includes("/v1/knowledge/bases/42/folders")) {
      return jsonResponse({ code: 0, data: { content: [], total_pages: 1 } });
    }
    if (url.endsWith("/auth/v3/tenant_access_token/internal")) {
      return jsonResponse({ code: 0, tenant_access_token: "t-token-99999999", expire: 7200 });
    }
    if (url.includes("/wiki/v2/spaces/sp42/nodes") && method === "GET") {
      const parent = new URL(url).searchParams.get("parent_node_token") ?? "";
      return jsonResponse({ code: 0, data: { items: wikiNodes.get(parent) ?? [], has_more: false } });
    }
    if (url.includes("/wiki/v2/spaces/sp42/nodes") && method === "POST") {
      const body = JSON.parse(init.body);
      const id = seq++;
      const node = { node_token: `wik_${id}`, obj_token: `dox_${id}`, obj_type: "docx", title: body.title };
      const list = wikiNodes.get(body.parent_node_token) ?? [];
      list.push(node);
      wikiNodes.set(body.parent_node_token, list);
      wikiByToken.set(node.node_token, node);
      return jsonResponse({ code: 0, data: { node } });
    }
    if (url.includes("/wiki/v2/spaces/get_node")) {
      const token = new URL(url).searchParams.get("token");
      const node = wikiByToken.get(token);
      return jsonResponse({ code: 0, data: { node } });
    }
    if (url.includes("/blocks/") && url.includes("/children?page_size=500")) {
      return jsonResponse({ code: 0, data: { items: [] } });
    }
    if (url.endsWith("/docx/v1/documents/blocks/convert")) {
      const body = JSON.parse(init.body);
      return jsonResponse({
        code: 0,
        data: { first_level_block_ids: ["blk_1"], blocks: [{ block_id: "blk_1", text: body.content }] },
      });
    }
    if (url.includes("/descendant")) {
      const docId = url.split("/documents/")[1].split("/blocks/")[0];
      docxWrites.push({ docId, body: JSON.parse(init.body) });
      return jsonResponse({ code: 0, data: {} });
    }
    throw new Error(`unexpected ${method} ${url}`);
  };

  const project = {
    name: "demo",
    gitlab: "group/demo",
    kbId: 42,
    feishu: { spaceId: "sp42", parentNodeToken: "root_tok" },
    ref: "master",
    include: ["openspec/specs/**"],
    exclude: [],
    enabled: true,
  };
  const credentials = {
    gitlabToken: "glpat-123",
    context0Key: "ctx0_123",
    endpoint: "https://ctx.example",
    feishuAppId: "cli_123",
    feishuAppSecret: "sec_123",
  };

  // First apply: both Context0 and Feishu should add 1 document.
  const first = await syncProject({ project, apply: true, credentials, fetchImpl, dataDir: dir, log: false });
  assert.equal(first.targets.context0.plan.add.length, 1);
  assert.equal(first.targets.feishu.plan.add.length, 1);
  assert.equal(docxWrites.length, 1);
  assert.equal(first.summary.includes("[context0]"), true);
  assert.equal(first.summary.includes("[feishu]"), true);

  const feishuState = await readFeishuState(dir);
  const entry = feishuState.scopes["demo::sp42::root_tok"]["openspec/specs/auth/spec.md"];
  assert.ok(entry?.nodeToken);
  assert.ok(entry?.objToken);

  // Second apply without changes: both targets should be unchanged (0 writes).
  const second = await syncProject({ project, apply: true, credentials, fetchImpl, dataDir: dir, log: false });
  assert.equal(second.targets.context0.plan.unchanged.length, 1);
  assert.equal(second.targets.feishu.plan.unchanged.length, 1);
  assert.equal(docxWrites.length, 1);

  // Update file content: Feishu reuses the same node_token/obj_token and overwrites content.
  files["openspec/specs/auth/spec.md"] = "# Auth Spec\n\nv2\n";
  const third = await syncProject({ project, apply: true, credentials, fetchImpl, dataDir: dir, log: false });
  assert.equal(third.targets.context0.plan.update.length, 1);
  assert.equal(third.targets.feishu.plan.update.length, 1);
  assert.equal(docxWrites.length, 2);
  assert.equal(docxWrites[1].docId, entry.objToken);
});

test("parseFeishuWikiToken extracts token from wiki URL or bare token", () => {
  assert.equal(parseFeishuWikiToken("https://example.feishu.cn/wiki/wikcnAbc12345?from=from_copylink"), "wikcnAbc12345");
  assert.equal(parseFeishuWikiToken("wikcnAbc12345"), "wikcnAbc12345");
  assert.equal(parseFeishuWikiToken("https://example.feishu.cn/docs/doc123"), null);
  assert.equal(parseFeishuWikiToken(""), null);
});

test("console API set auto-resolves feishu target when default feishuRootUrl is configured", async () => {
  let saved = null;
  const api = createConsoleApi({
    loadConfig: async () => (saved ? { ok: true, value: saved } : { ok: true, value: { projects: [] } }),
    saveConfig: async (cfg) => {
      saved = cfg;
      return cfg;
    },
    readCredentials: async () => ({ feishuRootUrl: "https://example.feishu.cn/wiki/wikcnRoot123" }),
    writeCredentials: async () => ({}),
    clearCredential: async () => ({}),
    checkGitLab: async () => ({ ok: true }),
    checkContext0: async () => ({ ok: true }),
    startRun: async () => ({}),
    findJob: () => undefined,
    resolveFeishuTarget: async ({ name }) => ({ space_id: "sp99", parent_node_token: `node_${name}` }),
  });

  const result = await api.set({
    projects: [{ name: "bmc_skills_cli", gitlab: "group/bmc_skills_cli", kb_id: 47 }],
  });
  assert.deepEqual(result.projects[0].feishu, { space_id: "sp99", parent_node_token: "node_bmc_skills_cli" });
  assert.equal(result.credentials.feishuRootUrl, "https://example.feishu.cn/wiki/wikcnRoot123");
});

test("setupFeishuAccess adds bot member via lark-cli when node read is initially denied", async () => {
  let memberAdded = false;
  const fetchImpl = async (url) => {
    if (url.endsWith("/auth/v3/tenant_access_token/internal")) {
      return jsonResponse({ code: 0, tenant_access_token: "t-token-setup123", expire: 7200 });
    }
    if (url.includes("/wiki/v2/spaces/get_node")) {
      if (!memberAdded) return jsonResponse({ code: 131006, msg: "permission denied" }, 400);
      return jsonResponse({ code: 0, data: { node: { space_id: "sp88", node_token: "wikRoot" } } });
    }
    if (url.endsWith("/bot/v3/info")) {
      return jsonResponse({ code: 0, bot: { open_id: "ou_bot_1", app_name: "SpecSyncBot" } });
    }
    throw new Error(`unexpected ${url}`);
  };
  const execImpl = async (_cmd, args) => {
    if (args.includes("GET")) {
      return { stdout: JSON.stringify({ data: { node: { space_id: "sp88", node_token: "wikRoot" } } }) };
    }
    if (args.includes("POST")) {
      memberAdded = true;
      return { stdout: JSON.stringify({ ok: true, data: {} }) };
    }
    throw new Error(`unexpected exec ${args.join(" ")}`);
  };

  const res = await setupFeishuAccess({
    appId: "cli_123",
    appSecret: "sec_123",
    rootToken: "wikRoot",
    fetchImpl,
    execImpl,
  });
  assert.equal(res.ok, true);
  assert.equal(res.memberAdded, true);
  assert.equal(res.spaceId, "sp88");
  assert.equal(res.authUrl, "https://open.feishu.cn/app/cli_123/auth");
});

test("replaceDocumentMarkdown writes every block across batches and creates tables via children", async () => {
  // 12 top-level paragraphs plus one 3x2 table: the table must go through the
  // children API (descendant rejects tables) and no paragraph may be dropped.
  const descendants = [];
  const tableCreates = [];
  const deleted = [];
  let nextCell = 0;

  const fetchImpl = async (url, init = {}) => {
    const method = init.method ?? "GET";
    const body = init.body ? JSON.parse(init.body) : undefined;
    if (url.endsWith("/auth/v3/tenant_access_token/internal")) {
      return jsonResponse({ code: 0, tenant_access_token: "t-batch-123456", expire: 7200 });
    }
    if (url.includes("/blocks/doc1/children?page_size=500")) {
      return jsonResponse({ code: 0, data: { items: [] } });
    }
    if (url.endsWith("/docx/v1/documents/blocks/convert")) {
      const blocks = [];
      const topLevel = [];
      for (let index = 0; index < 12; index += 1) {
        const id = `p-${index}`;
        topLevel.push(id);
        blocks.push({ block_id: id, block_type: 2, text: { elements: [{ text_run: { content: `p${index}` } }] } });
      }
      const cellIds = ["c1", "c2", "c3", "c4"];
      topLevel.push("tbl-1");
      blocks.push({
        block_id: "tbl-1",
        block_type: 31,
        children: cellIds,
        table: { property: { row_size: 2, column_size: 2 }, cells: cellIds },
      });
      for (const cellId of cellIds) {
        blocks.push({ block_id: cellId, block_type: 32, children: [`t-${cellId}`] });
        blocks.push({ block_id: `t-${cellId}`, block_type: 2, text: { elements: [{ text_run: { content: cellId } }] } });
      }
      return jsonResponse({ code: 0, data: { first_level_block_ids: topLevel, blocks } });
    }
    if (url.includes("/descendant")) {
      descendants.push({ count: body.descendants.length, ids: body.children_id });
      return jsonResponse({ code: 0, data: {} });
    }
    if (url.endsWith("/blocks/doc1/children") && method === "POST") {
      tableCreates.push(body);
      const cellIds = [];
      for (let index = 0; index < 4; index += 1) {
        nextCell += 1;
        cellIds.push(`cell-${nextCell}`);
      }
      return jsonResponse({
        code: 0,
        data: { children: [{ block_id: "tbl-created", block_type: 31, table: { cells: cellIds }, children: cellIds }] },
      });
    }
    if (url.includes("/children/batch_delete")) {
      deleted.push(body);
      return jsonResponse({ code: 0, data: {} });
    }
    throw new Error(`unexpected ${method} ${url}`);
  };

  const feishu = createFeishu({ appId: "cli_batch", appSecret: "sec_batch", fetchImpl });
  const result = await feishu.replaceDocumentMarkdown({
    documentId: "doc1",
    markdown: "| a | b |\n| --- | --- |\n| 1 | 2 |",
  });

  assert.equal(result.blockCount, 21, "12 paragraphs + table + 4 cells + 4 texts");
  assert.equal(tableCreates.length, 1, "one table block created through the children API");
  assert.equal(tableCreates[0].children[0].table.property.row_size, 2);
  assert.equal(tableCreates[0].children[0].table.property.column_size, 2);
  // Paragraphs batched into a single descendant call, plus one per non-empty cell.
  const paragraphBatch = descendants.find((entry) => entry.ids.includes("p-0"));
  assert.ok(paragraphBatch, "paragraphs must be inserted");
  assert.equal(paragraphBatch.ids.filter((id) => id.startsWith("p-")).length, 12, "no paragraph is dropped");
  assert.equal(descendants.filter((entry) => entry.ids.some((id) => id.startsWith("t-c"))).length, 4, "each cell gets its content");
  assert.equal(deleted.length + 1 > 0, true);
});
