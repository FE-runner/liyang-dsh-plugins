/** Preset storage: one small JSON file owned by this plugin. */

import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

import { formatRoute, parseRoute } from "./core.js";

const FIELDS = ["analyst1", "analyst2", "reviewer"];

/** Where the preset lives; `MMV_PRESET_PATH` overrides it for tests. */
export function presetPath() {
  if (process.env.MMV_PRESET_PATH) return process.env.MMV_PRESET_PATH;
  return join(process.env.DSH_HOME ?? join(homedir(), ".dsh"), "dsh-multi-model-verify", "preset.json");
}

/**
 * Read the preset. A corrupt file is reported instead of silently becoming empty.
 * @returns {{ preset: Record<string, unknown> }} the stored preset, or `{}` when unset.
 */
export function loadPreset(path = presetPath()) {
  if (!existsSync(path)) return {};
  const raw = readFileSync(path, "utf8");
  if (!raw.trim()) return {};
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new Error(`${path} 不是合法 JSON；请修复或删除该文件后再试`);
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error(`${path} 顶层必须是 JSON 对象`);
  return data;
}

/**
 * Validate one route field without writing anything.
 * @returns {string} the normalized route.
 */
export function normalizeRoute(field, value) {
  const parsed = parseRoute(value);
  if (parsed === undefined) throw new Error(`${field} 不是合法的 provider/model[:effort]：${value}`);
  return formatRoute(parsed);
}

function writeAtomic(path, data) {
  const dir = dirname(path);
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    chmodSync(dir, 0o700);
  }
  const temp = `${path}.tmp`;
  writeFileSync(temp, JSON.stringify(data, null, 2) + "\n", { encoding: "utf8", mode: 0o600 });
  renameSync(temp, path);
}

/**
 * Merge validated fields into the preset and persist them.
 * @param {Record<string, unknown>} patch fields to set; `""` clears one route.
 */
export function savePreset(patch, path = presetPath()) {
  const next = { ...loadPreset(path) };
  for (const field of FIELDS) {
    if (patch[field] === undefined) continue;
    next[field] = patch[field] === "" ? "" : normalizeRoute(field, patch[field]);
  }
  if (patch.timeoutMinutes !== undefined) {
    if (!(Number.isFinite(patch.timeoutMinutes) && patch.timeoutMinutes > 0)) throw new Error("timeoutMinutes 必须是正数");
    next.timeoutMinutes = patch.timeoutMinutes;
  }
  if (patch.subagentProvider !== undefined) {
    if (typeof patch.subagentProvider !== "string" || !patch.subagentProvider.trim()) throw new Error("subagentProvider 必须是非空字符串");
    next.subagentProvider = patch.subagentProvider.trim();
  }
  writeAtomic(path, next);
  return next;
}

/** Remove the preset file; returns whether it existed. */
export function clearPreset(path = presetPath()) {
  if (!existsSync(path)) return false;
  unlinkSync(path);
  return true;
}