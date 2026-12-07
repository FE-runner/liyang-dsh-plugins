import test from "node:test";
import assert from "node:assert/strict";

import { ApiError, createConsoleApi } from "../lib/api.js";

function buildDeps(overrides = {}) {
  const written = { config: [], schedule: [] };
  const deps = {
    loadConfig: async () => ({ ok: true, value: { projects: [] } }),
    saveConfig: async (config) => {
      written.config.push(config);
      return config;
    },
    readCredentials: async () => ({ gitlabToken: "secret-token", context0Key: "secret-key", endpoint: "http://kb" }),
    writeCredentials: async (patch) => patch,
    clearCredential: async () => ({}),
    checkGitLab: async () => ({ ok: true }),
    checkContext0: async () => ({ ok: false, errors: ["boom"] }),
    startRun: async () => ({ jobId: "job-1", state: "running" }),
    findJob: () => undefined,
    loadSchedule: async () => ({ enabled: false, intervalHours: 24 }),
    saveSchedule: async (schedule) => {
      written.schedule.push(schedule);
      return schedule;
    },
    timerAvailable: () => true,
    ...overrides,
  };
  return { deps, written };
}

test("get never returns credential plaintext", async () => {
  const { deps } = buildDeps();
  const api = createConsoleApi(deps);
  const value = await api.get();

  const text = JSON.stringify(value);
  assert.equal(text.includes("secret-token"), false);
  assert.equal(text.includes("secret-key"), false);
  assert.equal(value.credentials.gitlabTokenConfigured, true);
  assert.equal(value.credentials.context0KeyConfigured, true);
  assert.equal(value.credentials.endpoint, "http://kb");
});

test("set refuses an invalid project without writing", async () => {
  const { deps, written } = buildDeps();
  const api = createConsoleApi(deps);
  await assert.rejects(
    () => api.set({ projects: [{ name: "x", gitlab: "bmc/x", kb_id: 0 }] }),
    (error) => error instanceof ApiError && error.status === 400,
  );
  assert.equal(written.config.length, 0);
});

test("set refuses an unparseable include pattern", async () => {
  const { deps, written } = buildDeps();
  const api = createConsoleApi(deps);
  await assert.rejects(
    () => api.set({ projects: [{ name: "x", gitlab: "bmc/x", kb_id: 3, include: ["docs/{a,b}/**"] }] }),
    /无法解析的目录表达式/,
  );
  assert.equal(written.config.length, 0);
});

test("set writes valid projects and reads back", async () => {
  const { deps, written } = buildDeps({
    loadConfig: async () => ({
      ok: true,
      value: { projects: [{ name: "x", gitlab: "bmc/x", kbId: 3, ref: "master", include: ["openspec/specs/**"], exclude: [], enabled: true }] },
    }),
  });
  const api = createConsoleApi(deps);
  const value = await api.set({ projects: [{ name: "x", gitlab: "bmc/x", kb_id: 3 }] });

  assert.equal(written.config.length, 1);
  assert.equal(value.projects[0].kb_id, 3);
});

test("set rejects a non-positive schedule interval", async () => {
  const { deps, written } = buildDeps();
  const api = createConsoleApi(deps);
  await assert.rejects(() => api.set({ schedule: { enabled: true, intervalHours: 0 } }), /间隔小时数/);
  assert.equal(written.schedule.length, 0);
});

test("test reports both checks separately", async () => {
  const { deps } = buildDeps();
  const api = createConsoleApi(deps);
  const result = await api.test();
  assert.equal(result.gitlab.ok, true);
  assert.equal(result.context0.ok, false);
  assert.deepEqual(result.context0.errors, ["boom"]);
});

test("status returns none for an unknown job", async () => {
  const { deps } = buildDeps();
  const api = createConsoleApi(deps);
  assert.deepEqual(await api.status({ jobId: "missing" }), { state: "none" });
  assert.deepEqual(await api.status({ project: "nothing" }), { state: "none" });
});

test("status finds a running job by project name", async () => {
  const running = { jobId: "job-9", project: "skills-market", state: "running" };
  const { deps } = buildDeps({ findJob: ({ project }) => (project === "skills-market" ? running : undefined) });
  const api = createConsoleApi(deps);
  assert.equal((await api.status({ project: "skills-market" })).jobId, "job-9");
});

test("run requires a project and forwards the apply flag", async () => {
  const seen = [];
  const { deps } = buildDeps({
    startRun: async (options) => {
      seen.push(options);
      return { jobId: "job-2", state: "running" };
    },
  });
  const api = createConsoleApi(deps);
  await assert.rejects(() => api.run({}), /必须指定项目/);
  await api.run({ project: "skills-market", apply: true });
  assert.deepEqual(seen, [{ project: "skills-market", apply: true }]);
});

test("an unknown credential type is rejected", async () => {
  const { deps } = buildDeps();
  const api = createConsoleApi(deps);
  await assert.rejects(() => api.clearCredential({ which: "endpoint" }), /未知的凭据类型/);
});

test("set auto-resolves or creates kb_id by project name when omitted", async () => {
  let requested = null;
  const { deps, written } = buildDeps({
    resolveKnowledgeBase: async ({ name, create }) => {
      requested = { name, create };
      return { kb_id: 42, name, created: true };
    },
  });
  const api = createConsoleApi(deps);
  await api.set({
    projects: [{
      name: "bmc_skills_market",
      gitlab: "http://git.domob-inc.cn/bmc/skills/bmc_skills_market.git",
      kb_id: null,
      ref: "master",
      include: ["openspec/specs/**"],
    }],
  });
  assert.deepEqual(requested, { name: "bmc_skills_market", create: true });
  assert.equal(written.config[0].projects[0].kbId, 42);
});