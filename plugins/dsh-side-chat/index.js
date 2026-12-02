/**
 * Host half of the Side chat bundle.
 *
 * The feature is entirely browser-side: `client.js` registers the right-Sidebar
 * tab type and the entry points that open it. This module exists so the bundle
 * patch has one row to mount, and it intentionally registers nothing.
 */

/** Bundle id, matching the `id` the Client module registers under. */
export const name = 'dsh-side-chat'

/** No Host service is required for a plugin that only extends the Web page. */
export const inject = []

/**
 * Mount the bundle row.
 *
 * The Client half owns all behaviour; the Host half deliberately stays empty
 * rather than duplicating it behind a second entry point.
 * @returns {void}
 */
export function apply() {}