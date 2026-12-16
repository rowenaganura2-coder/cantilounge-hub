# Running CantiLounge Hub on your computer

You need **XAMPP** plus one of these installed:

- **Bun** (recommended - the project ships with a `bun.lock` file)
- **Node.js 20.19+ or 22.12+** (use `npm` in place of `bun`)

## 1. Install the packages

Open a terminal in the `cantilounge-hub` folder and run:

```sh
bun install
```

With npm, run `npm install`.

## 2. Start XAMPP and import the database

In XAMPP Control Panel, start **Apache** and **MySQL**. Open
`http://localhost/phpmyadmin`, choose **Import**, and select
`cantilounge_xampp.sql`. This creates or updates the `cantilounge_hub` database.

The app uses the standard XAMPP connection by default: `127.0.0.1:3306`,
database `cantilounge_hub`, user `root`, and a blank password. If you changed
the MySQL password or port, set `DATABASE_URL` in `.env`, using the format in
`.env.example`.

## Use Google Cloud SQL

The app can connect to a Cloud SQL for MySQL instance from Cloud Run. In
`DATABASE_URL`, set the database name, user, and password. Also set
`CLOUD_SQL_INSTANCE_CONNECTION_NAME` to the instance's
`project:region:instance` connection name. When this variable is set, the app
connects through Cloud Run's `/cloudsql/` socket; the URL's host and port are
ignored. Store production credentials in Secret Manager, attach the Cloud SQL
instance to the Cloud Run service, and grant the service's runtime service
account the **Cloud SQL Client** role.

For local development on Windows, run the [Cloud SQL Auth Proxy](https://cloud.google.com/sql/docs/mysql/sql-proxy)
and point `DATABASE_URL` to its local TCP port instead. Leave
`CLOUD_SQL_INSTANCE_CONNECTION_NAME` unset locally.

Cloud SQL is a separate database from TiDB Cloud and XAMPP. Create the
`cantilounge_hub` database, import the schema and required migrations, and
migrate existing staff and application data before switching the app to it.
Do not run the staff seed script against a fresh database until an active
OWNER or ADMIN account has been created.

## 3. Start the app

```sh
bun run dev
```

With npm, use `npm run dev`. Open the local address printed in the terminal,
usually `http://localhost:5173`. Development uses port 5173 even if `.env`
sets `PORT=8080` for the production server.
The development server loads server-side settings from `.env` at startup;
restart it after changing credentials such as the Google Drive OAuth values.

The first visit lets you create the owner account using your name, a staff
code, and a 4-6 digit PIN. The SQL import includes the sample cafe menu: four
categories, 12 menu items, 13 ingredients, and their recipes. You can edit
these in the app after signing in.

## Other commands

| Command | What it does |
| --- | --- |
| `bun run dev` | Run it for day-to-day work, with hot reload |
| `bun run build` | Make the production version |
| `bun run preview` | Run the production build locally to check it |
| `bun test` | Run the automated tests |
| `bun run lint` | Check code style |
| `bun run format` | Fix code style |

## Configuration and deployment

For email alerts on Render Free, configure `RESEND_API_KEY`, a verified
`RESEND_FROM` sender, and `OWNER_ALERT_EMAIL`; delivery uses HTTPS. Render Free
blocks outbound SMTP on ports 25, 465, and 587. Other hosts can use SMTP with
`SMTP_HOST`, `SMTP_USER`, `SMTP_PASS`, and `OWNER_ALERT_EMAIL`. Face enrollment
requires camera permission; staff descriptors are biometric data and should be
handled under your organization's consent and retention policies.

Admins can download a passphrase-encrypted logical backup or restore a backup
from the Audit page. Restore merges rows and does not remove newer rows missing
from the file.

For Railway or another remote host, configure a network-reachable MySQL
`DATABASE_URL` and a production `SESSION_SECRET`. The remote host cannot use
your computer's local XAMPP database.

## If something does not start

- If XAMPP MySQL will not start, check whether another service is using port
  `3306`.
- If the app cannot reach the database, make sure XAMPP MySQL is running and
  that `cantilounge_xampp.sql` imported successfully.
- If `bun install` fails, check that Node is version 20.19+ and run
  `bun install` again.
