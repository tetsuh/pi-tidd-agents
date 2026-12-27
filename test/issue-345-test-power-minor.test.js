'use strict';

// Issue #345: in a pull-request run a Minor that shows only a gap in a test's or check's power, with no product
// defect observed at the reviewed head, is reported as `follow-up` with disposition `deferred` and a proposed issue
// title, so the run records it and moves on; a Blocker, a Major, and a Minor that reports a defect keep their class
// (CL-D132). Evidence: tetsuh/sitometron#148, whose rounds 16 to 20 stopped only on Minors, most of them such gaps.
//
// TDD provenance (AC-TDD): AC1 and AC2 are pre-implementation compile/contract RED; they inspect the record, the
// references and the role files, and failed at 87bfcb4 before the fix at 250d854. The assertions AC1 gained in rounds 1
// and 2 of PR #347 are review-driven regression, also compile/contract and failing before their fixes. AC3 and AC4
// execute the review-only driver and passed before the fix, because the drivers already recorded a Minor follow-up:
// they are retrospective reproduction of that behaviour, and no behavioural RED is claimed for them.
const { test, assert, fs, drive, setup, state, nextRequest, fakeGate } = require('./issue-196-review-driver.fixtures.js');
const { readText, sectionOf } = require('./helpers');

const OWNER = 'https://github.com/tetsuh/pi-tidd-agents/issues/345#issuecomment-7328492462';
const ROLE = 'In a pull-request run, report a `Minor` whose evidence shows only that a test or check could pass on behaviour the reviewed head does not exhibit, with no product defect observed at that head, as `follow-up` with disposition `deferred` and a proposed issue title, even when a criterion names that test or check (CL-D132).';
const ROLES = ['agents/tidd-adversarial-reviewer.md', 'agents/tidd-safety-reviewer.md', 'agents/tidd-convergence-reviewer.md'];
const RECORDS = 'In a pull-request run, `follow-up` also covers a `Minor` that shows only a gap in a test\'s or check\'s power: the test or check would still pass on a behaviour the reviewed head does not exhibit, and no product defect is observed at that head.';
const EVERY_GATE = 'In a pull-request run, a `Minor` whose evidence is only a test or check that could still pass on a behaviour the reviewed head does not show, with no product defect observed at that head, is reported as `follow-up` with disposition `deferred` and a proposed issue title whether or not a criterion names that test or check; a `Blocker`, a `Major` or a `Minor` that reports a product defect keeps its class (CL-D132).';
const GATE_CONTRACT = 'A `Minor` in a pull-request run whose only counterexample is a test or check that would still pass on a behaviour the reviewed head does not exhibit, with no product defect observed at that head, is also a `follow-up` finding with a proposed issue title, even when a criterion names that test or check (CL-D132).';

const result = (t, options) => drive(['result', '--run-dir', t.runDir, '--run-id', fakeGate(t.runDir, t.runs, options)], t.e);
function started() { const t = setup(); assert.equal(drive(t.start, t.e).status, 0); return t; }

test('Issue #345 AC1 CL-D132 records option A, its evidence and the owner choice', () => {
  const record = readText('contract/CL-D132.md');
  assert.match(record, /^## CL-D132 — /m);
  assert.ok(record.includes('*Owner choice:* Option A.'), 'the owner choice');
  assert.ok(record.includes(OWNER), 'the owner choice is cited by its comment');
  assert.ok(record.includes('tetsuh/sitometron#148') && record.includes('rounds 16 to 20'), 'the evidence');
  assert.ok(record.includes('A `Blocker`, a `Major`, and a `Minor` that reports a product defect keep the class they had, so each is handled as it was before, a `criterion-anchored` `Major` about a test\'s power included.'), 'what still stops');
  // Round 1 of PR #347: the evidence is not claimed to be test gaps only, and the published round does not carry the title.
  assert.ok(record.includes('beside one gap in the published schema (`ADV-148-OPENAPI-UUID-END`)'), 'the evidence names the schema gap');
  assert.ok(record.includes('its proposed issue title stays in the gate result, which the published round does not repeat'), 'where the title is');
  // Round 2 of PR #347 (ADV-347-AUTOFIX-WRITER-BOUNDARY): the Question names the review-only stop and says nothing of
  // where exact autofix routes a finding.
  assert.ok(record.includes('In review-only a run stops on an open Minor that a gate anchors to a criterion, and CL-D85 records only'), 'the review-only stop');
  assert.ok(!record.includes('exact autofix sends it to the writer'), 'no claim about the autofix writer');
  // Round 3 of PR #347 (ADV-347-HISTORICAL-FIX-SEQUENCE): the evidence does not tie every finding to the correction
  // before it, and the rationale claims only what the finding's own evidence says.
  assert.ok(record.includes('Successive fresh runs kept finding test gaps, including in test code added by earlier corrections.'), 'the fix sequence as observed');
  assert.ok(!record.includes('each correction of a test gap added test code that the next fresh run found a new gap in'), 'no universal fix-sequence claim');
  assert.ok(record.includes('so stopping on it costs a round for a finding that, by its own evidence, shows no defect in the head.'), 'the rationale claims only the definition');
  assert.ok(readText('CONTRACT.md').includes('- [contract/CL-D132.md](contract/CL-D132.md) — '), 'the record is indexed');
  assert.ok(readText('contract/CL-D34.md').includes('CL-D132 later has a pull-request run report a `Minor` that shows only a gap in a test\'s or check\'s power as `follow-up` (#345).'), 'CL-D34 points forward');
});

test('Issue #345 AC2 the three role files, the Every-gate payload block and the shared references state the rule', () => {
  for (const file of ROLES) assert.equal(readText(file).split(ROLE).length, 2, `${file} states the rule once`);
  assert.ok(readText('skills/closed-loop-shared/references/records.md').includes(RECORDS), 'records.md defines it');
  assert.ok(readText('skills/closed-loop-shared/references/gate-contract.md').includes(GATE_CONTRACT), 'gate-contract.md states it');
  // Only the payload blocks reach a gate, so the Every-gate block carries the rule to every gate, convergence included.
  assert.ok(sectionOf(readText('skills/closed-loop-shared/references/gate-contract.md'), '#### Every-gate invariant payload block (CL-D2)').includes(EVERY_GATE), 'the Every-gate payload block carries it');
});

test('Issue #345 AC3 a Sol result whose only finding is a Minor deferred follow-up starts Terra and is published as deferred', () => {
  const t = started();
  let r = result(t);
  assert.equal(nextRequest(r.stdout)?.agent, 'tidd-adversarial-reviewer', r.stderr + r.stdout);
  r = result(t, { verdict: 'MERGE_WITH', severity: 'Minor', anchoring: 'follow-up', disposition: 'deferred' });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.equal(nextRequest(r.stdout)?.agent, 'tidd-safety-reviewer', 'the run starts the safety gate');
  r = result(t);
  const s = state(t.runDir);
  assert.equal(s.state, 'MERGE_READY', r.stderr + r.stdout);
  assert.match(fs.readFileSync(s.publication.comment, 'utf8'), /^ {2}ADV-7-X: deferred\b/m, 'the finding is published as deferred');
});

test('Issue #345 AC4 a Major criterion-anchored test-power finding still stops the run', () => {
  // The driver reads severity, anchoring and disposition, not a finding's prose, so a generic Major stands for one.
  const t = started();
  result(t);
  const r = result(t, { verdict: 'FIX', severity: 'Major' });
  assert.notEqual(r.status, 0);
  assert.equal(nextRequest(r.stdout), null, 'nothing is launched');
  const s = state(t.runDir);
  assert.equal(s.state, 'WAITING_FOR_OWNER');
  assert.equal(s.reason, 'sol returned FIX BEFORE MERGE with open finding(s): ADV-7-X');
  assert.equal(s.invocations.safety, undefined, 'Terra is not launched');
});
