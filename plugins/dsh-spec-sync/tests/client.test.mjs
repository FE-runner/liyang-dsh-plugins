import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

const source = await readFile(join(import.meta.dirname, "..", "client.js"), "utf8");

test("project name is derived automatically from the GitLab path", () => {
  assert.equal(source.includes("function projectNameOf(gitlab)"), true, "缺少名称推导函数");
  assert.equal(source.includes("const name = projectNameOf(value)"), true, "编辑路径时应自动推导名称");
  assert.equal(source.includes(".replace(/\\.git$/i, '')"), true, "推导名称时应去掉 .git");
});

test("name and kb_id are no longer manual inputs in the project form", () => {
  assert.equal(source.includes("edit(index, 'name'"), false, "不应再提供手动编辑名称的输入框");
  assert.equal(source.includes("edit(index, 'kb_id'"), false, "不应再提供手动编辑知识库编号的输入框");
  assert.equal(source.includes("保存时自动匹配/新建知识库"), true, "应提示保存时自动匹配或新建知识库");
});

test("sync directories are multi-selectable with a custom entry", () => {
  assert.equal(source.includes("PRESET_INCLUDES"), true, "缺少可勾选的常用目录");
  assert.equal(source.includes("toggleInclude(index, pattern)"), true, "缺少勾选切换");
  assert.equal(source.includes("addInclude(index)"), true, "缺少自定义目录入口");
  assert.equal(source.includes("includeDraft"), true, "自定义目录需要独立草稿");
});
