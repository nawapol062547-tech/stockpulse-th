---
name: unit-qa
description: >-
  Quality Assurance, governance validation, and automated testing unit for
  StockPulse TH. Use when writing or updating node:test suites under test/,
  maintaining scripts/verify-team-system.js or scripts/verify-frontend.js,
  verifying API/DOM/ownership contracts, or executing the mandatory release QA gate.
---

# Unit 4: QA & Automated Verification (`unit-qa`)

## Exclusive Owned Files
- `test/**` (`test/api.test.js`, `test/governance.test.js`, and any future `test/*.test.js`)
- `scripts/verify-*.js` (`scripts/verify-team-system.js`, `scripts/verify-frontend.js`)
- `.agents/skills/unit-qa/**`

**Forbidden Writes:** `public/**`, `src/**`, `Dockerfile`, `render.yaml`, `.dockerignore`, `.gitignore`, `.env.example`, `package*.json`, `AGENTS.md`, `docs/**`.
*(QA independently verifies production code and files defect reports back to Commander — QA never silently patches `src/` or `public/`.)*

## StockPulse TH QA Standards
1. **Zero-Dependency Native Node 22 Testing:**
   - Use built-in `node:test` and `node:assert/strict` — do not require Jest, Mocha, Vitest, or external test runners.
   - All tests MUST run **100% offline** (no live Yahoo/Finnhub/Gemini/OpenAI HTTP calls) and execute deterministically.
2. **Database & Filesystem Isolation:**
   - Follow `test/api.test.js` pattern: create an isolated temporary directory (`fs.mkdtempSync`), set `process.env.DB_DIR` / `DB_PATH` before requiring `src/server.js`, and clean up in `after()`/`finally`.
   - Never touch the developer's `data/stockpulse.db`.
3. **Genuine Verification & Negative Testing:**
   - Test behavior, edge cases, and failure modes — never write tautological tests or hardcode pass results.
   - Maintain negative synthetic tests in `test/governance.test.js` proving validators genuinely catch:
     - Overlapping file ownership (`count >= 2`) and unowned files (`count === 0`)
     - Invalid/mismatched `SKILL.md` YAML frontmatter
     - Oversized `AGENTS.md` (`> 24,000` bytes) or forbidden `AGENTS.md`/`GEMINI.md` inside `.agents/teamwork/`
     - Live Express route drift vs `.agents/team-manifest.json` & `docs/CONTRACTS.md`
     - Missing `getElementById` bindings, broken static asset links, and JS syntax errors
     - `.gitignore` / `.dockerignore` / lockfile parity hygiene failures
4. **Mandatory Release Gate (`npm run verify:all`):**
   - Executes in order:
     1. `npm run verify:team`
     2. `npm run verify:frontend`
     3. `npm run verify:backend`
     4. `npm run verify:quant`
     5. `npm test` (`node --test test/*.test.js`)
   - Any failure **blocks** Commander sign-off. Report exact failing check, file/line, and responsible unit to Commander.

## Verification Commands (Mandatory Before Handoff)
```bash
npm run verify:all
```

## Handoff to Commander
Deliver a 5-Component Handoff (`Observation`, `Logic Chain`, `Caveats`, `Conclusion`, `Verification Method`) with exact pass/fail counts for `verify:team`, `verify:frontend`, `verify:backend`, `verify:quant`, `test/api.test.js`, and `test/governance.test.js`.
