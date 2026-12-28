'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { readText, repoPath, sectionOf } = require('./helpers');
const inspectRuntime = (input) => require('../scripts/compatibility').inspectRuntime(input);

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tidd-compatibility-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const piRoot = path.join(root, 'pi'), subagentsRoot = path.join(root, 'subagents');
  for (const [dir, name, version] of [[piRoot, '@earendil-works/pi-coding-agent', '1.6.1'], [subagentsRoot, 'pi-subagents', '0.90.0']]) {
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name, version }));
  }
  return { piRoot, subagentsRoot, expectedPi: '1.6.1', expectedSubagents: '0.90.0' };
}

test('compatibility preflight reports actual versions and checks both optional pins', (t) => {
  const input = fixture(t);
  const report = { node: process.versions.node, pi: '1.6.1', subagents: '0.90.0' };
  assert.deepEqual(inspectRuntime(input), report);
  assert.deepEqual(inspectRuntime({ piRoot: input.piRoot, subagentsRoot: input.subagentsRoot }), report);
  assert.throws(() => inspectRuntime({ ...input, expectedPi: '1.6.0' }), /Pi version mismatch: expected 1\.6\.0, installed 1\.6\.1/);
  assert.throws(() => inspectRuntime({ ...input, expectedSubagents: '0.78.0' }), /pi-subagents version mismatch: expected 0\.78\.0, installed 0\.90\.0/);
});

test('compatibility preflight refuses missing runtimes rather than skipping', (t) => {
  const input = fixture(t);
  for (const key of ['piRoot', 'subagentsRoot']) {
    assert.throws(() => inspectRuntime({ ...input, [key]: path.join(input[key], 'missing') }), /cannot read .*package\.json/);
  }
});

test('compatibility preflight refuses malformed or unrelated runtime manifests', (t) => {
  const input = fixture(t);
  for (const [key, name] of [['piRoot', '@earendil-works/pi-coding-agent'], ['subagentsRoot', 'pi-subagents']]) {
    const file = path.join(input[key], 'package.json'), original = fs.readFileSync(file);
    for (const source of ['not json', `\ufeff${original}`, 'null', '[]', JSON.stringify({ name: 'another-package', version: '1.6.1' }), JSON.stringify({ name }), JSON.stringify({ name, version: 90 }), JSON.stringify({ name, version: '' }), ...['not-semver', '1.6', 'v1.6.1', '01.6.1', '1.6.1-', '1.6.1-01', '1.6.1\n', ' 1.6.1'].map((version) => JSON.stringify({ name, version }))]) {
      fs.writeFileSync(file, source);
      assert.throws(() => inspectRuntime(input), /cannot read|invalid runtime manifest/);
    }
    // Invalid UTF-8 outside the name and version still makes the manifest unreadable.
    const [head, tail] = [Buffer.from(JSON.stringify({ name, version: key === 'piRoot' ? '1.6.1' : '0.90.0' }).slice(0, -1) + ',"description":"'), Buffer.from('"}')];
    fs.writeFileSync(file, Buffer.concat([head, Buffer.from('ok'), tail]));
    assert.doesNotThrow(() => inspectRuntime(input));
    fs.writeFileSync(file, Buffer.concat([head, Buffer.from([0xff]), tail]));
    assert.throws(() => inspectRuntime(input), /cannot read .*package\.json/);
    fs.writeFileSync(file, original);
  }
});

test('compatibility preflight accepts prerelease and build versions', (t) => {
  const input = fixture(t), file = path.join(input.piRoot, 'package.json');
  for (const version of ['1.6.1-rc.1', '1.6.1+build.01', '1.6.1-0a.b+c']) {
    fs.writeFileSync(file, JSON.stringify({ name: '@earendil-works/pi-coding-agent', version }));
    assert.equal(inspectRuntime({ ...input, expectedPi: version }).pi, version);
  }
});

test('the compatibility command hands the Pi it verified to the tests and returns their result', (t) => {
  // A copy of the command beside stub tests, with both runtimes under a temporary npm prefix and home.
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'tidd-compat-command-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const install = (dir, name, version) => { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name, version })); };
  const env = { ...process.env, HOME: root, USERPROFILE: root, npm_config_prefix: root, NPM_CONFIG_PREFIX: root };
  // NODE_TEST_CONTEXT stays: under it an uncorrected child runs no test file and still exits 0.
  env.NODE_TEST_CONTEXT = 'child-v8';
  for (const key of ['TIDD_EXPECT_PI_VERSION', 'TIDD_EXPECT_SUBAGENTS_VERSION']) delete env[key];
  const pi = path.join(root, ...(process.platform === 'win32' ? [] : ['lib']), 'node_modules', '@earendil-works', 'pi-coding-agent');
  install(pi, '@earendil-works/pi-coding-agent', '1.6.1');
  install(path.join(root, '.pi', 'agent', 'npm', 'node_modules', 'pi-subagents'), 'pi-subagents', '0.90.0');
  const repo = path.join(root, 'repo'), seen = path.join(root, 'seen');
  fs.mkdirSync(path.join(repo, 'scripts'), { recursive: true });
  fs.mkdirSync(path.join(repo, 'test'));
  fs.copyFileSync(repoPath('scripts/compatibility.js'), path.join(repo, 'scripts', 'compatibility.js'));
  const files = require('../scripts/compatibility').TEST_FILES;
  const run = (extra = {}, cwd = repo) => spawnSync(process.execPath, [path.join(repo, 'scripts', 'compatibility.js')], { cwd, encoding: 'utf8', env: { ...env, ...extra }, timeout: 60000 });
  for (const file of files) fs.writeFileSync(path.join(repo, file), '');
  fs.writeFileSync(path.join(repo, files[0]), `const inherited = ['NODE_OPTIONS', 'PI_TIDD_NO_PI_TYPEBOX', 'ISSUE_152_RECEIVER_FIXTURE'].filter((name) => name in process.env);
    require('node:fs').writeFileSync(${JSON.stringify(seen)}, JSON.stringify({ pi: process.env.TIDD_COMPAT_PI_ROOT, inherited }));`);
  const passed = run({ NODE_OPTIONS: '--test-only', PI_TIDD_NO_PI_TYPEBOX: '1', ISSUE_152_RECEIVER_FIXTURE: '1' });
  assert.equal(passed.status, 0, passed.stderr + passed.stdout);
  assert.deepEqual(JSON.parse(fs.readFileSync(seen, 'utf8')), { pi, inherited: [] }, 'the tests receive the package root the preflight read, and no inherited switch');
  // The preflight's npm runs without the dropped variables, so a prefix that needs one does not resolve.
  const npmrc = path.join(root, 'npmrc');
  fs.writeFileSync(npmrc, 'prefix=${NODE_COMPAT_FIXTURE}\n');
  const unresolved = run({ npm_config_prefix: undefined, NPM_CONFIG_PREFIX: undefined, NPM_CONFIG_USERCONFIG: npmrc, NODE_COMPAT_FIXTURE: root });
  assert.equal(unresolved.status, 1, 'the preflight does not read a Pi through a dropped variable');
  assert.match(unresolved.stderr, /tidd-compatibility: cannot read/);
  // A relative home names one directory for the preflight and another for the tests, which run in the repository.
  const relative = run({ HOME: '.', USERPROFILE: '.' }, root);
  assert.equal(relative.status, 1);
  assert.match(relative.stderr, /home directory is not an absolute path/);
  assert.equal(run({ TIDD_EXPECT_PI_VERSION: '1.6.1', TIDD_EXPECT_SUBAGENTS_VERSION: '0.90.0' }).status, 0, 'matching pins pass');
  for (const [key, message] of [['TIDD_EXPECT_PI_VERSION', /Pi version mismatch: expected 9\.9\.9/], ['TIDD_EXPECT_SUBAGENTS_VERSION', /pi-subagents version mismatch: expected 9\.9\.9/]]) {
    const refused = run({ [key]: '9.9.9' });
    assert.equal(refused.status, 1, key);
    assert.match(refused.stderr, message);
  }
  fs.writeFileSync(path.join(repo, files[1]), 'process.exit(1);');
  assert.equal(run().status, 1, 'a failing test process fails the command');
  // `node --test` ignores a named file that is missing as long as another one exists.
  fs.rmSync(path.join(repo, files[1]));
  const incomplete = run();
  assert.equal(incomplete.status, 1, 'a missing listed test file fails the command');
  assert.ok(incomplete.stderr.includes(`missing test file: ${files[1]}`), incomplete.stderr);
});

test('the receiver takes TypeBox from the verified Pi, not from another Pi on PATH', (t) => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'tidd-compat-typebox-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const receiver = path.join(root, 'receiver');
  fs.mkdirSync(receiver);
  fs.writeFileSync(path.join(receiver, 'package.json'), JSON.stringify({ name: 'pi-subagents', version: '0.90.0' }));
  const pis = Object.fromEntries(['verified', 'other', 'bare'].map((name) => {
    const at = path.join(root, name), typebox = path.join(at, 'node_modules', 'typebox');
    fs.mkdirSync(name === 'bare' ? at : typebox, { recursive: true });
    fs.writeFileSync(path.join(at, 'package.json'), JSON.stringify({ name: '@earendil-works/pi-coding-agent', version: '1.6.1' }));
    if (name !== 'bare') { fs.writeFileSync(path.join(typebox, 'package.json'), JSON.stringify({ name: 'typebox', version: '0.0.0', main: 'index.js' })); fs.writeFileSync(path.join(typebox, 'index.js'), ''); }
    return [name, at];
  }));
  // PATH finds the other Pi through its directory: `pi` there resolves inside that package.
  fs.writeFileSync(path.join(pis.other, 'pi'), '');
  const resolve = (extra, options) => {
    const env = { ...process.env, PATH: pis.other, ...extra };
    for (const key of ['PI_TIDD_NO_PI_TYPEBOX', 'TIDD_COMPAT_PI_ROOT']) if (!(key in extra)) delete env[key];
    const child = spawnSync(process.execPath, ['-e', `process.stdout.write(JSON.stringify(require(${JSON.stringify(repoPath('test/helpers.js'))}).receiverTypebox(${JSON.stringify(receiver)}${options ? `, ${options}` : ''})))`], { encoding: 'utf8', env, timeout: 30000 });
    assert.equal(child.status, 0, child.stderr);
    return JSON.parse(child.stdout);
  };
  assert.equal(resolve({}).root, pis.other, 'ordinary npm test discovery is unchanged');
  assert.equal(resolve({ TIDD_COMPAT_PI_ROOT: pis.verified }).root, pis.verified);
  assert.equal(resolve({ TIDD_COMPAT_PI_ROOT: pis.bare }).from, null, 'a verified Pi without TypeBox is a failure, not a reason to use another Pi');
  assert.equal(resolve({ TIDD_COMPAT_PI_ROOT: pis.verified }, '{ prefixes: [] }').root, pis.other, 'an explicit fixture override still wins');
  assert.equal(resolve({ TIDD_COMPAT_PI_ROOT: pis.verified, PI_TIDD_NO_PI_TYPEBOX: '1' }).from, null, 'the off switch still wins');
});

test('the test environment drops every inherited test selection and fixture switch', (t) => {
  const { testEnvironment } = require('../scripts/compatibility');
  const inherited = {
    PATH: 'p', HOME: 'h', npm_config_prefix: 'n', TIDD_COMPAT_PI_ROOT: 'another', NODE_OPTIONS: '--test-only', Node_Path: 'x', NODE_TEST_CONTEXT: 'child-v8',
    PI_TIDD_NO_PI_TYPEBOX: '1', ISSUE_152_RECEIVER_FIXTURE: '1',
  };
  assert.deepEqual(testEnvironment(inherited, 'verified'), { PATH: 'p', HOME: 'h', npm_config_prefix: 'n', TIDD_COMPAT_PI_ROOT: 'verified' });
  // Every switch the listed tests and their helper read from the environment is one the command drops.
  for (const file of [...require('../scripts/compatibility').TEST_FILES, 'test/helpers.js']) {
    const source = readText(file);
    for (const [, name] of source.matchAll(/(?:process\.env\.|const FIXTURE = ')([A-Z][A-Z0-9_]*)/g)) {
      if (!['PATH', 'TIDD_COMPAT_PI_ROOT'].includes(name)) assert.deepEqual(testEnvironment({ [name]: '1' }, 'v'), { TIDD_COMPAT_PI_ROOT: 'v' }, `${file} reads ${name}`);
    }
  }
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'tidd-compat-select-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, 'failing.test.js');
  fs.writeFileSync(file, "require('node:test')('named', () => { throw new Error('ran'); });");
  for (const option of ['--test-name-pattern=^none$', '--test-skip-pattern=.', '--test-only']) {
    const child = spawnSync(process.execPath, ['--test', file], { encoding: 'utf8', env: testEnvironment({ ...process.env, NODE_OPTIONS: option }, root), timeout: 30000 });
    assert.equal(child.status, 1, `${option} does not deselect the test`);
  }
});

test('a TypeBox beside the receiver replaces the verified Pi\'s only when the receiver depends on it', (t) => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'tidd-compat-hoisted-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const modules = path.join(root, 'node_modules'), receiver = path.join(modules, 'pi-subagents'), pi = path.join(root, 'pi');
  const typebox = (at, origin) => {
    fs.mkdirSync(at, { recursive: true });
    fs.writeFileSync(path.join(at, 'package.json'), JSON.stringify({ name: 'typebox', version: '0.0.0', exports: { '.': './index.mjs' } }));
    fs.writeFileSync(path.join(at, 'index.mjs'), `export const origin = '${origin}';`);
  };
  typebox(path.join(modules, 'typebox'), 'hoisted');
  typebox(path.join(pi, 'node_modules', 'typebox'), 'pi');
  fs.writeFileSync(path.join(pi, 'package.json'), JSON.stringify({ name: '@earendil-works/pi-coding-agent', version: '1.6.1' }));
  fs.mkdirSync(receiver);
  fs.writeFileSync(path.join(receiver, 'schemas.mjs'), "export { origin } from 'typebox';");
  const load = (manifest, extra) => {
    fs.writeFileSync(path.join(receiver, 'package.json'), JSON.stringify({ name: 'pi-subagents', version: '0.90.0', ...manifest }));
    const env = { ...process.env, ...extra };
    for (const key of ['PI_TIDD_NO_PI_TYPEBOX', 'TIDD_COMPAT_PI_ROOT']) if (!(key in extra)) delete env[key];
    const script = `const source = require(${JSON.stringify(repoPath('test/helpers.js'))}).receiverTypebox(${JSON.stringify(receiver)});
      import(require('node:url').pathToFileURL(${JSON.stringify(path.join(receiver, 'schemas.mjs'))}).href).then(({ origin }) => process.stdout.write(JSON.stringify([source.from, origin])));`;
    const child = spawnSync(process.execPath, ['-e', script], { encoding: 'utf8', env, timeout: 30000 });
    assert.equal(child.status, 0, child.stderr);
    return JSON.parse(child.stdout);
  };
  const peer = { peerDependencies: { typebox: '*' } }, dependency = { dependencies: { typebox: '1.1.38' } };
  assert.deepEqual(load(peer, { TIDD_COMPAT_PI_ROOT: pi }), ['pi', 'pi'], 'a hoisted peer is not the receiver\'s own');
  assert.deepEqual(load(dependency, { TIDD_COMPAT_PI_ROOT: pi }), ['receiver', 'hoisted'], 'a declared dependency is, wherever npm placed it');
  assert.deepEqual(load(peer, {}), ['receiver', 'hoisted'], 'ordinary npm test discovery is unchanged');
});

test('Skill discovery uses the verified Pi and fails without it, and never asks npm again', (t) => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'tidd-compat-skills-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const pi = path.join(root, 'verified'), core = path.join(pi, 'dist', 'core');
  fs.mkdirSync(core, { recursive: true });
  fs.writeFileSync(path.join(pi, 'package.json'), JSON.stringify({ name: '@earendil-works/pi-coding-agent', version: '1.6.1' }));
  fs.writeFileSync(path.join(core, 'skills.js'), `const path = require('node:path');
    exports.loadSkillsFromDir = ({ dir }) => ({ diagnostics: [], skills: ['closed-loop-issue', 'closed-loop-pr'].map((name) => ({ name, filePath: path.join(dir, name, 'SKILL.md') })) });`);
  // The test runner sets NODE_TEST_CONTEXT itself, so npm's answer inside a test can differ from the preflight's.
  const npmrc = path.join(root, 'npmrc');
  fs.writeFileSync(npmrc, `prefix=${root}/\${NODE_TEST_CONTEXT?}\n`);
  const name = 'Issue #24 installed Pi discovery matches structural discovery when available';
  // TAP escapes the `#` in the name, so its line is found by what follows it.
  const run = (extra) => {
    const env = { ...process.env, NPM_CONFIG_USERCONFIG: npmrc, ...extra };
    for (const key of ['NODE_TEST_CONTEXT', 'npm_config_prefix', 'NPM_CONFIG_PREFIX', ...('TIDD_COMPAT_PI_ROOT' in extra ? [] : ['TIDD_COMPAT_PI_ROOT'])]) delete env[key];
    const child = spawnSync(process.execPath, ['--test', '--test-reporter=tap', `--test-name-pattern=^${name}$`, repoPath('test/package.test.js')], { encoding: 'utf8', env, timeout: 60000 });
    return { status: child.status, line: child.stdout.split('\n').find((line) => /^\s*(?:not )?ok /.test(line) && line.includes(name.split('#')[1]))?.trim(), output: child.stdout + child.stderr };
  };
  const verified = run({ TIDD_COMPAT_PI_ROOT: pi, PATH: root }); // no npm on PATH: asking it would fail the run
  assert.equal(verified.status, 0, verified.output);
  assert.match(verified.line ?? '', /^ok \d+ - /, verified.output);
  assert.doesNotMatch(verified.line, /# SKIP/, 'the verified Pi is driven, not skipped');
  const missing = run({ TIDD_COMPAT_PI_ROOT: path.join(root, 'missing'), PATH: root });
  assert.equal(missing.status, 1, 'a verified Pi that cannot be read is a failure, not a skip');
  assert.match(missing.output, /the verified Pi is not installed/);
  const ordinary = run({});
  assert.equal(ordinary.status, 0, ordinary.output);
  assert.match(ordinary.line ?? '', /# SKIP Pi is not installed/, 'ordinary npm test still skips without a Pi');
});

test('the compatibility command fails before running tests when runtimes are absent', (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tidd-no-runtime-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const env = { ...process.env, HOME: home, USERPROFILE: home, npm_config_prefix: home, NPM_CONFIG_PREFIX: home };
  delete env.NODE_TEST_CONTEXT;
  const child = spawnSync(process.execPath, [repoPath('scripts/compatibility.js')], { encoding: 'utf8', env, timeout: 30000 });
  assert.equal(child.status, 1, child.stderr);
  assert.match(child.stderr, /tidd-compatibility: cannot read .*package\.json/);
  assert.equal(child.stdout, '', 'no successful runtime report or skipped test run');
});

test('the compatibility command drives the existing runtime boundaries without adding package dependencies', () => {
  const { TEST_FILES } = require('../scripts/compatibility');
  assert.deepEqual(TEST_FILES, [
    'test/issue-152-writer-launch.test.js',
    'test/issue-159-gate-launch-cwd.test.js',
    'test/issue-197-typebox-from-pi.test.js',
    'test/issue-287-receiver-flat-schema.test.js',
    'test/package.test.js',
  ]);
  const pkg = JSON.parse(readText('package.json'));
  assert.equal(pkg.scripts['test:compat'], 'node scripts/compatibility.js');
  assert.equal(pkg.dependencies, undefined);
  assert.equal(pkg.devDependencies, undefined);
});

test('CI installs pinned runtimes before the mandatory compatibility command', () => {
  const workflow = readText('.github/workflows/test.yml');
  const job = workflow.split('\n  compatibility:\n')[1]?.split(/\n  [\w-]+:\n/)[0];
  assert.ok(job, 'a separate compatibility job exists');
  assert.match(job, /node-version: \[22, 24\]/);
  assert.match(job, /subagents-version: \['0\.77\.0', '0\.90\.0', '0\.91\.0'\]/);
  assert.match(job, /TIDD_EXPECT_PI_VERSION: '1\.6\.1'/);
  assert.ok(job.includes('TIDD_EXPECT_SUBAGENTS_VERSION: ${{ matrix.subagents-version }}'));
  const host = job.indexOf('npm install --global'), receiver = job.indexOf('npm install --prefix'), run = job.indexOf('npm run test:compat');
  assert.ok(host >= 0 && receiver > host && run > receiver, 'both installs precede the check');
  assert.ok(job.includes('"@earendil-works/pi-coding-agent@$TIDD_EXPECT_PI_VERSION"'));
  assert.ok(job.includes('"pi-subagents@$TIDD_EXPECT_SUBAGENTS_VERSION"'));
  assert.ok(job.includes('"$HOME/.pi/agent/npm"'));
  assert.doesNotMatch(job, /continue-on-error|\|\|\s*true/);
});

test('the README separates installed-runtime compatibility from live model execution', () => {
  const section = sectionOf(readText('README.md'), '### Runtime compatibility checks');
  assert.ok(section, 'the compatibility section exists');
  for (const text of ['0.77.0, 0.90.0, and 0.91.0', '1.6.1', 'npm run test:compat', 'TIDD_EXPECT_PI_VERSION', 'TIDD_EXPECT_SUBAGENTS_VERSION', 'not live-model end-to-end tests', 'validated on Linux', '~/.pi/agent/npm/node_modules/pi-subagents', 'PI_CODING_AGENT_DIR']) {
    assert.ok(section.includes(text), `compatibility documentation names ${text}`);
  }
});

test('CL-D21 states which compatibility artifacts the package payload carries', () => {
  const record = readText('contract/CL-D21.md');
  assert.ok(record.includes('The script file `scripts/compatibility.js` is not shipped'));
  assert.ok(record.includes('the `test:compat` entry stays in the packed `package.json` and works only from a repository checkout'));
  assert.equal(JSON.parse(readText('package.json')).files.some((entry) => entry.startsWith('scripts')), false);
});
