import assert from "node:assert/strict";
import { test } from "node:test";

import {
  blindMapping,
  buildAnalystPrompt,
  buildReviewerPrompt,
  formatRoute,
  parseRoute,
  sameModel,
  sameRoute,
  textOf,
} from "../lib/core.js";

test("parseRoute 解析 provider/model 与可选 effort", () => {
  assert.deepEqual(parseRoute("blueai/claude-opus-5-5"), { provider: "blueai", model: "claude-opus-5-5" });
  assert.deepEqual(parseRoute(" blueai / claude-opus-5-5 : high "), {
    provider: "blueai",
    model: "claude-opus-5-5",
    reasoningEffort: "high",
  });
});

test("parseRoute 拒绝缺 provider、缺 model 与非字符串", () => {
  for (const bad of ["", "   ", "claude-opus", "/claude", "blueai/", 42, undefined, null, {}]) {
    assert.equal(parseRoute(bad), undefined, `应当拒绝: ${String(bad)}`);
  }
  // 冒号后不是合法 effort 时保留在模型名里，不静默丢弃
  assert.deepEqual(parseRoute("p/q:High"), { provider: "p", model: "q:High" });
});

test("formatRoute 与 parseRoute 互逆", () => {
  for (const text of ["p/m", "blueai/claude-opus-5-5:high"]) {
    assert.equal(formatRoute(parseRoute(text)), text);
  }
  assert.equal(formatRoute(undefined), "");
});

test("sameRoute 区分 effort（含缺省）", () => {
  assert.ok(sameRoute(parseRoute("p/m"), parseRoute("p/m:high") ? { provider: "p", model: "m" } : undefined));
  assert.ok(sameRoute({ provider: "p", model: "m" }, { provider: "p", model: "m", reasoningEffort: undefined }));
  assert.ok(!sameRoute({ provider: "p", model: "m" }, { provider: "p", model: "m", reasoningEffort: "high" }));
  assert.ok(!sameRoute({ provider: "p", model: "m" }, undefined));
});

test("sameModel 只比较 provider 与 model，忽略思考强度", () => {
  assert.ok(sameModel({ provider: "p", model: "m" }, { provider: "p", model: "m", reasoningEffort: "high" }));
  assert.ok(!sameModel({ provider: "p", model: "m" }, { provider: "p", model: "n" }));
  assert.ok(!sameModel(undefined, { provider: "p", model: "m" }));
});

test("blindMapping 覆盖两种映射且互斥", () => {
  assert.deepEqual(blindMapping(() => 0.1), { X: "analyst1", Y: "analyst2" });
  assert.deepEqual(blindMapping(() => 0.9), { X: "analyst2", Y: "analyst1" });
});

test("两个分析员拿到完全相同的 prompt", () => {
  const prompt = buildAnalystPrompt("检查 X");
  assert.ok(prompt.includes("检查 X"));
  assert.ok(!prompt.includes("分析员 A") && !prompt.includes("分析员 B"));
});

test("审核员 prompt 只出现匿名编号，不含真实角色名", () => {
  const prompt = buildReviewerPrompt("任务", { X: "报告一", Y: "报告二" });
  assert.ok(prompt.includes("报告 X"));
  assert.ok(prompt.includes("报告一"));
  assert.ok(!prompt.includes("analyst1") && !prompt.includes("分析员 A"));
});

test("textOf 只拼接文本块", () => {
  assert.equal(textOf([{ type: "text", text: "a" }, { type: "image" }, { type: "text", text: "b" }]), "a\nb");
  assert.equal(textOf([]), "");
  assert.equal(textOf(undefined), "");
});