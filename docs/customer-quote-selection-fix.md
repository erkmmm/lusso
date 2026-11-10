# Customer quote selection repair

10 November 2026. A read-only inspection confirmed the reported quote was Viewed, unaccepted and unexpired. No customer selections, status or communications were changed.

## Reproduction and correction

An isolated copy of the quote reproduced the reported path at 390px: clear a choice with Prefer none of these, then click an alternative. Its aria-checked value remained false. The option card was a component declared inside the page render. Parent focus/blur and plan-highlight state changes gave that component a new type, replacing its DOM during the interaction before the click completed. This affects the shared choice and optional controls rather than a particular phone model.

Render ordinary keyed card elements so their DOM remains mounted as parent state changes. Apply the same correction to the inline contents navigation, which had the same component identity problem. Existing selection, totals, lock and acceptance handlers remain unchanged.

## Validation

- The formerly failing clear → select path changed aria-checked from false to true after one click.
- All 36 alternatives in 12 groups passed in both 390px and desktop layouts after clearing each group.
- Pulse hub on/off, keyboard Space, an 820px tablet layout and mobile contents navigation passed; selections in other groups remained intact.
- Accepted, declined and expired fixtures kept their option controls disabled.
- 24 existing quote/selection/tax/save/version/dashboard checks and full targeted CustomerQuotePage lint passed. The production build passed. Published 172935e and verified the matching live asset on the protected quote in non-tracking staff preview. The formerly failing phone-layout clear/select sequence and Pulse control both worked live. A final read-only check confirmed unchanged saved selections and line items, status Viewed, and no accepted timestamp.

The local selection-review.html harness renders the actual customer page in staff-preview mode with Supabase and delivery disabled by the separate review configuration. Its committed fixture is fictional; the original protected quote response remains outside source control. No real quote was accepted, declined, sent, edited or ordered during verification. Phone/tablet checks are browser-width interaction tests, not physical-device testing.
