import test from "node:test";
import assert from "node:assert/strict";

import { parseArgs } from "../bin/cli.js";

test("defaults are a dry run without json", () => {
  assert.deepEqual(parseArgs([]), { apply: false, json: false });
});

test("project and ref take their value and skip it", () => {
  const options = parseArgs(["--project", "skills-market", "--ref", "main", "--apply", "--json"]);
  assert.deepEqual(options, { project: "skills-market", ref: "main", apply: true, json: true });
});

test("a missing value is rejected instead of swallowing the next flag", () => {
  assert.throws(() => parseArgs(["--project"]), /--project 需要一个值/);
  assert.throws(() => parseArgs(["--apply", "--project"]), /--project 需要一个值/);
  assert.throws(() => parseArgs(["--ref"]), /--ref 需要一个值/);
});

test("an unknown option is rejected", () => {
  assert.throws(() => parseArgs(["--all"]), /未知选项：--all/);
});

test("help is recognised", () => {
  assert.equal(parseArgs(["--help"]).help, true);
});
