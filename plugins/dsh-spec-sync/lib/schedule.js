/** In-host schedule decisions. Pure: no timers, no I/O. */

export const DEFAULT_SCHEDULE = { enabled: false, intervalHours: 24 };
export const TICK_MS = 60 * 60 * 1000;

/** Shape a stored schedule, falling back to defaults for missing or unusable values. */
export function normalizeSchedule(raw) {
  const intervalHours = Number(raw?.intervalHours);
  return {
    enabled: raw?.enabled === true,
    intervalHours: Number.isFinite(intervalHours) && intervalHours > 0 ? intervalHours : DEFAULT_SCHEDULE.intervalHours,
  };
}

/**
 * Whether one project should run now.
 * `running` means a job for that project is already in flight.
 */
export function shouldTrigger({ schedule, lastSuccessAt, now = Date.now(), running = false } = {}) {
  const { enabled, intervalHours } = normalizeSchedule(schedule);
  if (!enabled) return { run: false, reason: "disabled" };
  if (running) return { run: false, reason: "running" };
  const last = Date.parse(lastSuccessAt ?? "");
  if (!Number.isFinite(last)) return { run: true, reason: "never-ran" };
  const elapsed = now - last;
  if (elapsed < intervalHours * 3600 * 1000) return { run: false, reason: "not-due" };
  return { run: true, reason: "due" };
}

/** State after a successful apply run: only apply-mode success counts. */
export function recordSuccess(state, { project, at, counts } = {}) {
  const projects = { ...(state?.projects ?? {}) };
  projects[project] = { lastSuccessAt: at, counts: counts ?? null };
  return { ...state, projects };
}

/** Read the last success of one project, if any. */
export function lastSuccessOf(state, project) {
  return state?.projects?.[project]?.lastSuccessAt;
}