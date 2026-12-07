window.__ModuleLoader__.load({
  id: '@lyhx/dsh-spec-sync',
  factory(require) {
    const React = require('react');
    const h = React.createElement;

    const ROUTE = '/dsh-spec-sync/api';

    async function call(method, body) {
      const response = await fetch(`${ROUTE}/${method}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body ?? {}),
      });
      const payload = await response.json().catch(() => ({}));
      if (!payload.ok) throw new Error(payload.error ?? `HTTP ${response.status}`);
      return payload.value;
    }

    const TEXT_SECONDARY = 'var(--dsw-alias-text-secondary, #6b7280)';
    const BORDER = '1px solid var(--dsw-alias-border-default, #d1d5db)';
    const BORDER_SOFT = '1px solid var(--dsw-alias-border-default, #e5e7eb)';
    const BRAND = 'var(--dsw-alias-bg-brand, #247bbf)';
    const ON_BRAND = 'var(--dsw-alias-text-on-brand, #fff)';
    const DANGER = 'var(--dsw-alias-text-danger, #b91c1c)';

    const style = {
      root: { display: 'grid', gap: '16px', maxWidth: '860px', margin: '0 auto', padding: '4px 2px 32px', fontSize: '13px', lineHeight: 1.55, color: 'inherit' },
      header: { display: 'flex', alignItems: 'flex-start', gap: '12px' },
      headerText: { flex: '1', display: 'grid', gap: '4px', minWidth: 0 },
      title: { margin: 0, fontSize: '18px', lineHeight: 1.3, fontWeight: 650, letterSpacing: '-0.01em' },
      subtitle: { margin: 0, fontSize: '12.5px', color: TEXT_SECONDARY },
      degraded: { margin: 0, fontSize: '12px', color: DANGER },
      card: { display: 'grid', gap: '12px', padding: '16px', border: BORDER, borderRadius: '12px' },
      cardHead: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px' },
      cardHeadText: { flex: '1 1 auto', display: 'grid', gap: '2px', minWidth: 0 },
      cardActions: { display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0, flexWrap: 'nowrap' },
      cardTitleRow: { display: 'inline-flex', alignItems: 'center', gap: '6px' },
      cardTitle: { margin: 0, fontSize: '14px', fontWeight: 600 },
      hint: { margin: 0, fontSize: '12px', color: TEXT_SECONDARY },
      notice: { margin: 0, padding: '8px 12px', border: BORDER, borderRadius: '8px', fontSize: '12.5px', color: TEXT_SECONDARY },
      error: { margin: 0, padding: '8px 12px', border: `1px solid ${DANGER}`, borderRadius: '8px', fontSize: '12.5px', color: DANGER },
      errorText: { margin: 0, fontSize: '12.5px', color: DANGER },
      grid3: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '10px' },
      stack: { display: 'grid', gap: '12px' },
      field: { display: 'grid', gap: '5px', minWidth: 0 },
      fieldWide: { gridColumn: '1 / -1', display: 'grid', gap: '5px', minWidth: 0 },
      options: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '6px', padding: '8px 10px', border: BORDER_SOFT, borderRadius: '8px' },
      option: { display: 'flex', gap: '7px', alignItems: 'center', fontSize: '12px', cursor: 'pointer', minWidth: 0 },
      labelRow: { display: 'inline-flex', alignItems: 'center', gap: '5px', minWidth: 0 },
      label: { fontSize: '12px', color: TEXT_SECONDARY },
      control: { font: 'inherit', width: '100%', boxSizing: 'border-box', padding: '6px 9px', color: 'inherit', background: 'transparent', border: BORDER, borderRadius: '8px', minWidth: 0 },
      inputRow: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'nowrap' },
      projectList: { display: 'grid', gap: '10px' },
      project: { display: 'grid', gap: '10px', padding: '12px', border: BORDER_SOFT, borderRadius: '10px' },
      projectHead: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' },
      projectTitle: { margin: 0, fontSize: '12.5px', fontWeight: 600 },
      row: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' },
      spacer: { flex: '1' },
      button: { font: 'inherit', padding: '5px 12px', borderRadius: '6px', border: BORDER, background: 'transparent', color: 'inherit', cursor: 'pointer', whiteSpace: 'nowrap', flexShrink: 0 },
      primary: { font: 'inherit', fontWeight: 600, padding: '5px 14px', borderRadius: '6px', border: '1px solid transparent', background: BRAND, color: ON_BRAND, cursor: 'pointer', whiteSpace: 'nowrap', flexShrink: 0 },
      dangerButton: { font: 'inherit', padding: '5px 12px', borderRadius: '6px', border: `1px solid ${DANGER}`, background: 'transparent', color: DANGER, cursor: 'pointer', whiteSpace: 'nowrap', flexShrink: 0 },
      empty: { display: 'grid', gap: '8px', justifyItems: 'center', textAlign: 'center', padding: '24px 16px', border: BORDER_SOFT, borderRadius: '10px' },
      badge: { fontSize: '11.5px', padding: '1px 8px', borderRadius: '999px', border: BORDER, color: TEXT_SECONDARY, whiteSpace: 'nowrap' },
      badgeOn: { fontSize: '11.5px', padding: '1px 8px', borderRadius: '999px', border: `1px solid ${BRAND}`, color: BRAND, whiteSpace: 'nowrap' },
      status: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap', fontSize: '12px', color: TEXT_SECONDARY },
      track: { height: '6px', width: '100%', borderRadius: '999px', background: BORDER_SOFT, overflow: 'hidden' },
      fill: { height: '100%', borderRadius: '999px', background: BRAND, transition: 'width .25s ease' },
      counts: { display: 'flex', gap: '6px', flexWrap: 'wrap' },
      chip: { fontSize: '11.5px', padding: '1px 8px', borderRadius: '999px', border: BORDER, color: TEXT_SECONDARY, whiteSpace: 'nowrap' },
      pre: { margin: 0, padding: '10px 12px', border: BORDER_SOFT, borderRadius: '8px', whiteSpace: 'pre-wrap', fontSize: '12px', color: TEXT_SECONDARY, maxHeight: '240px', overflow: 'auto' },
      mono: { fontFamily: 'ui-monospace, SFMono-Regular, monospace' },
      tipWrap: { position: 'relative', display: 'inline-flex', alignItems: 'center' },
      tipIcon: { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: '15px', height: '15px', borderRadius: '999px', border: BORDER, color: TEXT_SECONDARY, fontSize: '10.5px', fontWeight: 600, lineHeight: 1, cursor: 'help', userSelect: 'none', flexShrink: 0 },
      tipBubble: { position: 'fixed', zIndex: 9999, width: '240px', maxWidth: 'calc(100vw - 24px)', padding: '7px 10px', borderRadius: '8px', background: '#1f2937', color: '#f9fafb', fontSize: '11.5px', lineHeight: 1.45, fontWeight: 400, whiteSpace: 'pre-line', overflowWrap: 'anywhere', boxShadow: '0 6px 18px rgba(0,0,0,0.22)', pointerEvents: 'none' },
      toast: { position: 'fixed', top: '18px', left: '50%', transform: 'translateX(-50%)', zIndex: 10000, padding: '8px 16px', borderRadius: '8px', background: '#111827', color: '#f9fafb', fontSize: '12.5px', fontWeight: 500, boxShadow: '0 8px 24px rgba(0,0,0,0.22)', pointerEvents: 'none', whiteSpace: 'nowrap' },
      toastError: { position: 'fixed', top: '18px', left: '50%', transform: 'translateX(-50%)', zIndex: 10000, padding: '8px 16px', borderRadius: '8px', background: DANGER, color: '#fff', fontSize: '12.5px', fontWeight: 500, boxShadow: '0 8px 24px rgba(0,0,0,0.22)', pointerEvents: 'none', maxWidth: 'min(520px, 85vw)', whiteSpace: 'normal' },
    };

    function HelpTip({ text }) {
      const [pos, setPos] = React.useState(null);
      const ref = React.useRef(null);

      const show = () => {
        const rect = ref.current?.getBoundingClientRect?.();
        if (!rect) return;
        const width = Math.min(240, window.innerWidth - 24);
        const left = Math.max(12, Math.min(rect.left + rect.width / 2 - width / 2, window.innerWidth - width - 12));
        const below = rect.top < 96;
        setPos(below
          ? { left: `${left}px`, top: `${rect.bottom + 6}px`, width: `${width}px` }
          : { left: `${left}px`, bottom: `${window.innerHeight - rect.top + 6}px`, width: `${width}px` });
      };

      const hide = () => setPos(null);

      return h('span', {
        ref,
        style: style.tipWrap,
        onMouseEnter: show,
        onMouseLeave: hide,
        onFocus: show,
        onBlur: hide,
        tabIndex: 0,
        role: 'note',
        'aria-label': text,
        title: text,
      },
        h('span', { style: style.tipIcon, 'aria-hidden': 'true' }, '?'),
        pos ? h('span', { style: { ...style.tipBubble, ...pos }, role: 'tooltip' }, text) : null,
      );
    }

    /** Common include patterns; custom patterns can be added per project. */
    const PRESET_INCLUDES = ['openspec/specs/**', 'docs/**', 'README.md', 'AGENTS.md'];

    /** Default project name: last segment of the GitLab path, `.git` stripped. */
    function projectNameOf(gitlab) {
      const raw = String(gitlab ?? '').trim();
      if (!raw) return '';
      let path = raw;
      try {
        path = new URL(raw).pathname;
      } catch {
        // Bare `group/repo` stays as-is.
      }
      const last = path.split('/').filter(Boolean).pop() ?? '';
      return last.replace(/\.git$/i, '');
    }

    // Seats the host did not provide; filled by seatGuard at registration time.
    const degradedSeats = [];

    /**
     * Register one seat, degrading instead of throwing when the host does not
     * provide it. The settings section is required; the other two are optional.
     */
    function seatGuard(slots, name, contribute) {
      try {
        slots.inject(name, contribute);
        return true;
      } catch (error) {
        degradedSeats.push(name);
        console.warn(`[dsh-spec-sync] 座位不可用，已降级：${name}`, error);
        return false;
      }
    }

    function ConsolePage() {
      const [state, setState] = React.useState(null);
      const [error, setError] = React.useState('');
      const [busy, setBusy] = React.useState(false);
      const [jobs, setJobs] = React.useState([]);
      const [notice, setNotice] = React.useState('');
      const [toast, setToast] = React.useState(null);
      const toastTimer = React.useRef(null);

      const showToast = React.useCallback((text, kind = 'ok') => {
        if (toastTimer.current) clearTimeout(toastTimer.current);
        setToast({ text, kind });
        toastTimer.current = setTimeout(() => {
          setToast(null);
          toastTimer.current = null;
        }, 2800);
      }, []);

      React.useEffect(() => () => {
        if (toastTimer.current) clearTimeout(toastTimer.current);
      }, []);

      const refresh = React.useCallback(async () => {
        try {
          const value = await call('get');
          setState(value);
          setError('');
        } catch (cause) {
          setError(cause.message);
        }
      }, []);

      React.useEffect(() => {
        void refresh();
      }, [refresh]);

      // Restore any running jobs by project name after a page refresh.
      React.useEffect(() => {
        if (!state || jobs.length > 0) return undefined;
        let cancelled = false;
        (async () => {
          const restored = [];
          for (const project of state.projects ?? []) {
            const status = await call('status', { project: project.name }).catch(() => null);
            if (!cancelled && status && status.state === 'running') restored.push(status);
          }
          if (!cancelled && restored.length > 0) setJobs(restored);
        })();
        return () => {
          cancelled = true;
        };
      }, [state, jobs.length]);

      const hasRunning = jobs.some((item) => item.state === 'running');
      React.useEffect(() => {
        if (!hasRunning) return undefined;
        const timer = setInterval(async () => {
          const updated = await Promise.all(
            jobs.map(async (item) => {
              if (item.state !== 'running' || !item.jobId) return item;
              const status = await call('status', { jobId: item.jobId }).catch(() => null);
              return status && status.state !== 'none' ? status : item;
            }),
          );
          setJobs(updated);
        }, 1500);
        return () => clearInterval(timer);
      }, [hasRunning, jobs]);

      const edit = (index, key, value) => {
        setState((current) => {
          const projects = current.projects.map((project, position) => {
            if (position !== index) return project;
            if (key === 'gitlab') {
              const name = projectNameOf(value);
              const kb_id = name === project.name ? project.kb_id : null;
              return { ...project, gitlab: value, name, kb_id };
            }
            if (key === 'include') {
              const include = Array.isArray(value)
                ? value
                : value.split(',').map((item) => item.trim()).filter(Boolean);
              return { ...project, include };
            }
            return { ...project, [key]: value };
          });
          return { ...current, projects };
        });
      };

      const addProject = () => {
        setState((current) => ({
          ...current,
          projects: [
            { name: '', gitlab: '', ref: 'master', kb_id: null, include: ['openspec/specs/**'], exclude: [], enabled: true, includeDraft: '' },
            ...current.projects,
          ],
        }));
      };

      const removeProject = (index) => {
        setState((current) => ({ ...current, projects: current.projects.filter((_project, position) => position !== index) }));
      };

      const toggleInclude = (index, pattern) => {
        const project = state.projects[index];
        const include = project.include ?? [];
        const next = include.includes(pattern)
          ? include.filter((item) => item !== pattern)
          : [...include, pattern];
        if (next.length === 0) {
          setNotice('同步目录至少保留一个');
          return;
        }
        edit(index, 'include', next);
      };

      const addInclude = (index) => {
        const project = state.projects[index];
        const pattern = (project.includeDraft ?? '').trim();
        if (!pattern) return;
        const include = project.include ?? [];
        if (include.includes(pattern)) {
          setNotice('该目录已在同步范围');
          return;
        }
        edit(index, 'include', [...include, pattern]);
        edit(index, 'includeDraft', '');
      };

      const save = async () => {
        setBusy(true);
        try {
          const projects = (state.projects ?? []).map(({ includeDraft, ...project }) => project);
          const value = await call('set', { projects, schedule: state.schedule });
          setState(value);
          setNotice('保存成功');
          showToast('保存成功');
          setError('');
        } catch (cause) {
          setError(cause.message);
          showToast(cause.message, 'error');
        } finally {
          setBusy(false);
        }
      };

      const saveCredential = async (field) => {
        setBusy(true);
        try {
          const patch = {};
          if (field === 'gitlab') patch.gitlabToken = state.pendingToken ?? '';
          if (field === 'context0') patch.context0Key = state.pendingKey ?? '';
          if (field === 'endpoint') patch.endpoint = (state.pendingEndpoint ?? state.credentials.endpoint ?? '').trim();
          if (field === 'feishuAppId') patch.feishuAppId = state.pendingFeishuAppId ?? '';
          if (field === 'feishuAppSecret') patch.feishuAppSecret = state.pendingFeishuAppSecret ?? '';
          if (field === 'feishuRootUrl') patch.feishuRootUrl = (state.pendingFeishuRootUrl ?? state.credentials.feishuRootUrl ?? '').trim();
          const value = await call('credentials', patch);
          setState({ ...value, pendingToken: '', pendingKey: '', pendingEndpoint: undefined, pendingFeishuAppId: '', pendingFeishuAppSecret: '', pendingFeishuRootUrl: undefined });
          setNotice('凭据保存成功');
          showToast('凭据保存成功');
          setError('');
        } catch (cause) {
          setError(cause.message);
          showToast(cause.message, 'error');
        } finally {
          setBusy(false);
        }
      };

      const clearCredential = async (which) => {
        try {
          setState(await call('clearCredential', { which }));
          setNotice('已清除');
          showToast('已清除');
        } catch (cause) {
          setError(cause.message);
          showToast(cause.message, 'error');
        }
      };

      const setupFeishu = async () => {
        setBusy(true);
        try {
          const rootUrl = (state.pendingFeishuRootUrl ?? state.credentials.feishuRootUrl ?? '').trim();
          const result = await call('setupFeishu', { rootUrl });
          setNotice(result.message);
          showToast(result.message, result.ok ? 'ok' : 'error');
          if (!result.ok && result.authUrl) {
            setState((current) => ({ ...current, feishuAuthUrl: result.authUrl }));
          } else {
            setState((current) => ({ ...current, feishuAuthUrl: '' }));
          }
          setError('');
        } catch (cause) {
          setError(cause.message);
          showToast(cause.message, 'error');
        } finally {
          setBusy(false);
        }
      };

      const testConnection = async () => {
        setBusy(true);
        try {
          const result = await call('test');
          const parts = [
            `GitLab：${result.gitlab.ok ? '成功' : `失败（${result.gitlab.errors.join('；')}）`}`,
            `Context0：${result.context0.ok ? '成功' : `失败（${result.context0.errors.join('；')}）`}`,
          ];
          if (result.feishu) {
            parts.push(`飞书：${result.feishu.ok ? '成功' : `失败（${result.feishu.errors.join('；')}）`}`);
          }
          setNotice(parts.join(' ／ '));
          setError('');
        } catch (cause) {
          setError(cause.message);
        } finally {
          setBusy(false);
        }
      };

      const start = async (apply) => {
        const targets = (state.projects ?? []).filter((item) => item.enabled !== false && (item.name ?? '').trim() !== '');
        if (targets.length === 0) {
          setError('没有启用的项目');
          return;
        }
        if (apply && !window.confirm(`确认写入 ${targets.length} 个项目的知识库（${targets.map((p) => p.name).join('、')}）？内容不一致的文档会被覆盖。`)) return;
        setBusy(true);
        try {
          const nextJobs = [];
          for (const project of targets) {
            try {
              const started = await call('run', { project: project.name, apply });
              nextJobs.push({ jobId: started.jobId, project: project.name, state: 'running', processed: 0, total: 0 });
            } catch (cause) {
              nextJobs.push({ project: project.name, state: 'failed', error: cause.message });
            }
          }
          setJobs(nextJobs);
          setError('');
        } finally {
          setBusy(false);
        }
      };

      if (!state) {
        return h('div', { style: style.root },
          h('div', { style: style.header },
            h('div', { style: style.headerText },
              h('h2', { style: style.title }, '规格同步'),
              h('p', { style: style.subtitle }, '正在读取配置…'),
            ),
          ),
          error ? h('p', { style: style.error, role: 'alert' }, error) : null,
        );
      }

      const field = (label, control, { wide = false, help = '' } = {}) => h('div', { style: wide ? style.fieldWide : style.field },
        h('span', { style: style.labelRow },
          h('span', { style: style.label }, label),
          help ? h(HelpTip, { text: help }) : null,
        ),
        control,
      );

      const credentialField = ({ label, help, configured, value, onChange, onSave, onClear }) => h('div', { style: style.field },
        h('div', { style: style.labelRow },
          h('span', { style: style.label }, label),
          help ? h(HelpTip, { text: help }) : null,
          h('span', { style: configured ? style.badgeOn : style.badge }, configured ? '已配置' : '未配置'),
        ),
        h('div', { style: style.inputRow },
          h('input', { style: { ...style.control, flex: '1 1 auto' }, type: 'password', placeholder: '留空则不修改', value, onChange }),
          h('button', { style: style.button, onClick: onSave, disabled: busy }, '保存'),
          configured ? h('button', { style: style.dangerButton, onClick: onClear }, '清除') : null,
        ),
      );

      return h('div', { style: style.root },
        h('div', { style: style.header },
          h('div', { style: style.headerText },
            h('h2', { style: style.title }, '规格同步'),
            h('p', { style: style.subtitle }, '按内容哈希把 GitLab 规格文档同步到 Context0 知识库和/或飞书 Wiki；默认只读，不删除任何文档。'),
            degradedSeats.length > 0
              ? h('p', { style: style.degraded, role: 'status' }, `以下座位不可用，已降级：${degradedSeats.join('、')}。设置页入口与工具不受影响。`)
              : null,
          ),
        ),

        error ? h('p', { style: style.error, role: 'alert' }, error) : null,
        notice ? h('p', { style: style.notice, role: 'status' }, notice) : null,
        toast ? h('div', { style: toast.kind === 'error' ? style.toastError : style.toast, role: 'status' }, toast.text) : null,

        h('section', { style: style.card },
          h('div', { style: style.cardHead },
            h('div', { style: style.cardHeadText },
              h('div', { style: style.cardTitleRow },
                h('h3', { style: style.cardTitle }, `项目${(state.projects ?? []).length > 0 ? ` · ${(state.projects ?? []).length}` : ''}`),
                h(HelpTip, { text: '每项对应一个 GitLab 仓库；默认同步 openspec/specs/**，openspec/changes/** 与 **/archive/** 恒排除。' }),
              ),
              h('p', { style: style.hint }, '管理需要同步的仓库与目标知识库。'),
            ),
            h('div', { style: style.cardActions },
              h('button', { style: style.button, onClick: addProject }, '添加项目'),
              h('button', { style: style.button, onClick: testConnection, disabled: busy }, '测试连接'),
            ),
          ),

          (state.projects ?? []).length === 0
            ? h('div', { style: style.empty },
              h('p', { style: style.hint }, '还没有项目，添加一个仓库后即可试运行同步。'),
              h('button', { style: style.primary, onClick: addProject }, '添加第一个项目'),
            )
            : h('div', { style: style.projectList }, (state.projects ?? []).map((project, index) =>
              h('div', { style: style.project, key: index },
                h('div', { style: style.projectHead },
                  h('div', { style: style.cardTitleRow },
                    h('h4', { style: style.projectTitle }, (project.name ?? '').trim() || `项目 ${index + 1}`),
                    h(HelpTip, {
                      text: [
                        '项目名称自动取 GitLab 路径最后一段。',
                        project.kb_id ? `Context0：已关联知识库 #${project.kb_id}。` : 'Context0：保存时自动匹配/新建知识库。',
                        project.feishu?.parent_node_token
                          ? `飞书 Wiki：已关联节点 ${project.feishu.parent_node_token}。`
                          : state.credentials.feishuRootUrl
                            ? '飞书 Wiki：保存时自动匹配/新建飞书节点。'
                            : '飞书 Wiki：未配置默认根链接，不同步。',
                      ].join('\n'),
                    }),
                  ),
                  h('button', { style: style.dangerButton, onClick: () => removeProject(index) }, '删除'),
                ),
                h('div', { style: style.inputRow },
                  h('div', { style: { ...style.field, flex: '1 1 auto' } },
                    h('span', { style: style.labelRow },
                      h('span', { style: style.label }, 'GitLab 路径'),
                      h(HelpTip, { text: '支持完整 http(s) URL 或 group/repo；填完整 URL 会自动按该主机 /api/v4 请求（支持自建 GitLab）。' }),
                    ),
                    h('input', { style: style.control, value: project.gitlab, placeholder: 'http://git.domob-inc.cn/bmc/skills/bmc_skills_market.git', onChange: (event) => edit(index, 'gitlab', event.target.value) }),
                  ),
                  h('div', { style: { ...style.field, width: '130px', flexShrink: 0 } },
                    h('span', { style: style.labelRow },
                      h('span', { style: style.label }, '分支'),
                      h(HelpTip, { text: '读取的 Git 分支名，默认 master。' }),
                    ),
                    h('input', { style: style.control, value: project.ref, onChange: (event) => edit(index, 'ref', event.target.value) }),
                  ),
                ),
                h('div', { style: style.field },
                  h('span', { style: style.labelRow },
                    h('span', { style: style.label }, '同步目录（可多选）'),
                    h(HelpTip, { text: '勾选常用目录或追加自定义 glob；openspec/changes/** 与 **/archive/** 恒排除，至少保留一个。' }),
                  ),
                  h('div', { style: style.options },
                    Array.from(new Set([...PRESET_INCLUDES, ...(project.include ?? [])])).map((pattern) =>
                      h('label', { key: pattern, style: style.option },
                        h('input', { type: 'checkbox', checked: (project.include ?? []).includes(pattern), onChange: () => toggleInclude(index, pattern) }),
                        h('span', { style: style.mono }, pattern),
                      )),
                  ),
                  h('div', { style: style.inputRow },
                    h('input', { style: { ...style.control, flex: '1 1 auto' }, placeholder: '自定义目录，如 docs/**', value: project.includeDraft ?? '', onChange: (event) => edit(index, 'includeDraft', event.target.value) }),
                    h('button', { style: style.button, onClick: () => addInclude(index) }, '添加目录'),
                  ),
                ),
                h('label', { style: { ...style.row, fontSize: '12px', cursor: 'pointer' } },
                  h('input', { type: 'checkbox', checked: project.enabled !== false, onChange: (event) => edit(index, 'enabled', event.target.checked) }),
                  h('span', {}, '启用该项目'),
                ),
              ),
            )),

          h('div', { style: style.row },
            h('span', { style: style.hint }, '修改后点保存写入 projects.json。'),
            h('span', { style: style.spacer }),
            h('button', { style: style.primary, onClick: save, disabled: busy }, busy ? '保存中…' : '保存'),
          ),
        ),

        h('section', { style: style.card },
          h('div', { style: style.cardHeadText },
            h('div', { style: style.cardTitleRow },
              h('h3', { style: style.cardTitle }, '凭据'),
              h(HelpTip, { text: '只写不回显，保存于 $DSH_HOME/dsh-spec-sync/credentials.json（权限 0600）；也可通过 SPEC_SYNC_* 环境变量提供。' }),
            ),
            h('p', { style: style.hint }, '保存后仅显示配置状态，不会回显明文。'),
          ),
          h('div', { style: style.stack },
            credentialField({
              label: 'GitLab Token',
              help: '需要目标 GitLab 仓库的只读权限（read_repository / read_api）。',
              configured: state.credentials.gitlabTokenConfigured,
              value: state.pendingToken ?? '',
              onChange: (event) => setState({ ...state, pendingToken: event.target.value }),
              onSave: () => saveCredential('gitlab'),
              onClear: () => clearCredential('gitlab'),
            }),
            credentialField({
              label: 'Context0 Key',
              help: 'Context0 知识库 API Key，与本机 ctxdb0 配置的 api_key 相同。',
              configured: state.credentials.context0KeyConfigured,
              value: state.pendingKey ?? '',
              onChange: (event) => setState({ ...state, pendingKey: event.target.value }),
              onSave: () => saveCredential('context0'),
              onClear: () => clearCredential('context0'),
            }),
            h('div', { style: style.field },
              h('span', { style: style.labelRow },
                h('span', { style: style.label }, 'Context0 Endpoint'),
                h(HelpTip, { text: 'Context0 服务 API 根地址（不要带尾部 /）；未手动保存时默认读取本机 ~/.ctxdb0/plugin/config.json 当前 profile 的 endpoint。' }),
              ),
              h('div', { style: style.inputRow },
                h('input', { style: { ...style.control, flex: '1 1 auto' }, placeholder: 'http://host:8080', value: state.pendingEndpoint ?? state.credentials.endpoint ?? '', onChange: (event) => setState({ ...state, pendingEndpoint: event.target.value }) }),
                h('button', { style: style.button, onClick: () => saveCredential('endpoint'), disabled: busy }, '保存'),
              ),
            ),
            credentialField({
              label: '飞书 App ID',
              help: '飞书自建应用 App ID（需开通 wiki:wiki、docx:document 与 docx:document.block:convert 权限，并将应用加入目标知识空间）。',
              configured: state.credentials.feishuAppIdConfigured,
              value: state.pendingFeishuAppId ?? '',
              onChange: (event) => setState({ ...state, pendingFeishuAppId: event.target.value }),
              onSave: () => saveCredential('feishuAppId'),
              onClear: () => clearCredential('feishu'),
            }),
            credentialField({
              label: '飞书 App Secret',
              help: '飞书自建应用 App Secret；与 App ID 配合换取 tenant_access_token。',
              configured: state.credentials.feishuAppSecretConfigured,
              value: state.pendingFeishuAppSecret ?? '',
              onChange: (event) => setState({ ...state, pendingFeishuAppSecret: event.target.value }),
              onSave: () => saveCredential('feishuAppSecret'),
              onClear: () => clearCredential('feishu'),
            }),
            h('div', { style: style.field },
              h('span', { style: style.labelRow },
                h('span', { style: style.label }, '默认飞书 Wiki 根链接'),
                h(HelpTip, { text: '直接粘贴飞书知识库页面链接（如 https://xxx.feishu.cn/wiki/wikcnxxxx）；配置后所有项目默认同步到飞书，清空并保存则停用飞书同步。' }),
              ),
              h('div', { style: style.inputRow },
                h('input', { style: { ...style.control, flex: '1 1 auto' }, placeholder: 'https://xxx.feishu.cn/wiki/wikcnxxxx', value: state.pendingFeishuRootUrl ?? state.credentials.feishuRootUrl ?? '', onChange: (event) => setState({ ...state, pendingFeishuRootUrl: event.target.value }) }),
                h('button', { style: style.button, onClick: () => saveCredential('feishuRootUrl'), disabled: busy }, '保存'),
                h('button', { style: style.button, onClick: setupFeishu, disabled: busy }, '一键授权/加成员'),
              ),
              state.feishuAuthUrl
                ? h('p', { style: style.hint },
                  '如需开通应用权限，请前往：',
                  h('a', { href: state.feishuAuthUrl, target: '_blank', rel: 'noreferrer', style: { color: BRAND } }, '打开飞书开放平台权限页'),
                )
                : null,
            ),
          ),
        ),

        h('section', { style: style.card },
          h('div', { style: style.cardHead },
            h('div', { style: style.cardHeadText },
              h('div', { style: style.cardTitleRow },
                h('h3', { style: style.cardTitle }, '执行'),
                h(HelpTip, { text: '试运行只比对 SHA-256 哈希并输出报告；执行同步会上传新增与更新，绝不删除任何文档。' }),
              ),
              h('p', { style: style.hint }, '先试运行确认变更，再执行同步写入知识库。'),
            ),
            h('div', { style: style.cardActions },
              h('button', { style: style.button, onClick: () => start(false), disabled: busy }, '试运行'),
              h('button', { style: style.primary, onClick: () => start(true), disabled: busy }, '执行同步'),
            ),
          ),
          jobs.length > 0
            ? h('div', { style: style.projectList }, jobs.map((item, idx) => {
              const pct = item.total > 0 ? Math.min(100, Math.round((item.processed / item.total) * 100)) : 0;
              return h('div', { style: style.project, key: item.jobId ?? `${item.project}-${idx}` },
                h('div', { style: style.status },
                  h('strong', { style: style.projectTitle }, item.project),
                  h('span', { style: item.state === 'succeeded' ? style.badgeOn : style.badge }, item.state),
                  item.total > 0 ? h('span', {}, `${item.processed}/${item.total} · ${item.phase ?? ''}`) : null,
                ),
                item.total > 0
                  ? h('div', { style: style.track }, h('div', { style: { ...style.fill, width: `${pct}%` } }))
                  : null,
                item.counts
                  ? h('div', { style: style.counts },
                    h('span', { style: style.chip }, `新增 ${item.counts.add}`),
                    h('span', { style: style.chip }, `更新 ${item.counts.update}`),
                    h('span', { style: style.chip }, `未变 ${item.counts.unchanged}`),
                    h('span', { style: style.chip }, `远端多出 ${item.counts.remoteOnly}`),
                  )
                  : null,
                item.summary ? h('pre', { style: style.pre }, item.summary) : null,
                item.error ? h('p', { style: style.errorText }, item.error) : null,
              );
            }))
            : null,
        ),

        h('section', { style: style.card },
          h('div', { style: style.cardHeadText },
            h('div', { style: style.cardTitleRow },
              h('h3', { style: style.cardTitle }, '定时'),
              h(HelpTip, { text: '宿主进程内定时，按「距上次成功执行超过间隔」触发；宿主未运行时不执行也不补跑历史，只有真正写入成功才计为成功。' }),
            ),
            h('p', { style: style.hint }, '按间隔自动同步启用中的项目。'),
          ),
          state.timerAvailable === false
            ? h('p', { style: style.errorText }, '当前宿主不支持定时（未探测到 timer 服务），定时已禁用。')
            : null,
          h('div', { style: style.inputRow },
            h('label', { style: { ...style.row, cursor: 'pointer', flexWrap: 'nowrap' } },
              h('input', { type: 'checkbox', checked: state.schedule.enabled, onChange: (event) => setState({ ...state, schedule: { ...state.schedule, enabled: event.target.checked } }) }),
              h('span', { style: { whiteSpace: 'nowrap' } }, '启用定时'),
            ),
            h('span', { style: { ...style.hint, whiteSpace: 'nowrap' } }, '间隔'),
            h('input', { style: { ...style.control, width: '80px', flexShrink: 0 }, type: 'number', min: 1, value: state.schedule.intervalHours, onChange: (event) => setState({ ...state, schedule: { ...state.schedule, intervalHours: Number(event.target.value) } }) }),
            h('span', { style: { ...style.hint, whiteSpace: 'nowrap' } }, '小时'),
            h('span', { style: style.spacer }),
            h('button', { style: style.button, onClick: save, disabled: busy }, '保存'),
          ),
        ),
      );
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        seatGuard(ctx.slots, 'settings.section', () => ctx.slots.register({
          name: 'settings.section',
          id: 'dsh-spec-sync',
          order: 42,
          label: () => '规格同步',
        }, ConsolePage));
      },
    };
  },
});