/** Run report formatting and secret redaction. Pure: no I/O. */

const SECRET_PATTERNS = [
  /\b(glpat-)[A-Za-z0-9_\-.]+/g,
  /\b(ghp_|gho_|ghs_)[A-Za-z0-9_]+/g,
  /\b(sk-)[A-Za-z0-9_\-]+/g,
  /\b(Bearer\s+)[A-Za-z0-9._\-]+/gi,
  /\b(ctx0_)[A-Za-z0-9_\-]+/gi,
  /\b(t-[A-Za-z0-9._\-]{8,})/g,
];

/** Replace anything that looks like a credential with `***`. */
export function redact(value) {
  let text = typeof value === "string" ? value : String(value ?? "");
  for (const pattern of SECRET_PATTERNS) text = text.replace(pattern, "$1***");
  return text;
}

/** Redacted message of an error, for logs and tool output. */
export function safeError(error) {
  return redact(error instanceof Error ? error.message : error);
}

/** Four counters, plus the invariant total for add + update + unchanged. */
export function summarize(plan) {
  const counts = {
    add: plan?.add?.length ?? 0,
    update: plan?.update?.length ?? 0,
    unchanged: plan?.unchanged?.length ?? 0,
    remoteOnly: plan?.remoteOnly?.length ?? 0,
  };
  return { ...counts, scanned: counts.add + counts.update + counts.unchanged };
}

/** One human-readable block for tools, CLI and the console. */
export function formatSummary(plan, { project, target, mode = "dry-run", failed = [] } = {}) {
  const counts = summarize(plan);
  const label = target ? `[${target}] ` : "";
  const head = `${project ? `${project} ` : ""}${label}${mode === "apply" ? "执行" : "试运行"}`;
  const lines = [
    `${head}：新增 ${counts.add} / 更新 ${counts.update} / 未变 ${counts.unchanged} / 远端多出 ${counts.remoteOnly}`,
    `扫描文件 ${counts.scanned} 个`,
  ];
  if (counts.add > 0) lines.push(`新增：${plan.add.map((item) => item.path).join(", ")}`);
  if (counts.update > 0) lines.push(`更新：${plan.update.map((item) => item.path).join(", ")}`);
  if (counts.remoteOnly > 0) lines.push(`远端多出（未删除）：${plan.remoteOnly.map((item) => item.externalId).join(", ")}`);
  if (failed.length > 0) lines.push(`失败 ${failed.length} 个：${failed.map((item) => `${item.path}（${safeError(item.reason)}）`).join(", ")}`);
  return lines.map(redact).join("\n");
}

/** One JSON Lines record describing a run; already redacted. */
export function detailRecord(plan, { project, target, mode = "dry-run", at, failed = [] } = {}) {
  const counts = summarize(plan);
  return {
    at: at ?? new Date().toISOString(),
    project: project ?? null,
    ...(target ? { target } : {}),
    mode,
    counts: {
      add: counts.add,
      update: counts.update,
      unchanged: counts.unchanged,
      remoteOnly: counts.remoteOnly,
      scanned: counts.scanned,
    },
    add: (plan?.add ?? []).map((item) => item.path),
    update: (plan?.update ?? []).map((item) => item.path),
    remoteOnly: (plan?.remoteOnly ?? []).map((item) => item.externalId),
    failed: failed.map((item) => ({ path: item.path, reason: safeError(item.reason) })),
  };
}

/** Serialise a record as a single JSON Lines entry, redaction applied to every string. */
export function detailLine(record) {
  return `${JSON.stringify(record, (_key, value) => (typeof value === "string" ? redact(value) : value))}\n`;
}