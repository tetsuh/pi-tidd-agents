'use strict';

// Issue #197 — pi-subagents 0.72.0 stopped bundling TypeBox ("TypeBox is now provided by Pi instead of bundled with
// the package"), so its schema module no longer loads under plain Node and every receiver case failed on main with
// `Cannot find package 'typebox'`. The loader now resolves it where pi supplies it: the installed pi package.
//
// TDD provenance: behavioural RED — the receiver cases fail on main (1f3ef08) with pi-subagents 0.73.1; the helper
// below does not exist before the change.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { spawnSync } = require('node:child_process');

const helpers = require('./helpers');

test('Issue #197 the receiver typebox resolves from the installed pi package when the receiver does not carry it', async (t) => {
  assert.equal(typeof helpers.receiverTypebox, 'function', 'test/helpers.js exports receiverTypebox');
  const receiver = path.join(os.homedir(), '.pi', 'agent', 'npm', 'node_modules', 'pi-subagents');
  if (!fs.existsSync(receiver)) { t.skip('pi-subagents is not installed in this environment'); return; }
  const source = helpers.receiverTypebox(receiver);
  assert.match(source.from, /^(?:receiver|pi)$/, `the source is named: ${JSON.stringify(source)}`);
  const schemas = await import(pathToFileURL(path.join(receiver, 'src/extension/schemas.js')).href);
  assert.equal(typeof schemas.SubagentFlatParams, 'object', 'the receiver schema module loads');
});

test('Issue #197 with no pi package the loader names the state instead of guessing', (t) => {
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'i197-'));
  t.after(() => fs.rmSync(empty, { recursive: true, force: true }));
  fs.writeFileSync(path.join(empty, 'package.json'), '{"name":"pi-subagents","version":"0.73.1"}');
  const source = helpers.receiverTypebox(empty, { pathEnv: '', prefixes: [] });
  assert.equal(source.from, null);
  assert.match(source.problem, /cannot resolve its own typebox/);
});

test('Issue #197 CL-D25 names where typebox comes from on 0.72 and later', () => {
  const record = helpers.sectionOf(helpers.readContract(), '## CL-D25 — Validated `pi-subagents` minimum, and what a normal commit is');
  assert.match(record, /From `0\.72\.0` pi-subagents takes `typebox` from pi rather than bundling it/);
});

// CONV-198-AC1-PI-TYPEBOX-FALLBACK-TEST-SKIPS: the positive path must not depend on the machine having pi installed.
// A temporary pi package carrying `typebox`, a temporary receiver whose schema imports it, and a child process whose
// PATH names only that pi: the helper must choose `pi`, the schema must load, and `typebox/value` must resolve.
test('Issue #197 a fixture pi package supplies typebox to a receiver that does not carry it', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'i197-fixture-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const pi = path.join(root, 'pi-coding-agent'), typebox = path.join(pi, 'node_modules', 'typebox');
  fs.mkdirSync(typebox, { recursive: true });
  fs.writeFileSync(path.join(pi, 'package.json'), JSON.stringify({ name: '@earendil-works/pi-coding-agent', version: '0.0.0' }));
  fs.writeFileSync(path.join(pi, 'cli.js'), '');
  fs.writeFileSync(path.join(typebox, 'package.json'), JSON.stringify({ name: 'typebox', version: '0.0.0', exports: { '.': './index.mjs', './value': './value.mjs' } }));
  fs.writeFileSync(path.join(typebox, 'index.mjs'), "export const Type = { Object: (properties) => ({ type: 'object', properties }) };\n");
  fs.writeFileSync(path.join(typebox, 'value.mjs'), 'export const Value = { Check: () => true };\n');
  const bin = path.join(root, 'bin'); fs.mkdirSync(bin);
  fs.symlinkSync(path.join(pi, 'cli.js'), path.join(bin, 'pi'));
  const receiver = path.join(root, 'receiver');
  fs.mkdirSync(path.join(receiver, 'src', 'extension'), { recursive: true });
  fs.writeFileSync(path.join(receiver, 'package.json'), JSON.stringify({ name: 'pi-subagents', version: '0.73.1', type: 'module' }));
  fs.writeFileSync(path.join(receiver, 'src', 'extension', 'schemas.js'), "import { Type } from 'typebox';\nimport { Value } from 'typebox/value';\nexport const SubagentParams = Type.Object({ agent: {} });\nexport const check = typeof Value.Check;\n");
  const script = `
    const path = require('node:path'); const { createRequire } = require('node:module'); const { pathToFileURL } = require('node:url');
    const { receiverTypebox } = require(${JSON.stringify(path.join(__dirname, 'helpers.js'))});
    const source = receiverTypebox(${JSON.stringify(receiver)}, { prefixes: [] });
    import(pathToFileURL(path.join(${JSON.stringify(receiver)}, 'src/extension/schemas.js')).href).then((schemas) => {
      process.stdout.write(JSON.stringify({ from: source.from, root: source.root, keys: Object.keys(schemas.SubagentParams.properties), check: schemas.check }));
    }, (error) => { process.stdout.write(JSON.stringify({ error: error.message })); });`;
  const env = { ...process.env, PATH: bin }; delete env.PI_TIDD_NO_PI_TYPEBOX;
  const child = spawnSync(process.execPath, ['-e', script], { encoding: 'utf8', env });
  assert.deepEqual(JSON.parse(child.stdout || '{}'), { from: 'pi', root: pi, keys: ['agent'], check: 'function' }, child.stderr);
});

// ADV-198-PI-EXECUTABLE-WRAPPER: the `pi` on PATH may be a wrapper script or a Windows npm shim, not a symlink into the
// package. The installed package is then found under npm's global root instead (the prefix npm installs pi into).
test('Issue #197 a wrapper pi on PATH still finds the pi package under the npm global root', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'i197-wrapper-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const prefix = path.join(root, 'prefix');
  const pi = path.join(prefix, 'lib', 'node_modules', '@earendil-works', 'pi-coding-agent'), typebox = path.join(pi, 'node_modules', 'typebox');
  fs.mkdirSync(typebox, { recursive: true });
  fs.writeFileSync(path.join(pi, 'package.json'), JSON.stringify({ name: '@earendil-works/pi-coding-agent', version: '0.0.0' }));
  fs.writeFileSync(path.join(typebox, 'package.json'), JSON.stringify({ name: 'typebox', version: '0.0.0', exports: { '.': './index.mjs' } }));
  fs.writeFileSync(path.join(typebox, 'index.mjs'), 'export const Type = {};\n');
  const bin = path.join(root, 'bin'); fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'pi'), '#!/bin/sh\nexec node "$@"\n', { mode: 0o755 });
  const receiver = path.join(root, 'receiver'); fs.mkdirSync(receiver);
  fs.writeFileSync(path.join(receiver, 'package.json'), JSON.stringify({ name: 'pi-subagents', version: '0.73.1' }));
  const source = helpers.receiverTypebox(receiver, { pathEnv: bin, prefixes: [prefix] });
  assert.deepEqual(source, { from: 'pi', root: pi });
});

// ADV-198-SYMLINK-RECEIVER-TYPEBOX: Node reports a module's real directory as its parent, so a receiver reached through
// a symlink must still be recognized, and its schema and `typebox/value` must load through the link.
test('Issue #197 a receiver reached through a symlink loads its schema with the pi typebox', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'i197-symlink-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const pi = path.join(root, 'pi-coding-agent'), typebox = path.join(pi, 'node_modules', 'typebox');
  fs.mkdirSync(typebox, { recursive: true });
  fs.writeFileSync(path.join(pi, 'package.json'), JSON.stringify({ name: '@earendil-works/pi-coding-agent', version: '0.0.0' }));
  fs.writeFileSync(path.join(typebox, 'package.json'), JSON.stringify({ name: 'typebox', version: '0.0.0', exports: { '.': './index.mjs', './value': './value.js' } }));
  fs.writeFileSync(path.join(typebox, 'index.mjs'), "export const Type = { Object: (properties) => ({ type: 'object', properties }) };\n");
  fs.writeFileSync(path.join(typebox, 'value.js'), 'module.exports = { Value: { Check: () => true } };\n');
  const real = path.join(root, 'real-receiver');
  fs.mkdirSync(path.join(real, 'src', 'extension'), { recursive: true });
  fs.writeFileSync(path.join(real, 'package.json'), JSON.stringify({ name: 'pi-subagents', version: '0.73.1', type: 'module' }));
  fs.writeFileSync(path.join(real, 'src', 'extension', 'schemas.js'), "import { Type } from 'typebox';\nexport const SubagentParams = Type.Object({ agent: {} });\n");
  const link = path.join(root, 'linked-receiver'); fs.symlinkSync(real, link);
  const script = `
    const path = require('node:path'); const { pathToFileURL } = require('node:url');
    const { receiverTypebox } = require(${JSON.stringify(path.join(__dirname, 'helpers.js'))});
    const source = receiverTypebox(${JSON.stringify(link)}, { pathEnv: '', prefixes: [${JSON.stringify(path.join(root, 'none'))}] });
    process.stdout.write(JSON.stringify(source) + '\\n');`;
  // The pi package is supplied through the prefix lookup: a prefix whose global root holds it.
  const prefix = path.join(root, 'prefix', 'lib', 'node_modules', '@earendil-works');
  fs.mkdirSync(prefix, { recursive: true }); fs.symlinkSync(pi, path.join(prefix, 'pi-coding-agent'));
  const load = `
    const path = require('node:path'); const { createRequire } = require('node:module'); const { pathToFileURL } = require('node:url');
    const { receiverTypebox } = require(${JSON.stringify(path.join(__dirname, 'helpers.js'))});
    const source = receiverTypebox(${JSON.stringify(link)}, { pathEnv: '', prefixes: [${JSON.stringify(path.join(root, 'prefix'))}] });
    import(pathToFileURL(path.join(${JSON.stringify(link)}, 'src/extension/schemas.js')).href).then((schemas) => {
      const value = require(createRequire(path.join(source.root, 'package.json')).resolve('typebox/value'));
      process.stdout.write(JSON.stringify({ from: source.from, keys: Object.keys(schemas.SubagentParams.properties), check: typeof value.Value.Check }));
    }, (error) => { process.stdout.write(JSON.stringify({ error: error.message })); });`;
  assert.equal(JSON.parse(spawnSync(process.execPath, ['-e', script], { encoding: 'utf8' }).stdout.trim()).from, null, 'no pi package: the state is named');
  const child = spawnSync(process.execPath, ['-e', load], { encoding: 'utf8' });
  assert.deepEqual(JSON.parse(child.stdout || '{}'), { from: 'pi', keys: ['agent'], check: 'function' }, child.stderr);
});

// #351: from 0.91.0 the receiver also imports packages only Pi supplies. A TypeBox npm placed beside the receiver answers
// the TypeBox question, but says nothing about those.
test('Issue #351 a receiver with its own typebox still takes the Pi packages from the installed pi', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'i351-host-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const pack = (at, name, origin) => {
    fs.mkdirSync(at, { recursive: true });
    fs.writeFileSync(path.join(at, 'package.json'), JSON.stringify({ name, version: '0.0.0', exports: { '.': './index.mjs' } }));
    fs.writeFileSync(path.join(at, 'index.mjs'), `export const origin = '${origin}';\n`);
  };
  const pis = ['found', 'verified'].map((name) => {
    const pi = path.join(root, name, 'lib', 'node_modules', '@earendil-works', 'pi-coding-agent');
    pack(path.join(pi, 'node_modules', '@earendil-works', 'pi-ai'), '@earendil-works/pi-ai', name);
    fs.writeFileSync(path.join(pi, 'package.json'), JSON.stringify({ name: '@earendil-works/pi-coding-agent', version: '0.0.0' }));
    return pi;
  });
  fs.writeFileSync(path.join(pis[0], 'pi'), ''); // PATH finds this Pi through its own directory
  const receiver = path.join(root, 'receiver');
  pack(path.join(receiver, 'node_modules', 'typebox'), 'typebox', 'receiver');
  fs.writeFileSync(path.join(receiver, 'package.json'), JSON.stringify({ name: 'pi-subagents', version: '0.91.0', dependencies: { typebox: '*' } }));
  fs.writeFileSync(path.join(receiver, 'tool.mjs'), "import { origin as typebox } from 'typebox';\nimport { origin as ai } from '@earendil-works/pi-ai';\nexport default [typebox, ai];\n");
  const load = (extra) => {
    const env = { ...process.env, PATH: pis[0], ...extra }; delete env.PI_TIDD_NO_PI_TYPEBOX; if (!extra.TIDD_COMPAT_PI_ROOT) delete env.TIDD_COMPAT_PI_ROOT;
    const child = spawnSync(process.execPath, ['-e', `const source = require(${JSON.stringify(path.join(__dirname, 'helpers.js'))}).receiverTypebox(${JSON.stringify(receiver)});
      import(${JSON.stringify(pathToFileURL(path.join(receiver, 'tool.mjs')).href)}).then((tool) => process.stdout.write(JSON.stringify([source.from, ...tool.default])));`], { encoding: 'utf8', env, timeout: 30000 });
    assert.equal(child.status, 0, child.stderr);
    return JSON.parse(child.stdout);
  };
  assert.deepEqual(load({}), ['receiver', 'receiver', 'found']);
  assert.deepEqual(load({ TIDD_COMPAT_PI_ROOT: pis[1] }), ['receiver', 'receiver', 'verified'], 'test:compat takes them from the Pi it verified');
  // The verified Pi comes first even where npm placed another copy beside the receiver.
  pack(path.join(receiver, 'node_modules', '@earendil-works', 'pi-ai'), '@earendil-works/pi-ai', 'hoisted');
  assert.deepEqual(load({}), ['receiver', 'receiver', 'hoisted']);
  assert.deepEqual(load({ TIDD_COMPAT_PI_ROOT: pis[1] }), ['receiver', 'receiver', 'verified']);
});

// ADV-198-CLD25-ERROR-OMITS-MINIMUM: CL-D25 says a receiver that cannot be driven fails naming the minimum; the #159
// receiver case must say so too when no typebox resolves.
test('Issue #197 the #159 receiver case names the state and the minimum when no typebox resolves', (t) => {
  const receiver = path.join(os.homedir(), '.pi', 'agent', 'npm', 'node_modules', 'pi-subagents');
  if (!fs.existsSync(receiver)) { t.skip('pi-subagents is not installed in this environment'); return; }
  const installedCarriesTypebox = (() => { try { require('node:module').createRequire(path.join(receiver, 'package.json')).resolve('typebox'); return true; } catch { return false; } })();
  if (installedCarriesTypebox) { t.skip('the installed receiver carries its own typebox'); return; }
  const env = { ...process.env, PI_TIDD_NO_PI_TYPEBOX: '1' }; delete env.NODE_TEST_CONTEXT;
  const child = spawnSync(process.execPath, ['--test', '--test-reporter=tap', path.join(__dirname, 'issue-159-gate-launch-cwd.test.js')], { encoding: 'utf8', env, timeout: 300000 });
  assert.notEqual(child.status, 0, 'the receiver case fails');
  assert.match(child.stdout, /cannot resolve its own typebox/);
  assert.match(child.stdout, /the contracted minimum is 0\.77\.0 \(CL-D25\)/);
});

// CONV-198-NPM-PREFIX-NOT-DISCOVERED: the global root is npm's own answer (`npm prefix -g`), which reads npm's
// configuration files, not a guess from environment variables. An isolated npm config names a custom prefix, and the
// resolver finds the pi package there with no prefixes passed.
test('Issue #197 the default lookup asks npm for its configured global prefix', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'i197-npmrc-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const prefix = path.join(root, 'custom-prefix');
  const pi = path.join(prefix, process.platform === 'win32' ? '' : 'lib', 'node_modules', '@earendil-works', 'pi-coding-agent'), typebox = path.join(pi, 'node_modules', 'typebox');
  fs.mkdirSync(typebox, { recursive: true });
  fs.writeFileSync(path.join(pi, 'package.json'), JSON.stringify({ name: '@earendil-works/pi-coding-agent', version: '0.0.0' }));
  fs.writeFileSync(path.join(typebox, 'package.json'), JSON.stringify({ name: 'typebox', version: '0.0.0', exports: { '.': './index.mjs' } }));
  fs.writeFileSync(path.join(typebox, 'index.mjs'), 'export const Type = {};\n');
  const npmrc = path.join(root, 'npmrc'); fs.writeFileSync(npmrc, `prefix=${prefix}\n`);
  const receiver = path.join(root, 'receiver'); fs.mkdirSync(receiver);
  fs.writeFileSync(path.join(receiver, 'package.json'), JSON.stringify({ name: 'pi-subagents', version: '0.73.1' }));
  const env = { ...process.env, NPM_CONFIG_USERCONFIG: npmrc }; delete env.NPM_CONFIG_PREFIX; delete env.npm_config_prefix; delete env.PI_TIDD_NO_PI_TYPEBOX;
  const script = `const { receiverTypebox } = require(${JSON.stringify(path.join(__dirname, 'helpers.js'))});
    process.stdout.write(JSON.stringify(receiverTypebox(${JSON.stringify(receiver)}, { pathEnv: '' })));`;
  const child = spawnSync(process.execPath, ['-e', script], { encoding: 'utf8', env });
  assert.deepEqual(JSON.parse(child.stdout || '{}'), { from: 'pi', root: pi }, child.stderr);
});

// Pre-push sweep of the resolver: an answer is cached per receiver and options, a missing receiver names its state,
// and CL-D25 says what the code does.
test('Issue #197 the resolver caches per options, names a missing receiver, and CL-D25 matches it', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'i197-cache-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const prefix = path.join(root, 'prefix'), pi = path.join(prefix, 'lib', 'node_modules', '@earendil-works', 'pi-coding-agent');
  fs.mkdirSync(path.join(pi, 'node_modules', 'typebox'), { recursive: true });
  fs.writeFileSync(path.join(pi, 'package.json'), JSON.stringify({ name: '@earendil-works/pi-coding-agent', version: '0.0.0' }));
  fs.writeFileSync(path.join(pi, 'node_modules', 'typebox', 'package.json'), JSON.stringify({ name: 'typebox', version: '0.0.0', main: 'index.js' }));
  fs.writeFileSync(path.join(pi, 'node_modules', 'typebox', 'index.js'), 'module.exports = {};\n');
  const receiver = path.join(root, 'receiver'); fs.mkdirSync(receiver);
  fs.writeFileSync(path.join(receiver, 'package.json'), JSON.stringify({ name: 'pi-subagents', version: '0.73.1' }));
  assert.equal(helpers.receiverTypebox(receiver, { pathEnv: '', prefixes: [] }).from, null);
  assert.deepEqual(helpers.receiverTypebox(receiver, { pathEnv: '', prefixes: [prefix] }), { from: 'pi', root: pi }, 'a different option set is a different answer');
  const missing = helpers.receiverTypebox(path.join(root, 'absent'), { pathEnv: '', prefixes: [prefix] });
  assert.equal(missing.from, null);
  assert.match(missing.problem, /receiver is not readable/);
  const record = helpers.sectionOf(helpers.readContract(), '## CL-D25 — Validated `pi-subagents` minimum, and what a normal commit is');
  assert.match(record, /records which source it used/);
  assert.match(record, /ES module imports/);
});
