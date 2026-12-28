# Pi TiDD Agents

A small collection of role-focused [Pi](https://github.com/badlogic/pi-mono) subagents that makes Ticket-Driven Development a little more convenient.

TiDD means **Ticket-Driven Development** here: review the ticket, preserve its decisions, implement the scoped work, and review the pull request before merging.

This package is intentionally small. It does not define a TiDD standard and it does not automate an issue tracker: **no workflow is forced by default**, and an opt-in closed-loop workflow is available for teams that want one. Everything else is a handful of practical agent definitions for teams that already develop from tickets and pull requests.

## Quick start

Four steps take a pull request through one review round. Nothing is posted until you run the last one.

1. Install the subagent runtime, then this package:

```bash
pi install npm:pi-subagents
pi install git:github.com/tetsuh/pi-tidd-agents
```

2. Tell the driver how to validate the repository under review. Commit a `.tidd.json` at the repository root of the base branch; the driver reads it at the pull request's base commit, never at its head (the *Reference* section names the other sources):

```json
{"validate": [["node", "--test"]]}
```

3. Check out the pull request's head commit with a clean tree, then start a round. The pull request body must reference the Issue it serves (`Closes #N`), and that Issue must carry an *Acceptance criteria* section:

```text
/tidd-pr 42
```

4. Read the result. The round ends with a `FINISHED comment=` line, a status block, and two drafted files in a temporary directory outside the repository: `review-comment.md`, the comment bound to the reviewed head, and `publish-review.sh`, the one command that posts it. The driver never runs the publication script; it prints the exact command and you decide:

```bash
bash "<path>/publish-review.sh"
```

Every gate is read-only; file edits need the `autofix` token (see *Commands*).

## Requirements

- Pi
- [pi-subagents](https://github.com/nicobailon/pi-subagents) **0.70.0 or newer**; see [Runtime compatibility checks](#runtime-compatibility-checks) for the tested versions and scope.
- Access to the model identifiers used by the selected agents

Requirements differ between the two ways of using this package:

| Use | Requirement |
| --- | --- |
| Issue refinement | Parent-session dialogue using Pi and read-only GitHub access (`gh`); no subagent role or model preflight. |
| Standalone agents | À la carte. Run whichever agents resolve in your environment; an unavailable model affects only that one agent. |
| Closed-loop workflow | Composes a fixed set of five agents: four formal roles plus the non-authoritative convergence reviewer. The complete loop needs all five; a single command needs only the agents in its own preflight, and a disabled convergence reviewer skips its stage. |

The closed-loop workflow uses five roles: `tidd-adversarial-reviewer`, `tidd-drift-reviewer`, `tidd-safety-reviewer`, `tidd-autofix-worker`, and the non-authoritative `tidd-convergence-reviewer` (CL-D62). Their shipped defaults are OpenAI GPT-6.1 Sol (`gpt-6.1-sol`, the adversarial reviewer and both Terra roles) and GPT-6 Luna (`gpt-6-luna`, the writer and the convergence reviewer) (CL-D87, CL-D98); those defaults are deployment configuration, not role semantics (CL-D59).

Per command: `/tidd-issue` preflights `tidd-adversarial-reviewer` and `tidd-drift-reviewer`; `/tidd-pr` preflights `tidd-adversarial-reviewer`, `tidd-safety-reviewer`, and `tidd-convergence-reviewer`, and adds `tidd-autofix-worker` in `autofix` mode. A disabled `tidd-convergence-reviewer` is not a preflight failure: its stage is skipped and the status block reports `convergence: disabled`.

The skills name agents by role name and never by model ID. User and project agent definitions take discovery precedence over package-provided definitions with the same runtime name, so if your environment does not offer these models you can still run the workflow by defining your own `tidd-adversarial-reviewer`, `tidd-drift-reviewer`, `tidd-safety-reviewer`, `tidd-autofix-worker`, and `tidd-convergence-reviewer`, or disabling `tidd-convergence-reviewer` when no model is available for it. A replacement definition of a gate role must declare the same `outputSchema` as the packaged one (CL-D90); a gate that ran without it is refused when its result is read.

Install `pi-subagents` first (the package was validated with 0.70.0; do not assume support for older versions):

```bash
pi install npm:pi-subagents
```

### Runtime compatibility checks

CI installs real, pinned packages for each combination below, separately from the dependency-free `npm test` jobs:

| Node.js | Pi | pi-subagents |
| --- | --- | --- |
| 22 and 24 | 1.6.1 | 0.70.0, 0.78.0, and 0.90.0 |

These checks exercise the writer and gate launch requests against the receiver's schemas, option flattening and validators, TypeBox resolution, Pi Skill discovery, and package contents. They are not live-model end-to-end tests: they make no model calls and do not exercise authentication, model availability, or a complete review round. Testing these versions does not guarantee every intermediate or future runtime version works.

From a repository checkout, run `npm run test:compat`. It is validated on Linux only, and needs Pi installed globally through npm and pi-subagents installed user-wide in Pi's default location, `~/.pi/agent/npm/node_modules/pi-subagents`; it does not follow `PI_CODING_AGENT_DIR` or a project-local install. Unlike `npm test`, this command fails if either runtime is absent. It prints the installed versions; optional `TIDD_EXPECT_PI_VERSION` and `TIDD_EXPECT_SUBAGENTS_VERSION` environment variables require exact matches (CI sets both). The tests do not inherit `NODE_*` variables such as `NODE_OPTIONS`. One fixture check is skipped when a TypeBox resolves from the receiver's install tree.

Earlier full-suite runs covered pi-subagents 0.70.0 and 0.78.0. A later local full-suite run passed with Node.js 24.18.0, Pi 1.6.1, and pi-subagents 0.90.0. The matrix above runs the focused compatibility checks, not the full suite in every combination. Changing a runtime pin should include this check and a full-suite run before a release; it does not change the minimum requirement by itself.

## Installation

From this repository:

```bash
pi install git:github.com/tetsuh/pi-tidd-agents
```

Without a ref, `pi install git:` installs the default branch; append `@<tag>` to pin a release tag.

From a local checkout:

```bash
pi install ~/git/pi-tidd-agents
```

## Included agents

| Role | Default model | Purpose |
| --- | --- | --- |
| `tidd-adversarial-reviewer` | `gpt-6.1-sol` | Read-only adversarial requirements, contract, scope, and maintainability review |
| `tidd-drift-reviewer` | `gpt-6.1-sol` | Read-only decision-drift and contradiction review |
| `tidd-safety-reviewer` | `gpt-6.1-sol` | Read-only concurrency, lifetime, ownership, and safety review |
| `tidd-autofix-worker` | `gpt-6-luna` | Bounded sole-writer implementation and correction work |
| `tidd-convergence-reviewer` | `gpt-6-luna` | Read-only preliminary convergence review before the formal gates (non-authoritative) |

## Commands

The closed-loop workflow is opt-in. Installing the package starts nothing and changes nothing.

```text
/tidd-issue <issue-ref>
/tidd-pr <pr-ref> [autofix]
```

The same workflows are available directly as skills when skill commands are enabled in your Pi settings:

```text
/skill:closed-loop-issue <issue-ref>
/skill:closed-loop-pr <pr-ref> [autofix]
```

An explicit target is always required; the workflow never infers a pull request from the current branch.

```text
/tidd-pr 42 autofix
```

The exact token `autofix`, lowercase, is the only way to permit file edits. Anything else — `Autofix`, `--autofix`, an extra argument — stops with usage rather than quietly downgrading. The operator branch must already be checked out, but it is never the writer workspace and the workflow never switches it.

Review-only is the default:

```text
/tidd-pr 42
```

Reviews the pull request without editing files, changing git state, committing, pushing, posting to GitHub, or touching any external service. Replies and patches are drafted for you to review, not published.

`/tidd-issue` reviews an Issue the same way and publishes nothing; the *Reference* section states both rounds in full.

### Understand a proposal before reviewing it

```text
/tidd-refinement <issue-ref>
```

Use `/tidd-refinement` (or `/skill:tidd-refinement`) for an optional conversation about an existing Issue, even before its acceptance criteria are settled. It works in the parent session, explaining why a proposal helps, what it changes, its costs, and what remains uncertain. A number refers to the current repository; `owner/repo#number` or an Issue URL names a repository explicitly. Continue questions in the conversation rather than adding command flags.

You do not need to diagnose your own confusion. Saying "I don't know" is enough to try a smaller concrete example or step back to a prerequisite, without a quiz or a request to design the explanation yourself. The aim is an informed choice, including rejection or deferral, not agreement with the assistant.

Refinement inspects evidence and may draft a concise decision in the conversation; it does not edit files, publish to GitHub, run experiments, or start agents or review gates. These are parent-session instructions, not a runtime sandbox. Publishing a draft requires a separately authorized action, and `/tidd-issue` remains the separate formal review of the recorded Issue. No readiness verdict comes from refinement (CL-D134).

This first version is a prototype: discovery and packaging tests do not establish explanation quality. Try it on an actual Issue and adjust the dialogue rather than treating the examples as a fixed template.

## What a round produces

The driver prints the `FINISHED comment=` report, then one JSON line with the final state and the run directory. The report carries both drafted paths, the body digest, the head the comment is bound to, the publication command, and the status block: a ```` ```tidd-status ```` fence with the target, the mode, the state, the fingerprints, the rounds, the findings and the next action.

The states of a review-only round:

| State | Meaning |
| --- | --- |
| `MERGE_READY` | The final policy passed on the reviewed head; the reason line names the gates whose `MERGE` stands, or says that every gate's findings are recorded. |
| `WAITING_FOR_OWNER` | A gate returned findings or needs a decision, validation failed, external review threads are unresolved, or five earlier rounds ended without `MERGE_READY`; `next_action` in the block says what is yours. |
| `ROUND_LIMIT_REACHED` | A formal gate used its three rounds. Autofix reaches this state on its own counters too: gate runs, pushes, and rounds without progress. |
| `WAITING_EXTERNAL_REVIEW` | External review items are still pending; the report prints the resume command, and this is the one state a run resumes from. |
| `BLOCKED` | A precondition failed before or during the round; nothing was reviewed past that point. |

`BLOCKED` reasons you meet first, as the review driver prints them (`N`, `X` and `Y` stand for the values it names):

```text
the pull request is open (draft)
the checkout is at X, not the public head Y
the PR body names no `Closes #N` issue and no --issue was given
issue #N has no Acceptance criteria section with at least one criterion
the diff is not valid UTF-8, so no gate can receive it exactly
```

`no validation commands configured` in the status block means the driver found no validation source; the *Reference* section names the sources and what each mode does without one. A changed head after the round needs a fresh run; the publication script rechecks the head binding before it posts.

## Standalone usage

Ask Pi to delegate in ordinary language:

```text
Use tidd-adversarial-reviewer to review Issue #18 and append pre-implementation notes.
```

```text
Use tidd-autofix-worker to implement Issue #18 and create a pull request.
```

For a typical Issue-to-pull-request workflow, use the following sequence.

### Typical TiDD flow

| Stage | Agent | Example prompt |
| --- | --- | --- |
| Issue pre-implementation notes | `tidd-adversarial-reviewer` | `Use tidd-adversarial-reviewer to review Issue #18 and append pre-implementation notes.` |
| Issue pre-implementation addendum | `tidd-drift-reviewer` | `Use tidd-drift-reviewer to review Issue #18 and append a pre-implementation addendum.` |
| Implementation and pull request | `tidd-autofix-worker` | `Use tidd-autofix-worker to implement Issue #18 and create a pull request.` |
| Preliminary convergence review inside the closed loop (non-authoritative) | `tidd-convergence-reviewer` | Runs automatically before the adversarial gate in `/tidd-pr`; no standalone prompt is needed. |
| Standard pull request review | `tidd-adversarial-reviewer` | `Use tidd-adversarial-reviewer to review PR #42 and append the review.` |
| Concurrency, lifetime, and ownership review when relevant | `tidd-safety-reviewer` | `Use tidd-safety-reviewer to review PR #42 for concurrency, lifetime, and ownership issues, then append the review.` |
| Address approved pull request findings | `tidd-autofix-worker` | `Use tidd-autofix-worker to address the approved findings on PR #42 and push the fixes.` |

The reviewer roles remain read-only. The parent Pi session is responsible for any requested issue or pull-request comment.

### Worker permissions

Workers can edit files and run tests, but they do not commit, push, create branches or pull requests, rewrite history, post to GitHub, or resolve review threads unless the delegated task explicitly authorizes the relevant action.

For example:

```text
Use tidd-autofix-worker to implement Issue #18.
```

This permits implementation and validation, but not a local commit.

```text
Use tidd-autofix-worker to implement Issue #18 and create a pull request.
```

This authorizes the parent workflow to delegate the required local commits, push, and pull-request creation. It does not authorize merging or history rewriting.

## Roles, models, and overrides

### Roles and deployment (CL-D59)

A role name describes a workflow responsibility; the provider, model, and thinking level that serve it are deployment configuration. Override a role in your Pi settings, for example `subagents.agentOverrides.tidd-adversarial-reviewer.model`, and reviewer roles must still resolve read-only (no `edit` or `write`) while the writer role must resolve with both, or preflight stops with `BLOCKED`. See the pi-subagents `docs/models.md` for the override precedence.

The original model-derived names remain as transitional aliases for one release and resolve to the role for explicit `agent` inputs:

| Alias (one release) | Role |
| --- | --- |
| `sol-reviewer` | `tidd-adversarial-reviewer` |
| `terra-oracle` | `tidd-drift-reviewer` |
| `terra-reviewer` | `tidd-safety-reviewer` |
| `luna-worker` | `tidd-autofix-worker` |

An `agentOverrides` entry keyed by an old name does not apply to the role: pi-subagents looks overrides up by the canonical agent name only, so re-key existing overrides to the role name. Likewise, an exact configured name always resolves before an alias, so a copy of an old agent file in your own agent directory wins over the alias for that old name and bypasses the role; remove such copies. The standalone `glm-worker` and `terra-worker` agents were removed with CL-D59.

Gate identities in the structured envelope (schema version 2) are `adversarial`, `decision-drift`, and `safety` (CL-D60), plus the non-authoritative `convergence` (CL-D62), with fresh-finding prefixes `ADV-`, `DRIFT-`, `SAFETY-`, and `CONV-`; version 1 (`sol` / `terra`) is accepted for one release. Sol and Terra remain the gate nicknames in prose.

`tidd-convergence-reviewer` (CL-D62) is the non-authoritative preliminary reviewer that runs before the adversarial gate on the pull-request root (the Issue root runs none, CL-D121), once per candidate identity and snapshot fingerprint, with its own round budget (a new snapshot fingerprint reruns it only when the fields a gate can act on changed, CL-D128); in review-only, a convergence `FIX BEFORE MERGE` before its cap with no `Blocker` still has Sol review the same head before the run stops for the author (CL-D131); it has no alias, ships with the `gpt-6-luna` default, and can point at an economical model through the same override. In exact autofix its default reviews the writer's own patch, which is model-level self-review; the owner kept that default in #274, with Sol and Terra as the independent gates. Disable the agent through pi-subagents configuration to skip the stage.

### Model overrides

The included definitions use provider-unqualified model IDs. Pi resolves each ID through the active provider when that provider offers it. If a model is unavailable in your environment, copy or override the agent definition through `pi-subagents` configuration before running it.

User and project agent definitions have higher discovery precedence than package-provided definitions with the same runtime name. Overrides are keyed by role name, for all five roles including `tidd-convergence-reviewer` (see *Roles and deployment*).

### Language routing

Language is chosen by destination, not by reviewer. Conversation follows the language you are using; GitHub issue and pull-request content defaults to English; an external site with no configured language stops and asks before anything is drafted for it. Source code, code comments, repository documentation, and commit messages always follow your project's own instructions.

## Design

- Workers use forked conversation context and inherit project instructions.
- The adversarial and safety reviewers use fresh context; all reviewers have read-only tool allowlists.
- The drift reviewer uses forked context to reconstruct inherited decisions and detect drift.
- The convergence reviewer uses fresh context and is never readiness authority.
- External side effects require explicit delegation.
- Agent runtime names stay short and unqualified.

## License

MIT. See [LICENSE](LICENSE) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Reference (contract notes)

This section keeps the paragraphs the contract records pin in this file, with the paragraphs that frame them; see [CONTRACT.md](CONTRACT.md). The sections above describe the workflow; these paragraphs state its rules.

### Closed-loop workflow

The closed-loop workflow runs the stages above as a loop: review, disposition every finding, apply only authorized fixes, and revalidate the evidence the change invalidated. It is opt-in. Installing the package starts nothing and changes nothing.

The existing Sol review gate also runs an adversarial consistency check: it treats the exact issue/PR body, current authoritative decision record/comments, and applicable Skill assertions as claims to verify against authoritative files, not as context. The separate agent's primary benefit is model-family diversity; it may also add independent context, system-prompt, and failure boundaries. CL-D87 later placed the Sol and Terra roles on one model, so that diversity now separates the gates from the writer rather than from each other; the independent context, system-prompt, and failure boundaries remain. This adds no gate, agent, mode, verdict, status token, round budget, prompt, package, or agent-file change. Agent files remain frozen; CL-D35 approves one removal of an unloaded tool for Issue #49 and grants no standing permission to change them, and CL-D90 later added the packaged `outputSchema` to the four gate roles under its own decision. Under CL-D34, every blocking Sol finding is anchored to an acceptance criterion, contract clause, or fail-stop invariant; body-only absolute wording is a `reword` finding, a Minor whose correction is a trusted conversation comment that narrows or corrects the claim (CL-D126), and counterexamples outside the exact-autofix threat model are `follow-up` findings, as is a pull-request Minor that shows only a gap in a test's power with no product defect observed (CL-D132), so adversarial review bounds severity without weakening falsification.

### How a round runs (CL-D104)

`/tidd-pr <pr-ref> [autofix]` is the one way to run a round. For a pull request of the current checkout's repository, the Skill starts the packaged driver (`skills/closed-loop-pr/driver/review.js`, or `autofix.js` in autofix mode). The driver builds every request, and the parent only makes the `subagent` call it prints and runs the command it names next. The round ends with `FINISHED` and two drafted files, `review-comment.md` and `publish-review.sh`; publishing is yours: `bash "<path>/publish-review.sh"`. A pull request whose head is in another repository, or whose commits the checkout does not hold, is refused before any run and reported; a review-only diff that is not UTF-8 stops `BLOCKED` (CL-D111). The driver finds the Issue a pull request serves from a `Closes #N`, `Fixes #N` or `Resolves #N` reference in its body; without one the round stops `BLOCKED` naming the gap.

`/tidd-issue <issue-ref>` runs an Issue's review-and-draft round the same way, through `skills/closed-loop-pr/driver/issue.js`: Sol, then Terra, a stop for the owner at the first result that is not `MERGE`, and a local draft with the status block; it publishes nothing (CL-D122).

The driver runs the validation commands from the first source that exists (CL-D97): `.tidd.json` at the base commit (`{"validate": [["node", "--test"]]}`); otherwise `--validate`, a JSON list of argv lists, only when you start the driver directly (`/tidd-pr` never passes it); otherwise the operator's own `$XDG_CONFIG_HOME/tidd/<owner>/<repo>.json` (`~/.config` when unset or relative) in the same format. The pull request's head is never a source. With none, review-only runs `git diff --check` alone and reports "no validation commands configured". Autofix with none stops `BLOCKED` before it changes anything, because its writer commits and pushes.

The driver writes each gate's payload in its run directory and refuses to launch a gate when that directory is not inside the temporary directory Node reports (`os.tmpdir()`, read from `TMPDIR`, `TMP` or `TEMP`), with `payload_location_invalid`. So the driver must run with a `TMPDIR` (and `TEMP`/`TMP`) that contains its run directory; without `--run-dir` it makes its run directory there. A scratch temporary directory for the project's tests belongs in the validation command's own environment, for example `["env", "TMPDIR=/path/to/scratch", "node", "--test"]`, not in the driver process's.

### Issue review publishes nothing

`/tidd-issue <issue-ref>` and `/skill:closed-loop-issue <issue-ref>` are review-and-draft only: they never edit the Issue or post to GitHub (CL-D123). When a gate does not return `MERGE`, the round stops, the owner revises the Issue, and a fresh run reviews the revised text.

### Review-only publication

When a publishable aggregate summary is available, review-only may also draft `review-comment.md` and `publish-review.sh` in a temporary directory outside the repository. It prints the exact owner command `bash "<path>/publish-review.sh"`; review-only never executes it. The generated publisher rechecks the exact repository, an open non-draft PR, the reviewed head, the base OID and head repository and branch it first read, complete body digest, and all paginated duplicate-marker evidence before one owner-authorized `gh pr comment` operation. Any head change requires a fresh review, and failed or ambiguous publication is never retried automatically.

### Autofix

Issue #42 isolated-workspace authority applies to exact autofix. Issue #47 helper protocol v1 packages bounded zero-dependency CommonJS helpers under `skills/closed-loop-pr/helpers/`; exact autofix invokes `node <installed-skill-dir>/helpers/cli.js` with a versioned JSON request and consumes one strict structured result. The helpers provide conservative complete-policy writability evaluation, deterministic CL-D9 fingerprints, bracketed paginated GitHub evidence, operator-checkout observation, and isolated workspace lifecycle operations. CL-D44 declares one input shape for each cross-operation field — the complete envelope, an operation's `data`, a run-owned receipt, or a structured gate output — and the packaged CLI rejects any other shape with `input_shape_mismatch` before the operation runs, instead of letting it surface later as an unrelated identity or capture failure; direct helper compatibility and operation semantics remain unchanged. CL-D42 adds one versioned evidence envelope and a read-only preflight verifier: each fingerprint carries its own domain label emitted by its `fingerprint_*` operation and carried unchanged into assembly; an unknown or absent schema version fails closed before any field is read, and a record placed in another domain's field, a moved capture bracket, incomplete pagination, or an identity differing from the expected target is rejected before a gate is invoked. They never reply, merge, or mutate GitHub, and commit and push only as the writer's packaged `commit_create` and `push_publish` (CL-D89); only isolated workspace creation and identity-guarded linked-worktree cleanup mutate Git administration, and clone fallback artifacts are retained and reported rather than deleted. Helper failure remains terminal with no automatic retry, and discrete filesystem observations do not claim continuous race immunity. CL-D68 packages the gate launch request and the designated-output read (`build_gate_launch`, `gate_result_read`), records the helper path, and blocks a helper resolved inside the target. CL-D81 packages the last hand-composed request, the exact-autofix writer launch (`build_writer_launch`): the parent supplies the created workspace and the task, the builder emits the agent, the cwd, the transport settings, and CL-D80's acceptance and time bounds, the built request goes to the subagent tool unchanged, and the regression drives the installed pi-subagents' own schema and validators over it. CL-D72 packages the focused validation itself: `validation_run` spawns the target's validation command as an argv at a Git toplevel under an explicit environment allowlist and reports `passed`, `validation_failed`, or `harness_failed` with distinct codes and phases, so a harness fault is never reported as a bad correction; `required_evidence_set` derives a gate's required-evidence set from the paths the change touches, the two authority files, and the identities the parent holds.

Exact PR `autofix` separates `OPERATOR_CHECKOUT@H` from `AUTOFIX_WORKSPACE@H`; initial `H` becomes immutable operator baseline `O`. `OPERATOR_CHECKOUT_UNCHANGED@O` guards pre-push boundaries; post-push `WORKSPACE_POST_PUSH(C, O)` permits only a sole-child remote-tracking chain from `O` to `C`, and only then may `operator_revalidate` receive `postPushHead: C`, with `priorPushHeads` naming every head the run pushed before `C`, oldest first, derived by `build_operator_revalidate` from the run's own post-push snapshots (CL-D79, CL-D86). The operator keeps clean tracked/index state and blocks every unexpected non-ignored untracked path; ignored paths use an opaque sorted ignored inventory explicitly enumerated as NUL-delimited normalized checkout-relative lexical paths plus no-follow kind, with stable re-enumeration and no contents, targets, sizes, timestamps, or hashes read. Exact `RUNTIME_ROOTS := { ".pi", ".pi-subagents" }` is excluded from that inventory and keeps independent no-follow rules. Runtime-root entries in candidate `HEAD`, index, correction, manifest, commit, or published tree fail closed; safe untracked churn is separately reclassified. A detached linked worktree at exact `H` is primary (`git worktree add --detach`); a temporary clone is fallback only after unavailable creation and proof of no side effect. Every Git command and all gates/writer/validation use exact isolated cwd, sanitized noninteractive execution, explicit config isolation, empty run-owned hooksPath, and no inherited helper/filter/fsmonitor/signing/pager/editor execution. The writer's commit and push are packaged operations (CL-D89): the commit carries the operator identity recorded at preflight, and the push names one credential helper, `gh auth git-credential`. Source/origin/fetch/push/repository/branch identity is bound; publication is normal non-force `HEAD:refs/heads/<verified-pr-branch>` without local PR-ref movement. `WORKSPACE_POST_COMMIT(C, P)` and `WORKSPACE_POST_PUSH(C, O)` are distinct. AFTER_COMMIT and BEFORE_PUSH independently reclassify every `RUNTIME_ROOTS` member. Validation-created ignored caches are frozen sandbox-only state and never enter correction/evidence/manifest/commit/publication. Every terminal result rechecks the operator; successful push reports the operator behind `C` without reconciliation. After success or failure, optional cleanup is exact identity-reverified non-force `git worktree remove` for a linked workspace only; never recovery, compensation, force, prune, recursive deletion, clean, clone deletion, or operator cleanup.

CL-D40: A missing path does not prove a stale worktree registration. Fresh workspace creation ignores unrelated missing registrations and reports an exact collision or partial creation with read-only identity evidence; it must never recommend `git worktree prune`. Only evidence proving the intended repository, exact missing non-symlink path, detached expected HEAD, unlocked state, and registration permits a drafted non-force `git worktree remove <exact-path>` as a separate owner action. Ambiguous identity yields no mutation command, and any completed external removal requires a fresh run.

`pi-subagents` accepts `artifactDir: "session"` and `artifactDir: "temp"`; these are optional ways to move artifact and chain-run output outside the working directory. They do **not** guarantee that `.pi-subagents/` is absent: default-on project missions may persist records under `.pi-subagents/missions` independently of `artifactDir`. The default configuration must work, and these options are not a substitute for the runtime-root contract.

Autofix selects the bounded public-head loop in the Skill. `tidd-autofix-worker` is always the mandatory sole writer/publisher: it performs at most one correction batch per reviewed public head, one normal commit, and one non-force push. A request for any other worker stops before mutation, ends the exact-autofix run, and has no resume because it would change the CL-D30 contract. Every push restarts at convergence, then Sol. Standalone explicit worker delegation outside this `/tidd-pr ... autofix` workflow remains separate and receives no CL-D30 authority. `terra-worker` was excluded because its model also graded the Terra gate; CL-D87 later moved the Terra roles to `gpt-6-sol` and the writer to `gpt-6-luna`, and no formal gate runs on the writer's model, so the self-grading exclusion still holds. The non-authoritative convergence stage does run it, the model-level self-review the owner kept in #274. `glm-worker`, whose model does not grade a gate either, would add a second model family to the requirement. Exact identity guards, immutable run-local records, finding replies, circuit breakers, and fail-stop behavior are defined only by the Skill.

### Bounded publication

In exact `autofix` mode, `tidd-autofix-worker` is the sole writer/publisher for one bounded normal correction commit and one non-force push per reviewed public head. Every successful push invalidates prior approvals and restarts at convergence, then Sol. The parent is the only GitHub comment actor and may post only confirmed, source-bound finding replies; the aggregate final summary remains a separate owner-approved one-shot action, drafted as the same owner publication artifacts review-only drafts whenever the target is resolved (CL-D77). Every reply body ends with one deterministic `pi-tidd-agents:source-reply:v1` marker (CL-D45), and after an unknown reply outcome a read-only reconciliation classifies refetched evidence as published, absent, ambiguous, or conflict; every outcome is terminal and authorizes no second POST. All publication authority is run-scoped. Exact autofix owns complete identity guards, staged manifests, deterministic circuit breakers, immutable run-local records, and fail-stop/no-retry/no-resume behavior. Review-only keeps its own no-publication grant; its generated publisher carries the same CL-D77 identity checks. Issue behavior is unchanged.

### Stop, status, and fresh runs (CL-D30)

PR review-only retains the legacy resumable `tidd-status`, one malformed-verdict retry, and per-gate three-round accounting; it may report a next action and resume after fingerprint revalidation. Exact PR `autofix` ends on interruption, failure, owner decision, or limit: apart from the one bounded pre-writer recovery CL-D39 defines, it has no retry, resume, outbox, scheduler, quiet-period polling, or durable workflow artifact. Any later exact-autofix command is a fresh run with fresh counters and reconciliation. Issue behavior is governed by the Issue Skill, which publishes nothing (CL-D123).
