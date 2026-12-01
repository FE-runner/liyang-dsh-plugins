/** Pure helpers for the multi-model verify plugin: no Host services, no I/O. */

const EFFORT_PATTERN = /^[a-z][a-z0-9_-]*$/;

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