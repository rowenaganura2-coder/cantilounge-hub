# Welcome to your Lovable project

This project was built with [Lovable](https://lovable.dev).

## Build with Lovable

Open your project in the [Lovable editor](https://lovable.dev) and keep building.

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: connect the project to GitHub and every change made in Lovable is committed straight to your repository.
- **Full ownership**: this code is yours. Push to your repository and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```

## Built with

- TanStack Start
- TypeScript
- React
- Tailwind CSS

## POS order handling

The POS cart's **Checkout** action opens a payment modal where staff choose Cash
or GCash and confirm payment before submitting. New orders are recorded as paid
and completed immediately; they do not enter a prep queue. Existing unpaid
tickets remain visible in **Orders**, where they can be edited or voided.
Orders show a ticket as paid only after the POS records its payment in the
application database.

## POS offline mode

The app can be installed from a secure HTTPS deployment using the browser's
**Install app** or **Add to Home Screen** option. Sign in and open the POS while
online first so this device can cache the app shell and menu. The POS can then
save checkouts locally while offline and sync them when the connection returns.
Offline orders are marked pending until the server confirms the sync; do not
clear this browser's site data or uninstall the app while orders are queued.

Offline support currently covers POS checkout only. Order history, inventory
changes, staff management, attendance, and analytics still need a connection.

Menu cards use each menu item's `image_url` when set and fall back to a
category-toned initials badge. Managers and admins can choose **Edit photos** in
the POS to upload a JPEG, PNG, WebP, or AVIF image (up to 5 MB), save a public
image URL, or use an asset path such as `/images/iced-latte.jpg`.

The **Orders** view shows a date-filtered daily sales report in Asia/Manila time,
with collected tender totals, discounts, void totals, cashier shift totals, and
the day's chronological order list. Selecting a ticket opens its full item
breakdown and available actions.

GCash checkout reads the official merchant QR image from
`VITE_GCASH_QR_IMAGE_URL`. Configure it with a public URL to the cafe's genuine
merchant QR before using it for customer payments. Without that setting, the UI
shows a notice instead of a scannable QR and disables GCash checkout. Set the
variable in `.env` (or `.env.local`) and restart the dev server. The GCash
transaction reference is optional. Cash checkout records the amount received.

## Production, email alerts and database backups

For Cloud Run with Cloud SQL for MySQL, set `DATABASE_URL` with the database
name and credentials, attach the Cloud SQL instance to the service, and set
`CLOUD_SQL_INSTANCE_CONNECTION_NAME` to its `project:region:instance` name. The
app connects through Cloud Run's `/cloudsql/` socket. See [RUN.md](./RUN.md)
for local proxy and database migration notes.

Railway uses the Node server bundle built by `bun run build`; `scripts/start.mjs`
binds to Railway's `PORT` and falls back to `8080`. Configure values from
`.env.example` in Railway's Variables tab. Configure a network-reachable MySQL
`DATABASE_URL` and production `SESSION_SECRET`. SMTP settings power low-stock/
expiry alerts after inventory changes, critical void alerts, and the admin-
triggered daily X-Read email.

The Clock page uses the browser camera and locally shipped face-api models.
Each staff member can enroll from the page; descriptors stay in the restricted
`staff_face_descriptors` table and are matched on the server. An admin can use
their own PIN to authorize a logged attendance override. Enrollment rejects a
face that matches an existing staff enrollment. Staff can remove their own
enrollment from the Clock page. The Clock page can export the current day's
attendance records as a CSV. Use HTTPS and follow applicable staff
biometric-consent and retention requirements.

Admins can create and restore encrypted logical application backups from the
Audit page. The download includes face templates, so protect both the file and
its passphrase. Restore is a merge: it restores missing rows and replaces rows
with matching IDs, but does not delete database rows absent from the backup.
The `cantilounge_xampp.sql` file is the importable MySQL/MariaDB schema for
local XAMPP use.

To enable manual Google Drive backups, enable the Google Drive API in a Google
Cloud project and create OAuth credentials for the Google account that will
store the backups. Configure an OAuth consent screen and OAuth client, then use
the OAuth 2.0 Playground with your own client credentials and the
`https://www.googleapis.com/auth/drive.file` scope to grant access and obtain a
refresh token. For the Playground flow, add
`https://developers.google.com/oauthplayground` as an authorized redirect URI
for the OAuth client. Set `GOOGLE_DRIVE_CLIENT_ID`,
`GOOGLE_DRIVE_CLIENT_SECRET`, and `GOOGLE_DRIVE_REFRESH_TOKEN` in the server
environment (never use a `VITE_` prefix), then restart or redeploy. The app
creates a `CantiLounge Backups` folder in that account. The Audit page can then
upload encrypted backups and list/restore them; the backup passphrase is never
sent to Google Drive or stored by the app. Protect the OAuth refresh token as
a secret. OAuth consent apps left in Google's Testing status may have refresh
tokens that expire; publish/configure the consent screen appropriately for
ongoing use.

For an existing database, apply the SQL in
`migrations/20261209_paid_order_adjustments.sql` to enable audited payment
adjustments when editing or voiding paid orders. Paid-order corrections require
staff to complete the extra collection or full refund at the till first; the
app records the method, GCash reference when applicable, reason, and staff
confirmation.

For staff account archiving, apply
`migrations/20261216_archive_staff.sql` to add the archival fields. Deleting a
staff account disables sign-in while preserving attendance and order history;
admins can restore archived accounts from Staff & Roles Management.

Managers and admins can use **Manage menu** to add drinks or food with a price,
category, and prep station. Removing an item archives it from the POS when it
already appears on tickets or ingredient recipes, preserving those records;
otherwise the unused menu row is deleted. Archived items can be restored.

For local runs, `DATABASE_URL` selects which database contains the staff accounts.
Without it, the app uses the local XAMPP database at
`127.0.0.1:3306/cantilounge_hub`; start XAMPP's MySQL service and import
`cantilounge_xampp.sql` there. Accounts in a hosted database will not appear in
the local app unless its `.env` points to that same database. The production
server started with `node scripts/start.mjs` loads the project's `.env` file
automatically when it exists.
