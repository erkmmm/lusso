# Local dashboard redesign

10 November 2026. Local review only; based on live release a915e95. No deployment has been made for this redesign.

## Design decisions

The overview should answer three recurring questions: how sales are tracking, what needs attention, and what work is coming up. Four stable headline figures sit above a priority list and a seven-day agenda. Active project stages use labelled horizontal bars and expand into the actual project links; completed history is excluded. The reporting period and comparison dates are visible. Current work and the fixed revenue-history chart have separate scope labels so a reporting filter does not imply that every panel covers the same dates.

Sales performance holds the additional metrics, goals, decision timing and team results. Customers & products holds product mix, customer value, seasonality and lead attribution. Report export and presentation mode remain in Dashboard options. Existing quote follow-up handlers, privacy controls, role filtering and quote calculations are retained. The headline counts are static rather than animated. Percentage-point changes are labelled pp; a missing prior-period baseline is not represented as 100% growth.

## Research

- [Nielsen Norman Group on dashboard perception](https://www.nngroup.com/articles/dashboards-preattentive/): prioritise quickly readable critical information; linear position and length are easier to compare than angles. Applied to active project stage bars and a smaller default summary.
- [Nielsen Norman Group on progressive disclosure](https://www.nngroup.com/articles/progressive-disclosure/): keep frequently needed information prominent and make secondary details easy to find. Applied to the three dashboard views and options menu.
- [Microsoft Dynamics pipeline view](https://learn.microsoft.com/en-us/dynamics365/sales/use-opportunity-pipeline-view): connect summary metrics and pipeline charts to the deals that need attention. Applied to expandable active stages and direct project links.
- [Salesforce dashboard examples](https://www.salesforce.com/sales/analytics/sales-dashboard-examples/): revenue, conversion, pipeline and neglected opportunities serve different sales decisions. Applied to the headline measures and priority list.

These are design principles applied to Lusso's measure → quote → supply → install workflow, not a claim that one universal CRM dashboard fits every team.

## Review

Start the isolated fixture preview with:

```sh
PATH=/Users/jett/homebrew/bin:$PATH npm exec vite -- --config local-review/vite.config.mjs
```

Open http://127.0.0.1:5190/dashboard-review.html#/dashboard.

The preview renders the actual Dashboard component using fictional records. Its separate Vite configuration replaces Supabase, profile/auth, web leads and quote delivery with local-only equivalents. It does not include the other app screens: their links show the destination route for review. This harness is not imported by the production entry point. The Dark, Empty state and Reset sample controls belong only to the local review wrapper.

## Validation

Seven meaningful period, stage and agenda regression tests cover same-time-last-year, completed years, rollover/leap day, closed/deleted projects, viewer scope, invalid/cancelled events, the seven-day boundary and duplicate installations. Targeted lint and the production build pass. Browser review covers desktop, 820px tablet, 390px phone, all three views, completed-year dates, privacy, project drill-down, dark appearance and empty states. The local fixture cannot verify live data completeness, actual message delivery, or physical-device interaction.
