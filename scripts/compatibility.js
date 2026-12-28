'use strict';

// Development-only: run the existing receiver tests against installed packages, never
// install or launch an agent. Unlike npm test, absence of either runtime is a failure.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const TEST_FILES = Object.freeze([
  'test/issue-152-writer-launch.test.js',
  'test/issue-159-gate-launch-cwd.test.js',
  'test/issue-197-typebox-from-pi.test.js',
  'test/issue-287-receiver-flat-schema.test.js',
  'test/package.test.js',
]);

// SemVer 2.0.0, stricter than npm's own parser, which also accepts a leading `v` and surrounding space.
const SEMVER = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

function installedVersion(root, name) {
  const file = path.join(root, 'package.json');
  let manifest;
  // Fatal decoding: a plain 'utf8' read would replace invalid bytes and accept a corrupt manifest.
  try { manifest = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(fs.readFileSync(file))); }
  catch (error) { throw new Error(`cannot read ${file}: ${error.message}`); }
  if (!manifest || manifest.name !== name || typeof manifest.version !== 'string' || !SEMVER.test(manifest.version)) {
    throw new Error(`invalid runtime manifest ${file}: expected ${name} with a SemVer version`);
  }
  return manifest.version;
}

function inspectRuntime({ piRoot, subagentsRoot, expectedPi, expectedSubagents }) {
  const pi = installedVersion(piRoot, '@earendil-works/pi-coding-agent');
  const subagents = installedVersion(subagentsRoot, 'pi-subagents');
  for (const [name, expected, actual] of [['Pi', expectedPi, pi], ['pi-subagents', expectedSubagents, subagents]]) {
    if (expected !== undefined && expected !== actual) throw new Error(`${name} version mismatch: expected ${expected}, installed ${actual}`);
  }
  return { node: process.versions.node, pi, subagents };
}

// The environment the tests run in. Inherited Node settings (`NODE_OPTIONS` test filters, `NODE_TEST_CONTEXT`,
// `NODE_PATH`) and this suite's own fixture switches could deselect tests, or change what they load, and still exit 0.
// A receiver that does not depend on TypeBox takes it from the verified Pi (receiverTypebox in test/helpers.js).
function testEnvironment(inherited, piRoot) {
  const kept = Object.entries(inherited).filter(([key]) => !/^(?:NODE_|PI_TIDD_|ISSUE_)/i.test(key));
  return { ...Object.fromEntries(kept), TIDD_COMPAT_PI_ROOT: piRoot }; // undefined until the preflight has read it
}

function main() {
  try {
    // Match the discovery paths the receiver and package tests use, not a guessed
    // global prefix or a package resolved from this repository's node_modules. npm is asked
    // once, here; the tests take the Pi it names from TIDD_COMPAT_PI_ROOT.
    const repository = path.resolve(__dirname, '..');
    // `node --test` ignores a named file that is missing as long as another one exists.
    for (const file of TEST_FILES) if (!fs.existsSync(path.join(repository, file))) throw new Error(`missing test file: ${file}`);
    const home = os.homedir();
    if (!path.isAbsolute(home)) throw new Error('the home directory is not an absolute path');
    const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
    const root = spawnSync(npm, ['root', '--global'], { cwd: repository, env: testEnvironment(process.env), encoding: 'utf8', shell: process.platform === 'win32', timeout: 30000 });
    if (root.error || root.status !== 0 || !root.stdout.trim()) throw new Error(`npm root --global failed: ${root.error?.message || root.stderr || root.signal || root.status}`);
    const piRoot = path.join(root.stdout.trim(), '@earendil-works', 'pi-coding-agent');
    const report = inspectRuntime({
      piRoot,
      subagentsRoot: path.join(home, '.pi', 'agent', 'npm', 'node_modules', 'pi-subagents'),
      expectedPi: process.env.TIDD_EXPECT_PI_VERSION,
      expectedSubagents: process.env.TIDD_EXPECT_SUBAGENTS_VERSION,
    });
    process.stdout.write(`Runtime compatibility: ${JSON.stringify(report)}\n`);
    const tests = spawnSync(process.execPath, ['--test', ...TEST_FILES], {
      cwd: repository, stdio: 'inherit', env: testEnvironment(process.env, piRoot),
    });
    if (tests.error || tests.signal) throw new Error(`test process failed: ${tests.error?.message || tests.signal}`);
    process.exitCode = tests.status ?? 1;
  } catch (error) {
    process.stderr.write(`tidd-compatibility: ${error.message}\n`);
    process.exitCode = 1;
  }
}

if (require.main === module) main();
module.exports = { inspectRuntime, testEnvironment, TEST_FILES };
