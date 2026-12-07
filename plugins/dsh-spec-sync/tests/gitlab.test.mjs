import test from "node:test";
import assert from "node:assert/strict";

import { DEFAULT_API_BASE, parseGitLabProject } from "../lib/gitlab.js";

test("a full GitLab URL carries its own API root", () => {
  const parsed = parseGitLabProject("http://git.domob-inc.cn/bmc/skills/bmc_skills_market.git");
  assert.deepEqual(parsed, {
    ok: true,
    value: {
      apiBase: "http://git.domob-inc.cn/api/v4",
      project: "bmc/skills/bmc_skills_market",
      name: "bmc_skills_market",
    },
  });
});

test("gitlab.com URLs and trailing slashes normalize the same way", () => {
  const parsed = parseGitLabProject("https://gitlab.com/group/repo.git/");
  assert.deepEqual(parsed.value, {
    apiBase: "https://gitlab.com/api/v4",
    project: "group/repo",
    name: "repo",
  });
});

test("a bare group/repo path keeps the public API root", () => {
  const parsed = parseGitLabProject(" group/repo.git ");
  assert.deepEqual(parsed.value, {
    apiBase: DEFAULT_API_BASE,
    project: "group/repo",
    name: "repo",
  });
});

test("unsupported or incomplete addresses are readable errors", () => {
  assert.equal(parseGitLabProject("").ok, false);
  assert.equal(parseGitLabProject("ssh://gitlab.com/group/repo").ok, false);
  assert.equal(parseGitLabProject("repo").ok, false);
  assert.equal(parseGitLabProject("group//repo").ok, false);
  assert.equal(parseGitLabProject("group/re po").ok, false);
});