import test from "node:test";
import assert from "node:assert/strict";

import {
  DEFAULT_INCLUDE,
  DEFAULT_REF,
  enabledProjects,
  findProject,
  normalizeConfig,
  normalizeProject,
  toDisk,
} from "../lib/config.js";

const valid = { name: "skills-market", gitlab: "bmc/skills-market", kb_id: 30 };

test("defaults are filled in", () => {
  const result = normalizeProject(valid);
  assert.equal(result.ok, true);
  assert.equal(result.value.ref, DEFAULT_REF);
  assert.deepEqual(result.value.include, DEFAULT_INCLUDE);
  assert.equal(result.value.enabled, true);
  assert.deepEqual(result.value.exclude, []);
});

test("kb_id must be a positive integer", () => {
  const asString = normalizeProject({ ...valid, kb_id: "30" });
  assert.equal(asString.ok, false);
  assert.match(asString.errors.join(" "), /kb_id/);

  const asZero = normalizeProject({ ...valid, kb_id: 0 });
  assert.equal(asZero.ok, false);
});

test("ref may not be empty when provided", () => {
  const result = normalizeProject({ ...valid, ref: "   " });
  assert.equal(result.ok, false);
  assert.match(result.errors.join(" "), /分支不能为空/);
});

test("include patterns must be parseable", () => {
  const result = normalizeProject({ ...valid, include: ["openspec/specs/**", "docs/{a,b}/**"] });
  assert.equal(result.ok, false);
  assert.match(result.errors.join(" "), /无法解析的目录表达式/);
});

test("include must be a non-empty array when provided", () => {
  assert.equal(normalizeProject({ ...valid, include: [] }).ok, false);
  assert.equal(normalizeProject({ ...valid, include: "docs/**" }).ok, false);
});

test("enabled must be a boolean when provided", () => {
  assert.equal(normalizeProject({ ...valid, enabled: "yes" }).ok, false);
  assert.equal(normalizeProject({ ...valid, enabled: false }).value.enabled, false);
});

test("name and gitlab are required", () => {
  assert.equal(normalizeProject({ ...valid, name: "  " }).ok, false);
  assert.equal(normalizeProject({ ...valid, gitlab: "" }).ok, false);
});

test("config rejects duplicate names and keeps valid entries", () => {
  const duplicate = normalizeConfig({ projects: [valid, { ...valid, kb_id: 31 }] });
  assert.equal(duplicate.ok, false);
  assert.match(duplicate.errors.join(" "), /项目名重复/);

  const good = normalizeConfig({ projects: [valid, { name: "other", gitlab: "bmc/other", kb_id: 2 }] });
  assert.equal(good.ok, true);
  assert.equal(good.value.projects.length, 2);
});

test("missing projects array is an error", () => {
  assert.equal(normalizeConfig({}).ok, false);
  assert.equal(normalizeConfig(null).ok, false);
});

test("disk shape uses snake_case and round-trips", () => {
  const config = normalizeConfig({ projects: [valid] }).value;
  const disk = toDisk(config);
  assert.equal(disk.projects[0].kb_id, 30);
  assert.equal(disk.projects[0].kbId, undefined);
  assert.equal(normalizeConfig(disk).ok, true);
});

test("lookup helpers respect the enabled flag", () => {
  const config = normalizeConfig({
    projects: [valid, { name: "off", gitlab: "bmc/off", kb_id: 3, enabled: false }],
  }).value;
  assert.equal(findProject(config, "off").enabled, false);
  assert.deepEqual(enabledProjects(config).map((project) => project.name), ["skills-market"]);
});
test("exclude patterns are validated with the same matcher as include", () => {
  const bad = normalizeProject({ ...valid, exclude: ["**/archive/**", "docs/[bad"] });
  assert.equal(bad.ok, false);
  assert.match(bad.errors.join(" "), /无法解析的目录表达式/);

  const good = normalizeProject({ ...valid, exclude: ["**/archive/**"] });
  assert.equal(good.ok, true);
  assert.deepEqual(good.value.exclude, ["**/archive/**"]);
});
