# Niyam HTTP load test

Generated 2026-12-14T21:35:39.508Z · Node v22.23.2 · target https://niyam-j5kk.onrender.com

10 concurrent clients keep requests in flight against each endpoint for 5 s, signed in as the auditor demo user. Reproduce: `node bench/load.js <url> 10 5`.

| Endpoint | Requests | Throughput | p50 | p95 | p99 | Errors |
|---|---|---|---|---|---|---|
| Health check (`/healthz`) | 182 | 32 req/s | 258.1 ms | 347.7 ms | 773.8 ms | 0 |
| Project list (`/api/projects`) | 201 | 38 req/s | 248.1 ms | 283.9 ms | 336.0 ms | 0 |
| Project view (findings, scores) (`/api/projects/:id`) | 191 | 37 req/s | 259.4 ms | 300.3 ms | 414.6 ms | 0 |
| Control matrix (`/api/projects/:id/controls`) | 200 | 38 req/s | 247.2 ms | 297.2 ms | 372.4 ms | 0 |
| Knowledge graph (`/api/projects/:id/graph`) | 172 | 33 req/s | 269.3 ms | 516.4 ms | 623.7 ms | 0 |
| Ledger: full hash-chain + Merkle verify (`/api/ledger/verify`) | 77 | 14 req/s | 605.5 ms | 1216.1 ms | 1621.7 ms | 0 |

Measured over the public internet from a client in India, so latency includes the network round trip and TLS. The target is a single Node.js process with SQLite (WAL) on the hosting plan shown in the README. The ledger row re-hashes the whole chain and rebuilds the Merkle tree on every request.
