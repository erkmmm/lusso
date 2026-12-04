# Lusso verification and release

Lusso follows the implementation, observation, independent review and correction loop described in the [Verification Loops article](https://newsletter.mergelabs.co/p/verification-loops). Each candidate uses the same hard checks. A reviewer can require additional evidence for affected behavior in the [feature map](feature-map.md).

## Local setup and use

Use an isolated checkout with Node 26.3.0, Deno 2.9.6 and Git. Install dependencies with `npm ci`, the browser with `npx playwright install chromium`, and the locked Edge Function imports with:

```sh
deno cache --no-config --lock=verification/deno.lock --frozen $(git ls-files 'supabase/functions/*.ts')
```

Use a machine or runner that allows Chromium and test servers to open loopback sockets. For an installed Google Chrome, set `LUSSO_BROWSER_CHANNEL=chrome`. CI installs Chromium and blocks outbound IPv4 and IPv6 for the checks. The regression runner clears business credentials, Node tests can only connect to loopback, and Deno runtime tests receive no network grants. The browser starts the real built Lusso UI with a synthetic session, data and endpoints. It blocks service workers, unknown remote traffic, outbound write requests and provider actions, except for explicitly modeled local fixtures. Never put business credentials, a live browser session, or customer data into fixtures.

- `npm run verify:loop -- "Describe the change, related features and acceptance criteria"` starts an implementation agent and a fresh read-only reviewer for each candidate. It runs the regression suite, lint, JavaScript and Edge Function type diagnostics, plus Chromium scenarios on desktop and mobile. The reviewer sees the feature criteria, raw evidence, and screenshots. A failure is returned to the implementer. The initial attempt plus at most three automatic corrections end in a verified pass or a nonzero exit and human review. The loop refuses changes to its controls, dependencies, baselines and browser harness. Propose changes to those files through a separately reviewed change.
- `npm run verify` runs those hard checks on a human-edited candidate. `npm run verify:review -- .verification/<attempt-directory> "Review scope"` invokes the independent read-only reviewer on that attempt. Use an authenticated Codex CLI. Each run writes individual logs, a browser case report, paired screenshots and a source fingerprint to a new evidence folder. A changed snapshot, missing evidence, failed check or failed review blocks completion. Use the recorded acceptance criteria to add coverage when work changes.
- `npm test` executes the Node and Deno regression suites, including embedded PGlite migrations on the relevant database tests. The full Mokum and Textilia supplier-document runs are optional local checks that require supplier-provided files. Synthetic tests cover the parser in CI.
- Lint and type checks gate on **new diagnostics** against explicit pre-existing baselines from the starting revision. Remove resolved diagnostics when fixing legacy debt. Any increase, fatal lint error, missing type dependency or diagnostic parser failure blocks verification. Full legacy counts remain visible in the logs. Baseline changes require independent review.

## Production setup and boundaries

GitHub runs the mandatory checks on pull requests and pushes. `Release Lusso` is manually dispatched for the exact current `main` SHA and repeats verification. A separate job gets the same run's immutable evidence and requests an independent Codex verdict. A successful review allows an isolated build of the Pages assets and bundled Functions. The uploader checks the archive digest, version stamp, Cloudflare branch controls and current main again before publishing. It runs on a separate runner and receives production credentials only in the protected publish step. If a run must be retried, restart all jobs so the evidence and verdict belong to the same attempt.

Before onboarding production, repository and infrastructure administrators need to confirm:

1. Protect GitHub `main` with pull requests, independent approval, mandatory `Mandatory verification`, and protection for workflows, the feature map, baselines and verification controls. Restrict workflow and environment edits. Prevent direct pushes and bypasses. The local Git hook is supplementary.
2. Configure `lusso-independent-verification` for trusted `main` only. Set the environment's Codex `OPENAI_API_KEY` and `LUSSO_PRODUCTION_REVISION` to the full deployed source SHA for review comparison. Use a credential limited to the separate synthetic-evidence review job.
3. Configure `lusso-release-build` for `main` only. Provide the existing public Vite values `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, and `VITE_TURNSTILE_SITE_KEY`. Set `LUSSO_VERIFIED_BACKEND_REVISION` only after recording the deployed Supabase migration and function revisions and a successful isolated backend check. The package job refuses any unverified backend delta; test-only changes do not alter the deployed backend. A separately protected backend deployment path with an isolated Supabase environment is required before releasing migrations or Edge Function changes.
4. Configure `lusso-production` for `main` only, with a required independent reviewer, self-review and administrative bypass disabled, and account-scoped Pages credentials. Require a GitHub plan or equivalent that actually enforces the approval. Grant the deployment identity to this environment only. Remove other standing production upload credentials, dashboard publish grants and deploy hooks where possible. Retain individually controlled emergency access under change control.
5. Disable automatic Cloudflare production and preview builds. Check whether the legacy Netlify configuration is still connected and disable it or require the same protected release path. Audit separate Supabase, inbound email and marketing operations paths. Verify the protected setup with a denied release rehearsal before granting production authority.

Source-controlled legacy deploy commands and hosted build entries refuse upload. Repository code cannot control users or automation that still have direct provider access. The Pages workflow does not apply Supabase changes, validate a production configuration, or replace authorization for a release.

## Evidence and escalation

Keep evidence associated with the exact commit or local working-tree fingerprint. Pull request evidence does not substitute for evidence from the release attempt. Browser screenshots contain synthetic data. A route smoke check covers access and rendering; use the feature map to add targeted interactions for behavior gaps. On escalation preserve the logs, desktop and mobile evidence, independent findings, and last unresolved acceptance criteria. Never report a verified pass unless the current checks and independent verdict both support it.
