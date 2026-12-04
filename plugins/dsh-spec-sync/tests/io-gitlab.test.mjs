import test from "node:test";
import assert from "node:assert/strict";

import { createGitLab, sha256Hex } from "../io.js";

/** Response stand-in that carries JSON bodies and pagination headers. */
function jsonResponse(body, { status = 200, headers = {} } = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name) => headers[name] ?? null },
    json: async () => body,
    arrayBuffer: async () => new TextEncoder().encode(JSON.stringify(body)).buffer,
  };
}

test("listTree merges every page and keeps blob paths only", async () => {
  const urls = [];
  const fetchImpl = async (url) => {
    urls.push(url);
    const page = new URL(url).searchParams.get("page");
    if (page === "1") {
      return jsonResponse(
        [
          { type: "blob", path: "openspec/specs/a/spec.md" },
          { type: "tree", path: "openspec/specs/a" },
        ],
        { headers: { "x-next-page": "2" } },
      );
    }
    return jsonResponse([{ type: "blob", path: "openspec/specs/b/spec.md" }]);
  };

  const gitlab = createGitLab({ token: "t", fetchImpl });
  const paths = await gitlab.listTree({ project: "bmc/skills-market", ref: "master" });

  assert.deepEqual(paths, ["openspec/specs/a/spec.md", "openspec/specs/b/spec.md"]);
  assert.equal(urls.length, 2);
  assert.equal(urls[0].includes("ref=master"), true);
  assert.equal(urls[0].includes("recursive=true"), true);
  assert.equal(encodeURIComponent("bmc/skills-market"), "bmc%2Fskills-market");
  assert.equal(urls[0].includes("bmc%2Fskills-market"), true);
});

test("readRaw returns the exact bytes the server sent", async () => {
  const payload = new TextEncoder().encode("# 规格\n\n内容\n");
  const fetchImpl = async (url) => {
    assert.equal(url.includes("/repository/files/openspec%2Fspecs%2Fa%2Fspec.md/raw"), true);
    assert.equal(url.includes("raw"), true);
    return {
      ok: true,
      status: 200,
      headers: { get: () => null },
      arrayBuffer: async () => payload.buffer,
    };
  };

  const gitlab = createGitLab({ token: "t", fetchImpl });
  const bytes = await gitlab.readRaw({ project: "bmc/x", path: "openspec/specs/a/spec.md", ref: "master" });

  assert.deepEqual(Array.from(bytes), Array.from(payload));
  assert.equal(sha256Hex(bytes).length, 64);
});

test("a failing tree call surfaces as a SyncError instead of an empty list", async () => {
  const fetchImpl = async () => jsonResponse({ message: "404 Project Not Found" }, { status: 404 });
  const gitlab = createGitLab({ token: "t", fetchImpl });
  await assert.rejects(() => gitlab.listTree({ project: "bmc/missing", ref: "master" }), /HTTP 404/);
});