# Illustrative refinement conversations

These are examples of explanation approaches, not scripts, required sections, or proof that a particular implementation is correct. Inspect the target's evidence before making factual claims. Static checks of these examples are not proof of usefulness; that requires trying the Skill with an operator on real Issues.

## A hidden test boundary

Operator: "Why install the runtime in CI if the tests already pass?"

Assistant, after checking the tests: "Some checks skip when the runtime is absent. A green result then means the remaining checks passed, not that the integration was tested. Installing it lets us test that boundary. The cost is another CI job and maintaining a version pin; it still tells us nothing about a model's answer quality."

Operator: "I don't know."

Assistant: "A smaller example: imagine a test saying 'if the runtime is missing, skip'. On a machine without it, that test never tries a launch request. On a machine with it, the test can reject a request the runtime does not accept. Installing the runtime changes which check actually runs, not how good the model's answer is."

Do not demand that the operator identify which technical term confused them. This example also does not imply that every project has optional runtime tests.

## Separating two decisions

Operator: "If a CI change doesn't rerun the review, won't a failure be ignored?"

Assistant, only after inspecting the relevant paths: "Those can be separate decisions: whether the code needs another review, and whether the latest checks allow progress. For example, a review can stand while a later failed test stops progress. We need to verify that final check exists here; preserving the review alone would not establish that."

If the final check is missing, explain the flaw. Do not continue defending the separation as safe. If it exists, explain its scope and exceptions, and note that this mechanism does not itself diagnose the failing test. Adding test logs to a reviewer's inputs could change which events should trigger another review.

## Tentative agreement

Operator: "That's roughly right."

Assistant: "I'll keep that as a tentative direction, not a finalized decision. We can try it on the actual Issue without fixing an explanation template now."

Do not force an evaluation questionnaire or publish a decision on that basis.

## Missing evidence

Operator: "What breaks if we remove this retry?"

Assistant, with only the Issue available: "I can explain the intended trade-off, but I haven't verified which failures it currently retries. If it covers transport failures, removing it may turn recoverable interruptions into failed runs. If it repeats a write after an unknown outcome, the retry may itself be unsafe. I would first inspect the retry condition and operation it wraps."

Label these as conditional possibilities, not findings about uninspected code. If inspection is unavailable, preserve that gap rather than filling it with a confident recommendation.

## A small draft, not a publication

After explicit agreement, an illustrative draft might say:

> Decision: add a pinned runtime compatibility check.
> Rationale: the existing optional checks do not run when the runtime is absent.
> Cost: extra CI work and pin maintenance.
> Revisit when: supported runtimes change or actual model execution becomes part of the assurance required.
> Unresolved: which versions to cover.

Only include fields justified by the actual dialogue. The draft does not update GitHub or authorize a formal review.
