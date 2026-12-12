#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const DEFAULT_ROOT = path.resolve(__dirname, '..');
const SKILL_NAME_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const CANONICAL_SKILL_PATH_RE = /^\.agents\/skills\/([a-z0-9]+(?:-[a-z0-9]+)*)\/SKILL\.md$/;
const HTTP_METHODS = ['get', 'post', 'put', 'patch', 'delete'];

function toPosix(filePath) {
  const raw = String(filePath || '').replace(/\\/g, '/');
  if (!raw) return '';
  const normalized = path.posix.normalize(raw).replace(/^\.\//, '');
  return normalized === '.' ? '' : normalized;
}

function isEscapingOrAbsolutePath(normPath) {
  return !normPath || normPath === '..' || normPath.startsWith('../') || normPath.startsWith('/');
}

/**
 * Convert a glob pattern supporting **, *, and ? to a RegExp matching POSIX relative paths.
 */
function globToRegExp(pattern) {
  const norm = toPosix(pattern);
  let regex = '^';
  let i = 0;

  while (i < norm.length) {
    const ch = norm[i];
    if (ch === '*') {
      if (norm[i + 1] === '*') {
        if (norm[i + 2] === '/') {
          // Zero or more directory segments
          regex += '(?:.*/)?';
          i += 3;
        } else {
          // Match anything including slashes
          regex += '.*';
          i += 2;
        }
      } else {
        regex += '[^/]*';
        i += 1;
      }
    } else if (ch === '?') {
      regex += '[^/]';
      i += 1;
    } else {
      regex += ch.replace(/[.+^${}()|[\]\\]/g, '\\$&');
      i += 1;
    }
  }

  regex += '$';
  return new RegExp(regex);
}

function matchGlob(filePath, pattern) {
  const normFile = toPosix(filePath);
  const normPattern = toPosix(pattern);
  if (isEscapingOrAbsolutePath(normFile) || isEscapingOrAbsolutePath(normPattern)) {
    return false;
  }
  return globToRegExp(normPattern).test(normFile);
}

function loadManifest(rootDir = DEFAULT_ROOT) {
  const manifestPath = path.join(rootDir, '.agents', 'team-manifest.json');
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`Missing manifest file: ${manifestPath}`);
  }
  const raw = fs.readFileSync(manifestPath, 'utf8');
  return JSON.parse(raw);
}

function walkFilesRecursive(baseDir, currentDir, ignoredPaths, results) {
  const entries = fs.readdirSync(currentDir, { withFileTypes: true });
  for (const entry of entries) {
    const abs = path.join(currentDir, entry.name);
    const rel = toPosix(path.relative(baseDir, abs));

    if (entry.name === '.git' || entry.name === 'node_modules') {
      continue;
    }

    if (entry.isDirectory()) {
      if (ignoredPaths.some((pat) => matchGlob(`${rel}/`, pat) || matchGlob(`${rel}/__probe__`, pat))) {
        continue;
      }
      walkFilesRecursive(baseDir, abs, ignoredPaths, results);
    } else if (entry.isFile() || entry.isSymbolicLink()) {
      if (!ignoredPaths.some((pat) => matchGlob(rel, pat))) {
        results.push(rel);
      }
    }
  }
}

function pathExistsOrSymlink(absPath) {
  try {
    fs.lstatSync(absPath);
    return true;
  } catch {
    return false;
  }
}

function listWorkspaceFiles(rootDir = DEFAULT_ROOT, ignoredPaths = []) {
  const gitMarker = path.join(rootDir, '.git');
  let files = [];

  if (fs.existsSync(gitMarker)) {
    const out = execFileSync(
      'git',
      ['ls-files', '--cached', '--others', '--exclude-standard', '-z'],
      { cwd: rootDir, encoding: 'utf8' }
    );
    files = out
      .split('\0')
      .filter(Boolean)
      .map(toPosix)
      .filter((rel) => rel && pathExistsOrSymlink(path.join(rootDir, rel)));
  } else {
    walkFilesRecursive(rootDir, rootDir, ignoredPaths, files);
  }

  const deduped = [...new Set(files)].filter(
    (rel) => !ignoredPaths.some((pat) => matchGlob(rel, pat))
  );
  return deduped.sort();
}

function checkManifestSchema(manifest) {
  const errors = [];

  if (!manifest || typeof manifest !== 'object') {
    return { ok: false, errors: ['Manifest must be a JSON object'] };
  }

  for (const field of ['version', 'project', 'language']) {
    if (typeof manifest[field] !== 'string' || !manifest[field].trim()) {
      errors.push(`Missing or invalid top-level string field: ${field}`);
    }
  }

  if (typeof manifest.ruleBudgetBytes !== 'number' || manifest.ruleBudgetBytes <= 0 || manifest.ruleBudgetBytes > 24000) {
    errors.push(`ruleBudgetBytes must be a positive number <= 24000 (got ${manifest.ruleBudgetBytes})`);
  }

  const validateActor = (actor, label) => {
    if (!actor || typeof actor !== 'object') {
      errors.push(`${label} must be an object`);
      return;
    }
    for (const key of ['id', 'nameTh', 'nameEn', 'skillPath', 'verifyScript']) {
      if (typeof actor[key] !== 'string' || !actor[key].trim()) {
        errors.push(`${label}.${key} must be a non-empty string`);
      }
    }
    if (!Array.isArray(actor.ownedPaths) || actor.ownedPaths.length === 0) {
      errors.push(`${label}.ownedPaths must be a non-empty array`);
    }
  };

  validateActor(manifest.commander, 'commander');
  if (manifest.commander && manifest.commander.id !== 'commander') {
    errors.push(`commander.id must be "commander" (got "${manifest.commander.id}")`);
  }

  if (!Array.isArray(manifest.units) || manifest.units.length !== 5) {
    errors.push(`units must contain exactly 5 specialized units (got ${Array.isArray(manifest.units) ? manifest.units.length : typeof manifest.units})`);
  } else {
    const seenIds = new Set(manifest.commander && manifest.commander.id ? [manifest.commander.id] : []);
    for (let idx = 0; idx < manifest.units.length; idx += 1) {
      const unit = manifest.units[idx];
      validateActor(unit, `units[${idx}]`);
      if (unit && unit.id) {
        if (seenIds.has(unit.id)) {
          errors.push(`Duplicate unit id: ${unit.id}`);
        }
        seenIds.add(unit.id);
      }
    }
  }

  if (!Array.isArray(manifest.ignoredPaths) || !manifest.ignoredPaths.some((p) => toPosix(p).startsWith('.agents/teamwork'))) {
    errors.push('ignoredPaths must include .agents/teamwork/**');
  }

  if (!Array.isArray(manifest.dependencyOrder) || manifest.dependencyOrder.length === 0) {
    errors.push('dependencyOrder must be a non-empty array');
  }

  if (!Array.isArray(manifest.apiContract) || manifest.apiContract.length === 0) {
    errors.push('apiContract must be a non-empty array');
  }

  return {
    ok: errors.length === 0,
    errors,
    unitCount: Array.isArray(manifest.units) ? manifest.units.length : 0,
  };
}

function checkOwnership(rootDir, manifest, explicitFiles = null) {
  const ignoredPaths = Array.isArray(manifest.ignoredPaths) ? manifest.ignoredPaths : [];
  const files = explicitFiles
    ? explicitFiles
        .map((f) => {
          const norm = toPosix(f);
          return norm || String(f || '');
        })
        .filter((rel) => isEscapingOrAbsolutePath(rel) || !ignoredPaths.some((pat) => matchGlob(rel, pat)))
    : listWorkspaceFiles(rootDir, ignoredPaths);

  const owners = [manifest.commander, ...(manifest.units || [])].filter(Boolean);
  const unowned = [];
  const overlaps = [];
  const invalidPaths = [];
  const assignments = {};

  for (const file of files) {
    if (isEscapingOrAbsolutePath(file)) {
      invalidPaths.push(file);
      assignments[file] = [];
      unowned.push(file);
      continue;
    }

    const matchedOwners = [];
    for (const owner of owners) {
      const patterns = Array.isArray(owner.ownedPaths) ? owner.ownedPaths : [];
      if (patterns.some((pat) => matchGlob(file, pat))) {
        matchedOwners.push(owner.id);
      }
    }
    assignments[file] = matchedOwners;
    if (matchedOwners.length === 0) {
      unowned.push(file);
    } else if (matchedOwners.length > 1) {
      overlaps.push({ file, owners: matchedOwners });
    }
  }

  const errors = [];
  if (invalidPaths.length > 0) {
    errors.push(`Invalid escaping or absolute paths (${invalidPaths.length}): ${invalidPaths.join(', ')}`);
  }
  if (unowned.length > 0) {
    errors.push(`Unowned workspace files (${unowned.length}): ${unowned.join(', ')}`);
  }
  if (overlaps.length > 0) {
    const desc = overlaps.map((o) => `${o.file} [${o.owners.join(', ')}]`).join('; ');
    errors.push(`Overlapping file ownership (${overlaps.length}): ${desc}`);
  }

  return {
    ok: errors.length === 0,
    totalFiles: files.length,
    unowned,
    overlaps,
    invalidPaths,
    assignments,
    errors,
  };
}

function parseFrontmatter(content) {
  const normalized = content.replace(/\r\n/g, '\n');
  if (!normalized.startsWith('---\n')) {
    return { valid: false, fields: {}, error: 'Missing leading YAML frontmatter delimiter (---)' };
  }

  const endIdx = normalized.indexOf('\n---', 4);
  if (endIdx === -1) {
    return { valid: false, fields: {}, error: 'Unterminated YAML frontmatter block' };
  }

  const afterEnd = normalized.slice(endIdx + 4);
  if (afterEnd.length > 0 && !afterEnd.startsWith('\n')) {
    return { valid: false, fields: {}, error: 'Closing YAML frontmatter delimiter must end the line' };
  }

  const yamlBlock = normalized.slice(4, endIdx);
  const lines = yamlBlock.split('\n');
  const fields = {};
  let currentKey = null;
  let blockMode = null;
  let nestedMode = false;

  for (const line of lines) {
    // Handle indented continuation lines inside literal/folded block scalars BEFORE `#` comment stripping
    if (currentKey && blockMode) {
      if (!line.trim()) {
        if (fields[currentKey]) {
          fields[currentKey] = `${fields[currentKey]}\n`;
        }
        continue;
      }
      if (/^\s+/.test(line)) {
        const piece = line.trim();
        const isLiteral = blockMode.startsWith('|');
        if (!fields[currentKey]) {
          fields[currentKey] = piece;
        } else if (fields[currentKey].endsWith('\n')) {
          fields[currentKey] = `${fields[currentKey]}${piece}`;
        } else {
          fields[currentKey] = isLiteral
            ? `${fields[currentKey]}\n${piece}`
            : `${fields[currentKey]} ${piece}`;
        }
        continue;
      }
      fields[currentKey] = fields[currentKey].replace(/\n+$/, '');
      currentKey = null;
      blockMode = null;
    }

    if (!line.trim() || line.trim().startsWith('#')) {
      continue;
    }

    // Tolerate valid indented YAML sub-mappings / list items following a key with empty inline value
    if (currentKey && nestedMode && /^\s+/.test(line)) {
      if (/^\s+(?:[a-zA-Z0-9_.-]+:\s*.*|-\s+.*)$/.test(line)) {
        continue;
      }
      return { valid: false, fields, error: `Invalid YAML frontmatter line: "${line}"` };
    }

    currentKey = null;
    blockMode = null;
    nestedMode = false;

    const match = line.match(/^([a-zA-Z0-9_-]+):\s*(.*)$/);
    if (!match) {
      return { valid: false, fields, error: `Invalid YAML frontmatter line: "${line}"` };
    }

    const key = match[1];
    const rawVal = match[2].trim();
    if (['>', '>-', '>+', '|', '|-', '|+'].includes(rawVal)) {
      currentKey = key;
      blockMode = rawVal;
      fields[key] = '';
    } else if (rawVal === '') {
      currentKey = key;
      nestedMode = true;
      fields[key] = '';
    } else {
      fields[key] = rawVal.replace(/^['"]|['"]$/g, '').trim();
    }
  }

  if (currentKey && blockMode && fields[currentKey]) {
    fields[currentKey] = fields[currentKey].replace(/\n+$/, '');
  }

  return { valid: true, fields };
}

function findForbiddenTeamworkRuleFiles(dir, baseDir, found) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      findForbiddenTeamworkRuleFiles(abs, baseDir, found);
    } else if ((entry.isFile() || entry.isSymbolicLink()) && (entry.name === 'AGENTS.md' || entry.name === 'GEMINI.md')) {
      found.push(toPosix(path.relative(baseDir, abs)));
    }
  }
}

function validateSkillFile(absSkill, relSkill, expectedDirName) {
  const skillErrors = [];
  const content = fs.readFileSync(absSkill, 'utf8');
  const fm = parseFrontmatter(content);
  if (!fm.valid) {
    skillErrors.push(`${relSkill}: ${fm.error}`);
    return skillErrors;
  }

  const trimmedName = typeof fm.fields.name === 'string' ? fm.fields.name.trim() : '';
  if (!trimmedName) {
    skillErrors.push(`${relSkill}: missing frontmatter "name"`);
  } else if (!SKILL_NAME_RE.test(trimmedName)) {
    skillErrors.push(`${relSkill}: frontmatter "name" must be lowercase-hyphenated (got "${trimmedName}")`);
  } else if (expectedDirName && trimmedName !== expectedDirName) {
    skillErrors.push(`${relSkill}: frontmatter "name" ("${trimmedName}") does not match directory ("${expectedDirName}")`);
  }

  const trimmedDesc = typeof fm.fields.description === 'string' ? fm.fields.description.trim() : '';
  if (!trimmedDesc) {
    skillErrors.push(`${relSkill}: missing or empty frontmatter "description"`);
  }

  return skillErrors;
}

function checkAntigravityFiles(rootDir, manifest) {
  const errors = [];
  const budget = manifest.ruleBudgetBytes || 24000;

  // 1. AGENTS.md existence & byte budget
  const agentsPath = path.join(rootDir, 'AGENTS.md');
  let agentsBytes = 0;
  if (!fs.existsSync(agentsPath)) {
    errors.push('Missing root AGENTS.md');
  } else {
    const agentsContent = fs.readFileSync(agentsPath, 'utf8');
    agentsBytes = Buffer.byteLength(agentsContent, 'utf8');
    if (agentsBytes === 0 || !agentsContent.trim()) {
      errors.push('AGENTS.md must not be empty');
    } else if (agentsBytes > budget) {
      errors.push(`AGENTS.md exceeds ruleBudgetBytes (${agentsBytes} > ${budget} bytes)`);
    }
  }

  // 2. Discover & validate all .agents/skills/<dir>/SKILL.md
  const skillsRoot = path.join(rootDir, '.agents', 'skills');
  const seenSkills = new Set();
  const validatedSkills = new Set();

  if (!fs.existsSync(skillsRoot)) {
    errors.push('Missing .agents/skills directory');
  } else {
    const entries = fs.readdirSync(skillsRoot, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const dirName = entry.name;
      const skillFile = path.join(skillsRoot, dirName, 'SKILL.md');
      const relSkill = toPosix(path.relative(rootDir, skillFile));

      if (!fs.existsSync(skillFile)) {
        errors.push(`Missing SKILL.md inside .agents/skills/${dirName}/`);
        continue;
      }

      seenSkills.add(relSkill);
      const skillErrors = validateSkillFile(skillFile, relSkill, dirName);
      if (skillErrors.length > 0) {
        errors.push(...skillErrors);
      } else {
        validatedSkills.add(relSkill);
      }
    }
  }

  // 3. Verify every declared skillPath uses canonical path, exists, and passes full validation
  const actors = [manifest.commander, ...(manifest.units || [])].filter(Boolean);
  for (const actor of actors) {
    const relSkill = toPosix(actor.skillPath || '');
    const canonicalMatch = relSkill.match(CANONICAL_SKILL_PATH_RE);
    if (!canonicalMatch) {
      errors.push(
        `Declared skillPath for "${actor.id}" must match .agents/skills/<skill-name>/SKILL.md (got "${relSkill}")`
      );
    }

    if (isEscapingOrAbsolutePath(relSkill)) {
      errors.push(`Declared skillPath for "${actor.id}" is an invalid path: ${relSkill}`);
      continue;
    }

    const absSkill = path.join(rootDir, relSkill);
    if (!fs.existsSync(absSkill)) {
      errors.push(`Declared skillPath for "${actor.id}" does not exist: ${relSkill}`);
    } else if (!seenSkills.has(relSkill)) {
      seenSkills.add(relSkill);
      const skillErrors = validateSkillFile(absSkill, relSkill, canonicalMatch ? canonicalMatch[1] : null);
      if (skillErrors.length > 0) {
        errors.push(...skillErrors);
      }
    }
  }

  // 4. Verify zero AGENTS.md or GEMINI.md files (including symlinks) exist inside .agents/teamwork/
  const forbiddenTeamworkFiles = [];
  findForbiddenTeamworkRuleFiles(path.join(rootDir, '.agents', 'teamwork'), rootDir, forbiddenTeamworkFiles);
  forbiddenTeamworkFiles.sort();
  if (forbiddenTeamworkFiles.length > 0) {
    errors.push(`Forbidden always-on rule files inside .agents/teamwork/: ${forbiddenTeamworkFiles.join(', ')}`);
  }

  return {
    ok: errors.length === 0,
    agentsBytes,
    skillCount: validatedSkills.size,
    forbiddenTeamworkFiles,
    errors,
  };
}

/**
 * Quote- and regex-aware JavaScript comment stripper (removes // and /* ... *\/ outside literals).
 */
function stripJsComments(source) {
  const regexAllowedKeywords = new Set([
    'return', 'case', 'throw', 'in', 'of', 'typeof', 'void', 'delete',
    'new', 'else', 'do', 'yield', 'await', 'instanceof',
  ]);
  const regexAllowedPrevChars = new Set([
    '', '=', '(', ',', '[', '!', '&', '|', '?', ':', ';', '{', '}',
    '\n', '+', '-', '*', '%', '^', '~', '<', '>',
  ]);

  let out = '';
  let i = 0;
  const len = source.length;
  let lastSigChar = '';
  let lastWord = '';
  const templateBraceStack = [];

  while (i < len) {
    const ch = source[i];
    const next = source[i + 1];

    // Template literal mode resumption when closing `${ ... }`
    if (ch === '}' && templateBraceStack.length > 0) {
      const top = templateBraceStack[templateBraceStack.length - 1];
      if (top === 0) {
        templateBraceStack.pop();
        out += ch;
        i += 1;
        // Resume scanning template literal
        while (i < len) {
          const tc = source[i];
          if (tc === '\\') {
            out += source.slice(i, i + 2);
            i += 2;
          } else if (tc === '`') {
            out += tc;
            i += 1;
            lastSigChar = '`';
            lastWord = '';
            break;
          } else if (tc === '$' && source[i + 1] === '{') {
            out += '${';
            i += 2;
            templateBraceStack.push(0);
            lastSigChar = '{';
            lastWord = '';
            break;
          } else {
            out += tc;
            i += 1;
          }
        }
        continue;
      }
      templateBraceStack[templateBraceStack.length - 1] = top - 1;
    } else if (ch === '{' && templateBraceStack.length > 0) {
      templateBraceStack[templateBraceStack.length - 1] += 1;
    }

    // Single-line comment
    if (ch === '/' && next === '/') {
      i += 2;
      while (i < len && source[i] !== '\n') {
        i += 1;
      }
      continue;
    }

    // Block comment
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < len && !(source[i] === '*' && source[i + 1] === '/')) {
        if (source[i] === '\n') out += '\n';
        i += 1;
      }
      out += ' ';
      i += 2;
      continue;
    }

    // Single- or double-quoted string literal
    if (ch === '\'' || ch === '"') {
      const quote = ch;
      out += ch;
      i += 1;
      while (i < len) {
        const sc = source[i];
        if (sc === '\\') {
          out += source.slice(i, i + 2);
          i += 2;
        } else if (sc === quote) {
          out += sc;
          i += 1;
          break;
        } else {
          out += sc;
          i += 1;
        }
      }
      lastSigChar = quote;
      lastWord = '';
      continue;
    }

    // Template literal
    if (ch === '`') {
      out += ch;
      i += 1;
      while (i < len) {
        const tc = source[i];
        if (tc === '\\') {
          out += source.slice(i, i + 2);
          i += 2;
        } else if (tc === '`') {
          out += tc;
          i += 1;
          lastSigChar = '`';
          lastWord = '';
          break;
        } else if (tc === '$' && source[i + 1] === '{') {
          out += '${';
          i += 2;
          templateBraceStack.push(0);
          lastSigChar = '{';
          lastWord = '';
          break;
        } else {
          out += tc;
          i += 1;
        }
      }
      continue;
    }

    // Regex literal
    if (ch === '/' && (regexAllowedPrevChars.has(lastSigChar) || regexAllowedKeywords.has(lastWord))) {
      out += ch;
      i += 1;
      let inCharClass = false;
      while (i < len) {
        const rc = source[i];
        if (rc === '\\') {
          out += source.slice(i, i + 2);
          i += 2;
        } else if (rc === '[' && !inCharClass) {
          inCharClass = true;
          out += rc;
          i += 1;
        } else if (rc === ']' && inCharClass) {
          inCharClass = false;
          out += rc;
          i += 1;
        } else if (rc === '/' && !inCharClass) {
          out += rc;
          i += 1;
          break;
        } else if (rc === '\n') {
          out += rc;
          i += 1;
          break;
        } else {
          out += rc;
          i += 1;
        }
      }
      lastSigChar = '/';
      lastWord = '';
      continue;
    }

    out += ch;
    if (/[a-zA-Z0-9_$]/.test(ch)) {
      lastWord = /[a-zA-Z0-9_$]/.test(lastSigChar) ? lastWord + ch : ch;
      lastSigChar = ch;
    } else if (!/\s/.test(ch)) {
      lastSigChar = ch;
      lastWord = '';
    } else if (ch === '\n' && (lastSigChar === '' || lastSigChar === '\n')) {
      lastSigChar = '\n';
    }
    i += 1;
  }

  return out;
}

function extractExpressRoutes(apiSource) {
  const cleaned = stripJsComments(apiSource);
  const re = new RegExp(`\\brouter\\.(${HTTP_METHODS.join('|')})\\s*\\(\\s*['"\`]([^'"\`]+)['"\`]`, 'g');
  const routes = [];
  let match;
  while ((match = re.exec(cleaned)) !== null) {
    const method = match[1].toUpperCase();
    const rawPath = match[2].trim();
    const normalizedPath = rawPath.startsWith('/api')
      ? rawPath
      : `/api${rawPath.startsWith('/') ? rawPath : `/${rawPath}`}`;
    routes.push(`${method} ${normalizedPath}`);
  }
  return routes;
}

function extractDocumentedRoutes(contractsText) {
  const re = /`(GET|POST|PUT|PATCH|DELETE)\s+(\/api\/[^`?\s]+)(?:\?[^`]*)?`/g;
  const routes = new Set();
  let match;
  while ((match = re.exec(contractsText)) !== null) {
    routes.add(`${match[1]} ${match[2]}`);
  }
  return [...routes];
}

function checkApiParity(rootDir, manifest) {
  const errors = [];
  const apiFile = path.join(rootDir, 'src', 'routes', 'api.js');
  const contractsFile = path.join(rootDir, 'docs', 'CONTRACTS.md');

  if (!fs.existsSync(apiFile)) {
    return {
      ok: false,
      liveRouteCount: 0,
      liveRoutes: [],
      missingInManifest: [],
      extraInManifest: [],
      missingInContracts: [],
      extraInContracts: [],
      errors: [`Missing ${apiFile}`],
    };
  }

  const liveRoutes = extractExpressRoutes(fs.readFileSync(apiFile, 'utf8'));
  const manifestRoutes = Array.isArray(manifest.apiContract) ? manifest.apiContract : [];

  const liveSet = new Set(liveRoutes);
  const manifestSet = new Set(manifestRoutes);

  const missingInManifest = [...liveSet].filter((r) => !manifestSet.has(r));
  const extraInManifest = [...manifestSet].filter((r) => !liveSet.has(r));

  if (missingInManifest.length > 0) {
    errors.push(`Routes in src/routes/api.js missing from team-manifest.json: ${missingInManifest.join(', ')}`);
  }
  if (extraInManifest.length > 0) {
    errors.push(`Routes in team-manifest.json not found in src/routes/api.js: ${extraInManifest.join(', ')}`);
  }
  if (liveRoutes.length !== liveSet.size) {
    errors.push('Duplicate route handlers detected in src/routes/api.js');
  }
  if (manifestRoutes.length !== manifestSet.size) {
    errors.push('Duplicate entries detected in team-manifest.json apiContract');
  }

  const missingInContracts = [];
  let extraInContracts = [];
  if (!fs.existsSync(contractsFile)) {
    errors.push('Missing docs/CONTRACTS.md');
  } else {
    const contractsText = fs.readFileSync(contractsFile, 'utf8');
    for (const route of liveSet) {
      const escaped = route.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const pattern = new RegExp(`(?:\`|\\b)${escaped}(?:\`|(?![/:\\w.-]))`);
      if (!pattern.test(contractsText)) {
        missingInContracts.push(route);
      }
    }
    if (missingInContracts.length > 0) {
      errors.push(`Routes missing from docs/CONTRACTS.md: ${missingInContracts.join(', ')}`);
    }

    const documentedRoutes = extractDocumentedRoutes(contractsText);
    extraInContracts = documentedRoutes.filter((r) => !liveSet.has(r));
    if (extraInContracts.length > 0) {
      errors.push(`Stale routes in docs/CONTRACTS.md not found in src/routes/api.js: ${extraInContracts.join(', ')}`);
    }
  }

  return {
    ok: errors.length === 0,
    liveRouteCount: liveSet.size,
    liveRoutes: [...liveSet],
    missingInManifest,
    extraInManifest,
    missingInContracts,
    extraInContracts,
    errors,
  };
}

function parseIgnoreLines(filePath) {
  return fs
    .readFileSync(filePath, 'utf8')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'));
}

function gitCheckIgnored(rootDir, relPath) {
  try {
    execFileSync('git', ['check-ignore', '--no-index', '-q', relPath], {
      cwd: rootDir,
      stdio: 'ignore',
    });
    return true;
  } catch (err) {
    if (err && err.status === 1) {
      return false;
    }
    return null;
  }
}

function evaluateStaticGitignore(lines) {
  let agentsDirHardIgnored = false;
  let teamworkIgnored = false;
  let skillsIgnored = false;
  let manifestIgnored = false;

  for (const raw of lines) {
    const isNegation = raw.startsWith('!');
    const pat = (isNegation ? raw.slice(1) : raw).replace(/^\/+/, '');

    if (!isNegation) {
      if (pat === '.agents' || pat === '.agents/') {
        agentsDirHardIgnored = true;
        teamworkIgnored = true;
        skillsIgnored = true;
        manifestIgnored = true;
      } else if (pat === '.agents/*' || pat === '.agents/**') {
        teamworkIgnored = true;
        skillsIgnored = true;
        manifestIgnored = true;
      } else if (
        pat === '.agents/skills' ||
        pat === '.agents/skills/' ||
        pat === '.agents/skills/*' ||
        pat === '.agents/skills/**'
      ) {
        skillsIgnored = true;
      } else if (pat === '.agents/team-manifest.json') {
        manifestIgnored = true;
      } else if (
        pat === '.agents/teamwork' ||
        pat === '.agents/teamwork/' ||
        pat === '.agents/teamwork/*' ||
        pat === '.agents/teamwork/**'
      ) {
        teamworkIgnored = true;
      }
    } else {
      if (pat === '.agents' || pat === '.agents/') {
        agentsDirHardIgnored = false;
        teamworkIgnored = false;
        skillsIgnored = false;
        manifestIgnored = false;
      } else if (
        pat === '.agents/teamwork' ||
        pat === '.agents/teamwork/' ||
        pat === '.agents/teamwork/*' ||
        pat === '.agents/teamwork/**'
      ) {
        if (!agentsDirHardIgnored) {
          teamworkIgnored = false;
        }
      } else if (
        pat === '.agents/skills' ||
        pat === '.agents/skills/' ||
        pat === '.agents/skills/*' ||
        pat === '.agents/skills/**'
      ) {
        if (!agentsDirHardIgnored) {
          skillsIgnored = false;
        }
      } else if (pat === '.agents/team-manifest.json') {
        if (!agentsDirHardIgnored) {
          manifestIgnored = false;
        }
      }
    }
  }

  return { teamworkIgnored, skillsIgnored, manifestIgnored };
}

function parseSemverTuple(ver) {
  const m = String(ver || '').trim().match(/^(\d+)\.(\d+)\.(\d+)/);
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

function compareSemverTuples(a, b) {
  if (a[0] !== b[0]) return a[0] - b[0];
  if (a[1] !== b[1]) return a[1] - b[1];
  return a[2] - b[2];
}

function isResolvedVersionCompatible(declaredRange, resolvedVersion) {
  const range = String(declaredRange || '').trim();
  const resolved = parseSemverTuple(resolvedVersion);
  if (!range || !resolved) return true;

  const exactMatch = range.match(/^=?(\d+\.\d+\.\d+)$/);
  if (exactMatch) {
    const req = parseSemverTuple(exactMatch[1]);
    return compareSemverTuples(resolved, req) === 0;
  }

  const caretMatch = range.match(/^\^(\d+\.\d+\.\d+)$/);
  if (caretMatch) {
    const req = parseSemverTuple(caretMatch[1]);
    if (compareSemverTuples(resolved, req) < 0) return false;
    if (req[0] > 0) return resolved[0] === req[0];
    if (req[1] > 0) return resolved[0] === 0 && resolved[1] === req[1];
    return resolved[0] === 0 && resolved[1] === 0 && resolved[2] === req[2];
  }

  const tildeMatch = range.match(/^~(\d+\.\d+\.\d+)$/);
  if (tildeMatch) {
    const req = parseSemverTuple(tildeMatch[1]);
    return resolved[0] === req[0] && resolved[1] === req[1] && resolved[2] >= req[2];
  }

  return true;
}

function checkHygiene(rootDir) {
  const errors = [];

  // 1. .gitignore checks (empirical git check-ignore when .git exists + hardened static fallback)
  const gitignorePath = path.join(rootDir, '.gitignore');
  if (!fs.existsSync(gitignorePath)) {
    errors.push('Missing .gitignore');
  } else {
    let checkedByGit = false;
    if (fs.existsSync(path.join(rootDir, '.git'))) {
      const teamworkIgnored = gitCheckIgnored(rootDir, '.agents/teamwork/__probe__');
      const skillIgnored = gitCheckIgnored(rootDir, '.agents/skills/unit-frontend/SKILL.md');
      const manifestIgnored = gitCheckIgnored(rootDir, '.agents/team-manifest.json');

      if (teamworkIgnored !== null && skillIgnored !== null && manifestIgnored !== null) {
        checkedByGit = true;
        if (!teamworkIgnored) {
          errors.push('.gitignore must exclude .agents/teamwork/');
        }
        if (skillIgnored) {
          errors.push('.gitignore must NOT ignore .agents/ or .agents/skills/');
        }
        if (manifestIgnored) {
          errors.push('.gitignore must NOT ignore .agents/team-manifest.json');
        }
      }
    }

    if (!checkedByGit) {
      const lines = parseIgnoreLines(gitignorePath);
      const { teamworkIgnored, skillsIgnored, manifestIgnored } = evaluateStaticGitignore(lines);
      if (!teamworkIgnored) {
        errors.push('.gitignore must exclude .agents/teamwork/');
      }
      if (skillsIgnored) {
        errors.push('.gitignore must NOT ignore .agents/ or .agents/skills/');
      }
      if (manifestIgnored) {
        errors.push('.gitignore must NOT ignore .agents/team-manifest.json');
      }
    }
  }

  // 2. .dockerignore checks
  const dockerignorePath = path.join(rootDir, '.dockerignore');
  if (!fs.existsSync(dockerignorePath)) {
    errors.push('Missing .dockerignore');
  } else {
    const lines = new Set(parseIgnoreLines(dockerignorePath).map((l) => l.replace(/^\/+|\/+$/g, '')));
    const requiredDockerIgnores = ['.agents', 'AGENTS.md', 'GEMINI.md', 'docs', 'scripts', 'test', 'PROJECT.md'];
    for (const item of requiredDockerIgnores) {
      if (!lines.has(item)) {
        errors.push(`.dockerignore must exclude ${item}`);
      }
    }
  }

  // 3. Dockerfile & render.yaml /api/health checks
  const dockerfilePath = path.join(rootDir, 'Dockerfile');
  if (!fs.existsSync(dockerfilePath)) {
    errors.push('Missing Dockerfile');
  } else {
    const dockerfile = fs.readFileSync(dockerfilePath, 'utf8');
    if (!dockerfile.includes('/api/health')) {
      errors.push('Dockerfile HEALTHCHECK must target /api/health');
    }
  }

  const renderPath = path.join(rootDir, 'render.yaml');
  if (!fs.existsSync(renderPath)) {
    errors.push('Missing render.yaml');
  } else {
    const renderYaml = fs.readFileSync(renderPath, 'utf8');
    if (!renderYaml.includes('/api/health')) {
      errors.push('render.yaml healthCheckPath must target /api/health');
    }
  }

  // 4. package.json <-> package-lock.json parity
  const pkgPath = path.join(rootDir, 'package.json');
  const lockPath = path.join(rootDir, 'package-lock.json');
  if (!fs.existsSync(pkgPath) || !fs.existsSync(lockPath)) {
    errors.push('Missing package.json or package-lock.json');
  } else {
    let pkg = null;
    let lock = null;
    try {
      pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    } catch (err) {
      errors.push(`Malformed JSON in package.json: ${err.message}`);
    }
    try {
      lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
    } catch (err) {
      errors.push(`Malformed JSON in package-lock.json: ${err.message}`);
    }

    if (pkg && lock) {
      const lockRoot = lock.packages && lock.packages[''] ? lock.packages[''] : null;

      if (pkg.name !== lock.name) {
        errors.push(`package.json name ("${pkg.name}") !== package-lock.json name ("${lock.name}")`);
      }
      if (pkg.version !== lock.version) {
        errors.push(`package.json version ("${pkg.version}") !== package-lock.json version ("${lock.version}")`);
      }
      if (!lockRoot) {
        errors.push('package-lock.json missing packages[""] root entry');
      } else {
        if (lockRoot.name && lockRoot.name !== pkg.name) {
          errors.push(`package.json name ("${pkg.name}") !== package-lock.json packages[""].name ("${lockRoot.name}")`);
        }
        if (lockRoot.version && pkg.version && lockRoot.version !== pkg.version) {
          errors.push(
            `package.json version ("${pkg.version}") !== package-lock.json packages[""].version ("${lockRoot.version}")`
          );
        }
        const pkgNodeEngine = pkg.engines && pkg.engines.node;
        const lockNodeEngine = lockRoot.engines && lockRoot.engines.node;
        if ((pkgNodeEngine || lockNodeEngine) && pkgNodeEngine !== lockNodeEngine) {
          errors.push(
            `package.json engines.node ("${pkgNodeEngine}") !== package-lock.json engines.node ("${lockNodeEngine}")`
          );
        }

        const pkgDeps = pkg.dependencies || {};
        const lockDeps = lockRoot.dependencies || {};
        const allDepNames = new Set([...Object.keys(pkgDeps), ...Object.keys(lockDeps)]);
        for (const dep of allDepNames) {
          if (pkgDeps[dep] !== lockDeps[dep]) {
            errors.push(
              `Dependency mismatch for "${dep}": package.json="${pkgDeps[dep]}" vs package-lock.json="${lockDeps[dep]}"`
            );
          } else {
            const resolvedEntry = lock.packages[`node_modules/${dep}`];
            if (resolvedEntry && resolvedEntry.version && !isResolvedVersionCompatible(pkgDeps[dep], resolvedEntry.version)) {
              errors.push(
                `Resolved version mismatch for "${dep}": declared "${pkgDeps[dep]}" vs lockfile node_modules/${dep}="${resolvedEntry.version}"`
              );
            }
          }
        }
      }
    }
  }

  return {
    ok: errors.length === 0,
    errors,
  };
}

function runTeamVerification(rootDir = DEFAULT_ROOT) {
  let manifest;
  try {
    manifest = loadManifest(rootDir);
  } catch (err) {
    return {
      ok: false,
      checks: {},
      errors: [err.message],
    };
  }

  const schema = checkManifestSchema(manifest);
  const ownership = checkOwnership(rootDir, manifest);
  const antigravity = checkAntigravityFiles(rootDir, manifest);
  const apiParity = checkApiParity(rootDir, manifest);
  const hygiene = checkHygiene(rootDir);

  const checks = { schema, ownership, antigravity, apiParity, hygiene };
  const errors = [
    ...schema.errors,
    ...ownership.errors,
    ...antigravity.errors,
    ...apiParity.errors,
    ...hygiene.errors,
  ];

  return {
    ok: errors.length === 0,
    checks,
    errors,
  };
}

if (require.main === module) {
  const result = runTeamVerification(DEFAULT_ROOT);
  const { checks } = result;

  if (checks.schema) {
    console.log(`[${checks.schema.ok ? 'PASS' : 'FAIL'}] Check 1 — Manifest schema (1 commander + ${checks.schema.unitCount} units)`);
  }
  if (checks.ownership) {
    console.log(
      `[${checks.ownership.ok ? 'PASS' : 'FAIL'}] Check 2 — Exclusive file ownership (${checks.ownership.totalFiles} files, ${checks.ownership.unowned.length} unowned, ${checks.ownership.overlaps.length} overlaps)`
    );
  }
  if (checks.antigravity) {
    console.log(
      `[${checks.antigravity.ok ? 'PASS' : 'FAIL'}] Check 3 — Antigravity compliance (AGENTS.md ${checks.antigravity.agentsBytes} B, ${checks.antigravity.skillCount} skills valid, ${checks.antigravity.forbiddenTeamworkFiles.length} forbidden teamwork files)`
    );
  }
  if (checks.apiParity) {
    console.log(
      `[${checks.apiParity.ok ? 'PASS' : 'FAIL'}] Check 4 — Live Express route parity (${checks.apiParity.liveRouteCount} routes matched across api.js, manifest & CONTRACTS.md)`
    );
  }
  if (checks.hygiene) {
    console.log(`[${checks.hygiene.ok ? 'PASS' : 'FAIL'}] Check 5 — Git, Docker, Healthcheck & Lockfile parity hygiene`);
  }

  if (!result.ok) {
    console.error('\nTeam Governance Verification FAILED:');
    for (const err of result.errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }

  console.log('\nAll team governance checks passed.');
}

module.exports = {
  loadManifest,
  matchGlob,
  listWorkspaceFiles,
  checkManifestSchema,
  checkOwnership,
  parseFrontmatter,
  checkAntigravityFiles,
  stripJsComments,
  extractExpressRoutes,
  extractDocumentedRoutes,
  checkApiParity,
  checkHygiene,
  runTeamVerification,
};
