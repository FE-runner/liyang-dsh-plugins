import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { appendRunLog } from "../io.js";
import { detailLine, detailRecord } from "../lib/report.js";

async function tempDir() {
  return mkdtemp(join(tmpdir(), "spec-sync-log-"));
}

const plan = {
  add: [{ path: "openspec/specs/c/spec.md", hash: "ccc" }],
  update: [{ path: "openspec/specs/b/spec.md", hash: "bbb" }],
  unchanged: [{ path: "openspec/specs/a/spec.md", hash: "aaa" }],
  remoteOnly: [{ externalId: "openspec/specs/gone/spec.md" }],
};

test("a run log file is created under logs/ and every line parses", async () => {
  const dataDir = await tempDir();
  const at = "2026-12-04T09:00:00.000Z";
  const record = detailRecord(plan, { project: "skills-market", mode: "apply", at });
  const file = await appendRunLog(detailLine(record), { dataDir, at });

  const entries = await readdir(join(dataDir, "logs"));
  assert.equal(entries.length, 1);

  const text = await readFile(file, "utf8");
  const lines = text.split("\n").filter(Boolean);
  assert.equal(lines.length, 1);
  const parsed = JSON.parse(lines[0]);
  assert.equal(parsed.project, "skills-market");
  assert.equal(parsed.mode, "apply");
  assert.equal(parsed.counts.scanned, 3);
});

test("several runs append to separate files without mixing", async () => {
  const dataDir = await tempDir();
  const first = "2026-12-04T09:00:00.000Z";
  const second = "2026-12-05T09:00:00.000Z";
  await appendRunLog(detailLine(detailRecord(plan, { project: "one", at: first })), { dataDir, at: first });
  await appendRunLog(detailLine(detailRecord(plan, { project: "two", at: second })), { dataDir, at: second });

  const entries = (await readdir(join(dataDir, "logs"))).sort();
  assert.equal(entries.length, 2);
});

test("secrets are redacted before they reach the log file", async () => {
  const dataDir = await tempDir();
  const secret = "glpat-abcdefghijklmnopqrst";
  const at = "2026-12-04T09:00:00.000Z";
  const record = detailRecord(
    { ...plan, add: [{ path: `openspec/specs/${secret}/spec.md`, hash: "x" }] },
    { project: "p", at, failed: [{ path: "openspec/specs/z/spec.md", reason: new Error(`bad token ${secret}`) }] },
  );
  const file = await appendRunLog(detailLine(record), { dataDir, at });

  const text = await readFile(file, "utf8");
  assert.equal(text.includes(secret), false);
  assert.equal(JSON.parse(text.trim()).failed.length, 1);
});