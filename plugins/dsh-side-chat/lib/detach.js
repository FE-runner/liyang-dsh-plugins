/**
 * Pure Host helpers for the Side chat bundle.
 *
 * Kept separate from `index.js` so `node --test` can exercise the detach flow
 * directly without standing up a Cordis host or HTTP server.
 */

/**
 * Remove a session from every Workspace that currently lists it so the session
 * stays alive as a normal Side chat without cluttering the left sidebar tree.
 * @param {object | undefined} workspaceRegistry - Host WorkspaceRegistry service.
 * @param {string} sessionId - Session id to detach.
 * @returns {Promise<string[]>} ids of the workspaces the session was detached from.
 */
export async function detachSessionFromWorkspaces(workspaceRegistry, sessionId) {
  if (typeof sessionId !== 'string' || sessionId.trim() === '') {
    throw new Error('sessionId must be a non-empty string')
  }
  if (!workspaceRegistry || typeof workspaceRegistry.list !== 'function') {
    return []
  }
  const detached = []
  for (const workspace of workspaceRegistry.list()) {
    if (Array.isArray(workspace.sessionIds) && workspace.sessionIds.includes(sessionId)) {
      await workspace.detachSession(sessionId)
      detached.push(workspace.id)
    }
  }
  return detached
}
