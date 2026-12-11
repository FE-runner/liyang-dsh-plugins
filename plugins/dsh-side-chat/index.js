/**
 * Host half of the Side chat bundle.
 *
 * Exposes one authenticated HTTP endpoint (`POST /dsh-side-chat/api/detach`)
 * that detaches a newly forked side-chat Session from its Workspace so the
 * side chat inherits the parent's history without cluttering the left sidebar.
 */
import { detachSessionFromWorkspaces } from './lib/detach.js'

/** Bundle id, matching the `id` the Client module registers under. */
export const name = 'dsh-side-chat'

/** No hard Host service requirement; the detach route mounts when Web is up. */
export const inject = []

/** Route prefix of the bundle's Host API. */
const ROUTE = '/dsh-side-chat/api'

function json(res, status, payload) {
  const body = JSON.stringify(payload)
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' })
  res.end(body)
}

async function readJsonBody(req) {
  const chunks = []
  for await (const chunk of req) chunks.push(chunk)
  const text = Buffer.concat(chunks).toString('utf8')
  return text === '' ? {} : JSON.parse(text)
}

/**
 * Mount the bundle row and register the workspace-detach endpoint when the Web
 * server and connection guard are present.
 * @param {object} ctx - Cordis Host context.
 * @returns {void}
 */
export function apply(ctx) {
  ctx.inject(['webServer', 'connection', 'workspaceRegistry'], (web) => {
    web.effect(
      () => web.webServer.register({
        kind: 'prefix',
        path: ROUTE,
        handler: async (req, res) => {
          if (web.connection.requestRejection(req) !== undefined) {
            json(res, 403, { ok: false, error: 'forbidden' })
            return
          }
          if (req.method !== 'POST') {
            json(res, 405, { ok: false, error: 'method not allowed' })
            return
          }
          const method = new URL(req.url ?? '/', 'http://dsh.internal').pathname.slice(ROUTE.length + 1)
          if (method !== 'detach') {
            json(res, 404, { ok: false, error: `unknown method ${method}` })
            return
          }
          let body
          try {
            body = await readJsonBody(req)
          } catch (_invalidJson) {
            json(res, 400, { ok: false, error: 'invalid json body' })
            return
          }
          if (typeof body?.sessionId !== 'string' || body.sessionId.trim() === '') {
            json(res, 400, { ok: false, error: 'sessionId is required' })
            return
          }
          try {
            const detached = await detachSessionFromWorkspaces(web.workspaceRegistry, body.sessionId)
            json(res, 200, { ok: true, value: { detached } })
          } catch (error) {
            json(res, 500, { ok: false, error: error instanceof Error ? error.message : String(error) })
          }
        },
      }),
      'dsh-side-chat: detach route',
    )
  })
}
