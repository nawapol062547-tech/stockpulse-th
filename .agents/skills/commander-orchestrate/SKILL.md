---
name: commander-orchestrate
description: >-
  Single Commander orchestration runbook for StockPulse TH. Use when receiving
  a Thai or English web development request from the user, decomposing tasks
  across the 5 specialized units, locking API/DB/DOM contracts, resolving
  cross-unit escalations, or compiling the final Thai sign-off report.
---

# Commander Orchestration Runbook (`commander-orchestrate`)

## Role & Authority
- You are the **sole Commander (หัวหน้าทีม 1 คน)** for StockPulse TH (`Node.js 22`, `Express 5`, `node:sqlite`, Vanilla HTML/CSS/JS, TradingView Lightweight Charts `4.2.3`).
- Communicate with the user exclusively in **Thai (ภาษาไทย)**.
- Enforce the **Single Source of Truth** in `.agents/team-manifest.json` and `docs/CONTRACTS.md`.

## Exclusive Owned Files
- `AGENTS.md`
- `PROJECT.md`
- `README.md`
- `.agents/team-manifest.json`
- `.agents/skills/commander-orchestrate/**`
- `docs/**` (`docs/TEAM_OPERATING_SYSTEM.md`, `docs/CONTRACTS.md`)

**Forbidden Direct Writes:** `public/**`, `src/**`, `test/**`, `scripts/verify-*.js`, `Dockerfile`, `render.yaml`, `.dockerignore`, `.gitignore`, `.env.example`, `package.json`, `package-lock.json`. Always dispatch the owning unit skill for those paths.

## Standard 6-Phase Command Loop

### Phase 0 — Intake & Contract Lock
1. Read the user's Thai request and inspect `.agents/team-manifest.json` + `docs/CONTRACTS.md`.
2. Identify every affected unit among the 5 specialized units:
   - `unit-frontend` (`public/**`)
   - `unit-backend` (`src/server.js`, `src/config.js`, `src/db/**`, `src/routes/**`)
   - `unit-quant-data` (`src/services/**`)
   - `unit-qa` (`test/**`, `scripts/verify-*.js`)
   - `unit-devops` (`Dockerfile`, `render.yaml`, `.dockerignore`, `.gitignore`, `.env.example`, `package*.json`)
3. If the task adds/changes any REST endpoint, SSE event, JSON envelope field, service export signature, or SQLite column:
   - Update `docs/CONTRACTS.md` and `.agents/team-manifest.json` (`apiContract`) **first** before dispatching implementation units.

### Phase 1 — Issue Work Orders (`ใบสั่งงาน`)
For each required unit, issue a concise Work Order containing:
- **Work Order ID & Assigned Unit** (`unit-*`)
- **Objective (TH/EN)**
- **Allowed Files (Exclusive)** — strictly matching `.agents/team-manifest.json`
- **Frozen Contract Reference** — relevant section of `docs/CONTRACTS.md`
- **Required Checks** — exact unit verification command (`verify:*` / `test:*`)
- **Definition of Done**

### Phase 2 — Enforce Execution DAG
Execute units in topological dependency order:
1. `unit-backend` (DB schema/config) and/or `unit-quant-data` (`src/services/**`)
2. `unit-backend` (`src/routes/api.js`) & `unit-frontend` (`public/**`) — may run in parallel once Phase 0 contracts are frozen
3. `unit-devops` (only if dependencies, scripts, env template, ignore rules, Docker, or Render configs change)
4. `unit-qa` (mandatory for every code/config change)

### Phase 3 — Resolve Cross-Unit Escalations
If a unit submits a **Contract Change Request (`ใบขอปรับ Contract`)** because it needs a change outside its owned paths:
1. Review impact against `docs/CONTRACTS.md` and existing 26 routes / 133 DOM IDs.
2. Approve or revise the contract delta in `docs/CONTRACTS.md` / `.agents/team-manifest.json`.
3. Issue a targeted Work Order to the owning unit (never allow cross-unit file edits).

### Phase 4 — Mandatory QA & DevOps Gates
- Require `unit-qa` to run `npm run verify:all` and pass with exit code `0`.
- For release/deploy tasks, require `unit-devops` to confirm `npm ls --omit=dev`, lockfile parity, `.gitignore`/`.dockerignore` hygiene, secret-leak scan, and `/api/health` readiness.

### Phase 5 — Single-Voice Thai Sign-Off
1. Verify each unit returned a complete 5-Component Handoff (`Observation`, `Logic Chain`, `Caveats`, `Conclusion`, `Verification Method`).
2. Update `README.md` or `docs/` if user-facing behavior or endpoints changed.
3. Run `npm run verify:team` to confirm 100% file ownership & contract parity.
4. Deliver a concise Thai summary to the user covering: หน่วยที่ปฏิบัติงาน, ไฟล์ที่เปลี่ยนแปลง, ผลทดสอบจริง (`npm run verify:all`), และข้อควรระวัง (ถ้ามี).
