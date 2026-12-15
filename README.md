<div align="center">

# Niyam

### Compliance-as-code for India's DPDP Act, 2023 & DPDP Rules, 2025

**Scan repositories and database schemas for personal data, enforce 19 policy-as-code DPDP rules, preview and apply remediation patches, ask compliance questions grounded by GraphRAG, verify Ed25519-signed Merkle evidence offline, run the 72-hour breach workflow, and connect AI coding agents over MCP.**

[![CI](https://github.com/daanialmirza5/niyam/actions/workflows/ci.yml/badge.svg)](https://github.com/daanialmirza5/niyam/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-171614.svg)](LICENSE)
![Node.js](https://img.shields.io/badge/Node.js-%E2%89%A522.13-3c873a)
![DPDP](https://img.shields.io/badge/DPDP-Act%202023%20%2B%20Rules%202025-2563eb)
![Tests](https://img.shields.io/badge/tests-29%20passing-10b981)
![MCP](https://img.shields.io/badge/MCP-JSON--RPC%202.0-7c3aed)

> Built for **ActTrident AI Hackathon 2026** · Track: **Governance, Risk & Compliance** · Team **Outliers**

**Live demo: [niyam-j5kk.onrender.com](https://niyam-j5kk.onrender.com)** · **[Demo video (4:25)](https://drive.google.com/file/d/1nPXJ3eq4Lbb51XaxtfJIF4-dwpSpRk6i/view?usp=sharing)**
Sign in as `dpo@niyam.local`, `dev@niyam.local` or `auditor@niyam.local` with password `Niyam@2026`, or register a passkey.

</div>

> **Round 2 evidence at a glance**
>
> | What | Where | Result |
> |---|---|---|
> | Demo video | [Google Drive](https://drive.google.com/file/d/1nPXJ3eq4Lbb51XaxtfJIF4-dwpSpRk6i/view?usp=sharing) | 4:25 walkthrough of the live app across all three roles |
> | Working prototype | [Live demo](https://niyam-j5kk.onrender.com) (Docker on Render, `render.yaml`) | 3 role workspaces, 25 views, scan → patch → CI gate → signed evidence |
> | Tests | `npm test`, run on every push by [CI](.github/workflows/ci.yml) | 29 / 29 passing |
> | Detection benchmark | [`bench/RESULTS.md`](bench/RESULTS.md) | 100% recall on Aadhaar, PAN, card, mobile, UPI; 136-field classifier 100% |
> | Throughput | [`bench/RESULTS.md`](bench/RESULTS.md) | 98,000 lines scanned in 2.25 s (43,542 lines/s), offline |
> | HTTP load test | [`bench/LOAD.md`](bench/LOAD.md), [`bench/LOAD-live.md`](bench/LOAD-live.md) | 0 errors; local p95 64–152 ms at 20 concurrent clients |
> | Self-enforcement | [CI](.github/workflows/ci.yml) runs Niyam's own gate on this repo and uploads SARIF | gate fails the build on any `high` finding |
> | Architecture | [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | components, scan / GraphRAG / evidence flows, design patterns, security, scalability |
> | Security model | [Security Model](#security-model) | passkeys, server sessions, CSRF, RBAC, lockout, masking, signed Merkle ledger |
> | Dependencies | `npm audit` | 0 known vulnerabilities (checked 15 Dec 2026) |
> | AI disclosure | [AI Tools Disclosure](#ai-tools-disclosure) | what was AI-assisted and how it was checked |

---

## Contents

- [Why Niyam](#why-niyam)
- [Core Capabilities](#core-capabilities)
- [Role-Based Workspaces](#role-based-workspaces)
- [DPDP Policy Pack (19 Rules)](#dpdp-policy-pack-19-rules)
- [Quick Start](#quick-start)
- [CLI & CI/CD Integration](#cli--cicd-integration)
- [MCP Server for AI Coding Agents](#mcp-server-for-ai-coding-agents)
- [REST API Reference](#rest-api-reference)
- [Configuration & Free / Offline AI](#configuration--free--offline-ai)
- [Testing & Benchmarks](#testing--benchmarks)
- [Deployment](#deployment)
- [Architecture & Project Layout](#architecture--project-layout)
- [Security Model](#security-model)
- [Legal Note](#legal-note)
- [AI Tools Disclosure](#ai-tools-disclosure)
- [License](#license)

---

## Why Niyam

- **Enforceable obligations:** India's DPDP Rules were notified in November 2025, with primary obligations taking effect in **May 2027** (security safeguards, notices, breach reporting, retention, and Data Principal rights).
- **High stakes:** Statutory penalties reach **₹250 crore per breach**. Industry surveys indicate roughly **71% of enterprises struggle to interpret** obligations and only **44%** maintain an accurate inventory of the personal data they process.
- **Code is the source of truth:** Spreadsheets and questionnaires go stale immediately. Real compliance gaps live in source code and schemas—unencrypted Aadhaar columns, personal fields dumped into logs, plain HTTP egress, or children's telemetry routed to third-party analytics SDKs.

---

## Core Capabilities

| Capability | What Niyam Does |
|---|---|
| **Discover** | Parses SQL DDL, Prisma schemas, ORM models (Mongoose, Sequelize, Django, SQLAlchemy), OpenAPI specs, and application code. Detects Aadhaar (Verhoeff checksum), PAN, payment cards (Luhn), UPI IDs, Indian mobile numbers, emails, and 16 personal-data field-name categories. |
| **Map** | Builds an end-to-end data map linking API routes → database tables → logs, third-party vendors (e.g., Mixpanel, Razorpay, Twilio), and plain-HTTP endpoints, automatically flagging children's data flows. |
| **Check** | Evaluates 19 declarative YAML rules (`src/policy/dpdp.rules.yaml`) compiled via the Specification pattern, each tied to sections of the DPDP Act, 2023 and DPDP Rules, 2025. Deterministic rules—never an LLM—decide every compliance verdict. |
| **Fix** | Plans and applies reviewable unified-diff patches: encrypt columns, hash passwords, mask/redact logs, upgrade HTTP to HTTPS, disable child tracking, and scaffold consent records, parental consent, privacy notices, retention jobs, Data Principal rights endpoints, and breach runbooks. |
| **Ask (GraphRAG)** | Hybrid BM25 + 2-hop property-graph retrieval (`Field → Finding → Rule → Law`) connects every answer to verified sections of the Act and concrete findings in the repository. Works completely offline or with optional free LLM providers, and exports to **Neo4j** Cypher. |
| **Prove** | Records every scan, fix, decision, and breach transition in an append-only SHA-256 hash-chained ledger. After each append, an **RFC 9162 Merkle tree root is signed with Ed25519** (Signed Tree Head). Auditors can export bundles and verify inclusion proofs **offline** with `niyam verify`. |
| **Respond** | Enforces the Rule 7 breach lifecycle (`DETECTED → ASSESSED → BOARD_INTIMATED → PRINCIPALS_NOTIFIED → REPORT_FILED → CLOSED`), tracks statutory clocks (Board/principals without delay, 72-hour detailed report, 6-hour CERT-In window), and drafts all three notices from inventory data. |
| **Gate** | Provides a fast CLI (`niyam scan`) with severity thresholds (`--fail-on`), JSON output, and **SARIF 2.1.0** generation for GitHub Code Scanning. Niyam scans itself in CI and enforces its own gate. |
| **Agents (MCP)** | Exposes `niyam mcp`, a read-only Model Context Protocol server (JSON-RPC 2.0 over stdio) for Claude Code, Cursor, VS Code Copilot, and Windsurf. |

---

## Role-Based Workspaces

| Role | Default Workspace | Built For |
|---|---|---|
| **Data Protection Officer** | Command Center | Readiness score across 8 obligation areas, risk acceptance/mitigation decisions, breach mode with legal clocks, and Ask Niyam (GraphRAG). |
| **Engineer** | Developer Console | CI gate status, hot files, prioritized fix queue with unified-diff previews and one-click patches, and MCP agent setup. |
| **Auditor** | Assurance | Ed25519 signature and Merkle inclusion-proof verification, control-test matrix, evidence bundle export, and attestation drafting (read-only). |

---

## DPDP Policy Pack (19 Rules)

Readiness is scored out of 100 across **8 weighted obligation areas** defined in [`src/policy/dpdp.rules.yaml`](src/policy/dpdp.rules.yaml):

| Obligation | Weight | Citations | Rule IDs | What Is Checked |
|---|---|---|---|---|
| **Security safeguards** | 25% | `S8(5)`, `R6`, `S33` | `NIYAM-SEC-01` .. `07` | Unencrypted high-risk columns, plain-text passwords, personal data in logs, full `req.body` dumps, plain `http://` transport, committed literals, missing access logging |
| **Children's data** | 15% | `S9(1)`, `S9(3)`, `R10`, `S33` | `NIYAM-CHD-01` .. `02` | Children's data without verifiable parental consent, child activity sent to analytics or ad SDKs |
| **Notice & consent** | 15% | `S4`, `S5`, `S6`, `R3` | `NIYAM-CON-01` .. `02`, `NIYAM-NOT-01` | Missing consent records, missing consent withdrawal flow, missing privacy notice |
| **Retention & erasure** | 10% | `S8(7)`, `R8` | `NIYAM-RET-01` | Missing retention periods, scheduled purge, or pre-erasure notice |
| **Processors & sharing** | 10% | `S8(1)`, `S8(2)` | `NIYAM-PRC-01` .. `02` | Third-party processors or analytics vendors receiving personal data without a recorded DPA |
| **Breach readiness** | 10% | `S8(6)`, `R7`, `S33` | `NIYAM-BRC-01` | Missing incident response runbook and 72-hour notification drafts |
| **Data Principal rights** | 10% | `S11`, `S12`, `R14` | `NIYAM-RGT-01` .. `02` | Missing erasure (`DELETE /api/me/data`) and access/export (`GET /api/me/data`) endpoints |
| **Accountability & grievance** | 5% | `S8(9)`, `S8(10)`, `S13`, `R9` | `NIYAM-GOV-01` | Missing grievance officer / DPO contact publication |

---

## Quick Start

### Prerequisites

- **Node.js `>= 22.13`** (uses built-in `node:sqlite` and `node:crypto` Ed25519)

### Run the Web Dashboard & API

```bash
npm install
npm start
```

Open **`http://localhost:3200`** in your browser.

#### Demo Accounts

| Role | Email | Password |
|---|---|---|
| **Data Protection Officer** | `dpo@niyam.local` | `Niyam@2026` |
| **Engineer** | `dev@niyam.local` | `Niyam@2026` |
| **Auditor** | `auditor@niyam.local` | `Niyam@2026` |

- Under **Security**, you can register a **passkey** (Windows Hello, Touch ID, Android, or hardware security key) and sign in passwordlessly.
- The included sample project, **TinyTutor** (`samples/tinytutor/`), is a fictional kids' EdTech app containing synthetic data and planted DPDP violations so you can test scanning, patching, GraphRAG, and breach workflows immediately.

---

## CLI & CI/CD Integration

Niyam ships a standalone CLI at [`bin/niyam.js`](bin/niyam.js):

```bash
# Scan a repository (exits 1 if any finding is high or critical)
npm run scan -- ./path/to/repo

# Custom threshold + SARIF 2.1.0 output for GitHub Code Scanning
node --disable-warning=ExperimentalWarning bin/niyam.js scan ./repo --fail-on critical --sarif niyam.sarif

# Machine-readable JSON report
node --disable-warning=ExperimentalWarning bin/niyam.js scan ./repo --json > report.json

# Ask a DPDP compliance question grounded in a repository (GraphRAG)
node --disable-warning=ExperimentalWarning bin/niyam.js ask "Can we send kids' data to Mixpanel?" --path ./repo

# Offline cryptographic verification of an exported evidence bundle
node --disable-warning=ExperimentalWarning bin/niyam.js verify niyam-evidence-bundle.json
```

### GitHub Actions Gate

Niyam validates itself in [`.github/workflows/ci.yml`](.github/workflows/ci.yml) on every push and pull request:

```yaml
- run: npm ci
- run: npm test
- run: node --disable-warning=ExperimentalWarning bin/niyam.js scan . --fail-on high --sarif niyam.sarif
- uses: github/codeql-action/upload-sarif@v3
  if: always()
  with:
    sarif_file: niyam.sarif
```

Paths holding intentional demo fixtures (`samples/`, `data/`, `tests/`, `bench/`) are excluded via [`.niyamignore`](.niyamignore).

---

## MCP Server for AI Coding Agents

`niyam mcp` runs a **read-only** JSON-RPC 2.0 MCP server over stdio (`src/mcp/server.js`) so AI coding agents can check DPDP compliance before writing or committing code.

### Available Tools

| Tool | Description |
|---|---|
| `dpdp_scan` | Scan a local folder for personal data and return the readiness score and DPDP findings (`min_severity` filter supported). |
| `dpdp_fix_preview` | Preview the unified-diff patch for a finding without modifying files on disk. |
| `dpdp_ask` | Ask a compliance question answered via GraphRAG over the DPDP Act/Rules graph and repository findings. |
| `dpdp_section` | Look up plain-English summaries of DPDP Act sections (e.g., `S8(5)`, `S9`) and DPDP Rules (e.g., `R7`). |

### Connect an Agent

```bash
# Claude Code
claude mcp add niyam -- node --disable-warning=ExperimentalWarning /path/to/niyam/bin/niyam.js mcp
```

Generic MCP client config (Cursor / VS Code / Windsurf):

```json
{
  "mcpServers": {
    "niyam": {
      "command": "node",
      "args": ["--disable-warning=ExperimentalWarning", "/path/to/niyam/bin/niyam.js", "mcp"]
    }
  }
}
```

---

## REST API Reference

All API routes (except `/healthz`, `/api/status`, `/api/ledger/key`, and login/passkey-auth endpoints) require an authenticated session and enforce RBAC + CSRF header checks:

| Group | Endpoints |
|---|---|
| **Health & Meta** | `GET /healthz`, `GET /api/status`, `GET /api/meta`, `GET /api/legal`, `GET /api/stream` (SSE) |
| **Auth & Passkeys** | `POST /api/login`, `POST /api/logout`, `GET /api/me`, `POST /api/passkeys/login/options`, `POST /api/passkeys/login/verify`, `POST /api/passkeys/register/options`, `POST /api/passkeys/register/verify` |
| **Session Security** | `GET /api/security`, `DELETE /api/security/sessions/:sid`, `POST /api/security/sessions/revoke-others`, `DELETE /api/security/passkeys/:id` |
| **Projects & Scans** | `GET /api/projects`, `POST /api/projects`, `GET /api/projects/:id`, `POST /api/projects/:id/scan`, `POST /api/projects/:id/reset`, `GET /api/projects/:id/controls`, `GET /api/projects/:id/inventory.csv` |
| **Findings & Fixes** | `GET /api/projects/:id/findings/:fid/explain`, `GET /api/projects/:id/findings/:fid/fix`, `POST /api/projects/:id/findings/:fid/fix`, `POST /api/projects/:id/findings/:fp/status` |
| **Knowledge Graph & GraphRAG** | `GET /api/projects/:id/graph`, `GET /api/projects/:id/graph.cypher`, `POST /api/projects/:id/ask` |
| **Breach Incidents** | `GET /api/projects/:id/incidents`, `POST /api/projects/:id/incidents`, `POST /api/incidents/:id/transition` |
| **Evidence Ledger** | `GET /api/ledger`, `GET /api/ledger/verify`, `GET /api/ledger/proof/:seq`, `GET /api/ledger/key`, `GET /api/ledger/export`, `POST /api/ledger/tamper`, `POST /api/ledger/restore` |

---

## Configuration & Free / Offline AI

Copy `.env.example` to `.env` to customize settings. Niyam works **100% offline** by default (`AI_PROVIDER=none`).

### AI Providers (Optional)

When enabled, **only field and table names leave the server—never raw personal data values**. Every model citation is verified against the legal corpus, unknown citations are stripped, and a circuit breaker automatically falls back to deterministic offline classification after failures.

| Provider | `AI_PROVIDER` | Notes |
|---|---|---|
| **Offline (Default)** | `none` | Deterministic lexicon + GraphRAG retrieval; zero external calls |
| **Groq** | `groq` | Free tier, low latency (`AI_API_KEY`) |
| **Google Gemini** | `gemini` | Free tier (`AI_API_KEY`) |
| **OpenRouter** | `openrouter` | Supports `:free` models (`AI_API_KEY`) |
| **Ollama** | `ollama` | Local inference (e.g., `ollama pull llama3.2`); nothing leaves the machine |

### Environment Variables

| Variable | Default | Description |
|---|---|---|
| `PORT` | `3200` | HTTP server port |
| `SESSION_SECRET` | generated in dev | Required in production (`NODE_ENV=production`) to HMAC session tokens |
| `DEMO_PASSWORD` | `Niyam@2026` | Password for seeded demo accounts |
| `DEMO_MODE` | `true` | Set `false` in production to disable ledger tamper simulation |
| `DATA_DIR` | `./data` | Directory for SQLite DB, managed workspaces, and Ed25519 keys |
| `TRUST_PROXY` | `loopback` | Set `1` behind a reverse proxy (Render, Nginx, etc.) |
| `LOGIN_RATE_LIMIT` | `10` | Password login attempts per IP per minute |
| `LEDGER_SIGNING_KEY` | generated in `DATA_DIR/keys` | Ed25519 private key in PEM format (`\n`-escaped allowed) |
| `RP_ID` / `ORIGIN` | derived from host | Explicit WebAuthn Relying Party ID and origin for passkeys |
| `AI_PROVIDER` | `none` | `none`, `groq`, `gemini`, `openrouter`, or `ollama` |
| `AI_API_KEY` | — | API key for cloud AI provider (not needed for `none` or `ollama`) |
| `AI_MODEL` | preset | Optional model override |
| `AI_BASE_URL` | preset | Optional OpenAI-compatible endpoint override |

---

## Testing & Benchmarks

```bash
npm test        # Runs 29 tests across tests/unit.test.mjs, tests/api.test.mjs, and tests/v11.test.mjs
npm run bench   # Regenerates bench/RESULTS.md
```

- **Test coverage (29 tests):** Verhoeff & Luhn checksums, masking, lexicon classification, SQL/code-flow connectors, Specification engine, rule-to-corpus citation integrity, SHA-256 hash chain, RFC 9162 Merkle inclusion proofs, Ed25519 Signed Tree Heads, GraphRAG citation grounding, MCP JSON-RPC 2.0 protocol, passkey WebAuthn ceremonies, session revocation, account lockout, RBAC/CSRF, breach state machine, and end-to-end API flows.
- **Benchmarks ([`bench/RESULTS.md`](bench/RESULTS.md)):**
  - **Throughput:** 43,542 lines/sec offline (98,000 lines across 1,000 files and a 50-table schema in 2,251 ms, best of 3 on a laptop)
  - **Recall:** 100.0% on 2,000 synthetic values per detector (Aadhaar, PAN, card, mobile, UPI)
  - **False positives on 10,000 look-alikes:** 0.0% PAN and UPI, 0.3% card, 0.8% Aadhaar, 4.0% mobile. Checksums (Verhoeff, Luhn) cannot rule out every look-alike, so context rules decide severity.
  - **Field classifier:** 136 labelled field names, 100% precision and recall (a regression set written with the lexicon, not a held-out estimate)

### HTTP load test

```bash
node bench/load.js http://localhost:3200 20 8          # writes bench/LOAD.md
node bench/load.js https://niyam-j5kk.onrender.com 10 5  # writes bench/LOAD-live.md
```

Signs in as the auditor and keeps N requests in flight against six read endpoints, including a full hash-chain and Merkle re-verification of the ledger.

| Target | Concurrency | Errors | p95 latency | Throughput |
|---|---|---|---|---|
| Local laptop, single Node process ([`LOAD.md`](bench/LOAD.md)) | 20 | 0 | 64–152 ms | 224–655 req/s per endpoint |
| Live Render free instance, from India ([`LOAD-live.md`](bench/LOAD-live.md)) | 10 | 0 | 284–516 ms (ledger verify 1.2 s) | 14–38 req/s per endpoint |

The live numbers include the network round trip from India and the free plan's shared CPU. Scaling path: most scanning runs in each team's own CI through the CLI; server-side scans are pure functions of a directory, so they move to stateless workers behind a job queue, and SQLite (WAL) gives way to Postgres with row-level security for multi-tenant use (see [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md#5-scalability)).

---

## Deployment

### Docker

```bash
docker build -t niyam .
docker run -p 3200:3200 \
  -v niyam-data:/app/data \
  -e NODE_ENV=production \
  -e DEMO_MODE=false \
  -e SESSION_SECRET=$(openssl rand -hex 32) \
  niyam
```

### Render

Use the included [`render.yaml`](render.yaml) blueprint (Docker web service with `/healthz` health check and auto-generated `SESSION_SECRET`). The public demo at [niyam-j5kk.onrender.com](https://niyam-j5kk.onrender.com) is deployed this way, with `DEMO_MODE` left on so judges can try the tamper simulation. For production, provide `LEDGER_SIGNING_KEY` via a secret manager and set `DEMO_MODE=false`.

Render's free plan sleeps after 15 idle minutes, so the first request can take about a minute. [`keepalive.yml`](.github/workflows/keepalive.yml) pings `/healthz` every 10 minutes during the judging window; disable it afterwards.

---

## Architecture & Project Layout

Detailed system diagrams, design patterns (Adapter, Chain of Responsibility, Strategy, Circuit Breaker, Specification, Observer, Event Sourcing + Signed Tree Head, State, Template Method, GraphRAG, Facade, Repository), and security design are documented in [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

```text
bin/niyam.js         CLI entrypoint (scan, ask, verify, mcp)
server.js            Express 5 server, RBAC, passkey/session auth, SSE stream
src/
  connectors/        Repo walker (.niyamignore), SQL/Prisma/ORM/OpenAPI schemas, code flows
  detect/            Checksummed detectors (Verhoeff, Luhn, PAN, UPI, phone), masking, 16-category lexicon
  ai/                Provider strategy + circuit breaker (offline, Groq, Gemini, OpenRouter, Ollama)
  policy/            19 DPDP YAML rules (dpdp.rules.yaml), Specification engine & scoring
  fix/               Remediation strategies, scaffolds, unified diff generator
  breach/            Rule 7 incident state machine, legal clocks, notice templates
  core/              Scan pipeline, event bus, SQLite repos, Ed25519 + Merkle ledger, auth, passkeys, SARIF
  graph/             Knowledge graph (Neo4j Cypher export) & GraphRAG retrieval
  mcp/               Model Context Protocol server (JSON-RPC 2.0 over stdio)
  legal/             Plain-English DPDP Act & Rules corpus for citation verification
public/              Vanilla JS dashboard + Three.js compliance shield
samples/tinytutor/   Synthetic kids' EdTech demo app with planted violations
tests/               29 unit, API, and v1.1 integration tests
bench/               Throughput and accuracy benchmarks
docs/                Architecture documentation and diagrams
```

---

## Security Model

- **Raw personal data never persisted:** Detectors mask literals at the source (`XXXXXXXX4444`) and store salted SHA-256 fingerprints for deduplication.
- **Phishing-resistant authentication:** WebAuthn/FIDO2 passkeys + scrypt password hashing, per-IP rate limiting, per-account lockout (5 failures → 5 minutes), and opaque 256-bit HMAC-stored sessions (2 h idle / 8 h absolute timeout, individually revocable).
- **Tamper-evident auditability:** Hash-chained ledger backed by Ed25519-signed RFC 9162 Merkle tree heads—recomputing the entire chain still fails signature verification without the external private key.
- **Browser & workspace hardening:** Strict CSP (`script-src 'self'`, no inline scripts), CSRF header checks on state-changing requests, HTML auto-escaping, path-traversal guards on fixes, and HTTPS-only Git cloning limited to GitHub, GitLab, and Bitbucket.

---

## Legal Note

[`src/legal/corpus.js`](src/legal/corpus.js) provides plain-English summaries for engineering teams, not formal legal advice or official statutory text. Always verify obligations against the official DPDP Act, 2023 and DPDP Rules, 2025 gazette notifications.

## AI Tools Disclosure

**In building Niyam.** We used AI coding assistants, including Claude Code (Anthropic), to draft code, tests, documentation and the benchmark and load-test scripts. We designed the product, chose the DPDP obligations and rules, and reviewed every change. Behaviour is checked by the 29 automated tests, the benchmarks in `bench/`, and CI, which runs Niyam's own gate on this repository. The legal summaries in `src/legal/corpus.js` were written against the published DPDP Act and Rules and are not legal advice.

**Inside Niyam.** Niyam runs without any AI by default (`AI_PROVIDER=none`), and the public demo runs that way. Detection, policy evaluation, patches, the ledger and GraphRAG retrieval are deterministic code. When a model provider is configured, it is used for three things: classifying ambiguous field names, phrasing finding explanations, and writing Ask Niyam answers from the context GraphRAG retrieved. It receives field and table names, finding titles, file locations and masked evidence, never raw personal data. Any citation it returns that is not in that context's legal corpus is removed before display, and any failure falls back to the offline answer.

## License

[MIT](LICENSE)
