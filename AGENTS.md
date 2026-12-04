# Lusso verification

Read [the verification runbook](docs/verification.md) and [the feature map](docs/feature-map.md) before changing the application.

Use the implementation and independent review workflow for every change. Run the complete automated gate after each candidate, including the browser tests against the running app at desktop and mobile sizes. Add a reproducible regression for corrected behavior and update the relevant acceptance criteria.

Keep verification local with synthetic data. Never use production credentials or endpoints, send customer messages, place supplier orders, publish posts or create financial transactions while testing.

Only report a pass when the current source snapshot has passing checks and a current independent verdict. A maximum of three automatic corrections is allowed before the task moves to human review. Production releases require explicit authorization and the separately protected release workflow.
