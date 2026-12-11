import assert from 'node:assert/strict'
import test from 'node:test'

import { detachSessionFromWorkspaces } from '../lib/detach.js'

test('detaches the session from every workspace that lists it', async () => {
  const detachedCalls = []
  const registry = {
    list: () => [
      {
        id: 'ws-a',
        sessionIds: ['s-1', 's-target'],
        async detachSession(id) { detachedCalls.push({ ws: 'ws-a', id }) },
      },
      {
        id: 'ws-b',
        sessionIds: ['s-2'],
        async detachSession(id) { detachedCalls.push({ ws: 'ws-b', id }) },
      },
      {
        id: 'ws-c',
        sessionIds: ['s-target'],
        async detachSession(id) { detachedCalls.push({ ws: 'ws-c', id }) },
      },
    ],
  }

  const detached = await detachSessionFromWorkspaces(registry, 's-target')
  assert.deepEqual(detached, ['ws-a', 'ws-c'])
  assert.deepEqual(detachedCalls, [
    { ws: 'ws-a', id: 's-target' },
    { ws: 'ws-c', id: 's-target' },
  ])
})

test('returns empty list when session is not attached or registry is absent', async () => {
  assert.deepEqual(await detachSessionFromWorkspaces(undefined, 's-1'), [])
  const registry = { list: () => [{ id: 'ws-a', sessionIds: ['s-other'], detachSession: async () => {} }] }
  assert.deepEqual(await detachSessionFromWorkspaces(registry, 's-1'), [])
})

test('rejects missing or blank sessionId', async () => {
  await assert.rejects(detachSessionFromWorkspaces({ list: () => [] }, ''), /non-empty/)
  await assert.rejects(detachSessionFromWorkspaces({ list: () => [] }, '   '), /non-empty/)
  await assert.rejects(detachSessionFromWorkspaces({ list: () => [] }, undefined), /non-empty/)
})
