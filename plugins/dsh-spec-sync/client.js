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

    const style = {
      root: { display: 'grid', gap: '16px', maxWidth: '760px', fontSize: '13px', lineHeight: '1.5' },
      hint: { color: 'var(--dsw-alias-text-secondary, #6b7280)', margin: 0 },
      card: { display: 'grid', gap: '10px', padding: '14px', border: '1px solid var(--dsw-alias-border-default, #d1d5db)', borderRadius: '10px' },
      title: { fontWeight: 600, margin: 0 },
      table: { width: '100%', borderCollapse: 'collapse' },
      th: { textAlign: 'left', fontWeight: 600, padding: '4px 6px', borderBottom: '1px solid var(--dsw-alias-border-default, #d1d5db)' },
      td: { padding: '4px 6px', borderBottom: '1px solid var(--dsw-alias-border-default, #e5e7eb)' },
      control: { font: 'inherit', padding: '4px 6px', color: 'inherit', background: 'transparent', border: '1px solid var(--dsw-alias-border-default, #d1d5db)', borderRadius: '6px', minWidth: 0 },
      row: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' },
      button: { font: 'inherit', padding: '5px 12px', borderRadius: '6px', border: '1px solid var(--dsw-alias-border-default, #d1d5db)', background: 'transparent', color: 'inherit', cursor: 'pointer' },
      primary: { font: 'inherit', fontWeight: 600, padding: '5px 14px', borderRadius: '6px', border: 'none', background: 'var(--dsw-alias-bg-brand, #247bbf)', color: 'var(--dsw-alias-text-on-brand, #fff)', cursor: 'pointer' },
      error: { color: 'var(--dsw-alias-text-danger, #b91c1c)', margin: 0 },
      mono: { fontFamily: 'ui-monospace, SFMono-Regular, monospace' },
    };

    const COLUMNS = [
      ['name', '名称'],
      ['gitlab', 'GitLab 路径'],
      ['ref', '分支'],
      ['kb_id', '知识库编号'],
      ['include', '同步目录'],
      ['enabled', '启用'],
    ];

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
      const [job, setJob] = React.useState(null);
      const [notice, setNotice] = React.useState('');

      const refresh = React.useCallback(async () => {
        try {
          const value = await call('get');
          setState(value);
          setError('');
          const running = value.projects?.[0]?.name;
          if (running) {
            const status = await call('status', { project: running }).catch(() => null);
            if (status && status.state === 'running') setJob(status);
          }
        } catch (cause) {
          setError(cause.message);
        }
      }, []);

      React.useEffect(() => {
        void refresh();
      }, [refresh]);

      // Restore a running job by project name after a page refresh.
      React.useEffect(() => {
        if (!state || job) return undefined;
        let cancelled = false;
        (async () => {
          for (const project of state.projects ?? []) {
            const status = await call('status', { project: project.name }).catch(() => null);
            if (!cancelled && status && status.state === 'running') {
              setJob(status);
              return;
            }
          }
        })();
        return () => {
          cancelled = true;
        };
      }, [state, job]);

      React.useEffect(() => {
        if (!job || job.state !== 'running') return undefined;
        const timer = setInterval(async () => {
          const status = await call('status', { jobId: job.jobId }).catch(() => null);
          if (status) setJob(status.state === 'none' ? null : status);
        }, 1500);
        return () => clearInterval(timer);
      }, [job]);

      const edit = (index, key, value) => {
        setState((current) => {
          const projects = current.projects.map((project, position) => {
            if (position !== index) return project;
            if (key === 'include') return { ...project, include: value.split(',').map((item) => item.trim()).filter(Boolean) };
            if (key === 'kb_id') return { ...project, kb_id: Number(value) };
            return { ...project, [key]: value };
          });
          return { ...current, projects };
        });
      };

      const addProject = () => {
        setState((current) => ({
          ...current,
          projects: [
            ...current.projects,
            { name: '', gitlab: '', ref: 'master', kb_id: 1, include: ['openspec/specs/**'], exclude: [], enabled: true },
          ],
        }));
      };

      const removeProject = (index) => {
        setState((current) => ({ ...current, projects: current.projects.filter((_project, position) => position !== index) }));
      };

      const save = async () => {
        setBusy(true);
        try {
          const value = await call('set', { projects: state.projects, schedule: state.schedule });
          setState(value);
          setNotice('已保存');
          setError('');
        } catch (cause) {
          setError(cause.message);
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
          if (field === 'endpoint') patch.endpoint = state.pendingEndpoint ?? '';
          const value = await call('credentials', patch);
          setState({ ...value, pendingToken: '', pendingKey: '', pendingEndpoint: '' });
          setNotice('凭据已保存');
          setError('');
        } catch (cause) {
          setError(cause.message);
        } finally {
          setBusy(false);
        }
      };

      const clearCredential = async (which) => {
        try {
          setState(await call('clearCredential', { which }));
          setNotice('已清除');
        } catch (cause) {
          setError(cause.message);
        }
      };

      const testConnection = async () => {
        setBusy(true);
        try {
          const result = await call('test');
          setNotice(`GitLab：${result.gitlab.ok ? '成功' : `失败（${result.gitlab.errors.join('；')}）`} ／ Context0：${result.context0.ok ? '成功' : `失败（${result.context0.errors.join('；')}）`}`);
          setError('');
        } catch (cause) {
          setError(cause.message);
        } finally {
          setBusy(false);
        }
      };

      const start = async (apply) => {
        const project = (state.projects ?? []).find((item) => item.enabled !== false);
        if (!project) {
          setError('没有启用的项目');
          return;
        }
        if (apply && !window.confirm('确认写入知识库？内容不一致的文档会被覆盖。')) return;
        setBusy(true);
        try {
          const started = await call('run', { project: project.name, apply });
          setJob({ jobId: started.jobId, project: project.name, state: 'running' });
          setError('');
        } catch (cause) {
          setError(cause.message);
        } finally {
          setBusy(false);
        }
      };

      if (!state) {
        return h('div', { style: style.root }, error ? h('p', { style: style.error }, error) : h('p', { style: style.hint }, '加载中…'));
      }

      return h('div', { style: style.root },
        h('div', {},
          h('h2', { style: style.title }, '规格同步'),
          h('p', { style: style.hint }, '把仓库里的规格文档按内容哈希同步到 Context0 知识库。默认只读，不删除任何文档。'),
          degradedSeats.length > 0
            ? h('p', { style: style.hint }, `以下座位不可用，已降级：${degradedSeats.join('、')}。设置页入口与工具不受影响。`)
            : null,
        ),
        error ? h('p', { style: style.error, role: 'alert' }, error) : null,
        notice ? h('p', { style: style.hint }, notice) : null,

        h('section', { style: style.card },
          h('h3', { style: style.title }, '项目'),
          h('table', { style: style.table },
            h('thead', {}, h('tr', {}, COLUMNS.map(([key, label]) => h('th', { key, style: style.th }, label)), h('th', { style: style.th }, ''))),
            h('tbody', {}, (state.projects ?? []).map((project, index) =>
              h('tr', { key: index },
                h('td', { style: style.td }, h('input', { style: style.control, value: project.name, onChange: (event) => edit(index, 'name', event.target.value) })),
                h('td', { style: style.td }, h('input', { style: style.control, value: project.gitlab, onChange: (event) => edit(index, 'gitlab', event.target.value) })),
                h('td', { style: style.td }, h('input', { style: style.control, value: project.ref, onChange: (event) => edit(index, 'ref', event.target.value) })),
                h('td', { style: style.td }, h('input', { style: style.control, type: 'number', value: project.kb_id, onChange: (event) => edit(index, 'kb_id', event.target.value) })),
                h('td', { style: style.td }, h('input', { style: style.control, value: (project.include ?? []).join(', '), onChange: (event) => edit(index, 'include', event.target.value) })),
                h('td', { style: style.td }, h('input', { type: 'checkbox', checked: project.enabled !== false, onChange: (event) => edit(index, 'enabled', event.target.checked) })),
                h('td', { style: style.td }, h('button', { style: style.button, onClick: () => removeProject(index) }, '删除')),
              ))),
          ),
          h('p', { style: style.hint }, '默认只同步 openspec/specs/**，默认分支 master；changes/ 与 archive/ 恒排除。'),
          h('div', { style: style.row },
            h('button', { style: style.button, onClick: addProject }, '添加项目'),
            h('button', { style: style.button, onClick: testConnection, disabled: busy }, '测试连接'),
            h('button', { style: style.primary, onClick: save, disabled: busy }, '保存'),
          ),
        ),

        h('section', { style: style.card },
          h('h3', { style: style.title }, '凭据（只写不回显）'),
          h('div', { style: style.row },
            h('span', {}, `GitLab Token：${state.credentials.gitlabTokenConfigured ? '已配置' : '未配置'}`),
            h('input', { style: style.control, type: 'password', placeholder: '留空则不修改', value: state.pendingToken ?? '', onChange: (event) => setState({ ...state, pendingToken: event.target.value }) }),
            h('button', { style: style.button, onClick: () => saveCredential('gitlab'), disabled: busy }, '保存'),
            h('button', { style: style.button, onClick: () => clearCredential('gitlab') }, '清除'),
          ),
          h('div', { style: style.row },
            h('span', {}, `Context0 Key：${state.credentials.context0KeyConfigured ? '已配置' : '未配置'}`),
            h('input', { style: style.control, type: 'password', placeholder: '留空则不修改', value: state.pendingKey ?? '', onChange: (event) => setState({ ...state, pendingKey: event.target.value }) }),
            h('button', { style: style.button, onClick: () => saveCredential('context0'), disabled: busy }, '保存'),
            h('button', { style: style.button, onClick: () => clearCredential('context0') }, '清除'),
          ),
          h('div', { style: style.row },
            h('span', {}, 'Endpoint'),
            h('input', { style: style.control, value: state.pendingEndpoint ?? state.credentials.endpoint ?? '', onChange: (event) => setState({ ...state, pendingEndpoint: event.target.value }) }),
            h('button', { style: style.button, onClick: () => saveCredential('endpoint'), disabled: busy }, '保存'),
          ),
          h('p', { style: style.hint }, '凭据存放于 $DSH_HOME/dsh-spec-sync/credentials.json（权限 0600），不会回显。'),
        ),

        h('section', { style: style.card },
          h('h3', { style: style.title }, '执行'),
          h('div', { style: style.row },
            h('button', { style: style.button, onClick: () => start(false), disabled: busy }, '试运行'),
            h('button', { style: style.primary, onClick: () => start(true), disabled: busy }, '执行同步'),
            job ? h('span', { style: style.hint }, `状态：${job.state}${job.total > 0 ? ` · 进度 ${job.processed}/${job.total}（${job.phase ?? ''}）` : ''}${job.counts ? ` · 新增 ${job.counts.add} / 更新 ${job.counts.update} / 未变 ${job.counts.unchanged} / 远端多出 ${job.counts.remoteOnly}` : ''}`) : null,
          ),
          job?.summary ? h('pre', { style: { ...style.hint, whiteSpace: 'pre-wrap' } }, job.summary) : null,
          job?.error ? h('p', { style: style.error }, job.error) : null,
        ),

        h('section', { style: style.card },
          h('h3', { style: style.title }, '定时'),
          state.timerAvailable === false ? h('p', { style: style.hint }, '当前宿主不支持定时（未探测到 timer 服务），定时已禁用。') : null,
          h('div', { style: style.row },
            h('label', {}, h('input', { type: 'checkbox', checked: state.schedule.enabled, onChange: (event) => setState({ ...state, schedule: { ...state.schedule, enabled: event.target.checked } }) }), ' 启用定时'),
            h('span', {}, '间隔'),
            h('input', { style: style.control, type: 'number', min: 1, value: state.schedule.intervalHours, onChange: (event) => setState({ ...state, schedule: { ...state.schedule, intervalHours: Number(event.target.value) } }) }),
            h('span', {}, '小时'),
            h('button', { style: style.primary, onClick: save, disabled: busy }, '保存'),
          ),
          h('p', { style: style.hint }, '按「距上次成功执行超过间隔」补偿触发；宿主未运行时不会执行，也不会补跑历史。只有真正写入的执行才计为「成功」。'),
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

        // The sidebar and main seats are not guaranteed by the host.
        seatGuard(ctx.slots, 'sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: 'dsh-spec-sync',
          order: 9,
          label: () => '规格同步',
        }, ConsolePage));

        seatGuard(ctx.slots, 'main', () => ctx.slots.register({
          name: 'main',
          id: 'dsh-spec-sync-page',
          order: 42,
        }, ConsolePage));
      },
    };
  },
});