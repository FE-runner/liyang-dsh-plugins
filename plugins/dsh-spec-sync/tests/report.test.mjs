import test from "node:test";
import assert from "node:assert/strict";

import { detailLine, detailRecord, formatSummary, redact, safeError, summarize } from "../lib/report.js";

const plan = {
  add: [{ path: "openspec/specs/c/spec.md", hash: "ccc" }],
  update: [{ path: "openspec/specs/b/spec.md", hash: "bbb" }],
  unchanged: [{ path: "openspec/specs/a/spec.md", hash: "aaa" }],
  remoteOnly: [{ externalId: "openspec/specs/gone/spec.md" }],
};

test("counters are consistent and expose the scan total", () => {
  const counts = summarize(plan);
  assert.equal(counts.add, 1);
  assert.equal(counts.update, 1);
  assert.equal(counts.unchanged, 1);
  assert.equal(counts.remoteOnly, 1);
  assert.equal(counts.scanned, 3);
});

test("summary mentions all four counters and never counts remoteOnly in the total", () => {
  const text = formatSummary(plan, { project: "skills-market", mode: "apply" });
  assert.match(text, /新增 1/);
  assert.match(text, /更新 1/);
  assert.match(text, /未变 1/);
  assert.match(text, /远端多出 1/);
  assert.match(text, /扫描文件 3 个/);
});

test("detail line is one parseable JSON Lines entry", () => {
  const record = detailRecord(plan, { project: "skills-market", mode: "dry-run", at: "2026-12-04T00:00:00.000Z" });
  const text = detailLine(record);
  assert.equal(text.endsWith("\n"), true);
  assert.equal(text.split("\n").filter(Boolean).length, 1);
  const parsed = JSON.parse(text.trim());
  assert.equal(parsed.counts.scanned, 3);
  assert.equal(parsed.project, "skills-market");
});

test("tokens are redacted in text, summaries and records", () => {
  const secretToken = "ghp_abcdefghijklmnopqrstuvwxyz012345";
  const secretPat = "glpat-abcdefghijklmnop";
  assert.equal(redact(`token=${secretToken}`).includes(secretToken), false);
  assert.equal(redact(`Authorization: Bearer ${secretPat}`).includes(secretPat), false);
  assert.equal(redact(`sk-proj-1234567890`).includes("sk-proj-1234567890"), false);

  const text = formatSummary(
    { ...plan, add: [{ path: `openspec/specs/${secretToken}/spec.md`, hash: "x" }] },
    { project: "p" },
  );
  assert.equal(text.includes(secretToken), false);
});

test("safeError redacts the message of a thrown error", () => {
  const error = new Error("401 from GitLab with token glpat-secretvalue123");
  const message = safeError(error);
  assert.equal(message.includes("glpat-secretvalue123"), false);
  assert.match(message, /glpat-\*\*\*/);
});

test("failed entries are listed without leaking their reason", () => {
  const text = formatSummary(plan, {
    project: "p",
    failed: [{ path: "openspec/specs/x/spec.md", reason: new Error("boom ghp_zzzzzzzzzzzzzzzzzzzz") }],
  });
  assert.match(text, /失败 1 个/);
  assert.equal(text.includes("ghp_zzzzzzzzzzzzzzzzzzzz"), false);
});