# Niyam HTTP load test

Generated 2026-12-14T21:23:37.813Z · Node v22.23.2 · target local server (same machine)

20 concurrent clients keep requests in flight against each endpoint for 8 s, signed in as the auditor demo user. Reproduce: `node bench/load.js http://localhost:3277 20 8`.

| Endpoint | Requests | Throughput | p50 | p95 | p99 | Errors |
|---|---|---|---|---|---|---|
| Health check (`/healthz`) | 5254 | 655 req/s | 26.4 ms | 63.9 ms | 97.6 ms | 0 |
| Project list (`/api/projects`) | 3229 | 401 req/s | 47.4 ms | 70.6 ms | 96.5 ms | 0 |
| Project view (findings, scores) (`/api/projects/:id`) | 1814 | 224 req/s | 86.1 ms | 129.7 ms | 147.9 ms | 0 |
| Control matrix (`/api/projects/:id/controls`) | 2649 | 328 req/s | 57.2 ms | 97.2 ms | 126.6 ms | 0 |
| Knowledge graph (`/api/projects/:id/graph`) | 1864 | 231 req/s | 76.4 ms | 152.3 ms | 241.4 ms | 0 |
| Ledger: full hash-chain + Merkle verify (`/api/ledger/verify`) | 2491 | 309 req/s | 63.8 ms | 96.0 ms | 112.9 ms | 0 |

Single Node.js process with SQLite (WAL); the load generator runs on the same machine and competes for CPU, so these numbers are a floor for a dedicated server. The ledger row re-hashes the whole chain and rebuilds the Merkle tree on every request.
