/**
 * Structural tests for the Side chat client module.
 *
 * The browser lane is a self-contained script (`window.__ModuleLoader__.load`),
 * so these tests stand up the loader stub, import the module as ESM, and drive
 * the returned factory with a fake `require` and a fake Cordis context. They
 * cover the address round trip and the registrations the plugin must make; they
 * do not prove that the Web page renders, which only the live client can.
 */
import assert from 'node:assert/strict'
import test from 'node:test'

/** One recorded slot registration. */
const registered = []
/** Slot names the module waited for declarations of. */
const waited = []
/** Service names the module waited for. */
const injected = []
/** Every `openResource` call the module made. */
const opened = []
/** Every `fork` and `create` request the module made. */
const forks = []
const creates = []
/** The registered Sidebar tab definition. */
let tabDefinition

const registrations = []
globalThis.window = {
  __ModuleLoader__: {
    load(registration) { registrations.push(registration) },
    create() { throw new Error('not used in tests') },
  },
}

await import('../client.js')

assert.equal(registrations.length, 1, 'the module registers exactly one factory')
assert.equal(registrations[0].id, '@lyhx/dsh-side-chat')

/** Minimal React stand-in: elements are plain records, never mounted. */
const React = {
  Fragment: 'Fragment',
  createElement(type, props, ...children) { return { type, props, children } },
}
/** Optional shared primitive: absent here so the fallback button is exercised. */
function fakeRequire(specifier) {
  if (specifier === 'react') return React
  throw new Error(`unexpected external "${specifier}"`)
}

const moduleFace = registrations[0].factory(fakeRequire)
const { addressOf, parseAddress, ADDRESS_PREFIX, KIND, TAB_ID } = moduleFace.__test

/**
 * Stand up the smallest Client context the plugin body touches.
 * @returns {object} fake context.
 */
function makeContext() {
  const ctx = {
    effect(run) {
      const disposer = run()
      return typeof disposer === 'function' ? disposer : () => {}
    },
    locale: {
      register() { return () => {} },
      bind() { return (key) => key },
    },
    sessions: {
      list: {
        getSnapshot: () => ({
          byId: {
            'session-blank': { cwd: '/tmp/project' },
            'session-named': { cwd: '/tmp/project', displayTitle: '已有标题' },
          },
        }),
      },
      fork: async (request) => { forks.push(request); return 'session-forked' },
      create: async (request) => { creates.push(request); return 'session-created' },
    },
    sidebarRight: {
      openResource(address, options) { opened.push({ address, options }) },
    },
    slots: {
      inject(name, run) { waited.push(name); return ctx.effect(run) },
      register(options) { registered.push(options); return () => {} },
    },
    inject(deps, run) {
      injected.push(...deps)
      return run(ctx)
    },
    resources: { register: () => () => {} },
    sidebarRightTabs: {
      register(definition) { tabDefinition = definition; return () => {} },
    },
  }
  return ctx
}

const ctx = makeContext()
moduleFace.apply(ctx)

/** Empty calls made while wiring must not open anything. */
assert.deepEqual(opened, [], 'apply itself never opens a tab')

test('address round trip preserves the Session id', () => {
  const id = 'session-9b1f'
  assert.equal(addressOf(id), `${ADDRESS_PREFIX}${id}`)
  assert.equal(parseAddress(addressOf(id)), id)
  assert.equal(parseAddress(addressOf('session-a b')), 'session-a b', 'encoded ids round trip')
})

test('parseAddress refuses other protocols, hosts, and shapes', () => {
  for (const value of [
    undefined,
    null,
    42,
    'https://example.com/session/a',
    'dsh-resource://otherchat/session/a',
    `dsh-resource://${KIND}/chat/a`,
    `dsh-resource://${KIND}/session/a/extra`,
    `dsh-resource://${KIND}/session/`,
    'dsh-resource://sidechat/session/%E0%A4%A',
  ]) {
    assert.equal(parseAddress(value), undefined, `refuses ${String(value)}`)
  }
})

test('the module registers every entry point and the tab type', () => {
  const names = registered.map((entry) => entry.name)
  assert.deepEqual(names.sort(), [
    'conversation.composer.dock',
    'conversation.session.header.actions',
    'sidebar.right.pane.tab',
    'sidebar.workspaces.session.menu.item',
    'sidebar.workspaces.session.menu.item',
    'sidechat.conversation',
  ])
  assert.deepEqual(waited.sort(), [
    'conversation.composer.dock',
    'conversation.session.header.actions',
    'sidebar.right.pane.tab',
    'sidebar.workspaces.session.menu.item',
    'sidebar.workspaces.session.menu.item',
    'sidechat.conversation',
  ])
  assert.deepEqual([...new Set(injected)].sort(), ['resources', 'sidebarRightTabs'])
})

test('the tab type owns a resource-shaped kind', () => {
  assert.equal(tabDefinition.id, TAB_ID)
  assert.equal(tabDefinition.kind, KIND)
  assert.equal(tabDefinition.priority, 'extension')
  assert.deepEqual(tabDefinition.patterns, [`${ADDRESS_PREFIX}**`])
  assert.equal(tabDefinition.canOpen(addressOf('session-live')), true)
  assert.equal(tabDefinition.canOpen('dsh-resource://otherchat/session/x'), false)
  assert.equal(tabDefinition.title(addressOf('session-named')), '已有标题')
  assert.equal(tabDefinition.title(addressOf('session-blank')), 'session-blank', 'no title falls back to the id')
})

test('the tab body declares a session-scoped Conversation child', () => {
  const body = registered.find((entry) => entry.name === 'sidebar.right.pane.tab')
  assert.equal(body.key, TAB_ID)
  assert.deepEqual(body.children, { 'sidechat.conversation': { kind: 'single', scope: 'session' } })
})

test('opening a row hosts exactly that Session, never the main view', () => {
  const row = registered.find((entry) => entry.name === 'sidebar.workspaces.session.menu.item' && entry.id === 'side-chat.open')
  row.inject().openAside('session-7')
  assert.deepEqual(opened, [{
    address: addressOf('session-7'),
    options: { kind: KIND, preferNewPane: true },
  }])
})

test('forking a row opens the branch it created', async () => {
  const row = registered.find((entry) => entry.name === 'sidebar.workspaces.session.menu.item' && entry.id === 'side-chat.fork')
  row.inject().forkAside('session-7')
  await Promise.resolve()
  await Promise.resolve()
  assert.deepEqual(forks, [{ sessionId: 'session-7', increaseTitle: true }])
  assert.deepEqual(opened.at(-1), {
    address: addressOf('session-forked'),
    options: { kind: KIND, preferNewPane: true },
  })
})

test('a blank side chat is created in the current Session directory', async () => {
  const dock = registered.find((entry) => entry.name === 'conversation.composer.dock')
  dock.inject().newAside('session-blank')
  await Promise.resolve()
  await Promise.resolve()
  assert.deepEqual(creates, [{ cwd: '/tmp/project' }])
  assert.equal(opened.at(-1).address, addressOf('session-created'))
})

test('a Session without a known directory still gets a blank side chat', async () => {
  const dock = registered.find((entry) => entry.name === 'conversation.composer.dock')
  dock.inject().newAside('session-unknown')
  await Promise.resolve()
  await Promise.resolve()
  assert.deepEqual(creates.at(-1), {}, 'no cwd means the Host default')
})

test('a rejected creation reaches the header action instead of vanishing', async () => {
  // A second context whose creation fails: the header button must be able to
  // show its failure state, so `newAside` may not swallow the rejection.
  const failing = makeContext()
  failing.sessions.create = async () => { throw new Error('session/provider-models-unavailable') }
  moduleFace.apply(failing)
  const header = registered.filter((entry) => entry.name === 'conversation.session.header.actions').at(-1)
  await assert.rejects(header.inject().newAside('session-blank'), /provider-models-unavailable/)
  assert.equal(opened.at(-1).address, addressOf('session-created'), 'no tab opens for a failed creation')
})