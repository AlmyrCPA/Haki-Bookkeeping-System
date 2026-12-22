# Haki — Books of Accounts

Philippine bookkeeping app (BIR-style books, VAT/withholding summaries, SLSPI/QAP/SAWT,
alphalist, DAT/PDF generators). Originally a single-file browser artifact; now a
Vite + React app backed by Firebase, hosted on Firebase Hosting.

## Architecture

| Piece | Where |
| --- | --- |
| Auth | Firebase Email/Password. `src/App.jsx` gates login vs. dashboard via `onAuthStateChanged`. |
| Data | Firestore. One document per client at `/clients/{clientId}` holding the full Haki `data` object. `/clientIndex/{clientId}` holds `{ name, tin }` and powers the switcher. |
| Persistence | `src/BookkeepingApp.jsx` — a single `onSnapshot` load/live-sync + a debounced `setDoc(..., { merge: true })` save. These replaced the two `window.storage` calls; nothing else in the ~6,500-line component changed. |
| The app | `src/BookkeepingApp.jsx` (the migrated original). Exports a few primitives (`makeInitialData`, `emptyCompany`, `PARTY_TYPES`, `EntryModalShell`, `LabeledField`, `Field`, `HakiLogo`) reused by the Phase 1 shell. |
| Phase 1 shell | `src/Login.jsx`, `src/ClientSwitcher.jsx` (sidebar dropdown, above the nav), `src/AddClientModal.jsx`. |
| Theme | `src/theme.js` — Light / Dark design tokens on `<html data-theme>`. The per-user choice is saved at `/users/{uid}.preferences.theme`. |
| Income Statement | `src/pnl/` — `statement.js` is the only net income formula for the page, its exports, the drill-down and the income tax returns; `inventory.js` holds typed and posted inventory. |
| Journal edit history | `src/journalEdits.jsx` — adds a record of the previous values to `jv.edits` whenever a General Journal entry changes. |
| Report exports | `src/reportExport.js` — shared ExcelJS / jsPDF helpers (numbers as numbers, SUM-formula totals, repeating PDF headers). |

## Local development

Requires Node 18+ (Node 20 recommended).

```bash
npm install
npm run dev
```

The production Firebase config is baked into `src/firebase.js`, so no `.env` is needed
to run against production. To point a local build at a different Firebase project, copy
`.env.example` to `.env` and fill in the `VITE_FIREBASE_*` vars.

## Firebase setup (one time)

1. In the [Firebase console](https://console.firebase.google.com/) for project
   `haki-bookeeping-system`: enable **Firestore** and **Authentication → Email/Password**.
2. Create the first user under Authentication → Users (this is the Phase 1 shared login).
3. Publish the Firestore rules:
   ```bash
   npm i -g firebase-tools
   firebase login
   firebase deploy --only firestore:rules
   ```
   (Rules are in `firestore.rules` — Phase 1: `allow read, write: if request.auth != null;`.)

## Deploying (Firebase Hosting)

Merging to `main` doesn't deploy by itself. After a change is merged:

```bash
git checkout main
git pull
npm install
npm run build
firebase deploy --only hosting
```

`firebase.json` publishes `dist` with an SPA rewrite to `index.html`. If `firestore.rules`
changed, also run `firebase deploy --only firestore:rules`. Any custom domain must be listed
under Authentication → Settings → **Authorized domains** so login works.

## Migrating existing client backups

Each existing client has a JSON backup via **Company Details → Export full backup**.
A one-time script can loop those files and `setDoc` each into `/clients/{newClientId}`
plus a matching `/clientIndex/{newClientId}` entry — see the migration brief.

## Phase 2 (later)

Roles (Admin / Bookkeeper / Viewer) via custom claims + a Cloud Function, tightened
Firestore rules, and role-aware UI. Layers on top of Phase 1; see the migration brief.
