'use strict';

// Issue #287: pi-subagents 0.77.0 split the `subagent` tool schema. `SubagentFlatParams` declares every field with its
// type, and the tool a call meets first has a smaller schema of its own with an untyped `options`. Issue #351: from
// 0.91.0 that tool refuses undeclared top-level fields, so the builders put them inside `options`, and the receiver
// regression (issue-152, issue-159) drives the tool itself. CL-D81 and CL-D25 say so.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { readText, toolPathChanges, flatLaunch, receiverLaunchTool } = require('./helpers');

test('Issue #287 the receiver regression reads the flat schema and drives the tool path', () => {
  for (const file of ['test/issue-152-writer-launch.test.js', 'test/issue-159-gate-launch-cwd.test.js']) {
    const text = readText(file);
    assert.ok(text.includes('schemas.SubagentFlatParams'), `${file} reads the flat schema`);
    assert.ok(text.includes('await receiverLaunchTool(RECEIVER, load)'), `${file} drives the receiver's own subagent tool`);
  }
});

test('Issue #351 CL-D81 names what the regression drives, and CL-D25 records the minimum and what an older receiver does', () => {
  const d81 = readText('contract/CL-D81.md');
  assert.match(d81, /the receiver's flat parameter schema \(`SubagentFlatParams`, #287\), run over the document and not only read for the names it declares/);
  assert.match(d81, /the receiver's `subagent` tool schema and its own argument handling, which must accept the request and pass every value on unchanged, driven from 0\.91\.0 through the tool the receiver registers \(#351\)/);
  const d25 = readText('contract/CL-D25.md');
  assert.match(d25, /pi-subagents 0\.78\.0 is validated \(#287\)\./);
  assert.match(d25, /an older receiver accepts the launch and ignores the settings in `options` without an error/);
  assert.match(readText('README.md'), /An older version accepts the launches but ignores the settings they carry in `options`, without an error/);
});

test('Issue #287 the tool-path check sees a receiver that changes the launch in place or on a copy', async () => {
  const request = Object.freeze({ agent: 'tidd-safety-reviewer', task: 't', context: 'fresh', async: true, options: Object.freeze({ outputMode: 'inline', acceptance: false }) });
  const changes = {
    'removes in place': (params) => { delete params.context; return flatLaunch(params); },
    'replaces in place': (params) => { params.async = false; return flatLaunch(params); },
    'adds in place': (params) => { params.output = true; return flatLaunch(params); },
    'adds on a copy': (params) => ({ ...flatLaunch(params), output: true }),
    // What a receiver older than the minimum does (#351): `options` is accepted and never read.
    'ignores options': (params) => params,
    'drops one option': (params) => { const { acceptance, ...rest } = flatLaunch(params); return rest; },
  };
  for (const [name, lower] of Object.entries(changes)) assert.equal((await toolPathChanges(lower, request)).unchanged, false, name);
  assert.equal((await toolPathChanges(flatLaunch, request)).unchanged, true);
});

test('Issue #351 the registered tool is what the regression drives, and its refusal is reported', async (t) => {
  // A receiver of the 0.91.0 layout, small enough to need no installed package.
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'i351-receiver-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dir = path.join(root, 'src', 'extension'); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(root, 'package.json'), '{"name":"pi-subagents","version":"0.91.0","type":"module"}');
  fs.writeFileSync(path.join(dir, 'subagent-options.js'), 'export const flattenSubagentToolOptions = ({ options, ...rest }) => ({ ...rest, ...options });\n');
  fs.writeFileSync(path.join(dir, 'core-tools.js'), "export const coreFronts = () => [{ name: 'other' }, { name: 'subagent', parameters: { marker: true } }];\n");
  fs.writeFileSync(path.join(dir, 'typed-tools.js'), `export function registerFronts(pi, fronts, deps) {
    for (const front of fronts) pi.registerTool({ name: front.name, parameters: front.parameters, async execute(id, params) {
      if ('outputMode' in params) return { isError: true, content: [{ type: 'text', text: 'outputMode is refused here' }] };
      return deps.run(id, deps.flatten(params));
    } });
  }\n`);
  const tool = await receiverLaunchTool(root, (relative) => import(pathToFileURL(path.join(root, relative)).href));
  assert.deepEqual(tool.schema, { marker: true });
  assert.deepEqual(await tool.lower({ agent: 'a', options: { outputMode: 'inline' } }), { agent: 'a', outputMode: 'inline' });
  await assert.rejects(tool.lower({ agent: 'a', outputMode: 'inline' }), /outputMode is refused here/);
});
