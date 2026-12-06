# Niyam: compliance-as-code for India's DPDP Act

Niyam scans a company's code and databases, finds every place personal data lives, checks it against India's **Digital Personal Data Protection Act, 2023** and the **DPDP Rules, 2025**, fixes what it can, answers compliance questions with **GraphRAG** over a law-to-code knowledge graph, keeps **Ed25519-signed** evidence, and runs the 72-hour breach workflow. Sign-in supports **passkeys**, and an **MCP server** lets AI coding agents check compliance while they write code.

> ActTrident AI Hackathon 2026 · Track: Governance, Risk & Compliance · Team Outliers

## Why

- The DPDP Rules were notified in November 2025. The main obligations become enforceable in **May 2027**: security safeguards, notices, breach reporting and erasure.
- Penalties go up to **₹250 crore per breach**. An EY India report from 2026 found that about **71% of enterprises struggle to interpret** the law, and only about 44% have documented what personal data they process.
- Compliance today means spreadsheets and surveys, which go out of date the day they are written. The real answer is in the code: plain-text Aadhaar columns, phone numbers in logs, a child's data sent to an analytics SDK.

## What it does

| | |
|---|---|
| **Discover** | Connectors read SQL DDL, Prisma, ORM models (Mongoose, Sequelize, Django, SQLAlchemy), OpenAPI specs and application code. Detectors find Aadhaar (Verhoeff checksum), PAN, cards (Luhn), UPI IDs, Indian mobiles and email, plus 16 categories of personal-data field names. |
| **Map** | Builds a data map: API routes → tables → logs, vendors (Mixpanel, Razorpay, Twilio…) and plain-HTTP endpoints. Children's data is flagged automatically. |
| **Check** | 19 policy-as-code rules in YAML, each tied to sections of the Act and the Rules. The rules decide every verdict; the AI never does. |
| **Fix** | Generates reviewable patches: encrypt columns, hash passwords, mask logs, upgrade to HTTPS, disable tracking of children, and scaffold consent records, parental consent, a privacy notice, a retention policy, rights endpoints and a breach runbook. |
| **Ask** | GraphRAG copilot: hybrid BM25 + knowledge-graph retrieval links each answer to the exact section of the Act, the rule and the finding in your code. Citations are verified; it works offline, or with a free LLM. Export the graph to **Neo4j** (Cypher). |
| **Prove** | Every scan, fix, decision and breach step goes into a SHA-256 hash-chained ledger. After each entry the **Merkle root is signed with Ed25519** (a Signed Tree Head, as in Certificate Transparency). Auditors get inclusion proofs and an evidence bundle they can verify **offline** with `niyam verify`. |
| **Respond** | Breach mode runs the Rule 7 clocks (Board and affected people without delay; detailed report within 72 h; CERT-In 6 h) and drafts all three notices from the inventory. |
| **Gate** | A CLI with exit codes and SARIF output blocks pull requests that add critical or high findings. |
| **Agents** | `niyam mcp` is a Model Context Protocol server (JSON-RPC 2.0 over stdio) for Claude Code, Cursor and VS Code Copilot. Tools: `dpdp_scan`, `dpdp_fix_preview`, `dpdp_ask`, `dpdp_section`. Read-only by design. |

### Three workspaces

| Role | Lands on | Built for |
|---|---|---|
| **Data Protection Officer** | Command center | Readiness score, risk decisions, breach mode with legal clocks, Ask Niyam |
| **Engineer** | Developer console | CI gate status, hot files, fix queue with one-click patches (26% to 98%), MCP setup |
| **Auditor** | Assurance | Signature and Merkle verification, control-test matrix, attestation draft, read-only |

## Quick start

```bash
npm install
npm start                 # http://localhost:3200
```

Sign in with a demo role: `dpo@niyam.local`, `dev@niyam.local` or `auditor@niyam.local`. The password is `Niyam@2026`. Each role opens its own workspace. Under **Security** you can add a passkey (Windows Hello, Touch ID, Android, security key) and then sign in without a password.

The demo project, **TinyTutor**, is a fictional kids' EdTech app with realistic violations. All of its data is synthetic.

### CLI / CI

```bash
npm run scan -- ./path/to/repo                        # pretty report, exit 1 on high+
npm run scan -- ./repo --fail-on critical --sarif niyam.sarif
npm run scan -- ./repo --json > report.json
```

Niyam scans itself in CI (see `.github/workflows/ci.yml`) and passes its own gate.

```bash
node bin/niyam.js ask "Can we send kids' data to Mixpanel?" --path ./repo   # GraphRAG answer with citations
node bin/niyam.js verify niyam-evidence-bundle.json                       # offline evidence check
claude mcp add niyam -- node bin/niyam.js mcp                             # connect an AI coding agent
```

### Free AI (optional)

Niyam works fully offline. To improve classification of ambiguous field names and get plain-language explanations, set one free provider in `.env` (see `.env.example`):

| Provider | Cost | Setting |
|---|---|---|
| Groq | free tier | `AI_PROVIDER=groq`, `AI_API_KEY=…` |
| Google Gemini | free tier | `AI_PROVIDER=gemini`, `AI_API_KEY=…` |
| OpenRouter `:free` models | free | `AI_PROVIDER=openrouter`, `AI_API_KEY=…` |
| Ollama (local) | free, nothing leaves the machine | `AI_PROVIDER=ollama` |

**Only field names are sent, never values.** Every citation the model produces is checked against the legal corpus; unknown sections are dropped. A circuit breaker falls back to the offline rules when the provider fails.

## Tests and benchmarks

```bash
npm test        # 29 tests: detectors, policy engine, Merkle proofs, Ed25519 tree heads, GraphRAG,
                #   MCP protocol, sessions, lockout, passkey ceremonies, breach state machine, full API flow
npm run bench   # writes bench/RESULTS.md
```

Latest results: [bench/RESULTS.md](bench/RESULTS.md). In summary:

- **Throughput:** about 26,000 lines per second offline.
- **Recall:** 100% on synthetic Indian identifiers.
- **False positives:** at most 0.9% for Aadhaar and cards on look-alike numbers.

## Deploy

```bash
docker build -t niyam . && docker run -p 3200:3200 -v niyam-data:/app/data -e SESSION_SECRET=$(openssl rand -hex 32) niyam
```

Or use the Render blueprint in `render.yaml`. Health check: `GET /healthz`. For production, set `SESSION_SECRET`, keep the Ed25519 key in a secret manager (`LEDGER_SIGNING_KEY`), set `TRUST_PROXY` behind a proxy and `DEMO_MODE=false`. All settings are in `.env.example`.

## Project layout

```
src/connectors   Adapter: repo walker, SQL/Prisma/ORM/OpenAPI schemas, code flows
src/detect       Value detectors (checksums, masking) and the field-name lexicon
src/ai           Strategy + circuit breaker: offline | Groq | Gemini | OpenRouter | Ollama
src/policy       DPDP rule pack (YAML) and the Specification-pattern engine + scoring
src/fix          Fix strategies, scaffolds, diff
src/breach       Incident state machine, legal clocks, notice templates
src/core         Scan pipeline, event bus, signed ledger (Merkle + Ed25519), auth, passkeys, service
src/graph        Knowledge graph (Neo4j-compatible) and GraphRAG retrieval
src/mcp          Model Context Protocol server for AI coding agents
src/legal        Plain-English corpus of cited sections (citations are verified against it)
public/          Dashboard (vanilla JS, Three.js compliance shield)
samples/         TinyTutor demo app (synthetic data)
```

Architecture, design patterns and their justification: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Security of Niyam itself

- **Raw personal data is never stored or returned.** Niyam keeps masked previews and salted hashes only.
- **Authentication:** passkeys (WebAuthn/FIDO2, phishing-resistant) or scrypt-hashed passwords with per-IP rate limits and per-account lockout. Sessions are opaque 256-bit tokens stored only as an HMAC, revocable from the Security page, with 2 h idle and 8 h absolute timeouts. Role-based access (DPO, engineer, auditor) on every API call.
- **Evidence integrity:** hash chain plus Ed25519-signed Merkle tree heads, so even an insider who recomputes the whole chain is caught (tested).
- **Grounded AI:** GraphRAG answers may cite only retrieved, verified sections; repository text is passed to the model as data, never as instructions.
- **Browser protections:**
  - A strict Content Security Policy (no inline scripts).
  - A CSRF header on every state-changing call.
  - Rate-limited login.
  - Automatic escaping of every value rendered in HTML.
- **Workspace isolation:** fixes are applied only inside workspaces Niyam manages, with path-traversal checks. Git clones are limited to public https URLs on GitHub, GitLab and Bitbucket.

## Legal note

`src/legal/corpus.js` holds plain-English summaries for engineers, not legal text. Verify against the official gazette before relying on them.

## AI tools disclosure

The team used an AI coding assistant during development. Every component was reviewed, and the team can explain it.

## License

MIT
