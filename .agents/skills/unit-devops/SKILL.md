---
name: unit-devops
description: >-
  DevOps, Packaging, Security Hygiene, and Release Engineering unit for
  StockPulse TH. Use when modifying Dockerfile, render.yaml, .dockerignore,
  .gitignore, .env.example, package.json, or package-lock.json, or when
  verifying dependency parity, container builds, and Render deployment readiness.
---

# Unit 5: DevOps, Packaging & Release (`unit-devops`)

## Exclusive Owned Files
- `Dockerfile` (`node:22-slim`, `ENV DB_DIR=/app/data`, `EXPOSE 3000`, `HEALTHCHECK` -> `/api/health`)
- `render.yaml` (Render Docker web service `stockpulse-th`, `plan: free`, `healthCheckPath: /api/health`)
- `.dockerignore`
- `.gitignore`
- `.env.example`
- `package.json` & `package-lock.json`
- `.agents/skills/unit-devops/**`

**Forbidden Writes:** `public/**`, `src/**`, `test/**`, `scripts/**`, `AGENTS.md`, `docs/**`.

## StockPulse TH DevOps & Release Guardrails
1. **Runtime & Lockfile Parity (Zero Drift):**
   - Enforce `"engines": { "node": ">=22.0.0" }` (`node:sqlite` and `node:test` require Node 22+).
   - `package.json` `name` and runtime `dependencies` MUST match `package-lock.json` root `name` and `packages[""].dependencies` so `npm ci --omit=dev` in `Dockerfile` installs deterministic versions (Express `5.3.x`, dotenv `18.x`, cors `2.8.x`, lightweight-charts `4.2.3`) without silently falling back.
   - Verify offline with `npm ls --omit=dev` (must exit `0`).
2. **Git & Secret Hygiene:**
   - `.gitignore` MUST ignore `.agents/teamwork/`, `.env`, `node_modules/`, `data/*.db*`, `*.log`, `.DS_Store`.
   - `.gitignore` MUST NOT ignore `.agents/skills/` or `.agents/team-manifest.json` (permanent team customizations must remain trackable).
   - Never commit `.env` or plaintext keys (`FINNHUB_API_KEY`, `GEMINI_API_KEY`, `OPENAI_API_KEY`). Remember `src/config.js` can write `.env` locally when `POST /api/config` is called.
3. **Docker Packaging Hygiene:**
   - Because `Dockerfile` runs `COPY . .`, `.dockerignore` MUST exclude `.agents`, `AGENTS.md`, `GEMINI.md`, `docs`, `scripts`, `test`, `PROJECT.md`, `README.md`, `node_modules`, `.env`, `data`, `.git`, `*.log`, `.DS_Store`.
4. **Health Check & Render Deployment Caveats:**
   - Both `Dockerfile` `HEALTHCHECK` and `render.yaml` `healthCheckPath` MUST target `/api/health` (HTTP 200 `{ ok: true }`).
   - **Render Free Plan Caveat:** `render.yaml` uses `plan: free` without a persistent disk mounted at `/app/data`, so SQLite data (`watchlist`, `price_alerts`, `portfolio_positions`, `analysis_history`) resets across redeploys/spin-downs (`db.seedDefaults` re-seeds `tracked_stocks` automatically). Always note this to Commander when deployment persistence is discussed.

## Verification Commands (Mandatory Before Handoff)
```bash
npm run verify:team && npm ls --omit=dev && npm test
git check-ignore -v .agents/teamwork/
! git check-ignore -q .agents/skills/unit-devops/SKILL.md
```

## Handoff to Commander
Deliver a 5-Component Handoff (`Observation`, `Logic Chain`, `Caveats`, `Conclusion`, `Verification Method`) including exact verification outputs, `git status --short` cleanliness, and any Render/Docker deployment notes.
