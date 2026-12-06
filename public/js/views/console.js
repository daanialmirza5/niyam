// Engineer workspace: CI gate status, hot files, fix queue, AI-agent (MCP) setup.
import { html, icon, api, toast, sevChip, scoreColor, copyText } from '../ui.js';
import { state, can, go, loadView, refreshNavCount } from '../app.js';

const SEVC = { critical: 'var(--crit)', high: 'var(--high)', medium: 'var(--med)', low: 'var(--low)' };

export async function render(el) {
  let busy = false;
  const draw = () => {
    const v = state.view;
    if (!v?.scanned) { el.innerHTML = String(html`<div class="card pad empty"><div class="spinner" style="margin:0 auto 12px"></div>Scanning…</div>`); return; }
    const open = v.findings.filter(f => f.status === 'open');
    const blocking = open.filter(f => f.severity === 'critical' || f.severity === 'high');
    const fixable = open.filter(f => f.fixable);
    const byFile = new Map();
    for (const f of open) { const k = f.file || '(repository-level)'; byFile.set(k, [...(byFile.get(k) || []), f]); }
    const files = [...byFile.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 8);
    const maxN = Math.max(1, ...files.map(f => f[1].length));
    const mcp = JSON.stringify({ mcpServers: { niyam: { command: 'node', args: ['bin/niyam.js', 'mcp'] } } }, null, 2);

    el.innerHTML = String(html`
    <div class="stack" style="gap:20px">
      <section class="console-hero">
        <div class="card stack" style="gap:0">
          <div class="gate ${blocking.length ? 'fail' : 'pass'}">
            <div class="big">${icon(blocking.length ? 'shieldx' : 'shieldok')}</div>
            <div class="stack" style="gap:4px">
              <div class="eyebrow">CI gate · fail-on high</div>
              <h3>${blocking.length ? `Blocking merges: ${blocking.length} critical/high finding${blocking.length > 1 ? 's' : ''}` : 'Passing. Safe to merge.'}</h3>
              <div class="muted" style="font-size:13px">${v.project.name} · readiness <b style="color:${scoreColor(v.score.overall)}">${v.score.overall}%</b> · ${open.length} open · ${fixable.length} with an automatic patch</div>
            </div>
          </div>
          <div style="padding:0 20px 20px" class="stack">
            <div class="progress" aria-hidden="true"><i id="pbar" style="width:${v.score.overall}%"></i></div>
            <div class="row wrap">
              ${can('fix:apply') && fixable.length ? html`<button class="btn primary" id="fixall">${icon('wand')}Apply all ${fixable.length} safe patches</button>` : ''}
              ${can('scan:run') ? html`<button class="btn" id="scan">${icon('scan')}Rescan</button>` : ''}
              ${v.project.source_type === 'sample' && can('demo:reset') ? html`<button class="btn ghost" id="reset">${icon('reset')}Reset demo</button>` : ''}
              <span class="muted" id="fxmsg" style="font-size:12.5px"></span>
            </div>
          </div>
        </div>
        <div class="card pad stack">
          <div class="row"><h3>Hot files</h3><div class="spacer"></div><span class="muted" style="font-size:12.5px">open findings by file</span></div>
          <div class="heat">${files.length ? files.map(([file, fs]) => html`
            <div class="heat-row" data-file="${file}" title="${file}">
              <span class="f">${file}</span>
              <span class="seg" style="width:${Math.max(18, fs.length / maxN * 100)}%">${['critical', 'high', 'medium', 'low'].map(s => { const n = fs.filter(f => f.severity === s).length; return n ? html`<i style="width:${n / fs.length * 100}%;background:${SEVC[s]}"></i>` : ''; })}</span>
              <b>${fs.length}</b>
            </div>`) : html`<div class="empty">${icon('shieldok')}<br>No open findings.</div>`}</div>
        </div>
      </section>

      <section class="two">
        <div class="card pad stack">
          <div class="row"><h3>Fix queue</h3><div class="spacer"></div><a href="#/findings" class="muted" style="font-size:13px">All findings →</a></div>
          <div class="queue">${fixable.length ? fixable.slice(0, 9).map(f => html`
            <div class="qitem" data-id="${f.id}">
              ${sevChip(f.severity)}
              <div style="min-width:0"><div class="t">${f.title}</div><div class="loc">${f.file ? `${f.file}:${f.line}` : 'new file'} · ${f.ruleId}</div></div>
              <button class="btn sm" data-prev="${f.id}">${icon('code')}Patch</button>
            </div>`) : html`<div class="empty">Nothing left to auto-fix. Remaining items need a human decision (see Findings).</div>`}</div>
        </div>
        <div class="card pad stack">
          <div class="row"><h3>Use Niyam from your AI coding agent</h3><div class="spacer"></div><span class="chip">${icon('bot')}MCP</span></div>
          <p class="muted" style="margin:0;font-size:13px">Niyam ships a Model Context Protocol server, so Claude Code, Cursor or VS Code Copilot can check DPDP compliance while they write code. Tools: <span class="mono">dpdp_scan</span>, <span class="mono">dpdp_fix_preview</span>, <span class="mono">dpdp_ask</span>, <span class="mono">dpdp_section</span>. They are read-only, so the agent's own review stays in control.</p>
          <div class="snippet"><pre class="code">${mcp}</pre><button class="btn sm copy" data-copy="mcp">${icon('copy')}Copy</button></div>
          <div class="snippet"><pre class="code">claude mcp add niyam -- node bin/niyam.js mcp</pre><button class="btn sm copy" data-copy="cc">${icon('copy')}Copy</button></div>
          <div class="muted" style="font-size:12.5px">Put the JSON in <span class="mono">.mcp.json</span> (Claude Code) or <span class="mono">.cursor/mcp.json</span> (Cursor). CI setup is on the <a href="#/ci">CI & AI agents</a> page.</div>
        </div>
      </section>
    </div>`);

    el.querySelectorAll('[data-file]').forEach(r => r.addEventListener('click', () => { sessionStorage.setItem('niyam.file', r.dataset.file); go('findings'); }));
    el.querySelectorAll('[data-prev]').forEach(b => b.addEventListener('click', () => { sessionStorage.setItem('niyam.open', b.dataset.prev); sessionStorage.setItem('niyam.fix', '1'); go('findings'); }));
    el.querySelector('[data-copy="mcp"]').addEventListener('click', () => copyText(mcp, 'MCP config copied'));
    el.querySelector('[data-copy="cc"]').addEventListener('click', () => copyText('claude mcp add niyam -- node bin/niyam.js mcp', 'Command copied'));
    el.querySelector('#scan')?.addEventListener('click', e => run(e.currentTarget, () => api(`/api/projects/${state.projectId}/scan`, { method: 'POST' })));
    el.querySelector('#reset')?.addEventListener('click', e => run(e.currentTarget, () => api(`/api/projects/${state.projectId}/reset`, { method: 'POST' }), 'Demo restored'));
    el.querySelector('#fixall')?.addEventListener('click', fixAll);
  };

  async function run(btn, fn, ok) {
    if (busy) return; busy = true;
    btn.disabled = true;
    try { state.view = await fn(); refreshNavCount(); draw(); if (ok) toast(ok, 'ok'); }
    catch (e) { toast(e.message, 'err'); btn.disabled = false; }
    finally { busy = false; }
  }

  // Apply every automatic patch in turn (each one rescans). Never retries the same finding.
  async function fixAll(e) {
    if (busy) return; busy = true;
    const btn = e.currentTarget; btn.disabled = true;
    const tried = new Set(), start = state.view.score.overall;
    let applied = 0;
    try {
      for (;;) {
        const next = state.view.findings.find(f => f.status === 'open' && f.fixable && !tried.has(f.fingerprint));
        if (!next) break;
        tried.add(next.fingerprint);
        const msg = el.querySelector('#fxmsg');
        if (msg) msg.textContent = `Patching ${next.ruleId}…`;
        try { state.view = await api(`/api/projects/${state.projectId}/findings/${next.id}/fix`, { method: 'POST' }); applied++; }
        catch (err) { toast(`${next.ruleId}: ${err.message}`, 'err'); }
        const bar = el.querySelector('#pbar'); if (bar) bar.style.width = `${state.view.score.overall}%`;
      }
      refreshNavCount(); draw();
      toast(`${applied} patches applied: readiness ${start}% → ${state.view.score.overall}%`, 'ok');
    } finally { busy = false; await loadView().catch(() => {}); }
  }

  const onView = () => { if (!busy) draw(); };
  document.addEventListener('niyam:view', onView);
  if (!state.view?.scanned) { const t = setInterval(async () => { await loadView(); if (state.view?.scanned) { clearInterval(t); draw(); } }, 1200); }
  draw();
  return { destroy() { document.removeEventListener('niyam:view', onView); } };
}
