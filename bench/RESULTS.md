# Niyam benchmark results

Generated 2026-12-06T20:02:49.506Z · Node v22.23.2

## 1. Field-name classifier (lexicon only, no AI)

Labelled set: **136 field names** in snake_case, camelCase and abbreviated forms (81 personal, 55 not personal).

| Metric | Value |
|---|---|
| Precision (personal vs not) | 100.0% |
| Recall (personal vs not) | 100.0% |
| F1 | 100.0% |
| Category accuracy on true positives | 100.0% |

No misclassifications.

> Caveat: this set was written by the team alongside the lexicon, so it works as a regression test rather than an unbiased estimate. A held-out set mined from public Indian open-source schemas is the next benchmark.

## 2. Value detectors

2000 synthetic positives per detector, and 10000 realistic non-personal strings (order ids, timestamps, UUIDs, amounts, build numbers, 16-digit references).

| Detector | Recall | False positives on look-alikes | Note |
|---|---|---|---|
| aadhaar | 100.0% | 88 / 10000 (0.9%) | Verhoeff checksum: a random 12-digit number passes 1 time in 10, so context rules decide severity |
| pan | 100.0% | 0 / 10000 (0.0%) | structure incl. 4th-character entity type |
| card | 100.0% | 50 / 10000 (0.5%) | Luhn checksum + issuer prefix |
| phone_in | 100.0% | 441 / 10000 (4.4%) | Indian mobile ranges 6-9 |
| upi | 100.0% | 0 / 10000 (0.0%) | known PSP handles |

## 3. Throughput

Synthetic repository: 1000 source files + a 50-table schema, **98,000 lines**. Full pipeline (discover, classify, detect, policy). Best of 3 runs on a laptop, offline mode.

| Runs (ms) | Best | Lines per second |
|---|---|---|
| 4202, 3899, 3748 | 3748 ms | 26,150 |
