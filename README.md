# EURO Inventory

Georgian-language local inventory management application for room-based inventory, inspections, transfers, and immutable history.

Room inspections support USB barcode readers that operate as keyboards. Scanning an `EUR-000001`-style item code confirms an expected room record, keeps unscanned expected records visible as missing/unconfirmed, and identifies items assigned to another room. Wrong-room findings are preserved with the inspection snapshot.

## Setup

Requirements: Node.js 22.12+ (22.x recommended) and npm.

```bash
npm install
npm run db:init
npm run dev
```

Open `http://localhost:3000`. On the first launch, the empty database receives clearly marked demonstration rooms, inventory, and an editable operator profile. Seeding is idempotent and never replaces existing data.

## Database

SQLite data is stored at `data/euro-inventory.db`. Foreign keys and WAL mode are enabled. To use another location, set `DATABASE_PATH` to an absolute or project-relative SQLite file path before starting the app.

## Inventory photos

Inventory details support multiple private photos stored in Vercel Blob. Configure `BLOB_READ_WRITE_TOKEN`. Images are resized and JPEG-compressed in the browser before upload; only photo metadata is stored in SQLite and GitHub snapshots.

## Checks

```bash
npm test
npx tsc --noEmit
npm run build
```

## V1 limitations

- Local, single-operator use only; there is no authentication or permissions system.
- No cloud deployment, barcode scanning, attachments, exports, or external integrations.
- Inventory records are archived rather than deleted; archived records are intentionally read-only.
- Inspection findings never alter stock quantities automatically. Quantity changes use the explicit correction workflow.


## cPanel persistent deployment

Build on Linux with the cPanel GitHub Actions workflow. Its artifact intentionally excludes the school inventory snapshot. Store your existing snapshot privately, outside public_html, and use these runtime environment variables:

- DATABASE_PATH: /home/euroge/eurocap-data/euro-inventory.db
- EUROCAP_SNAPSHOT_PATH: /home/euroge/eurocap-data/latest.json
- AUTH_DATA_DIR: /home/euroge/eurocap-data/auth
- EUROCAP_BACKUP_DIR (optional): /home/euroge/eurocap-data/sqlite-backups

Use the actual path of your recovered database, not a new blank database. Stop the app and make a consistent backup before any migration. Copy existing local auth.json to the new auth directory BEFORE setting AUTH_DATA_DIR, otherwise credentials may initialize to defaults. Keep the directory private. Do not set VERCEL on cPanel. Blob-backed photos/auth still require an accessible original Blob store if used.

The snapshot is imported only into a database with no rows in any application table; existing records are not overwritten. Missing or invalid snapshots on an uninitialized persistent deployment fail rather than silently creating demo data. EUROCAP_ALLOW_DEMO=1 explicitly permits demo seeding when no snapshot exists. For an existing demo-only database, stop the app, preserve it and its WAL/SHM files, and point DATABASE_PATH to a new private filename for restoration. Verify record counts before switching production. Never discard the previous database.

Local SQLite backups use SQLite's online backup API at startup, on writes and hourly while the process is running, with one successful copy per UTC date and retention of 14 copies. Passenger may suspend idle processes; for guaranteed daily backups independently of traffic, configure a hosting cron or provider backup. Back up auth and Blob photos separately; SQLite backups contain photo metadata only. Check the private backup directory regularly and keep off-server copies.

cPanel saves use local SQLite, not GitHub commits; Vercel synchronization remains unchanged. Do not commit new school inventory snapshots or credentials to a public repository. Existing Git history may already expose inventory data.

### Node.js 20 compatibility for cPanel

The cPanel CI workflow builds on Node.js 20.20.2 and resolves pinned compatibility versions (better-sqlite3 12.9.0, Vitest 4.0.18, Vite 7.3.1) in its isolated checkout before installing. The source-development lockfile and Node 22 dependency set are unchanged. The workflow runs the tests and a standalone HTTP inventory/rooms smoke test against a synthetic snapshot on Node 20. Do not run npm install in cPanel or mix native binaries from a Node 22 release. Node 20 is a temporary compatibility target; use a supported Node version when the host offers one.
