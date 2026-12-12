# Project: StockPulse TH — Systematic 1-Commander + 5-Unit Web Development Operating System

## Architecture

StockPulse TH is a zero-build full-stack Node.js 22 + Express 5 + built-in `node:sqlite` + Vanilla HTML/CSS/JS + TradingView Lightweight Charts 4.2.3 web application. To establish a systematic, enforceable, and immediately usable AI + human web development operating system with **exactly 1 Commander (หัวหน้าสั่งการ 1 คน)** and **5 non-overlapping Specialized Units**, we combine four cohesive layers:

1. **Antigravity Always-On Command Layer (`AGENTS.md`)**:
   - Auto-discovered workspace rule at repository root (strictly `< 24,000` bytes, target `<= 10 KB`).
   - Enforces the Single Commander protocol (sole Thai interface to the user, task intake, Work Order decomposition, contract locking, mandatory QA/Release gates, single-voice Thai reporting).
2. **Antigravity Progressive-Disclosure Unit Skills (`.agents/skills/<name>/SKILL.md`)**:
   - 6 standards-compliant skills (`commander-orchestrate`, `unit-frontend`, `unit-backend`, `unit-quant-data`, `unit-qa`, `unit-devops`) with valid YAML frontmatter (`name` matching directory, third-person `description` stating WHAT + WHEN), enabling automatic progressive discovery and `/<skill-name>` invocation.
3. **Machine-Readable Governance & Automated Verification Layer (`.agents/team-manifest.json`, `scripts/verify-team-system.js`, `scripts/verify-frontend.js`, `test/governance.test.js`)**:
   - Zero external dependencies (pure Node.js 22 + `node:test`).
   - Enforces 100% exclusive file ownership across all workspace files (0 unowned, 0 overlapping), Antigravity rule/skill schema & byte-budget validity, 1:1 parity between all 26 live Express route handlers in `src/routes/api.js` and `team-manifest.json` / `docs/CONTRACTS.md`, 100% frontend `getElementById` & local static asset integrity, and Git/Docker hygiene.
4. **Thai Human-Facing Documentation & DevOps Hygiene Layer (`docs/TEAM_OPERATING_SYSTEM.md`, `docs/CONTRACTS.md`, `README.md`, `.gitignore`, `.dockerignore`, `package.json`, `package-lock.json`)**:
   - Comprehensive Thai user handbook with org chart, unit roles, copy-paste Thai command templates, Work Order/Handoff/Escalation formats, and live contract specifications.
   - Reconciles `package.json` ↔ `package-lock.json` Express 5.3.0 / dotenv 18.0.10 / cors 2.8.6 parity, ignores `.agents/teamwork/` in `.gitignore` while tracking `.agents/skills/` and `.agents/team-manifest.json`, and excludes `.agents`, `AGENTS.md`, `GEMINI.md`, `docs`, `scripts`, `PROJECT.md` from production Docker images via `.dockerignore`.

### Organizational Topology

```text
User (ภาษาไทย)
   │  Single entry & reporting point
   ▼
Commander (หัวหน้าทีม 1 คน — AGENTS.md + commander-orchestrate)
   ├── Unit 1: unit-frontend    (หน่วย Frontend & กราฟ UI/UX)         → public/**
   ├── Unit 2: unit-backend     (หน่วย Backend API, SSE & ฐานข้อมูล)   → src/server.js, src/config.js, src/db/**, src/routes/**
   ├── Unit 3: unit-quant-data  (หน่วยข้อมูลตลาด ข่าว & วิเคราะห์/BT)  → src/services/**
   ├── Unit 4: unit-qa          (หน่วย QA & ทดสอบระบบอัตโนมัติ)        → test/**, scripts/verify-*.js
   └── Unit 5: unit-devops      (หน่วย DevOps, Packaging & Release)    → Dockerfile, render.yaml, .dockerignore, .gitignore, .env.example, package*.json
```

## Feature Inventory

Every feature discovered across Survey Explorers 1, 2, and 3 is assigned to Milestone M1 (single cohesive implementation + verification cycle):

| # | Feature | Description | Milestone | Source |
|---|---------|-------------|-----------|--------|
| 1 | Always-On Commander Charter (`AGENTS.md`) | Root Antigravity rule (`<= 10 KB`, hard cap `24,000 B`) establishing 1 Commander, Thai user communication, 5-unit table, dependency DAG, contract lock, and QA/DevOps gates | M1 | survey (E2, E3) |
| 2 | Machine-Readable Team Manifest (`.agents/team-manifest.json`) | Single source of truth defining Commander + 5 Units, exclusive file ownership globs, ignored runtime paths (`.agents/teamwork/**`), execution DAG, verify commands, and all 26 API route contracts | M1 | survey (E3) |
| 3 | Commander Orchestration Skill (`.agents/skills/commander-orchestrate/SKILL.md`) | On-demand runbook for decomposing Thai user requests into Work Orders, locking contracts, sequencing units, and compiling Thai sign-off reports | M1 | survey (E2, E3) |
| 4 | Frontend Unit Skill (`.agents/skills/unit-frontend/SKILL.md`) | Specialized runbook for `public/` (Deep Obsidian dark/light UI, `StockChartController` LWC 4.2.3, 133 DOM IDs, SSE client, `verify:frontend`) | M1 | survey (E1, E2, E3) |
| 5 | Backend Unit Skill (`.agents/skills/unit-backend/SKILL.md`) | Specialized runbook for Express 5, `node:sqlite` WAL migrations/CRUD, `/api/stream` SSE, `{ ok }` envelope, and security guardrails (noting `POST /api/config` sensitivity) | M1 | survey (E1, E2, E3) |
| 6 | Quant & Data Unit Skill (`.agents/skills/unit-quant-data/SKILL.md`) | Specialized runbook for `src/services/*` (Yahoo/Finnhub rate-limited fetchers, TH/EN news NLP, indicators, trendlines, candlestick patterns, causal backtest engine) | M1 | survey (E1, E2, E3) |
| 7 | QA Unit Skill (`.agents/skills/unit-qa/SKILL.md`) | Specialized runbook for `node:test` offline suites, governance/contract/DOM validators, negative tests, and mandatory release sign-off (`verify:all`) | M1 | survey (E1, E2, E3) |
| 8 | DevOps Unit Skill (`.agents/skills/unit-devops/SKILL.md`) | Specialized runbook for Node 22 Docker/Render blueprint, `package.json`/`package-lock.json` parity, secret/git/docker hygiene, `/api/health` check, and Render Free ephemeral SQLite caveat | M1 | survey (E1, E2, E3) |
| 9 | Thai Team Operating Handbook (`docs/TEAM_OPERATING_SYSTEM.md`) | Complete Thai user-facing guide: org chart, unit roles, copy-paste Thai command templates, Work Order / 5-component Handoff / Escalation templates, workflow examples | M1 | survey (E2, E3) |
| 10 | Authoritative Interface Contracts (`docs/CONTRACTS.md`) | Exact contracts for all 26 REST/SSE endpoints, internal service exports (`marketService`, `newsService`, `analysisService`, `backtestService`), SQLite 5-table schema, `StockChartController` + DOM ID contract, and QA/DevOps gates | M1 | survey (E1, E3) |
| 11 | README Synchronization (`README.md`) | Update Thai README with accurate Express 5 (`^5.3.0`) stack, missing `/api/signals/:symbol` & `/api/backtest/:symbol` routes, 4 focus groups (`MAG7`, `SET50`, `SP500`, `NDX100`), and Team Operating System quick-start section | M1 | survey (E1, E2, E3) |
| 12 | Automated Team Governance Validator (`scripts/verify-team-system.js`) | Zero-dependency Node 22 validator (CLI + exportable functions): manifest integrity, 100% exclusive file ownership (0 unowned, 0 overlaps across tracked + non-ignored workspace files), Antigravity rule size & skill YAML frontmatter checks, `.agents/teamwork/` cleanliness, 1:1 live Express route parity (26 routes) vs manifest & `docs/CONTRACTS.md`, and `.gitignore`/`.dockerignore`/healthcheck hygiene | M1 | survey (E2, E3) |
| 13 | Automated Frontend Integrity Validator (`scripts/verify-frontend.js`) | Zero-dependency Node 22 validator (CLI + exportable functions): `node --check` on `public/js/app.js` & `public/js/chart.js`, 100% `getElementById` cross-check against `public/index.html` (133 IDs), and local static `<script src>`/`<link href>` existence checks | M1 | survey (E1, E3) |
| 14 | Automated Governance & Workflow Test Suite (`test/governance.test.js`) | `node:test` suite verifying live repo checks AND negative synthetic fixtures (overlap detection, unowned file detection, invalid SKILL.md frontmatter, oversized rule, route mismatch, missing DOM ID) | M1 | survey (E3) |
| 15 | Package & Lockfile Parity + Verification Scripts (`package.json`, `package-lock.json`) | Align `package.json` deps (`express ^5.3.0`, `dotenv ^18.0.10`, `cors ^2.8.6`, `lightweight-charts ^4.2.3`) and lockfile root name (`stock-pulse-th`), expand `"test"` to `node --test test/*.test.js`, and add `test:api`, `test:governance`, `verify:team`, `verify:frontend`, `verify:backend`, `verify:quant`, `verify:all` | M1 | survey (E1, E2, E3) |
| 16 | Git & Docker Hygiene (`.gitignore`, `.dockerignore`) | Ignore `.agents/teamwork/` in `.gitignore` (keeping `.agents/skills/` & `.agents/team-manifest.json` tracked); ignore `.agents`, `AGENTS.md`, `GEMINI.md`, `docs`, `scripts`, `PROJECT.md`, `*.log`, `.DS_Store` in `.dockerignore` | M1 | survey (E1, E2, E3) |

## Milestones

| # | Name | Scope | Dependencies | Status |
|---|------|-------|-------------|--------|
| M1 | StockPulse TH 1-Commander + 5-Unit Operating System, Tooling, Tests & Hygiene | All 16 features in Feature Inventory above (Antigravity `AGENTS.md` + 6 skills, `.agents/team-manifest.json`, Thai docs & contracts, `README.md` sync, `scripts/verify-*.js`, `test/governance.test.js`, `package*.json` parity + scripts, `.gitignore`/`.dockerignore` hygiene) | Step 0 Survey (DONE) | DONE (Iteration 2 Gate PASS: 5/5 verifiers APPROVE/CLEAN, `npm run verify:all` exit 0, 22/22 tests, 36/36 files owned exclusively) |

## Interface Contracts

### 1. Antigravity Customization Contracts
- `AGENTS.md`: UTF-8 Markdown, `< 24,000` bytes (target `<= 10 KB`), optional YAML `description` frontmatter. Always-on for entire repo.
- `.agents/skills/<skill-name>/SKILL.md`: Required leading YAML frontmatter (`---\n...\n---`) with `name` (lowercase hyphenated, exact match to `<skill-name>` folder) and non-empty `description`.
- `.agents/teamwork/`: Ephemeral runtime metadata only; MUST be gitignored, dockerignored, and contain ZERO `AGENTS.md` or `GEMINI.md` files.

### 2. Machine-Readable Manifest Contract (`.agents/team-manifest.json`)
- Top-level keys: `version`, `project`, `language`, `ruleBudgetBytes` (`24000`), `commander`, `units` (length 5), `ignoredPaths`, `dependencyOrder`, `apiContract` (exact 26 `METHOD /api/...` entries matching `src/routes/api.js`).
- Ownership invariant: Every tracked + non-gitignored workspace file (excluding `ignoredPaths`) MUST match **exact owner count === 1** across `[commander, ...units]`.

### 3. Validator Module & CLI Contracts
- `scripts/verify-team-system.js`:
  - CLI (`node scripts/verify-team-system.js`): prints structured check results and exits `0` on full pass, non-zero on any failure.
  - Exports pure/reusable check helpers (`loadManifest`, `matchGlob`, `checkOwnership`, `checkAntigravityFiles`, `extractExpressRoutes`, `checkApiParity`, `checkHygiene`, `runTeamVerification`) for unit & negative testing in `test/governance.test.js`.
- `scripts/verify-frontend.js`:
  - CLI (`node scripts/verify-frontend.js`): prints structured check results and exits `0` on full pass, non-zero on any failure.
  - Exports pure/reusable check helpers (`checkJsSyntax`, `checkDomBindings`, `checkStaticAssets`, `runFrontendVerification`) for unit & negative testing in `test/governance.test.js`.

### 4. Standard Verification Entry Points (`package.json`)
- `npm test` → `node --test test/*.test.js` (runs both `test/api.test.js` and `test/governance.test.js`)
- `npm run test:api` → `node --test test/api.test.js`
- `npm run test:governance` → `node --test test/governance.test.js`
- `npm run verify:team` → `node scripts/verify-team-system.js`
- `npm run verify:frontend` → `node scripts/verify-frontend.js`
- `npm run verify:backend` → `node --check src/server.js && node --check src/config.js && node --check src/db/database.js && node --check src/routes/api.js`
- `npm run verify:quant` → `node --check src/services/marketService.js && node --check src/services/newsService.js && node --check src/services/analysisService.js && node --check src/services/backtestService.js`
- `npm run verify:all` → `npm run verify:team && npm run verify:frontend && npm run verify:backend && npm run verify:quant && npm test`

## Code Layout

```text
/home/antigravity/stock-pulse/
├── AGENTS.md                                    # Commander (always-on rule)
├── PROJECT.md                                   # Commander (living project architecture index)
├── README.md                                    # Commander (Thai user overview & quick-start)
├── .agents/
│   ├── team-manifest.json                       # Commander (machine-readable governance manifest)
│   ├── skills/
│   │   ├── commander-orchestrate/SKILL.md       # Commander runbook
│   │   ├── unit-frontend/SKILL.md               # Unit 1: Frontend & Chart UI
│   │   ├── unit-backend/SKILL.md                # Unit 2: Backend API, SSE & SQLite DB
│   │   ├── unit-quant-data/SKILL.md             # Unit 3: Market Data, News & Quant/Backtest
│   │   ├── unit-qa/SKILL.md                     # Unit 4: QA & Automated Verification
│   │   └── unit-devops/SKILL.md                 # Unit 5: DevOps, Packaging & Release
│   └── teamwork/                                # Ephemeral runtime metadata (gitignored & dockerignored)
├── docs/
│   ├── TEAM_OPERATING_SYSTEM.md                 # Commander (Thai handbook & command templates)
│   └── CONTRACTS.md                             # Commander (API, service, DB, DOM & release contracts)
├── scripts/
│   ├── verify-team-system.js                    # Unit 4 (QA governance & parity validator)
│   └── verify-frontend.js                       # Unit 4 (QA frontend syntax/DOM/asset validator)
├── test/
│   ├── api.test.js                              # Unit 4 (existing 9 API/quant tests — untouched/passing)
│   └── governance.test.js                       # Unit 4 (new automated workflow & negative tests)
├── src/                                         # Existing app code (Unit 2 & Unit 3 — unchanged)
├── public/                                      # Existing frontend code (Unit 1 — unchanged)
├── package.json / package-lock.json             # Unit 5 (lockfile parity + verify/test scripts)
├── Dockerfile / render.yaml / .env.example      # Unit 5 (existing deploy configs)
└── .gitignore / .dockerignore                   # Unit 5 (teamwork gitignore & clean dockerignore)
```
