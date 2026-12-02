/**
 * Side chat: host another DSH conversation in the right Sidebar.
 *
 * The tab body is the shipped Conversation surface, so the side chat is a real
 * chat: transcript, Composer, Stop. It is bound to the Session the tab address
 * names through a framework `SessionProvider`; this plugin never touches the
 * main view, which is what keeps the current Session uninterrupted.
 *
 * Everything lives in this one module because the browser factory resolves only
 * external module ids: it cannot `require('./lib/…')`.
 */
window.__ModuleLoader__.load({
  id: '@lyhx/dsh-side-chat',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    /** Resource protocol the tab type owns. Also the tab kind. */
    const KIND = 'sidechat'
    /** Implementation identity of the tab type, unique across registrations. */
    const TAB_ID = '@lyhx/dsh-side-chat'
    /** Address prefix of one embedded Session. */
    const ADDRESS_PREFIX = 'dsh-resource://sidechat/session/'
    /** Child Slot this tab body declares for its Conversation occurrence. */
    const CONVERSATION_SLOT = 'sidechat.conversation'
    /** Client locale namespace. */
    const NS = 'sideChat'

    /** Shared menu primitive, when this lane exposes it. */
    let MenuItemButton
    try {
      MenuItemButton = require('@deepseek-ai/dsh-client-ui-primitives').MenuItemButton
    } catch (_absent) {
      MenuItemButton = undefined
    }

    const en = {
      openAside: 'Open in side chat',
      forkAside: 'Branch into side chat',
      newAside: 'Side chat',
      newAsideBusy: 'Opening…',
      newAsideFailed: 'Side chat failed',
      newAsideHint: 'Open a new conversation in the right Sidebar; this one keeps running',
    }
    const zh = {
      openAside: '在右侧栏打开',
      forkAside: '分支到右侧栏',
      newAside: '侧栏聊天',
      newAsideBusy: '正在打开…',
      newAsideFailed: '侧栏创建失败',
      newAsideHint: '在右侧栏开一段新对话，当前这轮不中断',
    }

    const style = {
      root: {
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        minHeight: 0,
        overflow: 'hidden',
      },
      menuItem: {
        display: 'block',
        width: '100%',
        font: 'inherit',
        textAlign: 'left',
        padding: '6px 10px',
        color: 'inherit',
        background: 'transparent',
        border: 'none',
        borderRadius: '6px',
        cursor: 'pointer',
      },
      dockButton: {
        display: 'inline-flex',
        alignItems: 'center',
        gap: '4px',
        font: 'inherit',
        fontSize: '12px',
        padding: '2px 8px',
        color: 'var(--dsw-alias-label-secondary, #5b6472)',
        background: 'transparent',
        border: 'none',
        borderRadius: '6px',
        cursor: 'pointer',
      },
      headerAction: {
        display: 'inline-flex',
        alignItems: 'center',
        gap: '4px',
        font: 'inherit',
        fontSize: '12px',
        lineHeight: '18px',
        fontWeight: 500,
        padding: '2px 10px',
        color: 'var(--dsw-alias-label-primary, #1f2328)',
        background: 'var(--dsw-alias-bg-layer-1, #ffffff)',
        border: '1px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.3))',
        borderRadius: '999px',
        cursor: 'pointer',
        whiteSpace: 'nowrap',
      },
      headerActionHover: {
        color: 'var(--dsw-alias-brand-primary, #247bbf)',
        borderColor: 'var(--dsw-alias-brand-primary, #247bbf)',
        background: 'var(--dsw-alias-bg-layer-2, #eef3f9)',
      },
      headerActionBusy: { cursor: 'progress', opacity: 0.8 },
      headerActionFailed: {
        color: 'var(--dsw-alias-state-error-primary, #b91c1c)',
        borderColor: 'var(--dsw-alias-state-error-primary, #b91c1c)',
        background: 'var(--dsw-alias-bg-layer-1, #ffffff)',
      },
    }

    /**
     * Compose the canonical Sidebar address of one embedded Session.
     * @param {string} sessionId - Session to host.
     * @returns {string} `dsh-resource://` address.
     */
    function addressOf(sessionId) {
      return `${ADDRESS_PREFIX}${encodeURIComponent(sessionId)}`
    }

    /**
     * Read the Session a Sidebar address names.
     * @param {string} value - possible chat address.
     * @returns {string | undefined} the Session id, or undefined for another or malformed resource.
     */
    function parseAddress(value) {
      if (typeof value !== 'string') return undefined
      let url
      try {
        url = new URL(value)
      } catch (_invalidUrl) {
        return undefined
      }
      if (url.protocol !== 'dsh-resource:' || url.hostname.toLowerCase() !== KIND) return undefined
      const parts = url.pathname.split('/').filter(Boolean)
      if (parts.length !== 2 || parts[0] !== 'session') return undefined
      try {
        const sessionId = decodeURIComponent(parts[1])
        return sessionId === '' ? undefined : sessionId
      } catch (_invalidEncoding) {
        return undefined
      }
    }

    /** @param {AbortSignal} signal - tab lifetime. @returns {Promise<void>} resolves on abort. */
    function waitForAbort(signal) {
      if (signal.aborted) return Promise.resolve()
      return new Promise((resolve) => {
        signal.addEventListener('abort', () => { resolve() }, { once: true })
      })
    }

    /**
     * Retain one embedded Session for the lifetime of its tab.
     * @param {object} sessions - Client Sessions service.
     * @returns {object} resource provider for the `sidechat` protocol.
     */
    function sideChatProvider(sessions) {
      return {
        protocol: KIND,
        async *open(resourceAddress, { signal }) {
          const sessionId = parseAddress(resourceAddress)
          if (sessionId === undefined) {
            throw new Error(`dsh-side-chat: invalid chat address "${resourceAddress}"`)
          }
          if (signal.aborted) return
          const reference = sessions.retain(sessionId, { source: 'sideChat', signal })
          try {
            yield { ok: true, value: { sessionId, reference } }
            await waitForAbort(signal)
          } finally {
            reference.release()
          }
        },
      }
    }

    /** Chat is the only View a side chat offers. */
    function FixedChatView(props) {
      return h(React.Fragment, null, props.renderSlot('conversation.session', { view: 'chat' }))
    }

    /**
     * Render the shared Conversation content for the positioned Session.
     * @param {object} props - session-scoped slot props.
     * @returns {object} the Conversation Factory occurrence.
     */
    function ConversationView(props) {
      const session = props.useSession(value => value)
      const summaryBlank = props.useSessions(state => state.byId[props.sessionId]?.blank)
      const active = session.running === true
        || (session.blank !== true && session.awaitingFirstTurn !== true)
      const hero = !active && (session.openState === 'open' || summaryBlank === true)
      const phase = hero ? (session.openState === 'loading' ? 'settling' : 'hero') : 'active'
      return props.renderFactorySlot(
        'conversation.content',
        { variant: 'embedded', phase },
        { slots: { views: FixedChatView } },
      )
    }

    /**
     * Bind the tab's retained Session around its Conversation occurrence.
     * @param {object} props - tab-body slot props.
     * @returns {object | null} the hosted chat, or nothing until the resource opens.
     */
    function TabBody(props) {
      const { tab } = props.useTabInfo()
      const resource = props.useResource(tab.contentId)
      const value = resource?.value
      if (value === undefined) return null
      return h('div', { style: style.root, 'data-side-chat': '' },
        h(props.SessionProvider, { session: value.reference },
          props.renderSlot(CONVERSATION_SLOT, {})))
    }

    /** One menu row, using the shared primitive when that lane provides it. */
    function MenuRow({ onSelect, children }) {
      if (MenuItemButton !== undefined) return h(MenuItemButton, { onSelect }, children)
      return h('button', { type: 'button', role: 'menuitem', style: style.menuItem, onClick: onSelect },
        children)
    }

    /** Session-row action: host the row's Session in the side chat. */
    function OpenAsideRow(props) {
      const [, setMenuOpen] = props.useMenuOpenState()
      return h(MenuRow, {
        onSelect: () => {
          setMenuOpen(false)
          props.openAside(props.sessionId)
        },
      }, props.t('openAside'))
    }

    /** Session-row action: fork the row's Session and host the branch. */
    function ForkAsideRow(props) {
      const [, setMenuOpen] = props.useMenuOpenState()
      return h(MenuRow, {
        onSelect: () => {
          setMenuOpen(false)
          props.forkAside(props.sessionId)
        },
      }, props.t('forkAside'))
    }

    /** Composer-dock action: start a blank side chat in the current Session's directory. */
    function NewAsideButton(props) {
      return h('button', {
        type: 'button',
        style: style.dockButton,
        title: props.t('newAside'),
        onClick: () => { props.newAside(props.sessionId) },
      }, props.t('newAside'))
    }

    /**
     * Header action: the visible way into a blank side chat. It reports its own
     * progress and failure, because a Silent rejection here is indistinguishable
     * from "the button did nothing".
     */
    function SideChatHeaderAction(props) {
      const [phase, setPhase] = React.useState('idle')
      const [hover, setHover] = React.useState(false)
      const label = phase === 'busy'
        ? props.t('newAsideBusy')
        : phase === 'failed' ? props.t('newAsideFailed') : props.t('newAside')
      return h('button', {
        type: 'button',
        style: {
          ...style.headerAction,
          ...(phase === 'idle' && hover ? style.headerActionHover : {}),
          ...(phase === 'busy' ? style.headerActionBusy : {}),
          ...(phase === 'failed' ? style.headerActionFailed : {}),
        },
        title: props.t('newAsideHint'),
        disabled: phase === 'busy',
        onMouseEnter: () => { setHover(true) },
        onMouseLeave: () => { setHover(false) },
        onClick: () => {
          if (phase === 'busy') return
          setPhase('busy')
          Promise.resolve(props.newAside(props.sessionId)).then(
            () => { setPhase('idle') },
            (reason) => {
              console.warn('dsh-side-chat: header action failed', reason)
              setPhase('failed')
            },
          )
        },
      }, label)
    }

    /**
     * Client plugin body.
     * @param {object} ctx - Client root context.
     * @returns {void}
     */
    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'dsh-side-chat: dictionaries')
      const t = ctx.locale.bind(NS)

      /** Open the side chat tab for one Session, without touching the main view. */
      function openAside(sessionId) {
        ctx.sidebarRight.openResource(addressOf(sessionId), {
          kind: KIND,
          preferNewPane: true,
        })
      }

      /** Fork one Session and open the branch beside it. */
      function forkAside(sessionId) {
        void ctx.sessions.fork({ sessionId, increaseTitle: true }).then((childId) => {
          openAside(childId)
        }).catch((reason) => {
          console.warn('dsh-side-chat: fork for the side chat failed', reason)
        })
      }

      /**
       * Create a blank Session in the current directory and open it beside the
       * current one. The Host catalogues it, so it is a real conversation the
       * user can later continue in the main view.
       * @returns {Promise<void>} rejects when creation or opening failed.
       */
      function newAside(sessionId) {
        const cwd = ctx.sessions.list.getSnapshot().byId[sessionId]?.cwd
        return Promise.resolve(ctx.sessions.create(cwd === undefined ? {} : { cwd }))
          .then((created) => { openAside(created) })
      }

      ctx.slots.inject('sidebar.workspaces.session.menu.item', () => ctx.slots.register({
        name: 'sidebar.workspaces.session.menu.item',
        id: 'side-chat.open',
        order: 320,
        inject: () => ({ openAside, t }),
      }, OpenAsideRow))

      ctx.slots.inject('sidebar.workspaces.session.menu.item', () => ctx.slots.register({
        name: 'sidebar.workspaces.session.menu.item',
        id: 'side-chat.fork',
        order: 330,
        inject: () => ({ forkAside, t }),
      }, ForkAsideRow))

      ctx.slots.inject('conversation.composer.dock', () => ctx.slots.register({
        name: 'conversation.composer.dock',
        id: 'side-chat.new',
        order: 10,
        inject: () => ({
          newAside: (sessionId) => {
            void newAside(sessionId).catch((reason) => {
              console.warn('dsh-side-chat: creating a blank side chat failed', reason)
            })
          },
          t,
        }),
      }, NewAsideButton))

      ctx.slots.inject('conversation.session.header.actions', () => ctx.slots.register({
        name: 'conversation.session.header.actions',
        id: 'side-chat.header',
        order: 30,
        inject: () => ({ newAside, t }),
      }, SideChatHeaderAction))

      // The tab registry and the resource service are provided by other rows, so
      // the tab type waits for both instead of assuming this bundle loads last.
      ctx.inject(['resources', 'sidebarRightTabs'], (scope) => {
        scope.effect(() => scope.resources.register(sideChatProvider(scope.sessions)),
          'dsh-side-chat: Sidebar chat resources')
        scope.effect(() => scope.sidebarRightTabs.register({
          id: TAB_ID,
          kind: KIND,
          patterns: [`${ADDRESS_PREFIX}**`],
          priority: 'extension',
          canOpen: address => parseAddress(address) !== undefined,
          title: (address) => {
            const sessionId = parseAddress(address)
            if (sessionId === undefined) return t('newAside')
            const summary = scope.sessions.list.getSnapshot().byId[sessionId]
            return summary?.displayTitle || summary?.title || sessionId
          },
        }), 'dsh-side-chat: Sidebar chat type')
        scope.effect(() => scope.slots.inject('sidebar.right.pane.tab', () => scope.slots.register({
          name: 'sidebar.right.pane.tab',
          key: TAB_ID,
          children: { [CONVERSATION_SLOT]: { kind: 'single', scope: 'session' } },
        }, TabBody)), 'dsh-side-chat: Sidebar chat body')
        scope.effect(() => scope.slots.inject(CONVERSATION_SLOT, () => scope.slots.register({
          name: CONVERSATION_SLOT,
        }, ConversationView)), 'dsh-side-chat: Sidebar Conversation')
      })
    }

    return {
      inject: ['slots', 'locale', 'sessions', 'sidebarRight'],
      apply,
      /** Structural face for `node --test`; the browser lane never reads it. */
      __test: { KIND, TAB_ID, ADDRESS_PREFIX, CONVERSATION_SLOT, addressOf, parseAddress },
    }
  },
})