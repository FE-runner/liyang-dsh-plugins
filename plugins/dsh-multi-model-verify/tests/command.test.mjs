import assert from "node:assert/strict";
import { test } from "node:test";

import {
  VERIFY_COMMAND,
  VERIFY_HELP,
  VERIFY_USAGE,
  formatPresetView,
  formatVerification,
  parseVerifyCommand,
  verificationKey,
} from "../lib/core.js";

test("命令名带 lyhx- 前缀且帮助与用法自洽", () => {
  assert.equal(VERIFY_COMMAND, "lyhx-multi_model_verify");
  // 宿主注册表只接受这个形状（见 dsh-commands 的 COMMAND_NAME），名字带下划线也必须合得上
  assert.match(VERIFY_COMMAND, /^[a-z][a-z0-9_-]*$/u);
  for (const text of [VERIFY_USAGE, VERIFY_HELP]) {
    assert.ok(text.includes(`/${VERIFY_COMMAND}`), `应当引用命令名: ${text.slice(0, 40)}`);
    assert.ok(!text.includes("/verify "), "不得残留无前缀写法");
  }
  assert.ok(VERIFY_HELP.includes("preset set"), "完整用法应当覆盖预设写入");
});

test("空输入与 help 变体都返回帮助", () => {
  for (const input of ["", "   ", "\n", "help", "HELP", "?", "-h", "--help"]) {
    assert.deepEqual(parseVerifyCommand(input), { kind: "help" }, `输入: ${JSON.stringify(input)}`);
  }
  assert.deepEqual(parseVerifyCommand(undefined), { kind: "help" });
});

test("任务文本原样保留，含换行与内部空格", () => {
  assert.deepEqual(parseVerifyCommand("  检查并发问题  "), { kind: "run", task: "检查并发问题", overrides: {} });
  const multiline = "第一行\n  第二行带缩进\n\n第三行";
  assert.deepEqual(parseVerifyCommand(multiline), { kind: "run", task: multiline, overrides: {} });
});

test("盲评开关的合法与非法写法", () => {
  assert.deepEqual(parseVerifyCommand("--blind 任务"), { kind: "run", task: "任务", overrides: { blind: true } });
  assert.deepEqual(parseVerifyCommand("--blind=true 任务"), { kind: "run", task: "任务", overrides: { blind: true } });
  assert.deepEqual(parseVerifyCommand("--blind=false 任务"), { kind: "run", task: "任务", overrides: { blind: false } });
  assert.equal(parseVerifyCommand("--blind=maybe 任务").kind, "error");
  // 参数名大小写不敏感，且未知参数必须报错而不是被当成任务文本
  assert.deepEqual(parseVerifyCommand("--BLIND=false 任务"), { kind: "run", task: "任务", overrides: { blind: false } });
  assert.equal(parseVerifyCommand("--NOPE=1 任务").kind, "error");

  // 时间预算这个配置已经移除：旧写法必须报错，不能被当成合法参数静默接受
  for (const gone of ["--timeout=6", "--timeout=0", "--timeout=abc"]) {
    assert.equal(parseVerifyCommand(`${gone} 任务`).kind, "error", `已移除的参数应当报错: ${gone}`);
  }
});

test("路由覆盖被规范化，非法路由与未知参数报错", () => {
  assert.deepEqual(parseVerifyCommand("--analyst1= blueai/glm-5.3-flashx:high  任务"), {
    kind: "run",
    task: "任务",
    overrides: { analyst1: "blueai/glm-5.3-flashx:high" },
  });
  assert.deepEqual(parseVerifyCommand("--analyst2=p/m --reviewer=p/r 任务"), {
    kind: "run",
    task: "任务",
    overrides: { analyst2: "p/m", reviewer: "p/r" },
  });
  for (const bad of ["--analyst1=nomodel 任务", "--analyst1=/m 任务", "--unknown=1 任务", "--analyst1"]) {
    const parsed = parseVerifyCommand(bad);
    assert.equal(parsed.kind, "error", `应当拒绝: ${bad}`);
  }
});

test("第一个非参数 token 之后的内容全部算任务，参数不再解析", () => {
  const parsed = parseVerifyCommand("检查这段代码 --blind=false");
  assert.deepEqual(parsed, { kind: "run", task: "检查这段代码 --blind=false", overrides: {} });
});

test("缺少任务文本时报错并给出用法", () => {
  const parsed = parseVerifyCommand("--blind=false");
  assert.equal(parsed.kind, "error");
  assert.ok(parsed.message.includes(VERIFY_USAGE));
});

test("preset 的三个子命令与错误分支", () => {
  assert.deepEqual(parseVerifyCommand("preset"), { kind: "preset" });
  assert.deepEqual(parseVerifyCommand("preset clear"), { kind: "preset-clear" });

  assert.deepEqual(parseVerifyCommand("preset set analyst1=p/a:high analyst2=p/b reviewer= provider=spawn"), {
    kind: "preset-set",
    patch: { analyst1: "p/a:high", analyst2: "p/b", reviewer: "", subagentProvider: "spawn" },
  });
  // 字段别名与大小写
  assert.deepEqual(parseVerifyCommand("preset set PROVIDER=spawn"), { kind: "preset-set", patch: { subagentProvider: "spawn" } });
  // 已移除的预算字段必须被拒绝，而不是静默写进预设
  assert.equal(parseVerifyCommand("preset set timeout=3").kind, "error");

  for (const bad of [
    "preset set",
    "preset set analyst1",
    "preset set nope=p/m",
    "preset set timeout=abc",
    "preset set timeout=0",
    "preset clear extra",
    "preset zzz",
  ]) {
    assert.equal(parseVerifyCommand(bad).kind, "error", `应当拒绝: ${bad}`);
  }
});

test("formatPresetView 对空预设给出回退说明，对已存预设给出路由", () => {
  const empty = formatPresetView({}, "/tmp/preset.json");
  assert.ok(empty.includes("/tmp/preset.json"));
  assert.ok(empty.includes("(未设，运行时回退)"));
  assert.ok(empty.includes("默认 spawn"));

  const filled = formatPresetView(
    { analyst1: "p/a:high", analyst2: "p/b", reviewer: "p/r", timeoutMinutes: 6, subagentProvider: "spawn" },
    "/tmp/preset.json",
  );
  assert.ok(filled.includes("p/a:high"));
  assert.ok(filled.includes("p/b"));
  assert.ok(filled.includes("p/r"));
  assert.ok(!filled.includes("运行时回退"));
  // 旧文件里残留的 timeoutMinutes 不再出现在视图里
  assert.ok(!filled.includes("分钟"));
  assert.ok(!filled.includes("预算"));
});

test("--fresh 是布尔开关，非布尔值报错", () => {
  assert.deepEqual(parseVerifyCommand("--fresh 任务"), { kind: "run", task: "任务", overrides: { fresh: true } });
  assert.deepEqual(parseVerifyCommand("--fresh=false 任务"), { kind: "run", task: "任务", overrides: { fresh: false } });
  assert.deepEqual(parseVerifyCommand("--FRESH 任务"), { kind: "run", task: "任务", overrides: { fresh: true } });
  assert.equal(parseVerifyCommand("--fresh=maybe 任务").kind, "error");
  // 与盲评开关可以同时出现
  assert.deepEqual(parseVerifyCommand("--blind=false --fresh 任务"), {
    kind: "run",
    task: "任务",
    overrides: { blind: false, fresh: true },
  });
});

test("verificationKey 只对完全相同的任务、路由与盲评模式相等", () => {
  const routes = { analyst1: { provider: "p", model: "a" }, analyst2: { provider: "p", model: "b" }, reviewer: { provider: "p", model: "r" } };
  const base = verificationKey({ provider: "spawn", task: "复核稿件", routes, blind: true });

  assert.equal(verificationKey({ provider: "spawn", task: "复核稿件", routes, blind: true }), base);
  // 任务文本、路由、思考强度、盲评模式、子 Agent 后端，任一处不同都不复用
  assert.notEqual(verificationKey({ provider: "spawn", task: "复核稿件 ", routes, blind: true }), base);
  assert.notEqual(verificationKey({ provider: "spawn", task: "复核稿件", routes, blind: false }), base);
  assert.notEqual(verificationKey({ provider: "spawn", task: "复核稿件", routes: { ...routes, analyst2: { provider: "p", model: "c" } }, blind: true }), base);
  assert.notEqual(verificationKey({ provider: "other", task: "复核稿件", routes, blind: true }), base);
  assert.notEqual(
    verificationKey({ provider: "spawn", task: "复核稿件", routes: { ...routes, reviewer: { provider: "p", model: "r", reasoningEffort: "high" } }, blind: true }),
    base,
  );
  // 换行与空白属于任务本身，不做归一化
  assert.notEqual(verificationKey({ provider: "spawn", task: "复核\n稿件", routes, blind: true }), base);
});

test("formatVerification 渲染裁决、揭晓与警告，并兜住缺失字段", () => {
  const text = formatVerification({
    blind: true,
    routes: { analyst1: "p/a", analyst2: "p/b", reviewer: "p/r" },
    arbitration: "采纳报告 X",
    reveal: { X: "analyst1", Y: "analyst2" },
    warnings: ["两位分析员使用同一模型"],
  });
  assert.ok(text.includes("盲评"));
  assert.ok(text.includes("| 分析员 1 | p/a |"));
  assert.ok(text.includes("采纳报告 X"));
  assert.ok(text.includes("报告 X 来自分析员 1"));
  assert.ok(text.includes("两位分析员使用同一模型"));

  const sparse = formatVerification({ blind: false, routes: {}, arbitration: "" });
  assert.ok(sparse.includes("公开"));
  assert.ok(sparse.includes("(无输出)"));
  assert.ok(!sparse.includes("#### 警告"));

  assert.ok(formatVerification({ error: "子 Agent 后端未注册" }).includes("多模型验证未执行：子 Agent 后端未注册"));
});