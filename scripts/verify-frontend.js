#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const DEFAULT_ROOT = path.resolve(__dirname, '..');
const DEFAULT_JS_FILES = ['public/js/app.js', 'public/js/chart.js'];

function stripHtmlComments(html) {
  return String(html).replace(/<!--[\s\S]*?-->/g, '');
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

    if (ch === '}' && templateBraceStack.length > 0) {
      const top = templateBraceStack[templateBraceStack.length - 1];
      if (top === 0) {
        templateBraceStack.pop();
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
      templateBraceStack[templateBraceStack.length - 1] = top - 1;
    } else if (ch === '{' && templateBraceStack.length > 0) {
      templateBraceStack[templateBraceStack.length - 1] += 1;
    }

    if (ch === '/' && next === '/') {
      i += 2;
      while (i < len && source[i] !== '\n') {
        i += 1;
      }
      continue;
    }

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

function checkJsSyntax(rootDir = DEFAULT_ROOT, jsFiles = DEFAULT_JS_FILES) {
  const errors = [];
  const checked = [];

  for (const relPath of jsFiles) {
    const absPath = path.join(rootDir, relPath);
    if (!fs.existsSync(absPath)) {
      errors.push(`Missing frontend JS file: ${relPath}`);
      continue;
    }
    try {
      execFileSync(process.execPath, ['--check', absPath], { stdio: 'pipe', encoding: 'utf8' });
      checked.push(relPath);
    } catch (err) {
      const stderr = (err.stderr || err.message || '').trim();
      errors.push(`Syntax error in ${relPath}: ${stderr}`);
    }
  }

  return {
    ok: errors.length === 0,
    checked,
    errors,
  };
}

function checkDomBindings(rootDir = DEFAULT_ROOT, jsFiles = DEFAULT_JS_FILES) {
  const errors = [];
  const htmlPath = path.join(rootDir, 'public', 'index.html');

  if (!fs.existsSync(htmlPath)) {
    return {
      ok: false,
      htmlIdCount: 0,
      checkedBindings: 0,
      missingByFile: {},
      errors: ['Missing public/index.html'],
    };
  }

  const html = stripHtmlComments(fs.readFileSync(htmlPath, 'utf8'));
  const htmlIds = new Set();
  for (const match of html.matchAll(/\bid\s*=\s*["']([^"']+)["']/g)) {
    htmlIds.add(match[1]);
  }

  const missingByFile = {};
  let totalChecked = 0;

  for (const relPath of jsFiles) {
    const absPath = path.join(rootDir, relPath);
    if (!fs.existsSync(absPath)) {
      errors.push(`Missing frontend JS file: ${relPath}`);
      continue;
    }

    const src = stripJsComments(fs.readFileSync(absPath, 'utf8'));
    const usedIds = new Set();
    for (const match of src.matchAll(/\bgetElementById\s*\(\s*['"]([^'"]+)['"]\s*\)/g)) {
      usedIds.add(match[1]);
    }

    totalChecked += usedIds.size;
    const missing = [...usedIds].filter((id) => !htmlIds.has(id)).sort();
    missingByFile[relPath] = missing;

    if (missing.length > 0) {
      errors.push(`Missing DOM IDs referenced in ${relPath}: ${missing.join(', ')}`);
    }
  }

  return {
    ok: errors.length === 0,
    htmlIdCount: htmlIds.size,
    checkedBindings: totalChecked,
    missingByFile,
    errors,
  };
}

function checkStaticAssets(rootDir = DEFAULT_ROOT) {
  const errors = [];
  const htmlPath = path.join(rootDir, 'public', 'index.html');

  if (!fs.existsSync(htmlPath)) {
    return {
      ok: false,
      assets: [],
      missingAssets: [],
      errors: ['Missing public/index.html'],
    };
  }

  const html = stripHtmlComments(fs.readFileSync(htmlPath, 'utf8'));
  const publicDir = path.resolve(rootDir, 'public');
  const assets = [];
  const missingAssets = [];

  const tagRegex = /<(script|link)\b([^>]*)>/gi;
  const attrRegex = /(?:^|\s)(src|href)\s*=\s*["']([^"']+)["']/gi;

  for (const tagMatch of html.matchAll(tagRegex)) {
    const tag = tagMatch[1].toLowerCase();
    const attrsText = tagMatch[2] || '';

    for (const attrMatch of attrsText.matchAll(attrRegex)) {
      const attr = attrMatch[1].toLowerCase();
      const rawUrl = attrMatch[2].trim();

      if ((tag === 'script' && attr !== 'src') || (tag === 'link' && attr !== 'href')) {
        continue;
      }
      if (
        !rawUrl ||
        /^(?:https?:)?\/\//i.test(rawUrl) ||
        /^(?:data|mailto|javascript|tel|blob):/i.test(rawUrl) ||
        rawUrl.startsWith('#')
      ) {
        continue;
      }

      const cleanPath = rawUrl.split(/[?#]/)[0].trim();
      if (!cleanPath || cleanPath === '/') {
        continue;
      }

      assets.push(cleanPath);
      const localFile = path.resolve(publicDir, cleanPath.replace(/^\/+/, ''));
      const withinPublic = localFile.startsWith(`${publicDir}${path.sep}`);
      const isExistingFile = withinPublic && fs.existsSync(localFile) && fs.statSync(localFile).isFile();

      if (!isExistingFile) {
        missingAssets.push(cleanPath);
        errors.push(`Missing static asset referenced in public/index.html: ${cleanPath}`);
      }
    }
  }

  return {
    ok: errors.length === 0,
    assets: [...new Set(assets)],
    missingAssets,
    errors,
  };
}

function runFrontendVerification(rootDir = DEFAULT_ROOT, jsFiles = DEFAULT_JS_FILES) {
  const syntax = checkJsSyntax(rootDir, jsFiles);
  const dom = checkDomBindings(rootDir, jsFiles);
  const assets = checkStaticAssets(rootDir);

  const errors = [...syntax.errors, ...dom.errors, ...assets.errors];
  return {
    ok: errors.length === 0,
    checks: { syntax, dom, assets },
    errors,
  };
}

if (require.main === module) {
  const result = runFrontendVerification(DEFAULT_ROOT);
  const { syntax, dom, assets } = result.checks;

  console.log(`[${syntax.ok ? 'PASS' : 'FAIL'}] Frontend JS syntax (${syntax.checked.join(', ')})`);
  console.log(
    `[${dom.ok ? 'PASS' : 'FAIL'}] DOM ID bindings (${dom.checkedBindings} getElementById references verified against ${dom.htmlIdCount} HTML IDs)`
  );
  console.log(
    `[${assets.ok ? 'PASS' : 'FAIL'}] Local static assets (${assets.assets.length} assets verified under public/)`
  );

  if (!result.ok) {
    console.error('\nFrontend Verification FAILED:');
    for (const err of result.errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }

  console.log('\nAll frontend checks passed.');
}

module.exports = {
  stripHtmlComments,
  stripJsComments,
  checkJsSyntax,
  checkDomBindings,
  checkStaticAssets,
  runFrontendVerification,
};
