import test from "node:test";
import assert from "node:assert/strict";

import { isNoop, planSync, scannedTotal } from "../lib/plan.js";

const remote = [
  { path: "openspec/specs/a/spec.md", hash: "aaa" },
  { path: "openspec/specs/b/spec.md", hash: "bbb" },
  { path: "openspec/specs/c/spec.md", hash: "ccc" },
  { path: "openspec/specs/d/spec.md", hash: "ddd" },
];

const server = [
  { external_id: "openspec/specs/a/spec.md", content_hash: "aaa" },
  { external_id: "openspec/specs/b/spec.md", content_hash: "old-b" },
  { external_id: "openspec/specs/gone/spec.md", content_hash: "zzz" },
];

test("classifies add / update / unchanged / remoteOnly", () => {
  const plan = planSync({ remote, server });
  assert.deepEqual(plan.add.map((item) => item.path).sort(), [
    "openspec/specs/c/spec.md",
    "openspec/specs/d/spec.md",
  ]);
  assert.deepEqual(plan.update.map((item) => item.path), ["openspec/specs/b/spec.md"]);
  assert.deepEqual(plan.unchanged.map((item) => item.path), ["openspec/specs/a/spec.md"]);
  assert.deepEqual(plan.remoteOnly.map((item) => item.externalId), ["openspec/specs/gone/spec.md"]);
});

test("add + update + unchanged equals the scanned file count", () => {
  const plan = planSync({ remote, server });
  assert.equal(scannedTotal(plan), remote.length);
  assert.equal(plan.remoteOnly.length, 1);
});

test("remoteOnly entries never appear in upload candidates", () => {
  const plan = planSync({ remote, server });
  const uploads = [...plan.add, ...plan.update].map((item) => item.path);
  assert.equal(uploads.includes("openspec/specs/gone/spec.md"), false);
});

test("update carries the previous hash for diagnostics", () => {
  const plan = planSync({ remote, server });
  assert.equal(plan.update[0].previousHash, "old-b");
});

test("an empty server side yields only adds", () => {
  const plan = planSync({ remote, server: [] });
  assert.equal(plan.add.length, 4);
  assert.equal(plan.update.length, 0);
  assert.equal(plan.remoteOnly.length, 0);
});

test("noop only when nothing would be written", () => {
  assert.equal(isNoop(planSync({ remote, server })), false);
  assert.equal(
    isNoop(planSync({ remote: [{ path: "x.md", hash: "h" }], server: [{ external_id: "x.md", content_hash: "h" }] })),
    true,
  );
});