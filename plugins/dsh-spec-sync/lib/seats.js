/** Slot seats this plugin contributes to. Pure: no browser, no host services. */

/**
 * Seat names, in registration order. This module is the single source of truth
 * for the names: `client.js` is a browser bundle that cannot import it, so
 * `tests/seats.test.mjs` checks that every name here appears there (drift guard).
 */
export const SEATS = {
  settings: "settings.section",
  panel: "sidebar.panellist",
  main: "main",
};

/** Seats the plugin can live without. */
export const OPTIONAL_SEATS = [SEATS.panel, SEATS.main];