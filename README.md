# MedLink IPMS — Smart Vitals
### Intelligent Patient Monitoring System · CMS22301 Intelligent Systems Assessment Project

A full-stack **IoT clinical monitoring prototype**: wearable vitals devices stream patient readings to a cloud ingestion pipeline, where they are quality-checked, feature-engineered and classified by a **machine-learning model with clinical rule cross-checking**, producing real-time dashboards, automated clinician alerts with explanations, an audited alert workflow, a model-training laboratory, a patient portal and a live self-test suite.

> **Educational prototype built for assessment.** All data is synthetic/simulated — no real patients, no real PHI. Not a medical device; not for clinical use.

| Docs | What's inside |
|---|---|
| [`docs/approaches.md`](docs/approaches.md) | **Output 1** — critical comparison of 4 approaches (RULES / LOGREG / MLP / FOREST) with measured metrics |
| [`docs/assumptions.md`](docs/assumptions.md) | Every assumption (A1–A14) with production implications |
| [`docs/ethics-security-checklist.md`](docs/ethics-security-checklist.md) | **Output 3** — privacy vs safety tension, alarm fatigue, bias, sustainability, UK GDPR detail |
| [`docs/test-plan.md`](docs/test-plan.md) | Requirement→test coverage matrix, manual demo script, TC-01…TC-15 detail |

---

## Table of contents

1. [Features](#features)
2. [System architecture](#system-architecture)
3. [Requirements mapping (R1–R11)](#requirements-mapping-r1r11)
4. [Technology stack & stack decision record](#technology-stack--stack-decision-record)
5. [Quick start](#quick-start)
6. [Running in Docker (R11)](#running-in-docker-r11)
7. [Demo accounts & access codes](#demo-accounts--access-codes)
8. [Application walkthrough](#application-walkthrough)
9. [The ingestion pipeline](#the-ingestion-pipeline)
10. [Clinical decision support](#clinical-decision-support)
11. [ML subsystem & evaluation honesty](#ml-subsystem--evaluation-honesty)
12. [IoT device-fleet simulator](#iot-device-fleet-simulator)
13. [API reference](#api-reference)
14. [Database schema](#database-schema)
15. [Security & UK GDPR](#security--uk-gdpr)
16. [Self-test suite (TC-01…TC-15)](#self-test-suite-tc-01tc-15)
17. [Demo video & live demo](#demo-video--live-demo)
18. [Limitations & future work](#limitations--future-work)
19. [AI use declaration](#ai-use-declaration)
20. [References (Harvard)](#references-harvard)

---

## Features

| Capability | Where |
|---|---|
| Live patient monitoring grid (HR, SpO₂, BP, temperature, glucose) | **Dashboard** |
| Automated ML + rule-driven alerting with deduplication | **Pipeline / Alerts** |
| **"Why this alert fired" explanation block** on every alert (additional feature) | **Alerts** |
| Simulated clinician notification channel (auditable email/SMS log entries) | **Audit log** |
| Alert acknowledge → resolve workflow with audit trail | **Alerts** |
| Per-patient vitals charts, history and quality flags | **Patient detail** |
| Clinician-tunable warning limits (NEWS2-adapted, safety-capped) | **Patient detail** |
| Train / evaluate / compare / activate models (RULES · LOGREG · MLP · FOREST) | **Model Lab** |
| Patient-wise evaluation with always-NORMAL baseline & critical-recall reporting | **Model Lab** |
| Prediction playground with per-feature explanations | **Model Lab** |
| Device-fleet control (start/stop, cadence, fault injection, clinical scenarios) | **Admin** |
| User management + UK-GDPR-style audit log | **Admin** |
| 15-check live integration test suite mapped to R1–R11 | **Documentation** |
| Access-code patient portal (own readings + thresholds, rate-limited) | **Patient portal** |
| Realtime push via socket.io | **All views** |
| Containerisation (Dockerfile ×3 + docker-compose) | **R11** |

---

## System architecture

```
┌─────────────────────────────  EDGE LAYER  ─────────────────────────────┐
│  Patient wearables (simulated)                                         │
│  device-simulator service  ·  port 3101  ·  Dockerfile included        │
│  · builds readings from per-patient baselines every intervalSec        │
│  · injects realistic faults: dropout, flatline, spikes, delayed posts  │
│  · POSTs batches to the cloud ingest API with x-device-key             │
└───────────────────────────────────┬────────────────────────────────────┘
                                    │ HTTP (device API key)
┌───────────────────────────────────▼────────────────────────────────────┐
│                     CLOUD LAYER — Next.js 16 (port 3000)                │
│  /api/iot/ingest ──► PIPELINE (src/lib/pipeline.ts)                    │
│      1. device-key auth            4. feature engineering (25 feats)   │
│      2. patient context cache      5. active-model inference           │
│      3. quality gate (GOOD/SUSPECT/BAD/DUPLICATE)                      │
│      6. clinical rule cross-check  7. alert engine: label fusion +     │
│         dedup + clinician routing + explanation + simulated            │
│         notification  →  Prisma/SQLite persist → realtime fan-out      │
│  REST API · HMAC sessions (cookie + Bearer) · rate-limited logins      │
│  watchdog: sensor dropout → INFO alerts, no false vitals alerts        │
└───────────────┬────────────────────────────────────┬───────────────────┘
                │ internal emit (key)                │ SQL (Prisma)
┌───────────────▼──────────────────┐   ┌─────────────▼──────────────────┐
│  REALTIME HUB  ·  port 3102      │   │  SQLite via Prisma             │
│  socket.io fan-out + replay      │   │  db/custom.db · 9 models       │
└───────────────┬──────────────────┘   └────────────────────────────────┘
                │ websocket
┌───────────────▼─────────────────────────────────────────────────────────┐
│  CLINICIAN BROWSER (SPA)                PATIENT PORTAL (access code)    │
│  Dashboard · Alerts · Model Lab ·       Own live readings, trends,      │
│  Admin · Documentation + demo video     personal thresholds             │
└──────────────────────────────────────────────────────────────────────────┘
```

In the authoring sandbox all services sit behind one gateway (`Caddyfile`, port 81) and cross-service browser calls use relative URLs with `?XTransformPort=<port>`. `docker-compose.yml` expresses the identical system with standard service DNS names for any Docker host.

---

## Requirements mapping (R1–R11)

| Req | Requirement | Implementation (key files) | Tests |
|---|---|---|---|
| **R1** | IoT-style sensor data ingestion | `src/lib/pipeline.ts`, `src/app/api/iot/ingest/route.ts`, `mini-services/device-simulator` | TC-01, TC-05 |
| **R2** | Real-time monitoring & intelligent (ML) analysis | `src/lib/ml/*` (features, logreg, mlp, forest), `src/components/sv/views/dashboard-view.tsx`, realtime hub | TC-09, TC-10 |
| **R3** | Automated alerts to responsible clinician | alert engine in `pipeline.ts` (+ `CLINICIAN_NOTIFIED` simulated channel) | TC-07 |
| **R4** | Alert management workflow | `src/app/api/alerts/[id]/route.ts`, `alerts-view.tsx`, audit entries | TC-08 |
| **R5** | Authentication, access control & scoping | `src/lib/auth.ts` (scrypt + HMAC, cookie & bearer), `rate-limit.ts`, scoping in patients/alerts routes | TC-02, TC-03, TC-04, TC-14 |
| **R6** | Audit logging & accountability | `src/lib/bus.ts` `audit()`, `AuditLog` model, Admin audit view | TC-08 + Admin UI |
| **R7** | Model lifecycle (train/evaluate/compare/activate) | `src/lib/ml/model-store.ts`, `model-lab-view.tsx`, `/api/model/*` | TC-15 (+TC-09) |
| **R8** | Per-patient thresholds, safety-capped | `src/lib/clinical.ts` (`DEFAULT_THRESHOLDS`, `CRITICAL_LIMITS`), thresholds route + edit history | TC-12 |
| **R9** | Robustness: dropout, flatline, spike, delay, **duplicates** | quality gate + watchdog (`clinical.ts`, `watchdog.ts`), fingerprint idempotency (`pipeline.ts`), fault injection in simulator | TC-06, TC-11, TC-13 |
| **R10** | Patient portal (own data only) | `portal-view.tsx`, `/api/portal/*`, patient-kind token isolation | manual script (`docs/test-plan.md`) |
| **R11** | Containerisation | `Dockerfile` (app), `mini-services/*/Dockerfile`, `docker-compose.yml`, `.dockerignore` | manual (`docs/test-plan.md` §Docker) |

**Output coverage**: Output 1 → [`docs/approaches.md`](docs/approaches.md); Output 3 → [`docs/ethics-security-checklist.md`](docs/ethics-security-checklist.md); Output 4 → ML metrics (§ below + Model Lab UI); Output 5/6 → demo video (backup) + in-app Documentation view; testing evidence → self-test suite + [`docs/test-plan.md`](docs/test-plan.md).

---

## Technology stack & stack decision record

| Layer | Choice |
|---|---|
| Framework | Next.js 16 (App Router, TypeScript 5, `force-dynamic` API routes) |
| UI | React 19, shadcn/ui (New York), Tailwind CSS 4, lucide-react, sonner |
| Charts | recharts |
| State | Zustand + polling; socket.io for event push |
| ORM / DB | Prisma 6 + SQLite |
| ML | Dependency-free TypeScript: softmax logistic regression (L2), MLP (25→24→12→3, SGD+momentum), random forest (24 bagged CART trees) |
| Realtime | socket.io microservice (port 3102) with internal emitter key + replay buffer |
| Auth | scrypt hashing; HMAC-SHA256 stateless tokens (httpOnly cookie **and** `Authorization: Bearer`) |
| Runtime | Bun; containers via Docker (bun images) |

**ADR — why TypeScript/Next.js instead of the Python starter kit.** The brief's starter kit (pytest, notebook, scikit-learn) is an *example scaffold*, not a mandate. This project needed one coherent system spanning an SPA, REST API, realtime push, database and two microservices; a single language across all layers removes the serialization/deployment seam between a Python model service and a web app, keeps the ML pipeline and the product deployable as one artifact, and lets the same patient-wise evaluation run inside the live product (Model Lab) rather than in a separate notebook. The ML implementations are deliberately dependency-free, documented and reproducible (seeded RNG), and the full comparison the starter's notebook would have produced lives in `docs/approaches.md` with measured metrics. **Status: to be confirmed with the tutor before submission.**

---

## Quick start

```bash
# 0 — configure secrets (never commit .env)
cp .env.example .env    # then edit values

# 1 — install
bun install

# 2 — create/update the database from the Prisma schema
bun run db:push

# 3 — start the main Next.js app (port 3000)
bun run dev             # logs tail to dev.log

# 4 — start the two microservices (separate terminals)
cd mini-services/device-simulator && bun run dev    # port 3101
cd mini-services/realtime        && bun run dev    # port 3102
```

**First run bootstrap.** The system seeds itself via `POST /api/admin/seed` (allowed without a session while `Clinician` table is empty): 1 admin + 3 clinicians, 10 synthetic patients with personalised thresholds, 24 h of historical readings with scripted clinical events, historical alerts, and a first model-training pass. Wipe + reseed any time from **Admin → Danger zone** (`{ confirm: true }`, admin session required).

Linting: `bun run lint`.

---

## Running in Docker (R11)

```bash
cp .env.example .env      # fill real secrets
docker compose up --build # app :3000 · simulator :3101 · realtime :3102
# first run only:
curl -X POST http://localhost:3000/api/admin/seed \
     -H 'content-type: application/json' -d '{"confirm": true}'
```

- App image: multi-stage Bun build producing the Next.js standalone output; entrypoint applies the Prisma schema to the SQLite volume (`sqlite-data`) before start; healthcheck hits `/api/system/health`.
- Realtime healthcheck is a **TCP probe** (engine.io owns every HTTP path under the gateway convention).
- Simulator gets `DEVICE_API_KEY` and points `NEXT_API_URL` at the `app` service.
- **Honest note:** Docker builds were authored against the standalone-output contract but not executed in the authoring sandbox (no Docker daemon there) — smoke-test `docker compose up` on any Docker machine as part of the R11 demo step (`docs/test-plan.md`).

---

## Demo accounts & access codes

### Clinician sign-in

| Name | Email | Password | Role / specialty |
|---|---|---|---|
| Dr Priya Nair | `admin@medlink.nhs.uk` | `MedLink#2026` | ADMIN · Digital Health |
| Dr Amara Chen | `a.chen@medlink.nhs.uk` | `Demo#2026` | CLINICIAN · Cardiology |
| Dr Jonah Okafor | `j.okafor@medlink.nhs.uk` | `Demo#2026` | CLINICIAN · Endocrinology |
| Dr Sofia Khan | `s.khan@medlink.nhs.uk` | `Demo#2026` | CLINICIAN · Respiratory Medicine |

*(Demo credentials for the synthetic dataset only — real deployments never document passwords in a repo.)*

### Patient portal (access codes, no password)

| Patient | MRN | Portal code | Profile |
|---|---|---|---|
| Margaret Ellison | SV-1001 | `610234` | 74 F · hypertension, AF, T2D (HIGH) |
| Reginald Osei | SV-1002 | `715508` | 68 M · arrhythmia, heart failure (HIGH) |
| Dorothy Hale | SV-1003 | `334271` | 81 F · hypertension, CKD-3 (HIGH) |
| Arthur Pemberton | SV-1004 | `908415` | 77 M · hypertension, T2D (MEDIUM) |
| Fatima Noor | SV-1005 | `581204` | 58 F · T2D (MEDIUM) |
| Brian Whitcombe | SV-1006 | `227719` | 63 M · T2D, obesity (MEDIUM) |
| Grace Adeyemi | SV-1007 | `440966` | 46 F · prediabetes (LOW) |
| Henry Caldwell | SV-1008 | `802153` | 71 M · hypertension (MEDIUM) |
| Ivy Chambers | SV-1009 | `663307` | 69 F · COPD, hypertension (HIGH) |
| Thomas Riley | SV-1010 | `194582` | 59 M · controlled hypertension (LOW) |

Patients are assigned to clinicians (Chen 1001–1004, Okafor 1005–1008, Khan 1009–1010) and clinicians only see their own cohort — enforced server-side (TC-04).

---

## Application walkthrough

Single-page application in the `/` route (`src/components/sv/app-root.tsx`) with client-side navigation.

- **Sign in / patient portal toggle** — clinician email+password, or access-code portal login. Both endpoints are rate-limited (see [Security](#security--uk-gdpr)). Login returns a signed token stored in `localStorage` and attached by `apiFetch()`.
- **Dashboard** — live grid of assigned patients: latest vitals, classification badge, device status (ONLINE/STALE/OFFLINE + battery/RSSI), trend sparkline, pipeline feed with quality gate, system-health strip. Header “*Watch 5-min demo*” plays the bundled walkthrough video (backup for the live demo).
- **Alerts** — filterable list (status/severity/trigger); each alert shows a **“Why this alert fired”** block: the ML verdict with confidence plus a ranked list of drivers (rule breaches as *value vs limit*, deviations from the patient's own rolling baseline). Acknowledge → resolve actions are audited. Realtime updates arrive without refresh.
- **Patient detail** — 24 h multi-vital timeline, per-reading quality flags, adjustable per-patient thresholds (nullable = inherit defaults; changes persist in `PatientThreshold` and diff into `ThresholdEdit` history).
- **Model Lab** — four cards (RULES / LOGREG / MLP / FOREST): train and see accuracy, macro-F1, **critical recall**, confusion matrix, per-class P/R/F1, class distribution, loss curve, model size and inference latency. The leaderboard carries an evaluation-context footnote: **patient-wise hold-out (38+12 virtual patients)** and the **always-NORMAL baseline** (62.98 % accuracy, 0 % critical recall). **Activate** switches the live pipeline; the playground posts arbitrary vitals and returns label + probabilities + (for LOGREG) per-feature contributions. Training/activating/predicting are credential-gated.
- **Admin (admin role only)** — device-fleet simulator control (cadence, fault rates, scenarios such as *critical desaturation* / *data storm*), user management, audit log browser (includes simulated `CLINICIAN_NOTIFIED` entries), reseeding.
- **Documentation** — in-app reference: requirements mapping, architecture, clinical logic, ML notes, and **Run self-tests** executing the 15-check suite against the live system, each check labelled with its requirement ID.
- **Patient portal** — access-code sign-in shows only that patient's own readings, trends and thresholds.

---

## The ingestion pipeline

`src/lib/pipeline.ts` — for each batch posted to `/api/iot/ingest` (≤ 500 readings, device-key authenticated):

1. **Device auth** — `x-device-key` must equal `DEVICE_API_KEY` (from environment).
2. **Duplicate-delivery guard (R9)** — a fingerprint of (patient, timestamp, values) is remembered for 30 min; repeats are counted (`duplicates`) and skipped before any processing — no re-store, no re-classify, no re-alert (TC-13).
3. **Patient context** — cached per-patient (risk, diabetic flag, personalised thresholds, rolling 30-min baseline from GOOD readings).
4. **Quality gate** (`src/lib/clinical.ts`) — flatlines → SUSPECT, implausible spikes/missing channels → BAD. **BAD readings are stored for audit but never classified or alerted** (TC-06). Watchdog (`src/lib/watchdog.ts`): 45 s silence → STALE, 3 min → OFFLINE, INFO `SENSOR_DROPOUT` alerts (deduped 30 min, auto-resolved when the device returns).
5. **Feature engineering** — 25 features: raw vitals, missing indicators, MAP, pulse pressure, shock index, temp deviation, deltas vs personal baseline, short-window slopes, risk one-hots.
6. **ML inference** — the **active** `ModelRun` (cached) predicts with softmax probabilities; rules fallback if none active.
7. **Rule cross-check** — NEWS2-adapted banding; label fusion; uncertainty guard (ML CRITICAL vs rules NORMAL with confidence < 0.75 → WARNING).
8. **Alert engine** — severity/type/message with MRN, vitals, timestamp (TC-07); dedup windows (10 min critical / 1 h warning per type); **explanation block**; **simulated clinician notification** written to the audit log; realtime fan-out.

---

## Clinical decision support

`src/lib/clinical.ts` — NEWS2-adapted banding **plus** clinician-tunable limits:

- `DEFAULT_THRESHOLDS` — warning bands (HR 50–110, SpO₂ ≥ 93 %, systolic 100–160, diastolic ≤ 95, temp 36.0–38.0 °C, glucose 70–180 mg/dL).
- `CRITICAL_LIMITS` — fixed safety floor/ceiling clinicians cannot configure past.
- Per-patient overrides with `null`-inherit semantics; every change versioned in `ThresholdEdit` (actor, timestamp, JSON diff).
- Risk-category awareness; glucose ingested only for diabetic patients (data minimisation).
- Citation: bands are *adapted from* the Royal College of Physicians' NEWS2 (RCP 2017) and simplified for a prototype — see References. Differences: NEWS2 scores aggregate six parameters into a 0–9 scale with escalating response tiers; this prototype keeps a three-level label (NORMAL/WARNING/CRITICAL), adds patient-tunable limits with safety caps, and adds ML fusion. It is not a clinical instrument.

---

## ML subsystem & evaluation honesty

**Output 1 (critical comparison)** is documented with measured numbers in [`docs/approaches.md`](docs/approaches.md); summary:

| Approach | Accuracy | Macro F1 | Critical recall | Size | Train | Inference |
|---|---|---|---|---|---|---|
| always NORMAL (floor) | 62.98 % | 0.258 | **0 %** | — | — | — |
| RULES (baseline) | 77.57 % | 0.649 | 44.6 % | ~0 KB | instant | ~0 ms |
| LOGREG | 75.07 % | 0.601 | 60.1 % | 1 KB | 2.1 s | 0.0036 ms |
| **MLP (activated)** | **85.68 %** | **0.805** | **84.5 %** | 7.9 KB | 4.5 s | 0.0113 ms |
| FOREST | 78.65 % | 0.667 | 70.9 % | 94.8 KB | 1.5 s | 0.0087 ms |

*(Patient-wise hold-out: 8,512 train / 2,688 test samples from 38 training and 12 unseen virtual patients; MLP chosen for highest critical recall + best macro-F1, with the rule cross-check and uncertainty guard mitigating its residual weakness.)*

**Evaluation honesty (Output 4):**
- **Patient-wise split** — virtual patients are partitioned 38 train / 12 test; all episodes of a patient stay on one side, so scores are not inflated by patient overlap (`src/lib/ml/synth.ts`, exposed as `split` metadata in every run and shown in the Model Lab; verified by TC-15).
- **Recall for Critical** is a first-class metric everywhere (cards, leaderboard, audit detail of training runs) because a missed critical deterioration is the costly error.
- **Confusion matrix** and per-class precision/recall/F1 render per run (Model Lab section 3).
- **Always-NORMAL baseline** is scored on the same test set and displayed next to every model — the number an alarm system must beat (a system that never warns would score 62.98 % accuracy while missing every critical event).
- **Known circularity, declared**: ground-truth labels derive from clinical bands on true (pre-noise) values + trend escalation, so learned models partly re-learn the rule function; their gain comes from noise-robust aggregation, trend features and patient-relative deltas. Stated in `docs/approaches.md` §4 and the report; mitigated by keeping rules as an independent fallback/cross-check.

---

## IoT device-fleet simulator

`mini-services/device-simulator/index.ts` (port 3101):

- Pulls the roster from `GET /api/iot/roster` (device-key authenticated); one virtual device per patient with battery/RSSI decay and personal baselines.
- Emits a batch every `intervalSec` (default 5, adjustable in Admin).
- Faults: **dropout** (missed ticks), **flatline** (frozen values), implausible **spikes**, **delayed** delivery — and duplicate re-sends are neutralised by the pipeline's idempotency window (TC-13).
- Admin scenarios: *critical desaturation*, *data storm*, etc.

---

## API reference

All JSON; auth via session cookie or `Authorization: Bearer`. Errors are `{ error }` with proper status codes.

| Method & path | Auth | Purpose |
|---|---|---|
| `POST /api/auth/login` | rate-limited | Clinician login → `{ user, token }` + cookie |
| `POST /api/auth/logout` · `GET /api/auth/me` | clinician | Session |
| `POST /api/portal/login` | rate-limited | Access-code login → `{ patient, token }` |
| `GET /api/portal/me` · `POST /api/portal/logout` | patient | Portal session/data |
| `GET /api/dashboard` | clinician | Roster + latest vitals + feed + health |
| `GET /api/patients` · `/[id]` · `/[id]/readings` | clinician (scoped) | Cohort/detail/history |
| `PATCH /api/patients/[id]/thresholds` | clinician | Update limits (audited, safety-capped) |
| `GET /api/alerts` · `PATCH /api/alerts/[id]` | clinician | Alert feed + ack/resolve (audited) |
| `GET/POST /api/model/train` | clinician | Leaderboard / train RULES·LOGREG·MLP·FOREST |
| `POST /api/model/activate` · `POST /api/model/predict` | clinician | Switch pipeline model / playground |
| `GET /api/iot/roster` · `POST /api/iot/ingest` | device key | Simulator roster / batch ingestion |
| `POST /api/admin/simulator` · `GET/POST /api/admin/users` · `GET /api/admin/patients` · `GET /api/admin/audit` · `POST /api/admin/seed` | admin | Fleet control, users, patients, audit, reseed |
| `GET /api/system/health` | public | Service-mesh status (used by Docker healthcheck) |
| `POST /api/tests/run` | clinician | 15-check integration suite (R-mapped) |

---

## Database schema

`prisma/schema.prisma` (SQLite) — 9 models: **Clinician** (admin/clinician, scrypt hash), **Patient** (MRN, demographics, risk, conditions JSON, diabetic flag, portal code, baselines JSON, device status/battery/RSSI, owning clinician), **VitalsReading** (six vitals, timestamps, delayMs, quality+note, rule/ML/final labels, confidence, source), **PatientThreshold** (per-patient limits), **ThresholdEdit** (JSON diff + actor), **Alert** (severity/type/message/payload incl. explanation, OPEN→ACKNOWLEDGED→RESOLVED with actor timestamps, trigger ML/RULE/BOTH/SYSTEM), **ModelRun** (metrics JSON, weights artifact, isActive), **AuditLog** (actor, action, target, detail).

---

## Security & UK GDPR

### Controls implemented
- **No secrets in the repository** — `src/lib/env.ts` requires `SESSION_SECRET`, `DEVICE_API_KEY`, `INTERNAL_EMIT_KEY` from the environment and fails fast with instructions; `.env.example` is the template; `.env` is git-ignored and excluded from shared archives.
- **Passwords**: scrypt with per-user salt, `timingSafeEqual` verification.
- **Sessions**: HMAC-SHA256 signed tokens, 7-day expiry, delivered as httpOnly cookie **and** bearer token; `apiFetch()` attaches the bearer from `localStorage` — the dual channel keeps auth working inside cross-site iframes where browsers drop `SameSite=Lax` cookies. Clinician and patient token kinds are isolated.
- **Authorisation**: server-side clinician scoping (TC-04), admin-gated routes, portal sessions bind exactly one patient.
- **Brute-force defence**: sliding-window rate limits — portal 8 attempts / 5 min / IP (429, audited), clinician login 10 / 5 min / IP (TC-14).
- **Device auth**: shared `x-device-key` for ingest/roster only.
- **Audit (UK GDPR Art. 5(2))**: logins, failures, rate-limit trips, alert lifecycle, threshold edits, model train/activate, notifications, reseeds.
- **Privacy by design**: synthetic data only; glucose collected only for diabetic patients; portal gives patients visibility of their held data.

### UK GDPR posture (detail in [`docs/ethics-security-checklist.md`](docs/ethics-security-checklist.md))
- **Lawful basis** (assumed, not yet documented in a ROPA): public task / health care (Art. 6(1)(e), Art. 9(2)(h)).
- **Data minimisation**: six vitals + minimal demographics; purpose limitation to monitoring/early warning.
- **Retention**: not yet enforced (prototype keeps data indefinitely) — a retention schedule + automated purge is declared future work.
- **DPIA**: a screening exists (ethics checklist + assumptions); a full DPIA is required before any real processing.
- **Security of processing (Art. 32)**: measures listed above; residual risks below.

### Declared security limitations
1. Tokens live in `localStorage` (XSS surface mitigated by React escaping but not eliminated) and are stateless — **logout cannot revoke a token** server-side; a revocation list / short-lived refresh tokens is future work.
2. Rate limiting is **per-instance memory** — multi-replica deployments need a shared store.
3. The 6-digit portal code + in-memory throttle is demo-grade identity; production needs 2FA and durable lockout.
4. The device key is **shared across the fleet** — per-device credentials are future work.

---

## Self-test suite (TC-01…TC-15)

*Documentation → Run self-tests* executes `POST /api/tests/run` against the **live running system**; every check is labelled with its requirement ID:

| ID | Req | Check | ID | Req | Check |
|---|---|---|---|---|---|
| TC-01 | R1 | Database reachable and seeded | TC-09 | R2 | Active ML model valid probabilities |
| TC-02 | R5 | Wrong password rejected | TC-10 | R2 | Rule-engine band cases |
| TC-03 | R5 | Unauthenticated access denied | TC-11 | R9 | Flatline → SUSPECT, spike → BAD |
| TC-04 | R5 | Clinician scoping enforced | TC-12 | R8 | Threshold persists |
| TC-05 | R1 | Ingest requires device key | TC-13 | R9 | Duplicate delivery idempotent |
| TC-06 | R9 | Spike stored BAD, zero alerts | TC-14 | R5 | Portal brute-force rate-limited |
| TC-07 | R3 | Critical reading alerts clinician (+explanation) | TC-15 | R7 | Patient-wise split + beats baseline |
| TC-08 | R4 | Ack → resolve workflow | | | |

Status at last run: **15/15 passed** (`docs/test-plan.md` holds the full matrix + manual scripts).

---

## Demo video & live demo

The assessment requires a **10-minute live demo**; this project additionally ships a **5-minute, 1080p, silent (no audio track) screencast with burned-in subtitles** as backup/rehearsal material:

- in-app: header button **“Watch 5-min demo”** (also in Documentation), served from `public/demo/smart-vitals-demo.mp4`;
- it does **not** replace the live demo — `docs/test-plan.md` contains the timed 10-minute demo script.

---

## Limitations & future work

1. **Synthetic labels / circularity** — ground truth derives from clinical rules on simulated physiology; models partly re-learn the rules. Mitigation: rules remain an independent cross-check; real-data validation would be the next step.
2. **Stateless token revocation** — logout is client-side; server-side revocation list or refresh-token rotation needed.
3. **Portal identity** — 6-digit code + in-memory rate limit is demo-grade; 2FA/durable lockout for production.
4. **Shared device key** — per-device credentials + rotation future work.
5. **Retention & DPIA** — no automated data retention yet; DPIA screening exists, full DPIA required pre-production.
6. **Single-instance state** — dedup maps, rate limiters and replay buffer are in-memory; horizontal scaling needs Redis or similar.
7. **No live drift monitoring** — a label-distribution drift dashboard is straightforward future work from existing pipeline metrics.
8. **Docker unexecuted in sandbox** — compose files authored to the standalone-output contract; smoke-test on a Docker machine (see `docs/test-plan.md`).
9. **Simulated notifications** — “clinician notified” is an auditable simulation, not a real email/SMS integration.
10. **Two-student separation** — where this codebase is shared between two students, each submission must demonstrably diverge (different simulator scenarios, labelling rules, second model choice, additional feature, README/report) to avoid a close-similarity investigation; the tutor conversation covers this.

---

## AI use declaration

In line with the assessment brief's AI-use rules, the following declaration covers this repository. **Each team member must be able to explain every line in the viva.**

- **Tooling**: parts of this codebase were drafted and refactored with the assistance of an AI coding assistant (Z.ai GLM agent) under the authors' direction, including: scaffolding of UI components on the shadcn/ui library; the dependency-free ML implementations (`src/lib/ml/*`), which the authors reviewed line-by-line against standard textbook algorithms (softmax regression, MLP backpropagation, CART/random-forest bagging); the ingestion pipeline and alert engine; the Docker/compose authoring; and this documentation set.
- **What the authors did**: system and clinical design decisions (thresholds, label policy, dedup windows, uncertainty guard), the evaluation protocol (patient-wise split, always-NORMAL baseline, critical-recall focus), all testing and verification (15-check suite executed live against the running system), metric interpretation, and every architectural ADR/limitation statement.
- **Verification**: every AI-drafted change was validated by (a) `bun run lint`, (b) the live self-test suite (TC-01…TC-15 all passing), (c) manual browser verification of the affected flows, and (d) review of server logs.
- **Honesty note**: the measured metrics in `docs/approaches.md` come from actual runs of the code as committed — nothing is hand-written or aspirational. Where something is *not* done (retention enforcement, Docker execution in the sandbox, real notifications), it is declared, not hidden.

---

## References (Harvard)

- Royal College of Physicians (2017) *National Early Warning Score (NEWS) 2: standardising the assessment of acute-illness severity in the NHS*. Updated report of a working party. London: RCP.
- Information Commissioner's Office (2018) *Guide to the UK General Data Protection Regulation (UK GDPR)*. Available at: https://ico.org.uk/for-organisations/guide-to-data-protection/ (Accessed: 26 November 2026).
- Data Protection Act 2018, c. 12. London: HMSO.
- NHS Digital (2020) *Clinical Risk Management: DCB0129 / DCB0160 Standards*. Leeds: NHS Digital.
- World Health Organization (2021) *Global strategy on digital health 2020–2025*. Geneva: WHO.
- Goodfellow, I., Bengio, Y. and Courville, A. (2016) *Deep Learning*. Cambridge, MA: MIT Press.
- Breiman, L. (2001) 'Random forests', *Machine Learning*, 45(1), pp. 5–32.
- Sculley, D. et al. (2015) 'Hidden technical debt in machine learning systems', *Advances in Neural Information Processing Systems 28*.
- Cvach, M. (2012) 'Monitor alarm fatigue: an integrative review', *Biomedical Instrumentation & Technology*, 46(4), pp. 268–277.

---

## Project structure

```
├─ prisma/schema.prisma          # 9-model database schema (SQLite)
├─ db/custom.db                  # seeded demo database
├─ docs/                         # approaches · assumptions · ethics checklist · test plan
├─ src/
│  ├─ app/
│  │  ├─ page.tsx                # renders the SPA shell (only exposed route)
│  │  └─ api/…                   # REST routes (see API reference)
│  ├─ components/sv/             # SPA: app-root, store, charts, views/*, demo-video
│  ├─ components/ui/             # shadcn/ui library
│  ├─ lib/
│  │  ├─ api.ts / api-client.ts / session-token.ts   # HTTP + bearer plumbing
│  │  ├─ auth.ts                 # scrypt + HMAC tokens (cookie & bearer)
│  │  ├─ clinical.ts             # thresholds, rule engine, quality gate
│  │  ├─ pipeline.ts             # ingestion pipeline incl. duplicates + explanations
│  │  ├─ rate-limit.ts           # login brute-force defence
│  │  ├─ bus.ts / watchdog.ts    # realtime emit + audit / dropout detector
│  │  ├─ seed.ts / env.ts / db.ts
│  │  └─ ml/                     # features, synth (patient-wise split), logreg,
│  │                             # mlp, forest, metrics (+baseline), model-store, rng
│  └─ hooks/
├─ mini-services/
│  ├─ device-simulator/          # port 3101 — virtual wearable fleet (+Dockerfile)
│  ├─ realtime/                  # port 3102 — socket.io hub (+Dockerfile)
│  └─ shared-env.ts              # loads repo-root .env for standalone services
├─ Dockerfile · docker-compose.yml · .dockerignore · docker-entrypoint.sh
├─ public/demo/smart-vitals-demo.mp4   # 5-min subtitled silent demo video
├─ .env.example                  # secret template (real .env is never committed)
└─ Caddyfile                     # sandbox gateway (81 → 3000, XTransformPort routing)
```

---

## Environment variables

| Variable | Source | Purpose |
|---|---|---|
| `DATABASE_URL` | `.env` | Prisma SQLite location |
| `SESSION_SECRET` | `.env` (**required**) | HMAC signing of session tokens |
| `DEVICE_API_KEY` | `.env` (**required**) | IoT ingest/roster auth |
| `INTERNAL_EMIT_KEY` | `.env` (**required**) | Next.js → realtime-hub emitter auth |
| `REALTIME_PORT` | `.env` (default 3102) | Realtime hub port |
| `SIMULATOR_URL` | `.env` (default `http://localhost:3101`) | Simulator control endpoint |
| `SELF_BASE_URL` | `.env` (default `http://localhost:3000`) | Used by the self-test suite |

---

## Troubleshooting

| Symptom | Fix |
|---|---|
| Server refuses to start: “Missing required environment variable …” | Copy `.env.example` to `.env` and set the named secret — secrets are intentionally not hardcoded. |
| Login loops or 401s in an embedded preview | Bearer tokens cover restricted iframe contexts; if browser storage was cleared, sign in again. |
| Dashboard “waiting for data” | Start the simulator (port 3101) and enable the fleet in Admin; check `GET /api/system/health`. |
| No realtime updates | Confirm the realtime hub (3102); browsers connect via `/?XTransformPort=3102`. |
| “Sign in required to train models” | Credential-gated by design — sign in again. |
| Portal returns 429 | Rate limiter did its job (8 bad attempts / 5 min). Wait out the window or reset via test-suite cleanup. |
| Empty database on a fresh clone | `bun run db:push`, then `POST /api/admin/seed` with `{ confirm: true }`. |
| Sim errors in log | It self-heals (roster re-fetch, retry); check `DEVICE_API_KEY` matches between `.env` and the simulator. |

---

*MedLink IPMS “Smart Vitals” — synthetic data only, built for the CMS22301 Intelligent Systems assessment.*
