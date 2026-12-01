import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { clearPreset, loadPreset, savePreset } from "../lib/preset.js";

const root = mkdtempSync(join(tmpdir(), "mmv-preset-"));
after(() => rmSync(root, { recursive: true, force: true }));
const path = (name) => join(root, name);

test("未配置时返回空对象", () => {
  assert.deepEqual(loadPreset(path("absent.json")), {});
});

test("set 写入并规范化，get 读回", () => {
  const file = path("a/preset.json");
  savePreset({ analyst1: " blueai / m1 : high ", reviewer: "blueai/m3" }, file);
  assert.deepEqual(loadPreset(file), { analyst1: "blueai/m1:high", reviewer: "blueai/m3" });
  assert.equal(statSync(file).mode & 0o777, 0o600);
});

test("重复 set 合并字段而不是覆盖整个预设", () => {
  const file = path("merge.json");
  savePreset({ analyst1: "p/a", analyst2: "p/b" }, file);
  savePreset({ reviewer: "p/c" }, file);
  assert.deepEqual(loadPreset(file), { analyst1: "p/a", analyst2: "p/b", reviewer: "p/c" });
});

test("非法路由被拒绝，且不改动已有文件", () => {
  const file = path("reject.json");
  savePreset({ analyst1: "p/a" }, file);
  const before = readFileSync(file, "utf8");
  assert.throws(() => savePreset({ analyst2: "no-slash" }, file), /不是合法的 provider\/model/);
  assert.equal(readFileSync(file, "utf8"), before);
});

test("旧版本写入的 timeoutMinutes 在下次保存时被清除", () => {
  const file = path("legacy.json");
  writeFileSync(file, JSON.stringify({ analyst1: "p/a", timeoutMinutes: 6 }), "utf8");
  const next = savePreset({ reviewer: "p/r" }, file);
  assert.equal("timeoutMinutes" in next, false);
  assert.deepEqual(loadPreset(file), { analyst1: "p/a", reviewer: "p/r" });
});

test("损坏的预设文件报错且不被空对象覆盖", () => {
  const file = path("broken.json");
  writeFileSync(file, "{not json");
  assert.throws(() => loadPreset(file), /不是合法 JSON/);
  assert.throws(() => savePreset({ analyst1: "p/a" }, file), /不是合法 JSON/);
  assert.equal(readFileSync(file, "utf8"), "{not json");
});

test("clear 删除文件，重复 clear 返回 false", () => {
  const file = path("clear.json");
  savePreset({ analyst1: "p/a" }, file);
  assert.equal(clearPreset(file), true);
  assert.deepEqual(loadPreset(file), {});
  assert.equal(clearPreset(file), false);
});