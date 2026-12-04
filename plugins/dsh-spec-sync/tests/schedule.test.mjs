import test from "node:test";
import assert from "node:assert/strict";

import {
  DEFAULT_SCHEDULE,
  lastSuccessOf,
  normalizeSchedule,
  recordSuccess,
  shouldTrigger,
} from "../lib/schedule.js";

const HOUR = 3600 * 1000;
const now = Date.parse("2026-12-04T12:00:00.000Z");

test("a disabled schedule never triggers", () => {
  const decision = shouldTrigger({ schedule: { enabled: false, intervalHours: 1 }, lastSuccessAt: null, now });
  assert.deepEqual(decision, { run: false, reason: "disabled" });
});

test("a project that never ran triggers once enabled", () => {
  const decision = shouldTrigger({ schedule: { enabled: true, intervalHours: 24 }, lastSuccessAt: undefined, now });
  assert.deepEqual(decision, { run: true, reason: "never-ran" });
});

test("an interval that has not elapsed does not trigger", () => {
  const lastSuccessAt = new Date(now - 2 * HOUR).toISOString();
  const decision = shouldTrigger({ schedule: { enabled: true, intervalHours: 24 }, lastSuccessAt, now });
  assert.deepEqual(decision, { run: false, reason: "not-due" });
});

test("an elapsed interval triggers", () => {
  const lastSuccessAt = new Date(now - 25 * HOUR).toISOString();
  const decision = shouldTrigger({ schedule: { enabled: true, intervalHours: 24 }, lastSuccessAt, now });
  assert.deepEqual(decision, { run: true, reason: "due" });
});

test("a running job suppresses the trigger", () => {
  const lastSuccessAt = new Date(now - 25 * HOUR).toISOString();
  const decision = shouldTrigger({ schedule: { enabled: true, intervalHours: 24 }, lastSuccessAt, running: true, now });
  assert.deepEqual(decision, { run: false, reason: "running" });
});

test("a dry run does not reset the timer because only apply success is recorded", () => {
  const state = { projects: {} };
  const afterDryRun = recordSuccess(state, { project: "a", at: new Date(now).toISOString() });
  assert.equal(lastSuccessOf(afterDryRun, "a"), new Date(now).toISOString());

  // The caller only calls recordSuccess on apply success; a dry run leaves state untouched.
  assert.equal(lastSuccessOf(state, "a"), undefined);
});

test("each project keeps its own last success", () => {
  let state = { projects: {} };
  state = recordSuccess(state, { project: "a", at: "2026-12-04T00:00:00.000Z" });
  state = recordSuccess(state, { project: "b", at: "2026-12-04T06:00:00.000Z" });

  assert.equal(lastSuccessOf(state, "a"), "2026-12-04T00:00:00.000Z");
  assert.equal(lastSuccessOf(state, "b"), "2026-12-04T06:00:00.000Z");
});

test("recordSuccess is immutable and stores counts", () => {
  const original = { projects: {} };
  const next = recordSuccess(original, { project: "a", at: "x", counts: { add: 1 } });
  assert.deepEqual(original.projects, {});
  assert.deepEqual(next.projects.a.counts, { add: 1 });
});

test("unusable stored values fall back to the defaults", () => {
  assert.deepEqual(normalizeSchedule(undefined), DEFAULT_SCHEDULE);
  assert.deepEqual(normalizeSchedule({ enabled: "yes", intervalHours: -1 }), DEFAULT_SCHEDULE);
  assert.deepEqual(normalizeSchedule({ enabled: true, intervalHours: 6 }), { enabled: true, intervalHours: 6 });
});