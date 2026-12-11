# Test plan — Smart Vitals (CMS22301)

Every requirement R1–R11 is covered by (a) an automated check in the live self-test suite (`POST /api/tests/run`, surfaced in **Documentation → Run self-tests**) and (b) a manual demonstration step for the 10-minute live demo. Each automated check reports pass/fail, detail and duration — screenshot the result table as evidence.

## Requirement → test coverage

| Req | Requirement (short) | Automated checks | Manual demo evidence |
|---|---|---|---|
| R1 | IoT-style ingestion (batched device feed, auth) | TC-01, TC-05 | Admin → Device fleet: fleet posting; pipeline feed on Dashboard |
| R2 | Real-time monitoring & ML analysis | TC-09, TC-10 | Dashboard live grid + Model Lab playground prediction |
| R3 | Automated alerting to responsible clinician | TC-07 | Trigger scenario; alert appears realtime with MRN/vitals/timestamp |
| R4 | Alert workflow (acknowledge → resolve) | TC-08 | Alerts view: acknowledge then resolve; audit entries visible in Admin |
| R5 | Auth, access control, scoping, brute-force defence | TC-02, TC-03, TC-04, TC-14 | Wrong-password rejection; clinician B cannot open clinician A's patient |
| R6 | Audit logging & accountability | TC-08 (+ Admin audit view) | Admin → Audit: LOGIN/ALERT/THRESHOLD/CLINICIAN_NOTIFIED entries |
| R7 | Model lifecycle (train/evaluate/compare/activate) | TC-15 (+ TC-09) | Model Lab: train RULES/LOGREG/MLP/FOREST, compare, activate |
| R8 | Per-patient thresholds with safety caps | TC-12 | Patient detail: adjust hrMax, save, verify chart/history & audit |
| R9 | Sensor-fault robustness (dropout, flatline, spike, delay, duplicates) | TC-06, TC-11, TC-13 | Simulator fault sliders; spike → no alert; duplicate → no double alert |
| R10 | Patient portal (own data only) | Manual (below) | Portal code login: own readings/thresholds only |
| R11 | Containerisation & deployment | Manual (below) | `docker compose up` brings up app+simulator+realtime |

## Manual test scripts

### Portal isolation (R10)
1. Sign in to the portal with Fatima Noor's code `581204` → only SV-1005 data visible.
2. Attempt another patient's portal code from the same session — not possible (session binds one patient).
3. Try a wrong code 8+ times → 429 rate-limited (also TC-14).

### Live demo sequence (10-minute assessment demo — the video at `public/demo/smart-vitals-demo.mp4` is the *backup*)
1. (0:00) Sign in as Dr Amara Chen — dashboard loads, realtime readings flowing.
2. (2:00) Admin → Device fleet → start *critical desaturation* scenario on SV-1010 (assign to Chen for the demo or use Chen's cohort SV-1001–1004) — alert fires live with explanation block.
3. (3:30) Alerts: open the critical alert, read "Why this alert fired", acknowledge → resolve.
4. (5:00) Patient detail: adjust hrMax, show ThresholdEdit history.
5. (6:30) Model Lab: train FOREST, compare leaderboard (patient-wise split + always-NORMAL baseline footnote), activate MLP, playground prediction.
6. (8:30) Docs → Run self-tests → 15/15 pass screenshot.
7. (9:30) Patient portal with access code — close on own-data view.

### Containerisation (R11)
1. `cp .env.example .env` and fill secrets.
2. `docker compose up --build` — three services healthy.
3. First run: `curl -X POST http://localhost:3000/api/admin/seed -H 'content-type: application/json' -d '{"confirm": true}'`.
4. Sign in and confirm dashboard + simulator + realtime behave identically to local run.

## Regression matrix (automated suite, live system)

| ID | Req | Name | Assertion core |
|---|---|---|---|
| TC-01 | R1 | Database reachable and seeded | counts ≥ thresholds |
| TC-02 | R5 | Wrong password rejected | 401 |
| TC-03 | R5 | Unauthenticated access denied | 401 |
| TC-04 | R5 | Clinician scoping | 403 unassigned / 200 assigned |
| TC-05 | R1 | Ingest requires device key | 401 |
| TC-06 | R9 | Spike stored as BAD, zero alerts | bad=1, Δalerts=0 |
| TC-07 | R3 | Critical reading alerts clinician | alert created, MRN+CRITICAL+timestamp in message, explanation present |
| TC-08 | R4 | Ack → resolve workflow | status transition |
| TC-09 | R2 | Active model valid probabilities | Σprobs≈1 |
| TC-10 | R2 | Rule band cases | 4/4 expected labels |
| TC-11 | R9 | Flatline SUSPECT / spike BAD | quality flags |
| TC-12 | R8 | Threshold persist | write+revert |
| TC-13 | R9 | Duplicate delivery idempotent | 2nd post: duplicates=1, stored=0, no new rows/alerts |
| TC-14 | R5 | Portal brute-force rate-limited | 429 within 10 attempts, limiter reset |
| TC-15 | R7 | Patient-wise split + beats baseline | split metadata present, critical recall > 0 vs baseline 0 |

## Known gaps (honest)
- No load/stress test harness in-repo (the Admin *data storm* scenario is the qualitative equivalent).
- Browser E2E is manual (agent-driven screenshots during development); the automated suite is API-level by design so it runs headlessly against the live system.
- Docker builds were authored to spec but **not executed in the authoring sandbox** (no Docker daemon available there); they follow the standalone-output contract of `next.config.ts` (`output: "standalone"`) and must be smoke-tested on a machine with Docker — included in the R11 demo step above.
