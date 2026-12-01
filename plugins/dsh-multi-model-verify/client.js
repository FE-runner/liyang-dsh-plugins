window.__ModuleLoader__.load({
  id: '@lyhx/dsh-multi-model-verify',
  factory(require) {
    const React = require('react');
    const h = React.createElement;

    const ROLES = [
      { key: 'analyst1', label: '分析员 1' },
      { key: 'analyst2', label: '分析员 2' },
      { key: 'reviewer', label: '审核员' },
    ];
    const EFFORTS = ['', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
    const EFFORT_PATTERN = /^[a-z][a-z0-9_-]*$/;

    const style = {
      root: { display: 'grid', gap: '16px', maxWidth: '620px', fontSize: '13px', lineHeight: '1.5' },
      hint: { color: 'var(--dsw-alias-text-secondary, #6b7280)', margin: 0 },
      card: {
        display: 'grid',
        gap: '10px',
        padding: '14px',
        border: '1px solid var(--dsw-alias-border-default, #d1d5db)',
        borderRadius: '10px',
      },
      roleHead: { display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: '8px' },
      roleName: { fontWeight: 600 },
      row: { display: 'grid', gridTemplateColumns: '1fr 1fr 104px', gap: '8px' },
      field: { display: 'grid', gap: '4px' },
      fieldLabel: { fontSize: '11px', color: 'var(--dsw-alias-text-secondary, #6b7280)' },
      control: {
        font: 'inherit',
        padding: '6px 8px',
        color: 'inherit',
        background: 'var(--dsw-alias-bg-input, transparent)',
        border: '1px solid var(--dsw-alias-border-default, #d1d5db)',
        borderRadius: '8px',
        minWidth: 0,
      },
      actions: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' },
      primary: {
        font: 'inherit',
        fontWeight: 600,
        padding: '7px 16px',
        color: 'var(--dsw-alias-text-on-brand, #fff)',
        background: 'var(--dsw-alias-bg-brand, #247bbf)',
        border: 'none',
        borderRadius: '8px',
        cursor: 'pointer',
      },
      secondary: {
        font: 'inherit',
        padding: '7px 14px',
        color: 'inherit',
        background: 'transparent',
        border: '1px solid var(--dsw-alias-border-default, #d1d5db)',
        borderRadius: '8px',
        cursor: 'pointer',
      },
      warn: { color: 'var(--dsw-alias-text-warning, #b45309)', margin: 0 },
      error: { color: 'var(--dsw-alias-text-danger, #b91c1c)', margin: 0 },
      ok: { color: 'var(--dsw-alias-text-success, #15803d)', margin: 0 },
      mono: { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: '12px', wordBreak: 'break-all' },
    };

    /** Split a stored route `provider/model[:effort]` into editable parts. */
    function splitRole(text) {
      const raw = typeof text === 'string' ? text.trim() : '';
      const slash = raw.indexOf('/');
      if (slash <= 0 || slash === raw.length - 1) return { provider: '', model: '', effort: '' };
      const provider = raw.slice(0, slash).trim();
      let rest = raw.slice(slash + 1).trim();
      let effort = '';
      const colon = rest.lastIndexOf(':');
      if (colon > 0) {
        const suffix = rest.slice(colon + 1).trim();
        if (EFFORT_PATTERN.test(suffix)) {
          effort = suffix;
          rest = rest.slice(0, colon).trim();
        }
      }
      return { provider, model: rest, effort };
    }

    /** Compose editable parts back into the stored route form. */
    function joinRole(part) {
      const provider = part.provider.trim();
      const model = part.model.trim();
      if (!provider || !model) return '';
      return part.effort ? `${provider}/${model}:${part.effort}` : `${provider}/${model}`;
    }

    function draftOf(preset) {
      const draft = {};
      for (const role of ROLES) draft[role.key] = splitRole(preset?.[role.key]);
      draft.timeoutMinutes = typeof preset?.timeoutMinutes === 'number' ? String(preset.timeoutMinutes) : '';
      return draft;
    }

    function warningsOf(draft) {
      const out = [];
      const a1 = draft.analyst1;
      const a2 = draft.analyst2;
      const reviewer = draft.reviewer;
      if (a1.provider && a2.provider && a1.provider === a2.provider && a1.model === a2.model) {
        out.push('两位分析员是同一个 provider/model（思考强度可以不同）：盲评只能发现表述差异，不能消除同模型盲点。');
      }
      for (const [name, part] of [['分析员 1', a1], ['分析员 2', a2]]) {
        if (reviewer.provider && reviewer.provider === part.provider && reviewer.model === part.model) {
          out.push(`审核员与${name}使用同一模型，裁决可能偏向该模型的结论。`);
        }
      }
      return out;
    }

    async function call(method, body, signal) {
      const base = document.baseURI.replace(/[?#].*$/, '').replace(/[^/]*$/, '');
      const url = new URL(`dsh-multi-model-verify/api/${method}`, base);
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(body ?? {}),
        ...(signal ? { signal } : {}),
      });
      const payload = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
      if (!payload.ok) throw new Error(payload.error ?? `HTTP ${res.status}`);
      return payload.value;
    }

    function Control(props) {
      return h('select', { ...props, style: style.control });
    }

    function SettingsPage() {
      const [phase, setPhase] = React.useState('loading');
      const [draft, setDraft] = React.useState(undefined);
      const [routes, setRoutes] = React.useState([]);
      const [path, setPath] = React.useState('');
      const [saving, setSaving] = React.useState(false);
      const [status, setStatus] = React.useState(undefined);
      const [error, setError] = React.useState(undefined);

      const applyValue = React.useCallback((value) => {
        setDraft(draftOf(value.preset));
        setRoutes(Array.isArray(value.routes) ? value.routes : []);
        setPath(typeof value.path === 'string' ? value.path : '');
      }, []);

      const refresh = React.useCallback(async () => {
        setPhase('loading');
        setError(undefined);
        try {
          applyValue(await call('get'));
          setPhase('ready');
        } catch (failure) {
          setError(failure.message);
          setPhase('failed');
        }
      }, [applyValue]);

      React.useEffect(() => { refresh(); }, [refresh]);

      const edit = (key, field, value) => {
        setDraft((current) => (field === null
          ? { ...current, [key]: value }
          : { ...current, [key]: { ...current[key], [field]: value } }));
        setStatus(undefined);
      };

      const save = async (event) => {
        event.preventDefault();
        setSaving(true);
        setError(undefined);
        setStatus(undefined);
        try {
          const patch = {};
          for (const role of ROLES) patch[role.key] = joinRole(draft[role.key]);
          const minutes = draft.timeoutMinutes.trim();
          if (minutes) {
            const value = Number(minutes);
            if (!Number.isFinite(value) || value <= 0) throw new Error('时间预算必须是正数（分钟）');
            patch.timeoutMinutes = value;
          }
          applyValue(await call('set', { patch }));
          setStatus('已保存。下一次调用 multi_model_verify 时生效。');
        } catch (failure) {
          setError(failure.message);
        } finally {
          setSaving(false);
        }
      };

      const clear = async () => {
        setSaving(true);
        setError(undefined);
        setStatus(undefined);
        try {
          applyValue(await call('clear'));
          setStatus('预设已清空：三个角色将回退到本会话当前模型，分析员 2 会自动挑一个不同的模型。');
        } catch (failure) {
          setError(failure.message);
        } finally {
          setSaving(false);
        }
      };

      if (phase === 'loading') return h('p', { style: style.hint }, '正在读取预设…');
      if (phase === 'failed') {
        return h('div', { style: style.root },
          h('p', { style: style.error, role: 'alert' }, `读取失败：${error}`),
          h('button', { type: 'button', style: style.secondary, onClick: refresh }, '重试'),
        );
      }

      const providers = [...new Set([...routes.map((route) => route.provider), ...ROLES.map((role) => draft[role.key].provider).filter(Boolean)])];
      const modelsOf = (provider) => {
        const known = routes.filter((route) => route.provider === provider).map((route) => route.model);
        return [...new Set(known)];
      };
      const warnings = warningsOf(draft);

      return h('form', { style: style.root, onSubmit: save },
        h('p', { style: style.hint },
          '两个分析员拿到同一份任务独立分析，审核员在匿名标签下裁决。路由写成 provider/model，可选思考强度。'),
        ...ROLES.map((role) => {
          const part = draft[role.key];
          const models = modelsOf(part.provider);
          const modelOptions = part.model && !models.includes(part.model) ? [part.model, ...models] : models;
          return h('div', { key: role.key, style: style.card },
            h('div', { style: style.roleHead },
              h('span', { style: style.roleName }, role.label),
              h('span', { style: style.hint }, joinRole(part) || '未设置，将回退'),
            ),
            h('div', { style: style.row },
              h('label', { style: style.field },
                h('span', { style: style.fieldLabel }, '供应商'),
                h(Control, {
                  value: part.provider,
                  onChange: (event) => edit(role.key, 'provider', event.target.value),
                  'aria-label': `${role.label}供应商`,
                },
                  h('option', { value: '' }, '（未设置）'),
                  ...providers.map((provider) => h('option', { key: provider, value: provider }, provider)),
                ),
              ),
              h('label', { style: style.field },
                h('span', { style: style.fieldLabel }, '模型'),
                h(Control, {
                  value: part.model,
                  onChange: (event) => edit(role.key, 'model', event.target.value),
                  'aria-label': `${role.label}模型`,
                },
                  h('option', { value: '' }, '（未设置）'),
                  ...modelOptions.map((model) => h('option', { key: model, value: model }, model)),
                ),
              ),
              h('label', { style: style.field },
                h('span', { style: style.fieldLabel }, '思考强度'),
                h(Control, {
                  value: part.effort,
                  onChange: (event) => edit(role.key, 'effort', event.target.value),
                  'aria-label': `${role.label}思考强度`,
                },
                  ...EFFORTS.map((effort) => h('option', { key: effort || 'default', value: effort }, effort || '（默认）')),
                ),
              ),
            ),
          );
        }),
        h('label', { style: { ...style.field, maxWidth: '220px' } },
          h('span', { style: style.fieldLabel }, '单次调用时间预算（分钟）'),
          h('input', {
            type: 'number',
            min: '1',
            step: '1',
            value: draft.timeoutMinutes,
            placeholder: '10',
            style: style.control,
            onChange: (event) => edit('timeoutMinutes', null, event.target.value),
          }),
        ),
        warnings.length ? h('div', null, ...warnings.map((line, index) => h('p', { key: index, style: style.warn }, `警告：${line}`))) : null,
        h('div', { style: style.actions },
          h('button', { type: 'submit', style: style.primary, disabled: saving }, saving ? '保存中…' : '保存'),
          h('button', { type: 'button', style: style.secondary, disabled: saving, onClick: clear }, '清空预设'),
          h('button', { type: 'button', style: style.secondary, disabled: saving, onClick: refresh }, '重新读取'),
        ),
        status ? h('p', { style: style.ok, role: 'status' }, status) : null,
        error ? h('p', { style: style.error, role: 'alert' }, error) : null,
        path ? h('p', { style: style.hint }, '预设文件：', h('code', { style: style.mono }, path)) : null,
        h('p', { style: style.hint },
          '这里与 multi_model_verify_preset 工具读写同一份预设；工具仍可用，页面保存后会立即反映。'),
      );
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section',
          id: 'multi-model-verify',
          order: 40,
          label: () => '多模型验证',
        }, SettingsPage));
      },
    };
  },
});