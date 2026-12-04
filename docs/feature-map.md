# Lusso feature map

This map describes the application on the hosted repository branch. Later features brought to the branch need their own acceptance criteria and evidence.

Source inventory for the React app in `src/App.jsx`. Screen filenames below are relative to `src/pages/`. `App.jsx` and paths starting with `components/`, `contexts/`, `lib/` or `store/` are relative to `src/`. A browser case named in backticks runs in desktop and mobile Chromium, uses synthetic records, and writes a screenshot. **Entry** means the browser checks that the actual destination renders, fits the viewport and has no render error. **Flow** means additional interactions or assertions are exercised. **Targeted** means the acceptance criteria require additional checks for changes to that feature. For targeted work, run existing relevant regressions and add or extend isolated browser scenarios for changed behavior. Review both screenshots for the affected workflow.

## Entry and access

| Entry | Source | Expected behavior and acceptance criterion | Current browser evidence |
| --- | --- | --- | --- |
| `/` | `App.jsx`, `Login.jsx`, `lib/workflowOverview.js` | Signed-out users can sign in. A valid session opens the preferred start page. Incorrect credentials and unapproved users cannot enter staff areas. | Flow `staff-route-requires-login`, `incorrect-password`, `dashboard` |
| `*` | `App.jsx`, `PendingApproval.jsx`, `EmployeeOnboarding.jsx` | A guest gets sign-in. Pending users see approval status, incomplete employees see onboarding, and an unknown active-staff path gets Dashboard. Public token links remain available through those states. | Flow `staff-awaiting-approval`, `employee-onboarding` |
| `/forgot-password` | `ForgotPassword.jsx`, `lib/captcha.js` | Recovery asks for an email and shows a confirmation or actionable error with CAPTCHA when configured. | Entry `forgot-password` |
| `/reset-password` | `ResetPassword.jsx` | Both passwords must match and the session must be eligible for reset. A completed reset returns to sign-in. | Entry `reset-password` |
| `/install-response/:token` | `InstallResponse.jsx`, `store/data.js` | Invalid, expired and previously answered links have distinct outcomes. A current token exposes only eligible details, records one decision and reveals private installation details after acceptance. | Flow `invalid-installer-link` |
| `/quotes/:id/preview` | `CustomerQuotePage.jsx`, `lib/quoteSelection.js` | A valid capability opens the authorised quote with the correct recipient, product lines, tax, selection totals and expiry. A missing or invalid token reveals no quote. Opening and decisions are recorded through scoped RPCs. Staff preview keeps drafts private and does not apply a customer decision. Interaction and print/PDF changes require option, total and version checks. | Flow `quote-public`, `quote-invalid-token`, `quote-missing-token` |

## Staff workspace and scheduling

| Entry | Source | Expected behavior and acceptance criterion | Current browser evidence |
| --- | --- | --- | --- |
| `/dashboard` | `Dashboard.jsx`, `lib/dashboardReport.js`, `lib/workflowOverview.js` | Report period and staff filters reconcile to matching jobs and accepted values. Showing figures changes display; reloading restores hidden figures by default. Metrics drill into the relevant records. | Flow `dashboard` |
| `/today` | `Today.jsx`, `lib/noteDraft.js` | Priority queue groups related actions by project, excludes ineligible records and links to the next action. The preferred starting page persists. Tasks and appointment states reflect current data. | Flow `today` |
| `/jobs` | `Jobs.jsx`, `lib/workflowOverview.js` | Search and filters find the matching project by customer/address or status. Opening a result reaches that project. Bulk actions require the appropriate selection and confirmation. | Flow `projects` |
| `/jobs/new` | `NewJob.jsx` | Valid project creation assigns or creates the intended customer, validates required data and lands on the new project. Repeated submissions must avoid duplicates. | Entry `new-project` |
| `/jobs/:id` | `ProjectWorkspace.jsx`, `components/project/`, `lib/projectWorkspace.js` | Project identity persists across Overview, Measurements, Quote, Orders & installation and the Customer, Notes, Messages, Documents and Consultations panels. Actions operate on the selected project. Tab selection survives a reload and the document panel stays scoped to the current project. | Flow `project-workspace` |
| `/jobs/:id/takeoff` | `JobTakeoff.jsx`, `components/project/ProjectRouteRedirect.jsx`, `lib/planScale.js` | Existing project deep links open project measurements/plan. PDF/image upload, page orientation, zoom, rotation, scale, opening placement and dimensions persist and map to the correct sheet and quote. | Targeted |
| `/jobs/:id/install` | `InstallView.jsx`, `components/project/ProjectRouteRedirect.jsx` | Existing installation link opens that project's delivery/install view. Proposal, booking, response, rework and completion states refer to the correct job and installer. | Targeted |
| `/calendar` | `InstallationCalendar.jsx`, `components/CalendarEventModal.jsx`, `lib/clientSchedule.js` | Date navigation, filters and month, week and list views show the expected entries. Entry time and the selected customer, job and assignee persist. New entry opens and closes safely. | Flow `calendar`, `calendar-save` |
| `/notes` | `App.jsx`, `Today.jsx`, `components/project/`, `lib/noteDraft.js` | Legacy link routes to Today. Project and standalone notes and tasks preserve their association, draft, assignment and status. | Flow `legacy-route-targets` |
| `/installers` | `Installers.jsx` | Search, add and edit the correct installer with valid contact details. Requests and calendar destinations use the selected installer. | Entry `installers` |
| `/installers/:id` | `InstallerProfile.jsx` | Existing installer shows matching contact and installation history. Unknown installer shows a recovery path. | Targeted |

## Customers, quotes, measures and orders

| Entry | Source | Expected behavior and acceptance criterion | Current browser evidence |
| --- | --- | --- | --- |
| `/customers` | `Customers.jsx`, `store/data.js` | Search and filters identify the intended customer. Add/edit preserves contact details, addresses and project links. | Entry `customers` |
| `/customers/missing-details` | `MissingContactDetails.jsx` | Missing phone or address lists include only eligible customers. Making a correction changes the count and stays attached to the customer. | Entry `missing-contact-details` |
| `/customers/duplicates` | `DuplicateCustomers.jsx` | Candidate matches can be compared and confirmed. Merge retains the intended contact and associated projects; history enables an undo. | Entry `possible-duplicates` |
| `/customers/:id` | `CustomerProfile.jsx`, `components/CommsTab.jsx` | Contact and installation address remain distinct, and customer-visible project and message history belongs to that customer. | Targeted |
| `/measure-sheets` | `MeasureSheets.jsx` | Sheet list and filters show their project/customer and status. Duplicate/delete action affects the intended sheet only. | Entry `measure-sheets` |
| `/measure-sheets/new` | `NewMeasureSheet.jsx`, `lib/measureMath.js` | New sheets open blank in the right context. Product, dimensions, limits, openings, photos and instructions persist on save. | Targeted |
| `/measure-sheets/import` | `ImportMeasureSheet.jsx`, `lib/sheetExtract.js` | Workbook mapping previews the right rows and validates sizes and fields before one confirmed import. | Targeted |
| `/measure-sheets/:id` | `MeasureSheetView.jsx`, `store/data.js` | Existing sheet opens read-only/embedded with expected details. Print includes selected line specifications and dimensions. | Targeted |
| `/measure-sheets/:id/edit` | `NewMeasureSheet.jsx`, `store/storage.js` | Editor loads exact record when switching between new and edit links. Saving updates only that sheet and warnings are actionable. | Targeted |
| `/measure-sheets/:id/openings` | `OpeningReview.jsx`, `lib/openingWorkflow.js`, `lib/openingQuestions.js` | Opening review shows unresolved required choices with product-aware answers and syncs to measure cards, plan and quote. | Targeted |
| `/measure-sheets/recover` | `SheetRecovery.jsx`, `lib/sheetJournal.js` | Older local snapshots appear for the correct sheet; recovery is deliberate and doesn't erase the newer copy unexpectedly. | Entry `measure-recovery` |
| `/measure-sheets/:id/purchase-order` | `PurchaseOrder.jsx`, `lib/poDocument.js` | Order begins with the intended sheet and accepted matching items. Supplier specs, curtains, measurements, notes and totals survive preview, PDF and export; create/send remains a deliberate separate action. | Targeted |
| `/purchase-orders` | `PurchaseOrders.jsx` | Orders group by supplier/workroom, indicate status and lead to the matching order. | Entry `purchase-orders` |
| `/purchase-orders/:id` | `PurchaseOrderView.jsx`, `lib/buzExport.js` | Saved order opens with the original snapshot and source project. Files reproduce sent/issued data. Missing and foreign records fail safely. | Targeted |
| `/quotes` | `App.jsx`, `Jobs.jsx` | Legacy quotes index leads to Projects. | Flow `legacy-route-targets` |
| `/quotes/new` | `QuoteBuilder.jsx`, `lib/quoteBuilderItems.js`, `lib/quoteGst.js` | Builder starts with the correct customer/project and draft. Required, optional, alternate and motorised items, costs, margins, discounts, GST and deposit calculate consistently in review, preview and PDF. | Targeted |
| `/jobs/:jobId/quote-assistant` | `QuoteAssistant.jsx`, `lib/quoteSession.js`, `lib/macQuoteAssistant.js` | Assistance starts or resumes in the selected project. Selections, confidence gaps and missing details are reviewable; a draft is retained and never auto-sent. | Targeted |
| `/quotes/new-from-job/:jobId` | `QuoteFromJob.jsx`, `lib/quoteBuilderItems.js`, `lib/curtainCalc.js` | The correct project's selected measures, fabric, fit, prices and options transfer into the next draft, while blocked costing fields remain visible. | Targeted |
| `/quotes/:id` | `QuoteView.jsx`, `lib/projectWorkspace.js`, `lib/quoteDelivery.js` | Exact quote and revision open inside project context. PDF, follow-up, contact selection and delivery represent the selected revision. Revision history shows the intended quote version and links. | Targeted |
| `/quotes/:id/edit` | `QuoteBuilder.jsx`, `lib/quoteBuilderItems.js`, `lib/quotePlanStorage.js` | Saved draft opens with exact fields and plan/opening relationships. Revisions preserve prior issued data; edits handle concurrency and reload without losing draft data. | Targeted |
| `/quotes/import` | `ImportQuotes.jsx`, `lib/quotientQuotes.js` | Quotient CSV parsing previews grouping, warnings, matching, totals and dedupe before import. | Entry `import-quotes` |

## Messaging, content and reporting

| Entry | Source | Expected behavior and acceptance criterion | Current browser evidence |
| --- | --- | --- | --- |
| `/inbox` | `Inbox.jsx`, `components/CommsTab.jsx` | New and existing threads open for the selected recipient. Email and SMS status, contact selection, filtering, reply suggestions and inbound events retain the right conversation. A replaceable fixture must intercept send. | Flow `inbox`, `side-effects-denied` |
| `/reviews` | `Reviews.jsx`, `lib/reviewSms.js` | Request candidates, pending reminders and completed reviews are represented once. Opt-outs and stop-chasing suppress later sends. | Entry `reviews` |
| `/campaigns` | `Campaigns.jsx`, `supabase/functions/marketing-send/` | Audience counts and sample preview honour eligibility, prior replies and unsubscribe. Explicit send shows delivery status and errors with provider stubs. | Entry `campaigns` |
| `/email` | `App.jsx`, `Campaigns.jsx` | The previous mail path shows the campaign screen. | Flow `legacy-route-targets` |
| `/content` | `Content.jsx`, `lib/contentSchedule.js`, `lib/contentMedia.js` | Drafts are editable and previewed, scheduling shows local time, and publishing outcomes are visible without leaking credentials or auto-publishing from test. | Entry `content` |
| `/content/queue` | `ContentQueue.jsx`, `supabase/functions/content-*/` | Queue surfaces draft, waiting, scheduled and publish outcomes. Access, preview and confirmation enforce correct item/scope. | Entry `content-queue` |
| `/growth` | `GrowthPlan.jsx` | Growth checklist and linked tasks reflect saved completion and navigate to supporting tools. | Entry `growth-plan` |

## Administration and imports

| Entry | Source | Expected behavior and acceptance criterion | Current browser evidence |
| --- | --- | --- | --- |
| `/settings` | `Settings.jsx`, `settings/` | Settings search and deep links route to the expected panel, including aliases. Staff can change device preferences, while shared settings and repair controls are role-scoped. | Entry `settings` |
| `/employees` | `Employees.jsx`, `contexts/UserProfileContext.jsx` | Managers can approve, edit and activate the intended member with a known role. Unapproved roles stay gated. | Entry `team` |
| `/employees/:id` | `EmployeeProfile.jsx` | A valid employee opens the intended role, profile, status and details allowed to the caller; invalid record shows an error. | Targeted |
| `/users` | `App.jsx`, `Employees.jsx` | Previous user-management link sends staff to Team. | Flow `legacy-route-targets` |
| `/priced-items` | `PricedItems.jsx`, `lib/priceImport.js`, `lib/fabricFields.js` | Product and fabric records remain distinct. Price-library search, editing, disabling, duplication and CSV mapping preserve specs and expected prices. | Entry `price-library` |
| `/product-docs` | `ProductDocs.jsx`, `lib/productDocs.js`, `lib/productLimits.js` | Documents can be searched, grouped, viewed or linked to a price record. Product limit checks use the associated spec data. | Entry `product-docs` |
| `/priced-items/import-pdf` | `ImportSupplierPDF.jsx`, `lib/pdfExtract.js` | Parser presents mapped fields, source and candidate changes. Only the approved rows import and repeated import avoids duplicating items. | Entry `import-supplier-pdf` |
| `/curtain-rates/import` | `ImportTrackPrices.jsx`, `lib/trackPriceList.js` | Imported track prices retain their units, profiles and supplier dimensions. Existing/unrecognised rates are distinguishable in preview. | Entry `import-track-prices` |
| `/imports` | `ImportHub.jsx` | Import hub links to contact, quote, measure, track, product and supplier import/exports and history. | Entry `import-hub` |
| `/import` | `ImportContacts.jsx`, `lib/csv.js` | CSV preview validates mapped contacts and duplicates before writes. Completion reports expected inserts, updates and rejects. | Entry `import-contacts` |
| `/import-history` | `ImportHistory.jsx` | Import batches report source, status and counts. Undo/delete actions apply to the correct batch and preserve independently updated records. | Entry `import-history` |

| Settings section | Acceptance criterion for targeted verification |
| --- | --- |
| `appearance`, `notifications` | Theme, colour, wallpaper and motion preferences stay scoped to the device. Push registration, permission/denial, group mutes and device list distinguish unavailable and enabled states. |
| `quote-page`, `wording` | Shared business, payment and review details honour role and latest revision, refresh and display correctly in the public quote. Operation and fabric wording changes produce the intended text. |
| `messages` | Email and SMS presets, reply rules and web auto-reply use authorised settings; samples use synthetic recipients and the send path remains blocked. |
| `products`, `measure`, `curtains` | Product definitions, measure dropdowns and curtain rates round-trip, affect only relevant calculations, and retain existing data. |
| `integrations`, `sync`, `ai` | Xero and BUZ controls, cloud sync and repair, knowledge documents and assistant permissions show service errors and have role-scoped side effects. Verify using stubs or a dedicated isolated integration environment. |

## Shared and server features

| Feature | Location | Acceptance criterion for targeted verification |
| --- | --- | --- |
| App shell, search, session, notifications | `components/Layout.jsx`, `lib/appSearch.js`, `contexts/`, `public/sw.js` | Search and navigation remain usable on both sizes; shortcuts, collapse state, notification deep links and sign-out resolve correctly. Version change refreshes the bundle without wiping valid caches. Browser registration never sends a push during verification. |
| Storage, offline and realtime | `store/storage.js`, `store/db.js`, `contexts/RealtimeContext.jsx`, `supabase/migrations/` | Queued writes are retried and deduped, stale state cannot replace newer pending work, backups restore safely, and access controls scope records and files to authorised users. A production-like isolated database is needed for role and migration integration checks. |
| Cloudflare APIs | `functions/api/{send-quote,send-installer,send-purchase-order,unsubscribe}.js`; legacy counterparts in `netlify/functions/` | Caller and capability checks precede provider calls; retries are safe; invalid tokens and revoked files expose nothing. `side-effects-denied` verifies test containment; handler behavior requires isolated fixtures. |
| Incoming and outgoing communications | `supabase/functions/{comms-inbound,send-communication,comms-suggest-reply,marketing-send,web-enquiry-autoreply}` | Inbound webhooks verify signatures, deduplicate and thread messages. Message files, if supplied, stay scoped to the intended record. Outbound/auto-replies use correct address, template and status and enforce eligibility. Cover delivery, rejected requests and loss/retry with synthetic provider responses. |
| Staff AI and content services | `supabase/functions/{job-ai-chat,content-write,content-post-now,content-publish,content-queue-page,content-queue-status,content-queue-permissions,meta-oauth-start,meta-oauth-callback,semrush-sync}` | Authorised data is within scope; provider responses and failure/retry are explicit; user approval precedes any external publication. Tests intercept model, Meta and Semrush calls. |
| Billing, installer and notification services | `supabase/functions/{xero-connection,xero-create-invoice,xero-oauth-callback,push-send,quote-notify}`, installers and calendar migrations | Roles, token scopes, invoice dedupe, notification recipients and preferences are enforced. Staff can distinguish stale and failed results. Verify with local provider fixtures or a dedicated isolated integration environment. |
| Local quote companion and BUZ | `mac-assistant/`, `src/lib/macQuoteAssistant.js`, `src/lib/buzExport.js`, `docs/buz/` | Only authorised paired clients can perform allowed assistant operations. Quote context and resume are exact; exported pricing/order files match the source, with no automatic live order. |
| Print/PDF, spreadsheets, documents | `src/lib/{quoteDocument,pdfRender,pdfTable,poDocument,planText,planCache}.js` | The output includes correct data, pagination, regional totals and links. Imports and exports preserve line identity. Verify saved samples using synthetic records. |

Before approval, compare the changed modules to the affected route and shared-service rows, check each acceptance criterion relevant to the change, and record the evidence paths. Entry smoke tests alone do not establish a write workflow, production provider integration, database policy or Safari/WebKit compatibility.
