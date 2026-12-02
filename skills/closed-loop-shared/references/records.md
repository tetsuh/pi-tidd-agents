# Shared records and test contract

This documentation-only reference is read by both workflow roots. It owns common record schemas, disposition vocabulary, and AC-TDD policy. Workflow-specific transport, publication, and policy precedence remain in their owning files.

## Finding dispositions (AC-DISPOSITION)

Give every actionable finding **exactly one disposition**:

```text
fixed
accepted-as-designed
deferred
duplicate
not-applicable
needs-owner-decision
```

For each finding record the source gate, severity, the target evidence fingerprint it was raised against, candidate or revision identity when applicable, evidence, impact, exactly one disposition, rationale, revised passage or corrective change when the disposition is `fixed`, validation evidence that the revision resolves it, and the reply/status URL or an explicit pending transport assignment. Judge findings individually; a severity label is never by itself a decision to change the specification or implementation. Record the rationale for anything intentionally left unchanged.

Group reports into blockers, changes worth making now or fixes worth making now, optional improvements, pre-existing conditions or findings, and findings intentionally declined. A finding dispositioned `accepted-as-designed`, `deferred`, or `not-applicable` is **settled**; re-raising one requires materially new evidence, not a restatement. A finding that names no acceptance criterion, contract clause, or fail-stop invariant is an out-of-scope improvement rather than a blocker and must be labelled that way.

## Finding anchoring classes (AC-ANCHOR, CL-D34)

Label every finding that is not an out-of-scope improvement with exactly one anchoring class before its disposition:

```text
criterion-anchored
reword
follow-up
```

`criterion-anchored` names the acceptance criterion, contract clause, or fail-stop invariant that the cited counterexample falsifies or that unavailable required evidence prevents verifying, covering both finding bases CL-D29 admits, and may carry any severity. `reword` traces only to target-body prose; in a pull-request run it is a `Minor` whose disposition is `fixed`, meaning a trusted conversation comment narrows or corrects the claim (CL-D108), never a body edit, or `accepted-as-designed`; never an implementation blocker (CL-D126). Under CL-D34, `follow-up` requires violating an assumed operator condition that the selected mode's threat model declares cooperative: disposition `deferred` with a proposed issue title; never a blocker. When a criterion, clause, or invariant names that operator condition, the exclusion does not apply and the finding is `criterion-anchored` instead. In a pull-request run, `follow-up` also covers a `Minor` that shows only a gap in a test's or check's power: the test or check would still pass on a behaviour the reviewed head does not exhibit, and no product defect is observed at that head. It stays `follow-up` even when a criterion names that test or check, while a `Blocker`, a `Major` or a `Minor` that reports a product defect keeps its class (CL-D132). An improvement that names none of the three anchors and is neither `reword` nor `follow-up` keeps the pre-existing out-of-scope label above, which stays outside the three anchoring classes and is unchanged by CL-D34. Anchoring bounds severity and disposition only; every cited counterexample is still reported. In a pull-request run, a Minor whose correction changes no file of the head, or changes only wording that alters no obligation — no sentence the clause manifest pins and no behaviour a test asserts — is recorded with its anchoring class and its disposition and does not stop the run, and readiness may be reported with such Minors recorded. A finding that corrects a false safety claim changes what the contract promises, so it is not wording only and keeps its severity (CL-D85).

## Owner decisions (AC-DECISION)

Pause for the owner on public contracts and APIs, architecture, scope, compatibility and risk trade-offs, policy exceptions, and ADR acceptance. Routine details already settled by an approved contract remain implementation judgments. While an owner decision or owner action is pending, the state is `WAITING_FOR_OWNER`.

Ask **one question at a time**, with options and a recommendation. Record durable decisions as exactly this schema:

```text
Decision ID
Kind
Target and revision
Question
Options and trade-offs
Recommendation
Owner choice
Rationale
Validity and invalidation conditions
```

Workflow-specific language, pending-state status, posting/draft transport, and exact-autofix owner boundaries remain in the owning workflow files, for a pull request the packaged driver. The Issue Skill retains project/Issue/package policy precedence and the recorded-owner-exception rule.

## AC-TDD coverage and truthful provenance

Classify coverage backing each assertion or fix truthfully as one of:

```text
pre-implementation behavioral RED
pre-implementation compile/contract RED
co-developed integration coverage
review-driven regression
retrospective reproduction
```

Require a meaningful behavioral RED for deterministic bug fixes and for behavior exercisable through an existing test seam. Permit truthful co-development for integration scaffolding, new module bootstrapping, platform-only packaging checks, and review-driven regression coverage when a pre-implementation behavioral RED is impractical.

**Never fabricate RED evidence**, and **never rewrite history to simulate** a test-first chronology. The two pre-implementation classes are separated by what the test does, not by where its inputs come from. A test that **inspects an artifact's content or structure** — reading a file and checking for required or forbidden text, parsing frontmatter — is compile/contract RED. A test that **executes the thing being specified and observes what it does** is behavioural RED, and it stays behavioural when the thing it executes lives in this repository. **Assertion polarity is irrelevant**: `doesNotMatch` against a Markdown file is no more behavioural than `match` against one.

Package inclusion and platform-only archive checks may be truthful co-developed integration coverage. A regression added in response to review is review-driven regression. Never claim that a static fixture proves runtime model compliance with a read instruction.
