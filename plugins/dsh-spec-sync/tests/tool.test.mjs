import test from "node:test";
import assert from "node:assert/strict";

import { createSpecSyncRunner } from "../lib/tool.js";

const config = {
  ok: true,
  value: {
    projects: [
      { name: "skills-market", gitlab: "bmc/skills-market", kbId: 30, ref: "master", include: ["openspec/specs/**"], exclude: [], enabled: true },
      { name: "off", gitlab: "bmc/off", kbId: 3, ref: "master", include: ["openspec/specs/**"], exclude: [], enabled: false },
    ],
  },
};

function build(overrides = {}) {
  const calls = [];
  const runner = createSpecSyncRunner({
    loadConfig: async () => config,
    resolveCredentials: async () => ({ gitlabToken: "t", context0Key: "k", endpoint: "http://kb" }),
    syncProject: async (options) => {
      calls.push(options);
      return { summary: `${options.project.name}:${options.apply ? "apply" : "dry-run"}` };
    },
    findJob: () => undefined,
    redact: (value) => String(value),
    ...overrides,
  });
  return { runner, calls };
}

test("a dry run is the default and covers every enabled project", async () => {
  const { runner, calls } = build();
  const text = await runner({});
  assert.equal(text, "skills-market:dry-run");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].apply, false);
});

test("apply is forwarded when explicitly requested", async () => {
  const { runner, calls } = build();
  await runner({ apply: true });
  assert.equal(calls[0].apply, true);
});

test("an unknown project is a readable error, not a stack", async () => {
  const { runner } = build();
  await assert.rejects(() => runner({ project: "nope" }), (error) => /未知项目：nope/.test(error.message));
});

test("a disabled project cannot be run by name", async () => {
  const { runner } = build();
  await assert.rejects(() => runner({ project: "off" }), /项目已停用：off/);
});

test("a project already running is skipped instead of started twice", async () => {
  const { runner, calls } = build({ findJob: ({ project }) => (project === "skills-market" ? { state: "running" } : undefined) });
  const text = await runner({});
  assert.match(text, /已在执行中/);
  assert.equal(calls.length, 0);
});

test("ref overrides the configured branch", async () => {
  const { runner, calls } = build();
  await runner({ ref: "main" });
  assert.equal(calls[0].project.ref, "main");
});

test("sync failures surface as readable errors", async () => {
  const { runner } = build({
    syncProject: async () => {
      throw new Error("网络错误");
    },
  });
  await assert.rejects(() => runner({}), /网络错误/);
});

test("no enabled projects yields a clear no-op message", async () => {
  const { runner } = build({
    loadConfig: async () => ({ ok: true, value: { projects: [{ ...config.value.projects[1] }] } }),
  });
  assert.equal(await runner({}), "没有启用的项目，未执行任何动作");
});