import test from "node:test";
import assert from "node:assert/strict";

import { createContext0 } from "../io.js";

function jsonResponse(body, { status = 200 } = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => null },
    json: async () => body,
    arrayBuffer: async () => new TextEncoder().encode("").buffer,
  };
}

test("listDocuments merges pages and returns external ids with hashes", async () => {
  const seen = [];
  const fetchImpl = async (url) => {
    seen.push(url);
    if (url.includes("page=0")) {
      return jsonResponse({
        code: 0,
        data: {
          content: [{ id: 1, external_id: "openspec/specs/a/spec.md", content_hash: "aaa" }],
          total_pages: 2,
        },
      });
    }
    return jsonResponse({
      code: 0,
      data: {
        content: [{ id: 2, external_id: "openspec/specs/b/spec.md", content_hash: "bbb" }],
        total_pages: 2,
      },
    });
  };

  const context0 = createContext0({ endpoint: "http://kb:8080", key: "k", fetchImpl });
  const docs = await context0.listDocuments({ kbId: 30 });

  assert.deepEqual(docs.map((doc) => doc.external_id).sort(), [
    "openspec/specs/a/spec.md",
    "openspec/specs/b/spec.md",
  ]);
  assert.equal(seen.length, 2);
  assert.equal(seen[0].includes("/v1/knowledge/bases/30/documents"), true);
  assert.equal(seen[0].includes("size=100"), true);
});

test("a non-zero code is an error, not an empty document list", async () => {
  const fetchImpl = async () => jsonResponse({ code: 40401, msg: "session required" });
  const context0 = createContext0({ endpoint: "http://kb:8080", key: "k", fetchImpl });
  await assert.rejects(() => context0.listDocuments({ kbId: 30 }), /session required/);
});

test("upload sends external_id and folder_path as multipart fields", async () => {
  let captured;
  const fetchImpl = async (url, init) => {
    captured = { url, init };
    return jsonResponse({ code: 0, data: { id: 9, external_id: "openspec/specs/a/spec.md" } });
  };

  const context0 = createContext0({ endpoint: "http://kb:8080", key: "k", fetchImpl });
  await context0.upload({
    kbId: 30,
    externalId: "openspec/specs/a/spec.md",
    folderPath: "openspec/specs/a",
    title: "spec",
    bytes: new TextEncoder().encode("# spec\n"),
  });

  assert.equal(captured.url, "http://kb:8080/v1/knowledge/bases/30/documents/upload");
  assert.equal(captured.init.method, "POST");
  const form = captured.init.body;
  assert.equal(form instanceof FormData, true);
  assert.equal(form.get("external_id"), "openspec/specs/a/spec.md");
  assert.equal(form.get("folder_path"), "openspec/specs/a");
  assert.equal(form.get("title"), "spec");
  assert.equal(captured.init.headers.Authorization, "Bearer k");
});

test("an upload rejection is reported with the server message", async () => {
  const fetchImpl = async () => jsonResponse({ code: 40001, msg: "duplicate external_id" });
  const context0 = createContext0({ endpoint: "http://kb:8080", key: "k", fetchImpl });
  await assert.rejects(
    () =>
      context0.upload({
        kbId: 30,
        externalId: "x.md",
        folderPath: "",
        title: "x",
        bytes: new Uint8Array([1]),
      }),
    /duplicate external_id/,
  );
});