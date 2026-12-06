# Niyam architecture

## 1. System overview

```mermaid
flowchart LR
  subgraph Sources
    G[Git repo / local folder]
    CI[CI runner]
  end
  subgraph Connectors["Connectors (Adapter)"]
    W[Repo walker + .niyamignore]
    S[SQL · Prisma · ORM · OpenAPI]
    C[Code flows: routes, logs, SDKs, HTTP]
  end
  subgraph Detect["Detection pipeline (Chain of Responsibility)"]
    L[Lexicon: 16 categories]
    A["AI strategy (names only)<br/>Groq · Gemini · OpenRouter · Ollama"]
    V[Value detectors:<br/>Verhoeff · Luhn · PAN · UPI]
  end
  P["Policy engine (Specification)<br/>DPDP rule pack YAML"]
  M[Data map]
  F[Fix strategies + scaffolds]
  B["Event bus (Observer)"]
  LG[(Evidence ledger<br/>SHA-256 hash chain)]
  BR[Breach state machine<br/>+ legal clocks]
  UI[Dashboard · REST API · SSE]
  CLI[CLI · SARIF · exit codes]

  G --> W --> S & C
  S --> L --> A
  C --> L
  W --> V
  L & A & V --> P
  C --> M
  P --> B
  F --> B
  BR --> B
  B --> LG
  B --> UI
  P --> UI & CLI
  CI --> CLI
  UI --> F
  UI --> BR
```

## 2. Scan flow (design flow diagram)

```mermaid
sequenceDiagram
  participant U as Engineer / CI
  participant S as Scan pipeline
  participant AI as AI strategy
  participant E as Policy engine
  participant B as Event bus
  participant L as Ledger
  U->>S: scan(repo)
  S->>S: walk files, adapt schemas, extract flows
  S->>S: lexicon classifies field names (≥0.75 accept)
  S->>AI: ambiguous names only (0.35–0.75), batched
  AI-->>S: categories (or offline fallback via circuit breaker)
  S->>S: checksummed value detection, mask + hash
  S->>S: repo facts (consent, notice, retention, rights...)
  S->>E: facts
  E-->>U: findings + DPDP citations + readiness score
  E->>B: scan.completed
  B->>L: append(prev_hash → hash)
  U->>E: preview fix → apply → rescan
```

## 3. Design patterns and justification

| Pattern | Where | Why it was chosen |
|---|---|---|
| **Adapter** | `src/connectors/schema.js` | SQL, Prisma, ORM models and OpenAPI all become one field shape. New sources (MongoDB, S3, logs) plug in without touching detection or policy. |
| **Chain of Responsibility** | `src/core/scan.js` | Cheap, certain checks run first (lexicon, checksums). Only the ambiguous remainder reaches the AI. This keeps cost near zero and every verdict explainable. |
| **Strategy** | `src/ai/provider.js` | The classifier is swappable: offline rules, any OpenAI-compatible free API, or local Ollama for air-gapped banks and government. |
| **Circuit breaker** | `src/ai/provider.js` | After 3 failures the AI is bypassed for 60 s. Compliance scans never fail because a model is down. |
| **Specification** | `src/policy/engine.js` | Rules are data (YAML) compiled into composable predicates (`all`, `any`, `not`, `in`, `min`). Lawyers can review them, they're versioned and unit-tested, and a change in the law means editing a rule, not redeploying code. |
| **Observer (event bus)** | `src/core/events.js` | Scans, fixes, decisions and breach steps publish events. The ledger, the live dashboard stream and future alerting subscribe independently. |
| **Event sourcing + hash chain** | `src/core/ledger.js` | Append-only evidence. Each entry hashes the previous one, so any edit, deletion or reordering is detected at an exact sequence number. Proof can be exported and checked offline. |
| **State** | `src/breach/incident.js` | The breach lifecycle (DETECTED → ASSESSED → BOARD_INTIMATED → PRINCIPALS_NOTIFIED → REPORT_FILED → CLOSED) is enforced. Steps can't be skipped, and every transition is time-stamped. |
| **Template Method** | notices, fix scaffolds | The Board intimation, the notice to affected people and the 72-hour report share one skeleton (header, body, footer) with different bodies. Scaffolds share plan/diff/apply. |
| **Repository** | `src/core/db.js` | Only repositories know SQL. SQLite is used for self-hosted and demo; Postgres can be swapped in without domain changes. |

## 4. Security model

- **Raw personal data never stored or returned.** Detectors mask at the source (`XXXXXXXX4444`) and keep salted SHA-256 fingerprints for de-duplication.
- **AI privacy.** Only field and table names leave the server, never values. Citations from the model are checked against the corpus, and unknown sections are dropped.
- **AuthN/AuthZ.**
  - Passwords are hashed with scrypt.
  - Sessions use HMAC-signed HttpOnly SameSite=Strict cookies, and are Secure in production.
  - RBAC has three roles: DPO, engineer, and auditor (read-only, plus ledger verification).
- **Web.** Strict CSP (`script-src 'self'`), a CSRF header on every state-changing call, rate-limited login, HSTS in production, and every value auto-escaped when rendered to HTML.
- **Workspace isolation.** Fixes write only inside managed workspaces, with a path-traversal check. Git clone is restricted to https on GitHub, GitLab and Bitbucket, runs without a shell, and has a timeout.
- **Self-check.** Niyam scans its own repository in CI and must pass its own gate.

## 5. Scalability

- **Stateless scan workers.** A scan is a pure function of a directory, so workers scale horizontally behind a job queue.
- **Distributed compute.** The CLI runs inside each customer's CI, so most scanning never touches Niyam's servers.
- **Measured throughput.** About 26,000 lines per second on one laptop core; see `bench/RESULTS.md`. Table matching uses one combined regex, so cost does not grow with schema size. Classification is memoized.
- **Incremental scans.** Next step: rescan only files changed in the git diff.
- **Storage.** SQLite with WAL for single-tenant and self-hosted use; Postgres with row-level security for multi-tenant SaaS.

## 6. Technology stack

| Layer | Choice | Reason |
|---|---|---|
| Runtime | Node.js 22, Express 5 | One language for CLI, server and UI; fast startup in CI |
| Storage | SQLite (`node:sqlite`) | Zero-ops self-hosting; data stays on the customer's machine |
| Policy | YAML rule pack + Specification engine | Reviewable by non-engineers, versioned with code |
| AI | Any OpenAI-compatible endpoint (free tiers) or Ollama | No vendor lock-in; free; can run fully local |
| UI | Vanilla JS modules, Three.js | No build step; a light, fast dashboard |
| CI | CLI + SARIF 2.1.0 | Native GitHub code-scanning integration |
