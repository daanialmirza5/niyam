// HTTP load test for a running Niyam server. Writes bench/LOAD.md (local) or bench/LOAD-live.md (remote).
//   node bench/load.js [baseUrl] [concurrency] [secondsPerEndpoint]
//   e.g. node bench/load.js http://localhost:3200 20 10
// Signs in as the auditor demo user (read + ledger verify), then keeps `concurrency`
// requests in flight against each endpoint for the given time and reports latency percentiles.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const BASE = (process.argv[2] || 'http://localhost:3200').replace(/\/$/, '');
const CONC = Number(process.argv[3] || 20);
const SECS = Number(process.argv[4] || 10);
const PASSWORD = process.env.DEMO_PASSWORD || 'Niyam@2026';

const login = await fetch(`${BASE}/api/login`, {
  method: 'POST',
  headers: { 'content-type': 'application/json', 'x-niyam': '1' },
  body: JSON.stringify({ email: 'auditor@niyam.local', password: PASSWORD }),
});
if (!login.ok) throw new Error(`login failed: ${login.status} ${await login.text()}`);
const cookie = login.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
const headers = { cookie };
const projects = await (await fetch(`${BASE}/api/projects`, { headers })).json();
const pid = projects[0]?.id;
if (!pid) throw new Error('no project found; open the dashboard once so the demo project is created');

const endpoints = [
  ['Health check', '/healthz'],
  ['Project list', '/api/projects'],
  ['Project view (findings, scores)', `/api/projects/${pid}`],
  ['Control matrix', `/api/projects/${pid}/controls`],
  ['Knowledge graph', `/api/projects/${pid}/graph`],
  ['Ledger: full hash-chain + Merkle verify', '/api/ledger/verify'],
];

const pct = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
const rows = [];
for (const [name, path] of endpoints) {
  const lat = [];
  let errors = 0;
  const until = performance.now() + SECS * 1000;
  const worker = async () => {
    while (performance.now() < until) {
      const t0 = performance.now();
      try {
        const r = await fetch(BASE + path, { headers });
        await r.arrayBuffer();
        if (!r.ok) errors++;
      } catch { errors++; }
      lat.push(performance.now() - t0);
    }
  };
  const t0 = performance.now();
  await Promise.all(Array.from({ length: CONC }, worker));
  const secs = (performance.now() - t0) / 1000;
  lat.sort((a, b) => a - b);
  const row = { name, path, n: lat.length, rps: lat.length / secs, p50: pct(lat, 50), p95: pct(lat, 95), p99: pct(lat, 99), errors };
  rows.push(row);
  console.log(`${name.padEnd(42)} ${row.rps.toFixed(0).padStart(6)} req/s  p50 ${row.p50.toFixed(1)} ms  p95 ${row.p95.toFixed(1)} ms  p99 ${row.p99.toFixed(1)} ms  errors ${errors}`);
}

const local = /localhost|127\.0\.0\.1/.test(BASE);
const md = `# Niyam HTTP load test

Generated ${new Date().toISOString()} · Node ${process.version} · target ${local ? 'local server (same machine)' : BASE}

${CONC} concurrent clients keep requests in flight against each endpoint for ${SECS} s, signed in as the auditor demo user. Reproduce: \`node bench/load.js ${local ? BASE : '<url>'} ${CONC} ${SECS}\`.

| Endpoint | Requests | Throughput | p50 | p95 | p99 | Errors |
|---|---|---|---|---|---|---|
${rows.map((r) => `| ${r.name} (\`${r.path.replace(pid, ':id')}\`) | ${r.n} | ${r.rps.toFixed(0)} req/s | ${r.p50.toFixed(1)} ms | ${r.p95.toFixed(1)} ms | ${r.p99.toFixed(1)} ms | ${r.errors} |`).join('\n')}

${local
  ? 'Single Node.js process with SQLite (WAL); the load generator runs on the same machine and competes for CPU, so these numbers are a floor for a dedicated server.'
  : 'Measured over the public internet from a client in India, so latency includes the network round trip and TLS. The target is a single Node.js process with SQLite (WAL) on the hosting plan shown in the README.'} The ledger row re-hashes the whole chain and rebuilds the Merkle tree on every request.
`;
const out = fileURLToPath(new URL(local ? './LOAD.md' : './LOAD-live.md', import.meta.url));
writeFileSync(out, md);
console.log('wrote', out);
