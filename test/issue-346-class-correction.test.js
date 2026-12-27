'use strict';

// Issue #346: when a gate stops a review-only run with open findings, the next action tells the author to correct each
// open finding's counterexample class across the whole change, not only the instance named, before a fresh run (CL-D133).
// Recording a repeated class as a review miss is Issue #348 and is not claimed here.
//
// TDD provenance (AC-TDD): AC1 executes the review-only driver and is a pre-implementation behavioural RED: the first
// case reached its stop and was published before its next-action assertion failed on the earlier text, which ended the
// loop, so the later cases did not run before the fix. AC2 inspects the record and is a pre-implementation
// compile/contract RED.
const { test, assert, fs, drive, setup, state, nextRequest, fakeGate } = require('./issue-196-review-driver.fixtures.js');
const { readText } = require('./helpers');

const NEXT = 'the author corrects each open finding\'s counterexample class across the whole change, not only the instance named, then a fresh run';
const OWNER = 'https://github.com/tetsuh/pi-tidd-agents/issues/346#issuecomment-7920073871';
const MERGE = { verdict: 'MERGE' }, FIX = { verdict: 'FIX' };

test('Issue #346 AC1 each of the two stops for the author prints and publishes the class correction as the next action', () => {
  for (const [name, results, reason] of [
    ['the stop after Sol reviewed convergence\'s findings, Sol MERGE', [FIX, MERGE], 'convergence returned FIX BEFORE MERGE with open finding(s): CONV-7-X; sol returned MERGE'],
    ['the stop after Sol reviewed convergence\'s findings, Sol FIX', [FIX, FIX], 'convergence returned FIX BEFORE MERGE with open finding(s): CONV-7-X; sol returned FIX BEFORE MERGE with open finding(s): ADV-7-X'],
    ['the stop on a convergence Blocker', [{ verdict: 'FIX', severity: 'Blocker' }], 'convergence returned FIX BEFORE MERGE with open finding(s): CONV-7-X'],
    ['the stop on Sol\'s finding', [MERGE, FIX], 'sol returned FIX BEFORE MERGE with open finding(s): ADV-7-X'],
    ['the stop on Terra\'s finding', [MERGE, MERGE, FIX], 'terra returned FIX BEFORE MERGE with open finding(s): SAFETY-7-X'],
  ]) {
    const t = setup();
    assert.equal(drive(t.start, t.e).status, 0, name);
    let r;
    for (const options of results) r = drive(['result', '--run-dir', t.runDir, '--run-id', fakeGate(t.runDir, t.runs, options)], t.e);
    assert.notEqual(r.status, 0, name);
    assert.equal(nextRequest(r.stdout), null, `${name}: nothing is launched`);
    const s = state(t.runDir);
    assert.equal(s.state, 'WAITING_FOR_OWNER', name);
    assert.equal(s.reason, reason, name);
    const line = (text) => text.split('\n').filter((l) => l.startsWith('next_action: '));
    assert.deepEqual(line(r.stdout), [`next_action: ${NEXT}`], `${name}: the operator report prints it`);
    assert.deepEqual(line(fs.readFileSync(s.publication.comment, 'utf8')), [`next_action: ${NEXT}`], `${name}: the published round carries it`);
  }
});

test('Issue #346 AC2 CL-D133 states the rule and records the owner choice', () => {
  const record = readText('contract/CL-D133.md');
  assert.match(record, /^## CL-D133 — /m);
  assert.ok(record.includes(`the next action is \`${NEXT}\``), 'the rule quotes the driver\'s text');
  assert.ok(record.includes('*Owner choice:* Option A.'), 'the owner choice');
  assert.ok(record.includes(OWNER), 'the owner choice is cited by its comment');
  assert.ok(record.includes('#348'), 'what moved out is named');
  assert.ok(readText('CONTRACT.md').includes('- [contract/CL-D133.md](contract/CL-D133.md) — '), 'the record is indexed');
});
