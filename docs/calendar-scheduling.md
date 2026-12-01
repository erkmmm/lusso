# Calendar scheduling and attendee confirmation

Calendar offers Day, Week, Month and List. Use a time slot, New entry, or Schedule on a project. Search by project number, customer, or address. Book in Brisbane time and choose an optional lead plus additional Lusso team attendees. The save screen shows the persisted slot and the entry shows each confirmation available to the viewer. Accept, Tentative and Decline affect only the signed-in attendee’s response, not the appointment itself.

Invitations go to selected active team accounts only. Opted-in devices receive targeted push; the in-app bell and calendar show the request even without a push subscription. No client emails or SMS. Legacy installers without a Lusso login can still be assigned where previously supported, but do not get in-app invitations. Creation and relevant time/location changes request fresh confirmation. Title and internal notes edits do not resend.

The conflict warning uses only the Lusso calendar records visible to the organizer. It does not claim availability in Outlook, another calendar, or events the organizer cannot see.

## Release and verification

This feature needs the calendar invitation migration, the updated push-send Edge Function, and the updated frontend. Deploy the Edge Function before the migration and the frontend last. Do not expose the fixture entry point in the deployed application. The migration does not backfill or send invitations for existing entries. Releasing the code does not add attendees to previously saved events.

Run JS unit tests with `node --test scripts/calendar-scheduling.test.mjs`. Run the database test with PGlite available (or set `PGLITE_PATH` to its installed package). It exercises the actual migration against a local PostgreSQL engine with a mock push queue. For the browser fixture, start Vite using `local-review/calendar-vite.config.mjs`, then run `node local-review/calendar-browser.test.mjs` with Playwright available (or set `PLAYWRIGHT_PATH`). Local browser tests use fictional records, mocked responses and block external requests.
