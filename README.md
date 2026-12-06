# Niyam: compliance-as-code for India's DPDP Act

Niyam scans a company's code and databases, finds every place personal data lives, checks it against India's **Digital Personal Data Protection Act, 2023** and the **DPDP Rules, 2025**, fixes what it can, keeps tamper-evident evidence, and runs the 72-hour breach workflow.

> ActTrident AI Hackathon 2026 · Track: Governance, Risk & Compliance · Team Chaupla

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
| **Prove** | Every scan, fix, decision and breach step goes into a SHA-256 hash-chained ledger. Auditors verify it in one click or offline. |
| **Respond** | Breach mode runs the Rule 7 clocks (Board and affected people without delay; detailed report within 72 h; CERT-In 6 h) and drafts all three notices from the inventory. |
| **Gate** | A CLI with exit codes and SARIF output blocks pull requests that add critical or high findings. |

## Quick start

```bash
npm install
npm start                 # http://localhost:3200
```

Sign in with a demo role: `dpo@niyam.local`, `dev@niyam.local` or `auditor@niyam.local`. The password is `Niyam@2026`.

The demo project, **TinyTutor**, is a fictional kids' EdTech app with realistic violations. All of its data is synthetic.

### CLI / CI

```bash
npm run scan -- ./path/to/repo                        # pretty report, exit 1 on high+
npm run scan -- ./repo --fail-on critical --sarif niyam.sarif
npm run scan -- ./repo --json > report.json
```

Niyam scans itself in CI (see `.github/workflows/ci.yml`) and passes its own gate.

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
npm test        # 16 tests: detectors, policy engine, ledger tamper detection, breach state machine, full API flow
npm run bench   # writes bench/RESULTS.md
```

Latest results: [bench/RESULTS.md](bench/RESULTS.md). In summary:

- **Throughput:** about 26,000 lines per second offline.
- **Recall:** 100% on synthetic Indian identifiers.
- **False positives:** at most 0.9% for Aadhaar and cards on look-alike numbers.

## Deploy

```bash
docker build -t niyam . && docker run -p 3200:3200 -e SESSION_SECRET=$(openssl rand -hex 32) niyam
```

Or use the Render blueprint in `render.yaml`.

## Project layout

```
src/connectors   Adapter: repo walker, SQL/Prisma/ORM/OpenAPI schemas, code flows
src/detect       Value detectors (checksums, masking) and the field-name lexicon
src/ai           Strategy + circuit breaker: offline | Groq | Gemini | OpenRouter | Ollama
src/policy       DPDP rule pack (YAML) and the Specification-pattern engine + scoring
src/fix          Fix strategies, scaffolds, diff
src/breach       Incident state machine, legal clocks, notice templates
src/core         Scan pipeline, event bus, hash-chained ledger, repositories, auth, service
src/legal        Plain-English corpus of cited sections (citations are verified against it)
public/          Dashboard (vanilla JS, Three.js compliance shield)
samples/         TinyTutor demo app (synthetic data)
```

Architecture, design patterns and their justification: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Security of Niyam itself

- **Raw personal data is never stored or returned.** Niyam keeps masked previews and salted hashes only.
- **Authentication:** scrypt password hashing, HMAC-signed HttpOnly SameSite=Strict cookies, and role-based access (DPO, engineer, auditor).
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
