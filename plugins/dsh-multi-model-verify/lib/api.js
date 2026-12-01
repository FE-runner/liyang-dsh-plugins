/** Pure API surface behind the settings page route: no HTTP, no Host services. */

/** A failure the route reports with a specific HTTP status. */
export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

/** Wrap a preset-store failure as a client error instead of an internal one. */
function asClientError(error) {
  if (error instanceof ApiError) return error;
  return new ApiError(400, error instanceof Error ? error.message : String(error));
}

/**
 * Build the operations the settings page calls.
 * @param {object} deps
 * @param {() => Record<string, unknown>} deps.loadPreset
 * @param {(patch: Record<string, unknown>) => Record<string, unknown>} deps.savePreset
 * @param {() => boolean} deps.clearPreset
 * @param {() => string} deps.presetPath
 * @param {() => Promise<readonly { provider: string, model: string }[]>} deps.listRoutes
 */
export function createSettingsApi({ loadPreset, savePreset, clearPreset, presetPath, listRoutes }) {
  return {
    async get() {
      return { preset: loadPreset(), path: presetPath(), routes: await listRoutes() };
    },

    async set(body) {
      const patch = body?.patch;
      if (patch === null || typeof patch !== "object" || Array.isArray(patch)) {
        throw new ApiError(400, "patch 必须是对象");
      }
      try {
        return { preset: savePreset(patch), path: presetPath() };
      } catch (error) {
        throw asClientError(error);
      }
    },

    async clear() {
      try {
        return { cleared: clearPreset(), preset: loadPreset(), path: presetPath() };
      } catch (error) {
        throw asClientError(error);
      }
    },
  };
}