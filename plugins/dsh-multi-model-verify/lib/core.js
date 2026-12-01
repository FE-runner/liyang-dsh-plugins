/** Pure helpers for the multi-model verify plugin: no Host services, no I/O. */

const EFFORT_PATTERN = /^[a-z][a-z0-9_-]*$/;

/** The three routes every verification resolves, in display order. */
export const ROLES = ["analyst1", "analyst2", "reviewer"];

/** Chinese role labels shared by the tool render, the command output, and error text. */
export const ROLE_LABEL = { analyst1: "分析员 1", analyst2: "分析员 2", reviewer: "审核员" };

/** The slash command name the plugin registers; kept here so text and registration share one name. */
export const VERIFY_COMMAND = "lyhx-multi_model_verify";

/** One-line usage, shown with every grammar error. */
export const VERIFY_USAGE =
  `用法：/${VERIFY_COMMAND} [--blind=false] [--fresh] [--analyst1=<provider/model[:effort]>] <任务文本>；` +
  `/${VERIFY_COMMAND} help 查看完整用法。`;

/** Full help for `/lyhx-multi_model_verify help`, including preset management. */
export const VERIFY_HELP = [
  `/${VERIFY_COMMAND} — 两个模型并排分析同一任务，第三个模型匿名盲评裁决`,
  "",
  "用法：",
  `  /${VERIFY_COMMAND} <任务文本>`,
  "      按预设跑一次；任务文本原样同时发给两位分析员。",
  `  /${VERIFY_COMMAND} --blind=false <任务文本>`,
  "      公开评审：审核员知道报告来自哪一位分析员（默认盲评）。",
  `  /${VERIFY_COMMAND} --fresh <任务文本>`,
  "      忽略已有成果，强制三个模型全部重新调用。",
  `  /${VERIFY_COMMAND} --analyst1=<provider/model[:effort]> --analyst2=<…> --reviewer=<…> <任务文本>`,
  "      覆盖本次路由，不改预设。",
  `  /${VERIFY_COMMAND} preset`,
  "      查看当前预设与预设文件路径。",
  `  /${VERIFY_COMMAND} preset set analyst1=<…> analyst2=<…> reviewer=<…> provider=<子 Agent 后端>`,
  "      写入预设；路由写空值（如 analyst1=）表示清除该角色。",
  `  /${VERIFY_COMMAND} preset clear`,
  "      删除预设文件。",
  `  /${VERIFY_COMMAND} help`,
  "      本说明。",
  "",
  "解析顺序：本次参数 → 预设 → 本会话当前模型；一次运行是三次模型调用。",
  "运行没有时间上限：直到模型返回或你取消；取消会同时终止子 Agent。",
  "任务文本、三个角色的路由与盲评开关都相同时，不会重复起子 Agent：正在跑的会直接接入，已完成的成果在 15 分钟内复用；要重新调用模型就加 --fresh。",
  "预设与设置页「多模型验证」、multi_model_verify 工具读写同一份文件。",
].join("\n");

/**
 * Identity of one verification. A second request with the same identity does not
 * start child agents again: an in-flight run is joined, a finished one is reused
 * until its artifacts expire. Route and blind mode are part of the identity, so
 * changing either one starts fresh work.
 * @param {{ provider?: string, task: string, routes: Record<string, object>, blind?: boolean }} input
 * @returns {string} a stable comparison key.
 */
export function verificationKey({ provider, task, routes, blind }) {
  return JSON.stringify([
    provider ?? "",
    typeof task === "string" ? task : String(task ?? ""),
    formatRoute(routes?.analyst1),
    formatRoute(routes?.analyst2),
    formatRoute(routes?.reviewer),
    blind === false ? "public" : "blind",
  ]);
}

/** Field aliases accepted by `preset set`; keys are matched lower-case. */
const PRESET_FIELDS = {
  analyst1: "analyst1",
  analyst2: "analyst2",
  reviewer: "reviewer",
  provider: "subagentProvider",
  subagentprovider: "subagentProvider",
};

/** Run flags that override one role's route for this invocation only. */
const RUN_ROUTE_FLAGS = { analyst1: "analyst1", analyst2: "analyst2", reviewer: "reviewer" };

/**
 * Parse a route string written as `provider/model` or `provider/model:effort`.
 * @param {unknown} text raw route text from configuration or tool arguments.
 * @returns {{ provider: string, model: string, reasoningEffort?: string } | undefined}
 *   the parsed route, or `undefined` when the text is absent or malformed.
 */
export function parseRoute(text) {
  if (typeof text !== "string") return undefined;
  const raw = text.trim();
  if (!raw) return undefined;
  const slash = raw.indexOf("/");
  if (slash <= 0 || slash === raw.length - 1) return undefined;
  const provider = raw.slice(0, slash).trim();
  let rest = raw.slice(slash + 1).trim();
  let reasoningEffort;
  const colon = rest.lastIndexOf(":");
  if (colon > 0) {
    const effort = rest.slice(colon + 1).trim();
    if (EFFORT_PATTERN.test(effort)) {
      reasoningEffort = effort;
      rest = rest.slice(0, colon).trim();
    }
  }
  if (!provider || !rest) return undefined;
  return reasoningEffort === undefined
    ? { provider, model: rest }
    : { provider, model: rest, reasoningEffort };
}

/** Render a route back into the `provider/model[:effort]` form used by configuration. */
export function formatRoute(route) {
  if (!route || typeof route.provider !== "string" || typeof route.model !== "string") return "";
  const base = `${route.provider}/${route.model}`;
  return route.reasoningEffort === undefined ? base : `${base}:${route.reasoningEffort}`;
}

/** True when two routes select the same provider and model, regardless of reasoning effort. */
export function sameModel(a, b) {
  return a !== undefined && b !== undefined && a.provider === b.provider && a.model === b.model;
}

/** True when two routes select the same provider, model, and reasoning effort. */
export function sameRoute(a, b) {
  return (
    a !== undefined &&
    b !== undefined &&
    a.provider === b.provider &&
    a.model === b.model &&
    (a.reasoningEffort ?? "") === (b.reasoningEffort ?? "")
  );
}

/**
 * Decide which analyst's report the reviewer sees under each anonymous label.
 * @param {() => number} random injected source of randomness, kept for tests.
 * @returns {{ X: 'analyst1' | 'analyst2', Y: 'analyst1' | 'analyst2' }} the mapping.
 */
export function blindMapping(random = Math.random) {
  return random() < 0.5 ? { X: "analyst1", Y: "analyst2" } : { X: "analyst2", Y: "analyst1" };
}

/** One analyst prompt; both analysts receive this identical text so neither gets an advantage. */
export function buildAnalystPrompt(task) {
  return [
    "你是独立分析员。你和另一位分析员在互不知情的情况下分析同一任务。",
    "",
    "任务：",
    task,
    "",
    "要求：",
    "- 独立完成全部分析，不参考任何外部结论",
    "- 每条结论必须附带原文引用；引用代码时写出「文件:行号」",
    "- 每条结论标注 0-1 的置信度，须真实反映确定性，禁止全部填同一个值",
    "- 信息不足时写明缺口，不要编造",
  ].join("\n");
}

/**
 * Reviewer prompt over two anonymous reports.
 * @param {string} task the original task.
 * @param {{ X: string, Y: string }} reports report texts keyed by anonymous label.
 */
export function buildReviewerPrompt(task, reports) {
  return [
    "你是审核员。下面两份报告由两位独立分析员在互不知情的情况下完成；编号 X、Y 与模型身份无关。",
    "",
    "任务：",
    task,
    "",
    "步骤 1：质量审计。逐条检查两份报告：",
    "| 检查项 | 判定标准 | 标记 |",
    "| --- | --- | --- |",
    "| 幻觉检测 | 每条结论有原文引用支撑 | QA_NO_EVIDENCE |",
    "| 引用完整性 | 代码引用包含「文件:行号」 | QA_MISSING_LINE_REF |",
    "| 置信度合理性 | 同一报告内置信度不全相同 | QA_SUSPICIOUS_CONFIDENCE |",
    "| 覆盖完整性 | 任务要求的每个对象都有对应记录 | QA_MISSING_COVERAGE |",
    "",
    "步骤 2：裁决。",
    "- 两报告一致且无 QA_FLAG → 直接采纳",
    "- 一致但有 QA_FLAG → 采纳结论，标注质量警告",
    "- 存在分歧 → 裁决，以 QA_FLAG 数量作为采信权重依据",
    "- 无法从报告判断时写明「证据不足」，不要编造结论",
    "",
    "输出：先给审计结论，再给如下 YAML 形式的裁决表。",
    "```yaml",
    "arbitration:",
    '  - item_ref: "<条目>"',
    "    report_x: { conclusion: \"<结论>\", confidence: 0.9, qa_flags: [] }",
    '    report_y: { conclusion: "<结论>", confidence: 0.7, qa_flags: ["QA_MISSING_LINE_REF"] }',
    '    verdict: "<最终结论>"',
    '    reasoning: "<裁决理由>"',
    "```",
    "",
    "报告 X：",
    reports.X,
    "",
    "报告 Y：",
    reports.Y,
  ].join("\n");
}

/**
 * Join a child's output blocks into text.
 * @param {readonly { type: string, text?: string }[]} blocks assistant content blocks.
 */
export function textOf(blocks) {
  return (blocks ?? [])
    .filter((block) => block && block.type === "text" && typeof block.text === "string")
    .map((block) => block.text)
    .join("\n")
    .trim();
}

/**
 * Parse the text typed after `/lyhx-multi_model_verify` into one action. The grammar is small and
 * fully owned here: `help`, `preset…`, or optional leading flags followed by the
 * task. Everything after the first non-flag token is task text, taken verbatim, so
 * both analysts receive exactly what the human wrote.
 * @param {unknown} rawInput text following the command name, including separator whitespace.
 * @returns {{ kind: 'help' }
 *   | { kind: 'preset' }
 *   | { kind: 'preset-set', patch: Record<string, unknown> }
 *   | { kind: 'preset-clear' }
 *   | { kind: 'run', task: string, overrides: Record<string, unknown> }
 *   | { kind: 'error', message: string }}
 */
export function parseVerifyCommand(rawInput) {
  const input = typeof rawInput === "string" ? rawInput.trim() : "";
  if (!input) return { kind: "help" };
  const head = input.split(/\s+/)[0].toLowerCase();
  if (head === "help" || head === "?" || head === "-h" || head === "--help") return { kind: "help" };
  if (head === "preset") return parsePresetCommand(input.slice(head.length).trim());
  return parseRunCommand(input);
}

/** Parse `/lyhx-multi_model_verify preset …`. */
function parsePresetCommand(rest) {
  if (!rest) return { kind: "preset" };
  const [sub, ...words] = rest.split(/\s+/);
  const control = sub.toLowerCase();
  if (control === "clear") {
    if (words.length) return { kind: "error", message: "preset clear 不接受任何参数。\n" + VERIFY_USAGE };
    return { kind: "preset-clear" };
  }
  if (control !== "set") return { kind: "error", message: `未知的 preset 子命令：${sub}\n${VERIFY_USAGE}` };
  if (!words.length) return { kind: "error", message: "preset set 需要至少一个 key=value。\n" + VERIFY_USAGE };
  const patch = {};
  for (const word of words) {
    const eq = word.indexOf("=");
    if (eq <= 0) return { kind: "error", message: `preset set 的参数必须是 key=value：${word}` };
    const key = word.slice(0, eq).toLowerCase();
    const value = word.slice(eq + 1);
    const field = PRESET_FIELDS[key];
    if (field === undefined) {
      return { kind: "error", message: `未知的预设字段：${key}；可用 analyst1、analyst2、reviewer、provider。` };
    }
    patch[field] = value.trim();
  }
  return { kind: "preset-set", patch };
}

/** Parse `/lyhx-multi_model_verify [--flag=value …] <task …>`. */
function parseRunCommand(input) {
  let rest = input;
  const overrides = {};
  for (;;) {
    // Flag names are case-insensitive; a leading `--…` never silently becomes task text.
    const match = /^--([A-Za-z0-9_-]+)(?:=(\S*))?\s*/.exec(rest);
    if (match === null) break;
    const flag = match[1].toLowerCase();
    let value = match[2];
    rest = rest.slice(match[0].length);
    if (flag === "fresh") {
      if (value !== undefined && value !== "" && value !== "true" && value !== "false") {
        return { kind: "error", message: `--fresh 只接受空值、true 或 false：${value}` };
      }
      if (value === undefined || value === "" || value === "true") overrides.fresh = true;
      else overrides.fresh = false;
      continue;
    }
    if (flag === "blind") {
      if (value === undefined || value === "" || value === "true") overrides.blind = true;
      else if (value === "false") overrides.blind = false;
      else return { kind: "error", message: `--blind 只接受 true 或 false：${value}` };
      continue;
    }
    if (value === undefined || value === "") {
      // Accept `--flag value` as well as `--flag=value`; a following flag is not a value.
      const next = /^(\S+)\s*/.exec(rest);
      if (next === null || next[1].startsWith("--")) {
        return { kind: "error", message: `--${flag} 需要一个值，写成 --${flag}=<值>。\n${VERIFY_USAGE}` };
      }
      value = next[1];
      rest = rest.slice(next[0].length);
    }
    const role = RUN_ROUTE_FLAGS[flag];
    if (role === undefined) return { kind: "error", message: `未知的参数：--${flag}\n${VERIFY_USAGE}` };
    const route = parseRoute(value);
    if (route === undefined) return { kind: "error", message: `--${flag} 不是合法的 provider/model[:effort]：${value}` };
    overrides[role] = formatRoute(route);
  }
  const task = rest.trim();
  if (!task) return { kind: "error", message: `缺少任务文本。${VERIFY_USAGE}` };
  return { kind: "run", task, overrides };
}

/**
 * Render the saved preset for `/lyhx-multi_model_verify preset`, naming every field the run resolves.
 * @param {Record<string, unknown>} preset the stored preset (may be empty).
 * @param {string} path the file the preset is stored in.
 */
export function formatPresetView(preset, path) {
  const route = (field) => {
    const parsed = parseRoute(preset[field]);
    return parsed === undefined ? "(未设，运行时回退)" : formatRoute(parsed);
  };
  return [
    `预设文件：${path}`,
    `分析员 1：${route("analyst1")}`,
    `分析员 2：${route("analyst2")}`,
    `审核员：${route("reviewer")}`,
    `子 Agent 后端：${typeof preset.subagentProvider === "string" && preset.subagentProvider.trim() ? preset.subagentProvider : "(未设，默认 spawn)"}`,
  ].join("\n");
}

/**
 * Render one verification result as the markdown block shared by the tool and the
 * command, so both entries present identical output.
 * @param {{ error?: string, blind?: boolean, routes?: Record<string, string>, arbitration?: string,
 *   reveal?: { X: keyof typeof ROLE_LABEL, Y: keyof typeof ROLE_LABEL }, warnings?: string[] }} result
 *   the tool result object.
 */
export function formatVerification(result) {
  if (!result || result.error !== undefined) return `多模型验证未执行：${result?.error ?? ""}`;
  const lines = [`### 多模型验证（${result.blind ? "盲评" : "公开"}）`, "", "| 角色 | 路由 |", "| --- | --- |"];
  for (const role of ROLES) lines.push(`| ${ROLE_LABEL[role]} | ${result.routes?.[role] ?? ""} |`);
  lines.push("", "#### 审核裁决", result.arbitration || "(无输出)");
  if (result.reveal !== undefined) {
    lines.push("", `报告 X 来自${ROLE_LABEL[result.reveal.X]}，报告 Y 来自${ROLE_LABEL[result.reveal.Y]}。`);
  }
  const warnings = result.warnings ?? [];
  if (warnings.length) {
    lines.push("", "#### 警告");
    for (const warning of warnings) lines.push(`- ${warning}`);
  }
  return lines.join("\n");
}