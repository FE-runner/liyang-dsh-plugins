import test from "node:test";
import assert from "node:assert/strict";

import {
  externalIdOf,
  folderPathOf,
  inScope,
  isMarkdown,
  isValidPattern,
  selectFiles,
  scopeOfProject,
  titleOf,
  toRegExp,
} from "../lib/paths.js";

test("default scope only takes openspec/specs", () => {
  const scope = scopeOfProject({ include: ["openspec/specs/**"] });
  assert.equal(inScope("openspec/specs/rbac/spec.md", scope), true);
  assert.equal(inScope("openspec/specs/top.md", scope), true);
  assert.equal(inScope("docs/testing-plan.md", scope), false);
  assert.equal(inScope("README.md", scope), false);
});

test("extra include directory widens the scope", () => {
  const scope = scopeOfProject({ include: ["openspec/specs/**", "docs/**"] });
  assert.equal(inScope("docs/testing-plan.md", scope), true);
  assert.equal(inScope("docs/claude/tech-stack.md", scope), true);
});

test("changes and archive are always excluded", () => {
  const scope = scopeOfProject({ include: ["openspec/**"] });
  assert.equal(inScope("openspec/specs/rbac/spec.md", scope), true);
  assert.equal(inScope("openspec/changes/add-x/proposal.md", scope), false);
  assert.equal(inScope("openspec/changes/archive/2026-01-01-x/spec.md", scope), false);
});

test("only markdown counts", () => {
  assert.equal(isMarkdown("a/spec.md"), true);
  assert.equal(isMarkdown("a/spec.MD"), true);
  assert.equal(isMarkdown("a/spec.mdx"), false);
  assert.equal(inScope("openspec/specs/rbac/spec.json", scopeOfProject({ include: ["openspec/specs/**"] })), false);
});

test("external id is the repository-relative path, folder path its parent, title its filename", () => {
  const path = "openspec/specs/rbac/spec.md";
  assert.equal(externalIdOf(path), path);
  assert.equal(folderPathOf(path), "openspec/specs/rbac");
  assert.equal(folderPathOf("spec.md"), "");
  assert.equal(titleOf(path), "spec");
});

test("pattern validity is defined by the matcher", () => {
  assert.equal(isValidPattern("openspec/specs/**"), true);
  assert.equal(isValidPattern("docs/*.md"), true);
  assert.equal(isValidPattern(""), false);
  assert.equal(isValidPattern("   "), false);
  assert.equal(isValidPattern("openspec/[abc]/**"), false);
  assert.equal(isValidPattern("openspec/{a,b}/**"), false);
  assert.throws(() => toRegExp("openspec/{a,b}/**"));
});

test("double star crosses directory boundaries, single star does not", () => {
  assert.equal(toRegExp("openspec/specs/**").test("openspec/specs/a/b/spec.md"), true);
  assert.equal(toRegExp("docs/*.md").test("docs/a.md"), true);
  assert.equal(toRegExp("docs/*.md").test("docs/a/b.md"), false);
});

test("selectFiles filters and sorts deterministically", () => {
  const scope = scopeOfProject({ include: ["openspec/specs/**"] });
  const picked = selectFiles(
    ["openspec/specs/b/spec.md", "docs/x.md", "openspec/specs/a/spec.md", "openspec/changes/c/spec.md"],
    scope,
  );
  assert.deepEqual(picked, ["openspec/specs/a/spec.md", "openspec/specs/b/spec.md"]);
});