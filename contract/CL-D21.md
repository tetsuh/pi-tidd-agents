## CL-D21 — Test seam, tooling and CI
**Clauses:** none — structural

Tests run under `node:test` with zero `devDependencies`, because pi runs `npm install` when installing a package and any devDependency would be installed for every user. A minimal GitHub Actions workflow runs them on push to `main` and on pull requests.

Enforced by `test/package.test.js`, which asserts the test script exists and that there are no `devDependencies`.

The separate compatibility job installs pinned Pi and pi-subagents packages, then runs `npm run test:compat`. Its preflight refuses missing runtimes and a version that is not SemVer or differs from either CI pin, and the tests then use the Pi package it verified, for Skill discovery and as the TypeBox source of a receiver that does not itself depend on TypeBox; ordinary `npm test` retains its optional installed-runtime checks. These are receiver and package integration checks, not live-model end-to-end runs. The script file `scripts/compatibility.js` is not shipped; the `test:compat` entry stays in the packed `package.json` and works only from a repository checkout. The command adds no package dependency.
