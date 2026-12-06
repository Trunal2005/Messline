# Finalized attendance correction proposal

Kitchen staff can correct SERVED to NO_SHOW or NO_SHOW to SERVED on today/past IST
services. Students and secretaries cannot correct attendance. A reason (10-500
characters), expected status/version, and request UUID are mandatory. Bookings never
reopen and no correction writes count, quantityLeft, cutoff or cancellation rules.

A single transaction checks the kitchen actor, compares booking status/version and
appends the audit receipt. Duplicate actor/request UUIDs replay the same receipt only
for identical normalized input; conflicting reuse fails. Competing requests accept
once. The database increments attendanceVersion for every status writer, including
bulk finalization, preventing an old request from succeeding after a status cycles back.
Audit insertion failure rolls the status/version back. Audit update/delete is rejected
by a database trigger; booking/actor relations prevent deleting referenced records.

The kitchen booking view offers a native keyboard disclosure, labeled reason field,
separate Review and Confirm steps, and the newest 20 audit entries. Refreshing after
acceptance updates counts and versions. Full audit records remain stored in PostgreSQL.

The additive migration backfills existing versions to zero, creates AttendanceCorrection
and its constraints/indexes, and installs version/append-only triggers. Deploy the
migration before the new app. prisma db push alone does not install these triggers.
This PR proposes the schema/behavior for maintainer review under docs/rules.md; no
production database migration has been run. Scope stays one mess and existing roles.

Validation uses a dedicated local migrated database:
ATTENDANCE_TEST_DATABASE_URL=<local database> npx tsx --test scripts/test-attendance-corrections.ts
The fixture suite checks roles, validation, future services, duplicates, races, ABA,
bulk finalization, insert rollback, immutable history and unchanged plate stock.
It deliberately retains audit fixtures in that disposable database; do not run it
against the application's development or production data. No provider credentials.
