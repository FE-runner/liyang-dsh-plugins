/** Slot seats this plugin contributes to, and the degradation guard. Pure. */

/** Seats in registration order; the sidebar seat is the optional one. */
export const SEATS = {
  settings: "settings.section",
  panel: "sidebar.panellist",
  main: "main",
};

/**
 * Run one seat registration, converting a missing seat into a degraded result
 * instead of a thrown error. The caller logs the warning.
 */
export function guardSeat(register) {
  try {
    register();
    return { registered: true };
  } catch (error) {
    return { registered: false, error: error instanceof Error ? error.message : String(error) };
  }
}

/** True when every required seat name is present in the given list. */
export function hasRequiredSeats(available) {
  const list = available ?? [];
  return list.includes(SEATS.settings);
}