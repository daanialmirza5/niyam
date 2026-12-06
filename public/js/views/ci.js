import { html, icon, toast } from '../ui.js';
import { state } from '../app.js';

const WORKFLOW = `name: niyam-dpdp
on: [pull_request]
jobs:
  dpdp:
    runs-on: ubuntu-latest
    permissions: { contents: read, security-events: write }
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 22 }
      - run: npx --yes github:YOUR_ORG/niyam scan . --fail-on high --sarif niyam.sarif
      - uses: github/codeql-action/upload-sarif@v3
        if: always()
        with: { sarif_file: niyam.sarif }`;

export async function render(el) {
  const v = state.view;
  const open = v?.findings?.filter(f => f.status === 'open') || [];
  const blocking = open.filter(f => ['critical', 'high'].includes(f.severity));
  el.innerHTML = String(html`
  <div class="stack">
    <div class="card verify ${blocking.length ? 'bad' : 'ok'}">
      <div class="big">${icon(blocking.length ? 'shieldx' : 'shieldok')}</div>
      <div style="flex:1"><h3 style="font-size:17px">${blocking.length ? `This branch would fail the gate: ${blocking.length} critical/high findings` : 'This branch passes the gate'}</h3>
        <div class="muted">Policy: block pull requests that add critical or high DPDP findings. Medium findings are reported as warnings.</div></div>
    </div>
    <div class="two">
      <div class="card pad stack">
        <h3>Run it locally</h3>
        <pre class="code">npm run scan -- ./my-app
npm run scan -- ./my-app --fail-on critical
npm run scan -- ./my-app --json > report.json
npm run scan -- ./my-app --sarif niyam.sarif</pre>
        <p class="muted" style="margin:0">Exit code 1 when a finding at or above <span class="mono">--fail-on</span> is present, so it plugs into any CI. SARIF output shows findings inline on GitHub pull requests.</p>
      </div>
      <div class="card pad stack">
        <div class="row"><h3>GitHub Actions</h3><div class="spacer"></div><button class="btn sm" id="copy">${icon('copy')}Copy</button></div>
        <pre class="code">${WORKFLOW}</pre>
      </div>
    </div>
    <div class="two">
      <div class="card pad stack">
        <div class="row"><h3>AI coding agents (MCP)</h3><div class="spacer"></div><span class="chip">${icon('bot')}Model Context Protocol</span></div>
        <pre class="code">claude mcp add niyam -- node bin/niyam.js mcp</pre>
        <p class="muted" style="margin:0">Agents like Claude Code, Cursor and VS Code Copilot call Niyam while they write code: <span class="mono">dpdp_scan</span> (findings with citations), <span class="mono">dpdp_fix_preview</span> (unified diff, never written), <span class="mono">dpdp_ask</span> (GraphRAG answer) and <span class="mono">dpdp_section</span> (law lookup). JSON-RPC 2.0 over stdio, read-only by design.</p>
      </div>
      <div class="card pad stack">
        <h3>Ask from the terminal</h3>
        <pre class="code">node bin/niyam.js ask "Can we send kids' data to Mixpanel?" --path ./my-app
node bin/niyam.js verify niyam-evidence-bundle.json</pre>
        <p class="muted" style="margin:0">The same GraphRAG engine as the dashboard, and offline verification of a signed evidence bundle (hash chain, Merkle root and Ed25519 signatures).</p>
      </div>
    </div>
    <div class="card pad stack">
      <h3>Why a gate</h3>
      <p class="muted" style="margin:0">Compliance spreadsheets go stale the day they are written. A gate in CI means a new Aadhaar column without encryption, or a phone number in a log line, is caught in review, before it ever reaches production data. The DPO sees the same findings in this dashboard and the evidence ledger records every decision.</p>
    </div>
  </div>`);
  el.querySelector('#copy').addEventListener('click', async () => { try { await navigator.clipboard.writeText(WORKFLOW); toast('Workflow copied', 'ok'); } catch { toast('Copy failed; select the text instead', 'err'); } });
}
