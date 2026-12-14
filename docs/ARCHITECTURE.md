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
  LG[(Evidence ledger<br/>SHA-256 chain + Ed25519-signed Merkle root)]
  KG[Knowledge graph<br/>law ↔ rules ↔ findings ↔ data]
  RAG[GraphRAG<br/>BM25 + graph expansion]
  MCP[MCP server<br/>AI coding agents]
  ID[Identity<br/>passkeys · sessions · RBAC]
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
  P --> KG --> RAG --> UI
  RAG --> MCP
  ID --> UI
  LG -. inclusion proofs / bundle .-> CLI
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

## 2b. GraphRAG flow

```mermaid
sequenceDiagram
  participant U as DPO / Engineer / Agent (MCP)
  participant G as Knowledge graph
  participant R as Retriever
  participant AI as LLM strategy (optional)
  U->>R: "What happens if student Aadhaar data leaks?"
  R->>R: tokenize + DPDP-aware expansion (leak → breach, aadhaar → national_id)
  R->>G: BM25 over node text → seed nodes
  G-->>R: 2-hop expansion (decay 0.5): Field → Finding → Rule → Law
  R->>AI: question + retrieved law/findings as JSON data (no values)
  AI-->>R: answer + citations
  R->>R: keep only citations present in the retrieved law
  R-->>U: answer, actions, verified citations, linked findings, graph path
```

Without an AI provider the same retrieval produces a deterministic answer from the retrieved law and rule steps, so it works offline and in air-gapped deployments.

## 2c. Evidence integrity

Each ledger entry is `sha256(seq ‖ ts ‖ actor ‖ type ‖ payload ‖ prev_hash)`. After every append, Niyam computes an RFC 9162 Merkle tree over all entry hashes (`leaf = H(0x00‖h)`, `node = H(0x01‖l‖r)`) and signs a tree head `(size, root, ts)` with Ed25519.

| Attack | Hash chain alone | With signed tree heads |
|---|---|---|
| Edit one entry in the DB | detected at that entry | detected, and the first bad checkpoint is pinpointed |
| Edit an entry and recompute every later hash | **not detected** | detected: the recomputed root does not match the signed root |
| Replace the ledger and re-sign | n/a | impossible without the private key (kept in a secret manager, not the DB) |

Auditors can fetch an inclusion proof for any entry (`/api/ledger/proof/:seq`), or export the bundle and run `niyam verify bundle.json` with no database access.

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
| **Graph + Retrieval (GraphRAG)** | `src/graph/` | A property graph connects every finding to the rule and section of the Act behind it. Retrieval walks those edges, so answers stay grounded in the law *and* in this codebase, and every claim can be traced on a path. |
| **Facade (MCP server)** | `src/mcp/server.js` | One small JSON-RPC surface over scan, fix preview, ask and law lookup, so any AI coding agent can use Niyam without knowing its internals. Read-only by design. |
| **Repository** | `src/core/db.js` | Only repositories know SQL. SQLite is used for self-hosted and demo; Postgres can be swapped in without domain changes. |

## 4. Security model

- **Raw personal data never stored or returned.** Detectors mask at the source (`XXXXXXXX4444`) and keep salted SHA-256 fingerprints for de-duplication.
- **AI privacy and grounding.** Only field and table names leave the server, never values. Citations from the model are checked against the corpus and against what was retrieved; anything else is dropped. Retrieved repository text is passed as quoted JSON data with an instruction to ignore embedded instructions (prompt-injection defence).
- **AuthN/AuthZ.**
  - **Passkeys (WebAuthn L3 / FIDO2)**: discoverable credentials, single-use challenges bound to an HttpOnly cookie with a 5-minute expiry, origin and RP ID checked, signature counter tracked.
  - Passwords are hashed with scrypt; per-IP rate limit plus per-account lockout (5 failures, then 5 minutes).
  - Sessions are opaque 256-bit random tokens. Only HMAC(secret, token) is stored, so a database leak does not leak live sessions. They are listable and revocable, with a 2 h idle and 8 h absolute timeout. Cookies are HttpOnly, SameSite=Strict, and Secure in production.
  - RBAC has three roles: DPO, engineer, and auditor (read-only, plus evidence verification and export). Each role gets its own workspace in the UI, and the API enforces the same permissions.
- **Web.** Strict CSP (`script-src 'self'`), a CSRF header on every state-changing call, rate-limited login, HSTS in production, and every value auto-escaped when rendered to HTML.
- **Workspace isolation.** Fixes write only inside managed workspaces, with a path-traversal check. Git clone is restricted to https on GitHub, GitLab and Bitbucket, runs without a shell, and has a timeout.
- **Self-check.** Niyam scans its own repository in CI and must pass its own gate.

## 5. Scalability

- **Stateless scan workers.** A scan is a pure function of a directory, so workers scale horizontally behind a job queue.
- **Distributed compute.** The CLI runs inside each customer's CI, so most scanning never touches Niyam's servers.
- **Measured throughput.** About 43,500 lines per second on a laptop (98,000 lines in 2.25 s); see `bench/RESULTS.md`. HTTP load test with 20 concurrent clients: 0 errors, p95 under 160 ms on every read endpoint; see `bench/LOAD.md`. Table matching uses one combined regex, so cost does not grow with schema size. Classification is memoized.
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
| Identity | WebAuthn via SimpleWebAuthn, scrypt, server-side sessions | Phishing-resistant sign-in with no third-party identity provider |
| Evidence | Ed25519 + RFC 9162 Merkle tree (`node:crypto`) | Transparency-log style integrity with no external service |
| Knowledge | In-process property graph, Cypher export | Neo4j-compatible model without running a database for the demo |
| Agents | Model Context Protocol (JSON-RPC 2.0, stdio) | Works with Claude Code, Cursor, VS Code Copilot |
