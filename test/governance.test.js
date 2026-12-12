'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const teamVerifier = require('../scripts/verify-team-system');
const frontendVerifier = require('../scripts/verify-frontend');

const REPO_ROOT = path.resolve(__dirname, '..');

function withTempWorkspace(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stockpulse-gov-'));
  try {
    return fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function writeFile(root, relPath, content) {
  const abs = path.join(root, relPath);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content, 'utf8');
}

function buildMinimalValidWorkspace(root) {
  const manifest = {
    version: '1.0.0',
    project: 'stock-pulse-th',
    language: 'th',
    ruleBudgetBytes: 24000,
    commander: {
      id: 'commander',
      nameTh: 'หัวหน้าทีม',
      nameEn: 'Commander',
      skillPath: '.agents/skills/commander-orchestrate/SKILL.md',
      ownedPaths: [
        'AGENTS.md',
        'PROJECT.md',
        'README.md',
        '.agents/team-manifest.json',
        '.agents/skills/commander-orchestrate/**',
        'docs/**',
      ],
      verifyScript: 'npm run verify:team',
    },
    units: [
      {
        id: 'unit-frontend',
        nameTh: 'Frontend',
        nameEn: 'Frontend',
        skillPath: '.agents/skills/unit-frontend/SKILL.md',
        ownedPaths: ['public/**', '.agents/skills/unit-frontend/**'],
        verifyScript: 'npm run verify:frontend',
      },
      {
        id: 'unit-backend',
        nameTh: 'Backend',
        nameEn: 'Backend',
        skillPath: '.agents/skills/unit-backend/SKILL.md',
        ownedPaths: ['src/routes/**', '.agents/skills/unit-backend/**'],
        verifyScript: 'npm run verify:backend',
      },
      {
        id: 'unit-quant-data',
        nameTh: 'Quant',
        nameEn: 'Quant',
        skillPath: '.agents/skills/unit-quant-data/SKILL.md',
        ownedPaths: ['src/services/**', '.agents/skills/unit-quant-data/**'],
        verifyScript: 'npm run verify:quant',
      },
      {
        id: 'unit-qa',
        nameTh: 'QA',
        nameEn: 'QA',
        skillPath: '.agents/skills/unit-qa/SKILL.md',
        ownedPaths: ['test/**', 'scripts/verify-*.js', '.agents/skills/unit-qa/**'],
        verifyScript: 'npm run verify:all',
      },
      {
        id: 'unit-devops',
        nameTh: 'DevOps',
        nameEn: 'DevOps',
        skillPath: '.agents/skills/unit-devops/SKILL.md',
        ownedPaths: [
          'Dockerfile',
          'render.yaml',
          '.gitignore',
          '.dockerignore',
          'package.json',
          'package-lock.json',
          '.agents/skills/unit-devops/**',
        ],
        verifyScript: 'npm run verify:team',
      },
    ],
    ignoredPaths: ['.agents/teamwork/**', 'node_modules/**'],
    dependencyOrder: [{ phase: 0, name: 'Plan', owners: ['commander'], parallel: false }],
    apiContract: ['GET /api/health', 'POST /api/alerts'],
  };

  writeFile(root, '.agents/team-manifest.json', JSON.stringify(manifest, null, 2));
  writeFile(root, 'AGENTS.md', '# Commander Charter\nAlways-on rule.\n');
  writeFile(root, 'PROJECT.md', '# Project\n');
  writeFile(root, 'README.md', '# Readme\n');
  writeFile(root, 'docs/CONTRACTS.md', '# Contracts\n- `GET /api/health`\n- `POST /api/alerts`\n');

  const skills = [
    'commander-orchestrate',
    'unit-frontend',
    'unit-backend',
    'unit-quant-data',
    'unit-qa',
    'unit-devops',
  ];
  for (const s of skills) {
    writeFile(
      root,
      `.agents/skills/${s}/SKILL.md`,
      `---\nname: ${s}\ndescription: Valid skill description for ${s}.\n---\n\n# ${s}\n`
    );
  }

  writeFile(
    root,
    'src/routes/api.js',
    `const router = {}; router.get('/health', () => {}); router.post('/alerts', () => {});\n`
  );
  writeFile(root, 'src/services/analysisService.js', 'module.exports = {};\n');
  writeFile(
    root,
    'public/index.html',
    '<!doctype html><html><head><link rel="stylesheet" href="/css/styles.css"></head><body><div id="hero"></div><div id="rsi-live"></div><script src="/js/chart.js"></script><script src="/js/app.js"></script></body></html>'
  );
  writeFile(root, 'public/css/styles.css', 'body { color: #fff; }\n');
  writeFile(root, 'public/js/app.js', "const el = document.getElementById('hero');\n");
  writeFile(root, 'public/js/chart.js', "const el = document.getElementById('rsi-live');\n");
  writeFile(root, 'test/api.test.js', '// test\n');
  writeFile(root, 'scripts/verify-team-system.js', '// verifier\n');
  writeFile(root, '.gitignore', 'node_modules/\n.env\n.agents/teamwork/\n');
  writeFile(
    root,
    '.dockerignore',
    'node_modules\n.agents\nAGENTS.md\nGEMINI.md\ndocs\nscripts\ntest\nPROJECT.md\n'
  );
  writeFile(root, 'Dockerfile', 'FROM node:22-slim\nHEALTHCHECK CMD fetch("http://127.0.0.1:3000/api/health")\n');
  writeFile(root, 'render.yaml', 'services:\n  - name: app\n    healthCheckPath: /api/health\n');
  writeFile(
    root,
    'package.json',
    JSON.stringify(
      {
        name: 'stock-pulse-th',
        version: '2.0.0',
        engines: { node: '>=22.0.0' },
        dependencies: { express: '^5.3.0' },
      },
      null,
      2
    )
  );
  writeFile(
    root,
    'package-lock.json',
    JSON.stringify(
      {
        name: 'stock-pulse-th',
        version: '2.0.0',
        lockfileVersion: 3,
        packages: {
          '': {
            name: 'stock-pulse-th',
            version: '2.0.0',
            engines: { node: '>=22.0.0' },
            dependencies: { express: '^5.3.0' },
          },
          'node_modules/express': {
            version: '5.3.0',
          },
        },
      },
      null,
      2
    )
  );

  return manifest;
}

test('Live repository passes all team governance verification checks', () => {
  const res = teamVerifier.runTeamVerification(REPO_ROOT);
  assert.equal(res.ok, true, `Governance errors:\n${res.errors.join('\n')}`);
  assert.equal(res.checks.schema.unitCount, 5);
  assert.equal(res.checks.ownership.unowned.length, 0);
  assert.equal(res.checks.ownership.overlaps.length, 0);
  assert.ok(res.checks.ownership.totalFiles >= 30, 'Expected full repo coverage');
  assert.ok(res.checks.antigravity.agentsBytes > 0 && res.checks.antigravity.agentsBytes <= 24000);
  assert.equal(res.checks.antigravity.skillCount, 6);
  assert.equal(res.checks.antigravity.forbiddenTeamworkFiles.length, 0);
  assert.equal(res.checks.apiParity.liveRouteCount, 26);
  assert.deepEqual(res.checks.apiParity.extraInContracts, []);
  assert.equal(res.checks.hygiene.ok, true);
});

test('Live repository passes all frontend syntax, DOM ID, and asset checks', () => {
  const res = frontendVerifier.runFrontendVerification(REPO_ROOT);
  assert.equal(res.ok, true, `Frontend errors:\n${res.errors.join('\n')}`);
  assert.equal(res.checks.syntax.checked.length, 2);
  assert.equal(res.checks.dom.checkedBindings, 133);
  assert.deepEqual(res.checks.dom.missingByFile['public/js/app.js'], []);
  assert.deepEqual(res.checks.dom.missingByFile['public/js/chart.js'], []);
  assert.equal(res.checks.assets.missingAssets.length, 0);
  assert.ok(res.checks.assets.assets.includes('/js/vendor/lightweight-charts.js'));
});

test('Baseline: buildMinimalValidWorkspace passes both team and frontend verifiers cleanly', () => {
  withTempWorkspace((dir) => {
    buildMinimalValidWorkspace(dir);
    const teamRes = teamVerifier.runTeamVerification(dir);
    assert.equal(teamRes.ok, true, `Baseline team errors:\n${teamRes.errors.join('\n')}`);
    assert.equal(teamRes.checks.antigravity.skillCount, 6);
    assert.equal(teamRes.checks.apiParity.liveRouteCount, 2);

    const feRes = frontendVerifier.runFrontendVerification(dir);
    assert.equal(feRes.ok, true, `Baseline frontend errors:\n${feRes.errors.join('\n')}`);
  });
});

test('Negative: catches overlapping file ownership between units', () => {
  withTempWorkspace((dir) => {
    const manifest = buildMinimalValidWorkspace(dir);
    manifest.units[0].ownedPaths.push('src/routes/**');
    const ownership = teamVerifier.checkOwnership(dir, manifest);
    assert.equal(ownership.ok, false);
    assert.ok(
      ownership.overlaps.some((o) => o.file === 'src/routes/api.js' && o.owners.length === 2),
      'Expected overlap on src/routes/api.js'
    );
  });
});

test('Negative: catches unowned workspace files', () => {
  withTempWorkspace((dir) => {
    const manifest = buildMinimalValidWorkspace(dir);
    writeFile(dir, 'orphan-module.js', 'module.exports = 1;\n');
    const ownership = teamVerifier.checkOwnership(dir, manifest);
    assert.equal(ownership.ok, false);
    assert.ok(ownership.unowned.includes('orphan-module.js'));
  });
});

test('Regression: normalizes path traversal & redundant segments and rejects escaping or absolute paths', () => {
  assert.equal(teamVerifier.matchGlob('src/services/../routes/api.js', 'src/services/**'), false);
  assert.equal(teamVerifier.matchGlob('src/services/../routes/api.js', 'src/routes/**'), true);
  assert.equal(teamVerifier.matchGlob('././AGENTS.md', 'AGENTS.md'), true);
  assert.equal(teamVerifier.matchGlob('src//routes//api.js', 'src/routes/**'), true);
  assert.equal(teamVerifier.matchGlob('../outside.js', '**'), false);
  assert.equal(teamVerifier.matchGlob('..', '**'), false);
  assert.equal(teamVerifier.matchGlob('/etc/passwd', '**'), false);

  withTempWorkspace((dir) => {
    const manifest = buildMinimalValidWorkspace(dir);
    const clean = teamVerifier.checkOwnership(dir, manifest, [
      'src/services/../routes/api.js',
      '././AGENTS.md',
      'src//routes//api.js',
    ]);
    assert.equal(clean.ok, true, `Unexpected ownership errors: ${clean.errors.join('; ')}`);
    assert.deepEqual(clean.assignments['src/routes/api.js'], ['unit-backend']);
    assert.deepEqual(clean.assignments['AGENTS.md'], ['commander']);

    const escaping = teamVerifier.checkOwnership(dir, manifest, ['../escape.js', '/abs/file.js']);
    assert.equal(escaping.ok, false);
    assert.deepEqual(escaping.invalidPaths, ['../escape.js', '/abs/file.js']);
  });
});

test('Regression: checkManifestSchema rejects unit duplicating commander id', () => {
  withTempWorkspace((dir) => {
    const manifest = buildMinimalValidWorkspace(dir);
    manifest.units[0].id = 'commander';
    const res = teamVerifier.checkManifestSchema(manifest);
    assert.equal(res.ok, false);
    assert.ok(res.errors.some((e) => e.includes('Duplicate unit id: commander')));
  });
});

test('Negative: rejects mismatched or invalid SKILL.md YAML frontmatter without overcounting valid skills', () => {
  withTempWorkspace((dir) => {
    const manifest = buildMinimalValidWorkspace(dir);
    writeFile(
      dir,
      '.agents/skills/unit-frontend/SKILL.md',
      '---\nname: Wrong_Name\ndescription: ""\n---\n# Bad skill\n'
    );
    const res = teamVerifier.checkAntigravityFiles(dir, manifest);
    assert.equal(res.ok, false);
    assert.equal(res.skillCount, 5, 'Failing skill must not be counted as valid');
    assert.ok(res.errors.some((e) => e.includes('lowercase-hyphenated')));
    assert.ok(res.errors.some((e) => e.includes('description')));

    // Also verify valid kebab-case name mismatching directory name is rejected and not counted
    writeFile(
      dir,
      '.agents/skills/unit-frontend/SKILL.md',
      '---\nname: other-valid-name\ndescription: Valid description.\n---\n# Mismatch\n'
    );
    const res2 = teamVerifier.checkAntigravityFiles(dir, manifest);
    assert.equal(res2.ok, false);
    assert.equal(res2.skillCount, 5);
    assert.ok(res2.errors.some((e) => e.includes('does not match directory')));
  });
});

test('Regression: YAML frontmatter preserves # in literal block scalars, supports |+/ >+, and tolerates nested mappings', () => {
  const hashBlock = teamVerifier.parseFrontmatter('---\nname: test-skill\ndescription: |\n  # Literal hash line\n  Second line\n---\n');
  assert.equal(hashBlock.valid, true);
  assert.equal(hashBlock.fields.description, '# Literal hash line\nSecond line');

  const keepChomp = teamVerifier.parseFrontmatter('---\nname: test-skill\ndescription: |+\n  Line A\n  Line B\n---\n');
  assert.equal(keepChomp.valid, true);
  assert.equal(keepChomp.fields.description, 'Line A\nLine B');

  const foldKeep = teamVerifier.parseFrontmatter('---\nname: test-skill\ndescription: >+\n  Fold A\n  Fold B\n---\n');
  assert.equal(foldKeep.valid, true);
  assert.equal(foldKeep.fields.description, 'Fold A Fold B');

  const nestedMap = teamVerifier.parseFrontmatter(
    '---\nname: test-skill\ndescription: Valid desc.\nmetadata:\n  version: 1.0\n  tags:\n    - qa\n---\n'
  );
  assert.equal(nestedMap.valid, true);
  assert.equal(nestedMap.fields.name, 'test-skill');
  assert.equal(nestedMap.fields.description, 'Valid desc.');
});

test('Negative: rejects oversized AGENTS.md (> 24,000 bytes), forbidden teamwork rule files, external skillPath, and symlinks', () => {
  withTempWorkspace((dir) => {
    const manifest = buildMinimalValidWorkspace(dir);
    writeFile(dir, 'AGENTS.md', 'A'.repeat(24001));
    writeFile(dir, '.agents/teamwork/worker_bad/AGENTS.md', '# forbidden\n');
    writeFile(dir, 'docs/fake-skill.md', '---\nname: INVALID_UPPER\ndescription: Fake external skill.\n---\n');
    manifest.units[0].skillPath = 'docs/fake-skill.md';

    // Symlinked GEMINI.md inside .agents/teamwork/
    fs.mkdirSync(path.join(dir, '.agents', 'teamwork', 'sub'), { recursive: true });
    fs.symlinkSync(path.join(dir, 'AGENTS.md'), path.join(dir, '.agents', 'teamwork', 'sub', 'GEMINI.md'));

    const res = teamVerifier.checkAntigravityFiles(dir, manifest);
    assert.equal(res.ok, false);
    assert.ok(res.errors.some((e) => e.includes('exceeds ruleBudgetBytes')));
    assert.ok(res.forbiddenTeamworkFiles.includes('.agents/teamwork/worker_bad/AGENTS.md'));
    assert.ok(res.forbiddenTeamworkFiles.includes('.agents/teamwork/sub/GEMINI.md'));
    assert.ok(res.errors.some((e) => e.includes('must match .agents/skills/<skill-name>/SKILL.md')));
    assert.ok(res.errors.some((e) => e.includes('INVALID_UPPER')));

    // Symlinked unowned file in non-git workspace must also be caught by checkOwnership
    fs.symlinkSync(path.join(dir, 'AGENTS.md'), path.join(dir, 'rogue-link.js'));
    const ownership = teamVerifier.checkOwnership(dir, manifest);
    assert.equal(ownership.ok, false);
    assert.ok(ownership.unowned.includes('rogue-link.js'));
  });
});

test('Negative & Regression: catches Express route drift, inline comments, .json false-substring, and stale CONTRACTS.md routes', () => {
  // Inline comments and whitespace before '('
  const extracted = teamVerifier.extractExpressRoutes(`
    const note = 1; // router.get('/commented-trailing', fn);
    const url = 'https://example.com//keep';
    router.get( // inline comment inside call
      '/multiline-inline',
      fn
    );
    router.post ('/spaced-call', fn);
    /* router.delete('/in-block-comment', fn); */
  `);
  assert.deepEqual(extracted, ['GET /api/multiline-inline', 'POST /api/spaced-call']);

  withTempWorkspace((dir) => {
    const manifest = buildMinimalValidWorkspace(dir);
    writeFile(
      dir,
      'src/routes/api.js',
      `router.get('/health', () => {}); router.post('/alerts', () => {}); router.delete('/secret-drift', () => {});\n`
    );
    const res = teamVerifier.checkApiParity(dir, manifest);
    assert.equal(res.ok, false);
    assert.ok(res.missingInManifest.includes('DELETE /api/secret-drift'));
    assert.ok(res.missingInContracts.includes('DELETE /api/secret-drift'));

    // False-substring match (.json) and bidirectional stale route detection in docs/CONTRACTS.md
    manifest.apiContract = ['GET /api/stocks'];
    writeFile(dir, 'src/routes/api.js', `router.get('/stocks', () => {});\n`);
    writeFile(
      dir,
      'docs/CONTRACTS.md',
      '# Contracts\n- `GET /api/stocks.json`\n- `DELETE /api/removed-ghost`\n'
    );
    const res2 = teamVerifier.checkApiParity(dir, manifest);
    assert.equal(res2.ok, false);
    assert.ok(res2.missingInContracts.includes('GET /api/stocks'));
    assert.ok(res2.extraInContracts.includes('GET /api/stocks.json'));
    assert.ok(res2.extraInContracts.includes('DELETE /api/removed-ghost'));
  });
});

test('Negative & Regression: verify-frontend strips HTML/JS comments, prevents data-src shadowing, and rejects dir/relative missing assets', () => {
  withTempWorkspace((dir) => {
    buildMinimalValidWorkspace(dir);
    writeFile(
      dir,
      'public/index.html',
      [
        '<!doctype html><html><head>',
        '<link data-href="https://cdn.example/x.css" href="/css/missing-hidden.css" />',
        '<link rel="stylesheet" href="/css/" />',
        '<!-- <div id="commented-only-id"></div> -->',
        '<!-- <script src="/js/commented-missing.js"></script> -->',
        '</head><body>',
        '<div id="hero"></div>',
        '<script data-src="https://cdn.example/x.js" src="/js/missing-hidden.js"></script>',
        '<script src="js/relative-missing.js"></script>',
        '</body></html>',
      ].join('\n')
    );
    writeFile(
      dir,
      'public/js/app.js',
      [
        "document.getElementById('hero');",
        "document.getElementById('commented-only-id');",
        "// document.getElementById('ignored-line-comment');",
        "/* document.getElementById('ignored-block-comment'); */",
      ].join('\n')
    );
    writeFile(dir, 'public/js/chart.js', 'function broken( { return 1; }\n');

    const res = frontendVerifier.runFrontendVerification(dir);
    assert.equal(res.ok, false);
    assert.equal(res.checks.syntax.ok, false);
    assert.equal(res.checks.dom.ok, false);
    assert.deepEqual(res.checks.dom.missingByFile['public/js/app.js'], ['commented-only-id']);
    assert.equal(res.checks.assets.ok, false);
    assert.ok(res.checks.assets.missingAssets.includes('/css/missing-hidden.css'));
    assert.ok(res.checks.assets.missingAssets.includes('/css/'));
    assert.ok(res.checks.assets.missingAssets.includes('/js/missing-hidden.js'));
    assert.ok(res.checks.assets.missingAssets.includes('js/relative-missing.js'));
    assert.ok(!res.checks.assets.missingAssets.includes('/js/commented-missing.js'));

    // Valid relative asset and commented-out getElementById must pass
    writeFile(
      dir,
      'public/index.html',
      '<!doctype html><html><head><link rel="stylesheet" href="css/styles.css" /></head><body><div id="hero"></div><script src="js/app.js"></script></body></html>'
    );
    writeFile(
      dir,
      'public/js/app.js',
      "document.getElementById('hero'); // document.getElementById('ghost-id');\n"
    );
    writeFile(dir, 'public/js/chart.js', "/* document.getElementById('ghost-chart'); */\n");

    const cleanRes = frontendVerifier.runFrontendVerification(dir);
    assert.equal(cleanRes.ok, true, `Unexpected frontend errors: ${cleanRes.errors.join('; ')}`);
  });
});

test('Negative & Regression: checkHygiene catches gitignore bypasses, missing GEMINI.md in .dockerignore, malformed JSON, and lockfile drift', () => {
  // 1. Non-git static fallback checks
  withTempWorkspace((dir) => {
    buildMinimalValidWorkspace(dir);

    // .agents/* bypass
    writeFile(dir, '.gitignore', 'node_modules/\n.agents/*\n');
    let res = teamVerifier.checkHygiene(dir);
    assert.equal(res.ok, false);
    assert.ok(res.errors.some((e) => e.includes('.gitignore must NOT ignore')));

    // .agents/skills/** bypass
    writeFile(dir, '.gitignore', 'node_modules/\n.agents/teamwork/\n.agents/skills/**\n');
    res = teamVerifier.checkHygiene(dir);
    assert.equal(res.ok, false);

    // .agents/team-manifest.json bypass
    writeFile(dir, '.gitignore', 'node_modules/\n.agents/teamwork/\n.agents/team-manifest.json\n');
    res = teamVerifier.checkHygiene(dir);
    assert.equal(res.ok, false);
    assert.ok(res.errors.some((e) => e.includes('team-manifest.json')));

    // Negation bypass (!.agents/teamwork/)
    writeFile(dir, '.gitignore', 'node_modules/\n.agents/teamwork/\n!.agents/teamwork/\n');
    res = teamVerifier.checkHygiene(dir);
    assert.equal(res.ok, false);
    assert.ok(res.errors.some((e) => e.includes('.gitignore must exclude .agents/teamwork/')));

    // Valid .agents/teamwork/** syntax must pass
    writeFile(dir, '.gitignore', 'node_modules/\n.agents/teamwork/**\n');
    res = teamVerifier.checkHygiene(dir);
    assert.equal(res.ok, true, `Expected .agents/teamwork/** to pass, got: ${res.errors.join('; ')}`);

    // Missing GEMINI.md in .dockerignore must fail
    writeFile(dir, '.dockerignore', 'node_modules\n.agents\nAGENTS.md\ndocs\nscripts\ntest\nPROJECT.md\n');
    res = teamVerifier.checkHygiene(dir);
    assert.equal(res.ok, false);
    assert.ok(res.errors.some((e) => e.includes('.dockerignore must exclude GEMINI.md')));

    // Leading/trailing slashes in .dockerignore must pass
    writeFile(dir, '.dockerignore', '/.agents/\n/AGENTS.md\n/GEMINI.md\n/docs/\n/scripts/\n/test/\n/PROJECT.md\n');
    res = teamVerifier.checkHygiene(dir);
    assert.equal(res.ok, true, `Expected slash-normalized .dockerignore to pass, got: ${res.errors.join('; ')}`);

    // Malformed package.json must return graceful error (not throw SyntaxError)
    writeFile(dir, 'package.json', '{ broken json');
    res = teamVerifier.checkHygiene(dir);
    assert.equal(res.ok, false);
    assert.ok(res.errors.some((e) => e.includes('Malformed JSON in package.json')));

    // Version, engines.node, and resolved major version mismatches
    writeFile(
      dir,
      'package.json',
      JSON.stringify(
        {
          name: 'stock-pulse-th',
          version: '2.1.0',
          engines: { node: '>=20.0.0' },
          dependencies: { express: '^5.3.0' },
        },
        null,
        2
      )
    );
    writeFile(
      dir,
      'package-lock.json',
      JSON.stringify(
        {
          name: 'stock-pulse-th',
          version: '2.0.0',
          lockfileVersion: 3,
          packages: {
            '': {
              name: 'stock-pulse-th',
              version: '2.0.0',
              engines: { node: '>=22.0.0' },
              dependencies: { express: '^5.3.0' },
            },
            'node_modules/express': {
              version: '4.21.2',
            },
          },
        },
        null,
        2
      )
    );
    res = teamVerifier.checkHygiene(dir);
    assert.equal(res.ok, false);
    assert.ok(res.errors.some((e) => e.includes('package.json version')));
    assert.ok(res.errors.some((e) => e.includes('engines.node')));
    assert.ok(res.errors.some((e) => e.includes('Resolved version mismatch for "express"')));
  });

  // 2. Empirical git check-ignore inside a real git repository
  withTempWorkspace((dir) => {
    buildMinimalValidWorkspace(dir);
    execFileSync('git', ['init', '-q'], { cwd: dir });

    writeFile(dir, '.gitignore', 'node_modules/\n.agents/*\n');
    let res = teamVerifier.checkHygiene(dir);
    assert.equal(res.ok, false);

    writeFile(dir, '.gitignore', 'node_modules/\n.agents/teamwork/\n!.agents/teamwork/\n');
    res = teamVerifier.checkHygiene(dir);
    assert.equal(res.ok, false);

    writeFile(dir, '.gitignore', 'node_modules/\n.agents/teamwork/**\n');
    res = teamVerifier.checkHygiene(dir);
    assert.equal(res.ok, true, `Expected git check-ignore with .agents/teamwork/** to pass: ${res.errors.join('; ')}`);
  });
});
