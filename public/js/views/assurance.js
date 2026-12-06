// Auditor workspace: is the evidence genuine, and do the controls work?
import { html, icon, api, toast, ago, copyText, scoreColor } from '../ui.js';
import { state } from '../app.js';

const STC = { pass: 'var(--ok)', resolved: '#7dd3fc', accepted: 'var(--a1)', fail: 'var(--crit)' };

export async function render(el) {
  el.innerHTML = String(html`<div class="card pad empty"><div class="spinner" style="margin:0 auto 12px"></div>Verifying evidence…</div>`);
  const load = () => Promise.all([api('/api/ledger/verify'), api(`/api/projects/${state.projectId}/controls`)]);
  let [ver, ctl] = await load();

  const draw = () => {
    const s = ver.signed || {};
    const t = ctl.tally || {};
    const applicable = (t.pass || 0) + (t.resolved || 0) + (t.accepted || 0) + (t.fail || 0);
    const effective = (t.pass || 0) + (t.resolved || 0);
    const statement = ctl.scanned
      ? `Based on ${applicable} automated control tests run ${s.ts ? `on ${new Date(ctl.controls[0]?.testedAt || s.ts).toLocaleString('en-IN')}` : ''} against ${ctl.project} (Niyam rule pack ${ctl.packVersion}), ${n(effective, 'control is', 'controls are')} operating effectively, ${n(t.fail || 0, 'is', 'are')} failing and ${n(t.accepted || 0, 'is', 'are')} accepted with a documented justification. ` +
        `Evidence is held in a hash-chained ledger of ${ver.checked} entries, anchored by Signed Tree Head #${s.size ?? '–'} (Merkle root ${String(s.root || '').slice(0, 16)}…, Ed25519 key ${s.keyId || '–'}). ` +
        `The chain and signatures ${ver.ok ? 'verified successfully' : 'FAILED verification'} at ${new Date().toLocaleString('en-IN')}.`
      : 'Run a scan before drafting an attestation.';
    el.innerHTML = String(html`
    <div class="stack" style="gap:20px">
      <div class="readonly">${icon('eye')}Read-only workspace. Auditors verify and export evidence; they cannot change findings, apply fixes or edit the ledger.</div>
      <section class="assure">
        <div class="card pad stack">
          <div class="row"><h3>Evidence integrity</h3><div class="spacer"></div><span class="chip ${ver.ok ? 'st-ok' : 'sev-critical'}"><span class="dot"></span>${ver.ok ? 'verified' : 'tampering detected'}</span></div>
          <div class="checks">
            ${check(!ver.brokenAt, 'Hash chain intact', ver.brokenAt ? `Broken at entry #${ver.brokenAt}: ${ver.reason}` : `${ver.checked} entries, each linked to the SHA-256 of the one before`)}
            ${check(s.signatureValid && !s.badSignatures, 'Ed25519 signatures valid', s.keyId ? `${s.checkpoints} signed tree heads · key ${s.keyId}` : 'No signed checkpoint yet')}
            ${check(s.rootMatches, 'Merkle root matches signed tree head', s.rootMatches ? `Tree size ${s.size} · RFC 9162 Merkle tree` : `Content no longer matches what was signed${s.firstBadCheckpoint ? ` (first mismatch at checkpoint ${s.firstBadCheckpoint})` : ''}`)}
          </div>
          <div class="stack" style="gap:6px">
            <div class="eyebrow">Latest signed tree head</div>
            <div class="hash">root ${s.root || '—'}</div>
            <div class="muted" style="font-size:12px">signed ${s.ts ? ago(s.ts) : '—'} · ${s.unsignedTail ? `${s.unsignedTail} unsigned entries` : 'no unsigned entries'}</div>
          </div>
          <div class="row wrap">
            <button class="btn" id="again">${icon('reset')}Verify again</button>
            <a class="btn primary" href="/api/ledger/export" download>${icon('download')}Download evidence bundle</a>
          </div>
          <div class="snippet"><pre class="code">node bin/niyam.js verify niyam-evidence-bundle.json</pre><button class="btn sm copy" id="cp1">${icon('copy')}Copy</button></div>
          <div class="muted" style="font-size:12.5px">Re-verify offline, with no access to Niyam's database: the bundle carries the entries, every signed tree head and the public key.</div>
        </div>
        <div class="stack" style="gap:20px">
          <div class="card pad stack">
            <div class="row"><h3>Control tests</h3><div class="spacer"></div><a href="#/controls" class="muted" style="font-size:13px">Open matrix →</a></div>
            ${ctl.scanned ? html`
              <div class="tally">${['pass', 'resolved', 'accepted', 'fail'].map(k => html`<div><b style="color:${STC[k]}">${t[k] || 0}</b><span class="muted" style="font-size:12px;text-transform:capitalize">${k === 'resolved' ? 'Resolved (evidence)' : k === 'fail' ? 'Failing' : k}</span></div>`)}</div>
              <div class="stackbar">${['pass', 'resolved', 'accepted', 'fail'].map(k => (t[k] ? html`<i style="width:${t[k] / applicable * 100}%;background:${STC[k]}" title="${k}: ${t[k]}"></i>` : ''))}</div>
              <div class="muted" style="font-size:12.5px">Readiness <b style="color:${scoreColor(ctl.score)}">${ctl.score}%</b> · ${ctl.controls.length} controls in rule pack ${ctl.packVersion}${t['n/a'] ? ` · ${t['n/a']} not applicable` : ''}</div>`
              : html`<div class="empty">No scan yet.</div>`}
          </div>
          <div class="card pad stack">
            <div class="row"><h3>Attestation draft</h3><div class="spacer"></div><button class="btn sm" id="cp2">${icon('copy')}Copy</button></div>
            <div class="attest">${statement}</div>
          </div>
        </div>
      </section>
    </div>`);
    el.querySelector('#again').addEventListener('click', async e => {
      const btn = e.currentTarget;
      btn.disabled = true;
      try { [ver, ctl] = await load(); draw(); toast(ver.ok ? 'Evidence verified' : 'Tampering detected', ver.ok ? 'ok' : 'err'); }
      catch (err) { toast(err.message, 'err'); btn.disabled = false; }
    });
    el.querySelector('#cp1').addEventListener('click', () => copyText('node bin/niyam.js verify niyam-evidence-bundle.json'));
    el.querySelector('#cp2').addEventListener('click', () => copyText(statement, 'Attestation copied'));
  };
  draw();
}

const n = (k, one, many) => `${k} ${k === 1 ? one : many}`;
const check = (ok, title, sub) => html`<div class="check-row"><span class="${ok ? 'ok' : 'no'}">${icon(ok ? 'check' : 'x')}</span><div><b>${title}</b><small>${sub}</small></div><span class="chip ${ok ? 'st-ok' : 'sev-critical'}">${ok ? 'pass' : 'fail'}</span></div>`;
