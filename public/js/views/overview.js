import { html, raw, icon, api, toast, sevChip, scoreColor, ago, timeOf, enableTilt } from '../ui.js';
import { state, can, loadView, go, describe, refreshNavCount } from '../app.js';
import { mountShield } from '../shield.js';

export async function render(el) {
  let shield = null, alive = true, incidents = [];
  api(`/api/projects/${state.projectId}/incidents`).then(r => { incidents = r; const n = el.querySelector('#brk'); if (n) n.innerHTML = String(breachCard(incidents)); }).catch(() => {});
  const draw = (animateFrom) => {
    const v = state.view;
    if (!v?.scanned) {
      el.innerHTML = String(html`<div class="card pad empty"><div class="spinner" style="margin:0 auto 12px"></div>Scanning ${v?.project?.name || ''}…</div>`);
      return;
    }
    const s = v.score.overall;
    const hist = v.history || [];
    const prev = hist.length > 1 ? hist[hist.length - 2].score : null;
    const open = v.findings.filter(f => f.status === 'open');
    const crit = open.filter(f => f.severity === 'critical').length, high = open.filter(f => f.severity === 'high').length;
    const top = open.slice(0, 5);
    el.innerHTML = String(html`
    <div class="stack" style="gap:20px">
      <section class="hero">
        <div class="card score-card">
          <div class="score-main">
            <div class="eyebrow">DPDP readiness · ${v.project.name}</div>
            <div class="score-num"><span id="scoreN">${animateFrom ?? s}</span><small>%</small></div>
            ${prev != null && prev !== s ? html`<div class="score-delta" style="color:${s >= prev ? 'var(--ok)' : 'var(--crit)'}">${s >= prev ? '▲' : '▼'} ${Math.abs(s - prev)} points since the previous scan</div>` : html`<div class="score-delta muted">${open.length} open findings across ${v.score.obligations.filter(o => o.applicable && o.open).length} obligations</div>`}
            <div class="muted" style="font-size:12.5px">Rule pack ${v.packVersion} · scanned ${ago(v.scan.at)} by ${v.scan.by}</div>
            <div class="row wrap">
              ${can('scan:run') ? html`<button class="btn primary" id="scan">${icon('scan')}Scan now</button>` : ''}
              ${crit + high ? html`<button class="btn" id="fixTop">${icon('wand')}Fix top risk</button>` : ''}
              ${v.project.source_type === 'sample' && can('demo:reset') ? html`<button class="btn ghost" id="reset" title="Restore the demo app to its original state">${icon('reset')}Reset demo</button>` : ''}
            </div>
          </div>
          <div id="shieldHost" style="position:absolute;inset:0;pointer-events:none"></div>
        </div>
        <div class="card pad stack">
          <div class="row"><h3>Obligations under the DPDP Act</h3><div class="spacer"></div><span class="chip">weighted</span></div>
          <div class="obl">${v.score.obligations.map(o => html`
            <div class="obl-row" title="${o.citations.join(', ')}">
              <span>${o.label} ${o.open ? html`<span class="dim">· ${o.open} open</span>` : ''}</span>
              <b style="color:${scoreColor(o.score)}">${o.applicable ? o.score : 'n/a'}</b>
              <div class="bar"><i style="width:${o.applicable ? o.score : 0}%;background:${scoreColor(o.score)}"></i></div>
            </div>`)}</div>
        </div>
      </section>

      <section class="kpis">
        <div class="card kpi" data-tilt><div class="eyebrow">Personal data fields</div><div class="v">${v.stats.personalFields}</div><div class="s">${v.stats.highRisk} high-risk · ${v.stats.tables} tables</div></div>
        <div class="card kpi" data-tilt><div class="eyebrow">Open findings</div><div class="v">${open.length}</div><div class="s"><span style="color:var(--crit)">${crit} critical</span> · <span style="color:var(--high)">${high} high</span></div></div>
        <div class="card kpi" data-tilt><div class="eyebrow">Risky data flows</div><div class="v">${v.flows}</div><div class="s">to logs, vendors and plain HTTP</div></div>
        <div class="card kpi" data-tilt><div class="eyebrow">Scan</div><div class="v">${v.stats.ms}<span class="muted" style="font-size:15px"> ms</span></div><div class="s">${v.stats.files} files · ${v.stats.lines.toLocaleString('en-IN')} lines</div></div>
      </section>

      <section class="dpo-band">
        <div class="card pad stack" id="brk">${breachCard(incidents)}</div>
        <div class="card pad stack">
          <div class="row"><h3>Risk decisions</h3><div class="spacer"></div><span class="chip">${icon('scale')}DPO</span></div>
          <div class="row" style="gap:22px"><div><div class="kpi-v">${v.findings.filter(f => f.status === 'accepted').length}</div><div class="muted" style="font-size:12.5px">accepted with justification</div></div>
            <div><div class="kpi-v">${v.findings.filter(f => f.status === 'resolved').length}</div><div class="muted" style="font-size:12.5px">resolved with evidence</div></div></div>
          <div class="muted" style="font-size:12.5px">Every decision is signed into the evidence ledger with your name and note.</div>
        </div>
        <div class="card pad stack">
          <div class="row"><h3>Ask Niyam</h3><div class="spacer"></div><span class="chip">${icon('graph')}GraphRAG</span></div>
          <form id="qa" class="stack" style="gap:8px"><input class="field" name="q" placeholder="What must we tell the Board within 72 hours?" autocomplete="off"><button class="btn sm" type="submit">${icon('send')}Ask</button></form>
        </div>
      </section>

      <section class="two">
        <div class="card pad stack">
          <div class="row"><h3>Top risks</h3><div class="spacer"></div><a href="#/findings" class="muted" style="font-size:13px">All findings →</a></div>
          <div class="top-risks">${top.length ? top.map(f => html`
            <div class="risk" data-id="${f.id}">${sevChip(f.severity)}<span class="t">${f.title}</span><span class="dim mono" style="font-size:11.5px">${f.citations.map(c => c.id).slice(0, 2).join(' · ')}</span></div>`)
            : html`<div class="empty">${icon('shieldok')}<br>No open risks. Keep the CI gate on to stay here.</div>`}</div>
        </div>
        <div class="card pad stack">
          <div class="row"><h3>Readiness over time</h3><div class="spacer"></div><span class="muted" style="font-size:12.5px">${hist.length} scans</span></div>
          ${spark(hist)}
          <div class="row"><h3 style="font-size:14px">Live activity</h3><div class="spacer"></div><span class="chip st-ok"><span class="dot"></span>live</span></div>
          <div class="feed" id="feed">${feedRows()}</div>
        </div>
      </section>
    </div>`);
    enableTilt(el);
    el.querySelector('#qa')?.addEventListener('submit', async e => { e.preventDefault(); const q = e.target.q.value.trim(); if (!q) return; try { const a = await api(`/api/projects/${state.projectId}/ask`, { method: 'POST', body: { question: q } }); state.asks.unshift(a); go('ask'); } catch (err) { toast(err.message, 'err'); } });
    el.querySelectorAll('.risk').forEach(r => r.addEventListener('click', () => { sessionStorage.setItem('niyam.open', r.dataset.id); go('findings'); }));
    el.querySelector('#scan')?.addEventListener('click', e => act(e.currentTarget, () => api(`/api/projects/${state.projectId}/scan`, { method: 'POST' })));
    el.querySelector('#reset')?.addEventListener('click', e => act(e.currentTarget, () => api(`/api/projects/${state.projectId}/reset`, { method: 'POST' }), 'Demo restored'));
    el.querySelector('#fixTop')?.addEventListener('click', () => { const f = open.find(x => x.fixable); if (f) { sessionStorage.setItem('niyam.open', f.id); sessionStorage.setItem('niyam.fix', '1'); } go('findings'); });
    // Shield
    const host = el.querySelector('#shieldHost');
    host.style.left = '45%';
    shield?.destroy();
    mountShield(host, { score: animateFrom ?? s }).then(sh => { if (!alive) return sh.destroy(); shield = sh; sh.setScore(s); });
    if (animateFrom != null && animateFrom !== s) countUp(el.querySelector('#scoreN'), animateFrom, s);
  };

  async function act(btn, fn, okMsg) {
    btn.disabled = true;
    const label = btn.innerHTML;
    btn.innerHTML = '<span class="spinner" style="width:16px;height:16px"></span> Working…';
    btn.closest('.card')?.classList.add('scanbar');
    try { const before = state.view.score.overall; state.view = await fn(); refreshNavCount(); draw(before); if (okMsg) toast(okMsg, 'ok'); }
    catch (e) { toast(e.message, 'err'); btn.disabled = false; btn.innerHTML = label; }
  }

  const onEvent = () => { const f = el.querySelector('#feed'); if (f) f.innerHTML = String(feedRows()); };
  const onView = e => { draw(e.detail.before); };
  document.addEventListener('niyam:event', onEvent);
  document.addEventListener('niyam:view', onView);
  if (!state.view?.scanned) { const t = setInterval(async () => { await loadView(); if (state.view?.scanned) { clearInterval(t); draw(); } }, 1200); }
  draw();
  return { destroy() { alive = false; shield?.destroy(); document.removeEventListener('niyam:event', onEvent); document.removeEventListener('niyam:view', onView); } };
}

function feedRows() {
  if (!state.feed.length) return html`<div><time>—</time><span class="muted">Waiting for activity. Run a scan or apply a fix.</span></div>`;
  return raw(state.feed.slice(0, 30).map(e => String(html`<div><time>${timeOf(e.at)}</time><span>${describe(e)}</span></div>`)).join(''));
}

function spark(hist) {
  if (hist.length < 2) return html`<div class="muted" style="font-size:13px;padding:8px 0">The trend appears after the second scan.</div>`;
  const W = 600, H = 60, n = hist.length;
  const pts = hist.map((h, i) => [i / (n - 1) * W, H - 4 - (h.score / 100) * (H - 8)]);
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');
  return raw(`<svg class="spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Readiness trend">
    <defs><linearGradient id="sg" x1="0" x2="1"><stop offset="0" stop-color="#8b9cff"/><stop offset="1" stop-color="#2dd4bf"/></linearGradient>
    <linearGradient id="sf" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#2dd4bf" stop-opacity=".25"/><stop offset="1" stop-color="#2dd4bf" stop-opacity="0"/></linearGradient></defs>
    <path d="${d} L${W},${H} L0,${H} Z" fill="url(#sf)"/><path d="${d}" fill="none" stroke="url(#sg)" stroke-width="2.5" vector-effect="non-scaling-stroke"/></svg>`);
}

function countUp(node, from, to) {
  if (!node) return;
  const t0 = performance.now(), dur = 1100;
  const step = t => { const k = Math.min(1, (t - t0) / dur); const e = 1 - Math.pow(1 - k, 3); node.textContent = Math.round(from + (to - from) * e); if (k < 1) requestAnimationFrame(step); };
  requestAnimationFrame(step);
}

function breachCard(incidents) {
  const live = incidents.filter(i => i.state !== 'CLOSED');
  const next = live.flatMap(i => i.deadlines || []).filter(d => d.status !== 'met').sort((a, b) => new Date(a.due) - new Date(b.due))[0];
  return html`
    <div class="row"><h3>Breach readiness</h3><div class="spacer"></div><a href="#/breach" class="muted" style="font-size:13px">Breach mode →</a></div>
    ${live.length ? html`<div class="row" style="gap:10px"><span class="chip sev-critical"><span class="dot"></span>${live.length} open incident${live.length > 1 ? 's' : ''}</span>${next ? html`<span class="muted" style="font-size:12.5px">next: ${next.label}</span>` : ''}</div>`
      : html`<div class="row" style="gap:10px"><span class="chip st-ok"><span class="dot"></span>No open incidents</span></div>`}
    <div class="muted" style="font-size:12.5px">Rule 7 clock: inform the Board without delay and file the detailed report within 72 hours. CERT-In: 6 hours for cyber incidents.</div>`;
}