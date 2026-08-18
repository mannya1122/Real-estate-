# Estate CRM

A lightweight real-estate client manager for brokers. Your **Google Drive is the database** — every client, property, and assignment is stored as JSON files inside a folder in *your* Drive. No server, no monthly fees, no vendor lock-in.

## Features

- **Broker mode** (you): dashboard, full add/edit/delete on clients and properties, assign properties to clients, track lead status (New → Contacted → Site Visit → Negotiation → Closed/Lost).
- **Client mode** (your clients): a client signs in with their Google account and sees *only their own* record and the properties you've assigned to them. Read-only.
- **Google Drive backend**: data lives in a folder called `RealEstateCRM` in the broker's Drive, as `clients.json`, `properties.json`, `assignments.json`. You can open, export, or back these up anytime.
- **Static site**: deploy free on GitHub Pages, Vercel, Netlify — anywhere that hosts HTML.

---

## One-time setup (15 minutes)

### 1. Create a Google OAuth Client ID

1. Go to the [Google Cloud Console](https://console.cloud.google.com/).
2. Create a project (or pick an existing one).
3. Open **APIs & Services → OAuth consent screen**:
   - User type: **External** (or Internal if you're on Google Workspace).
   - Fill in app name (e.g. "Estate CRM"), your email as support email.
   - Add the scope `https://www.googleapis.com/auth/drive.file` (the app only touches files it creates).
   - Add yourself as a **Test user** (and any client emails you want to test with, while the app is in "Testing" status).
4. Open **APIs & Services → Credentials → Create credentials → OAuth client ID**:
   - Application type: **Web application**.
   - **Authorized JavaScript origins**: add your deployment URLs. While developing locally, add `http://localhost:8000` (or whichever port you'll use). After deploying, add the production URL too (e.g. `https://yourname.github.io` and `https://yourname.github.io/estate-crm/`).
   - Copy the **Client ID** (looks like `123456789-abcdefg.apps.googleusercontent.com`).

### 2. Configure the app

Open `config.js` and set:

- `CLIENT_ID` → your OAuth Client ID from step 1.
- `BROKER_EMAILS` → an array containing **your** Google email. Anyone signed in with one of these emails gets broker (full) access; everyone else lands in client mode.
- Optionally rename `DRIVE_FOLDER_NAME` if you want the Drive folder called something else.

### 3. Run locally

This is a static site, so you just need any static server. Easiest option with Python:

```bash
cd estate-crm
python3 -m http.server 8000
```

Then open `http://localhost:8000`.

> ⚠️ Don't open the HTML file directly with `file://` — Google OAuth requires an `http(s)` origin.

Click **Sign in with Google**, grant Drive access, and you're in. The app will create the `RealEstateCRM` folder in your Drive on first run.

### 4. Add clients

When you add a client, put their **Google email** in the Email field. That's the key that lets them sign in and see their own record. Then go to **Assign**, pick the client, and tap properties to share them.

A client visits the same URL, signs in with their own Google account, and sees their info + assigned properties. They can't edit anything or see other clients.

---

## Deploy

### GitHub Pages (free)

1. Create a repo (e.g. `estate-crm`) and push these 5 files: `index.html`, `style.css`, `app.js`, `config.js`, `README.md`.
2. In the repo: **Settings → Pages → Source: Deploy from branch → main / root**.
3. Your site goes live at `https://<username>.github.io/estate-crm/`.
4. **Important:** go back to Google Cloud Console → your OAuth Client ID → **Authorized JavaScript origins**, and add that GitHub Pages URL. Without this, sign-in will fail on the live site.

### Vercel / Netlify (free)

1. Drag the folder into Vercel's "New Project" import, or `vercel` / `netlify deploy` from the CLI.
2. Copy the deployed URL back into the OAuth Client ID's **Authorized JavaScript origins**.

---

## How data is stored

All data lives in a single Drive folder the app creates (default name `RealEstateCRM`). Inside it:

| File | Contents |
|------|----------|
| `clients.json` | Array of client objects |
| `properties.json` | Array of property objects |
| `assignments.json` | Map of `clientId → [propertyId, …]` |

Each file is overwritten in place on every save. Because `drive.file` scope is used, the app can only ever see the files it created itself — your other Drive files are completely invisible to it.

### How client access works (important)

The broker (you) owns the Drive folder. When a client signs in:

- Their token only lets the *app* see files created *by the app for that user*. Since you (the broker) created the data files, **the client cannot directly read the Drive files** — and that's the problem the broker works around:
- To give a client read access to their own data, **share the relevant JSON files with the client's email** from your Google Drive (right-click the file → Share → add their email, Viewer). Once shared, the app (running under the client's token) can read those files and show only their slice.
- A simpler and recommended approach: keep the app single-user (broker-only) and use the Assign screen to decide which properties to discuss with each client. Share property details over WhatsApp/email from the app.

If you want true client self-service (clients sign in and see their record without any manual file-sharing), you'll need a small backend or a shared Google account — see the "Going further" section below.

---

## Going further

This is a fully working MVP. Common next steps if you outgrow it:

- **Document uploads per client/property**: store PDFs/images in the Drive folder and link them by file ID. The Drive API supports uploads — the pattern in `app.js`'s `writeFile` is the template.
- **Multiple brokers**: add more emails to `BROKER_EMAILS` in `config.js`.
- **True client self-service without manual file-sharing**: either (a) widen the scope to `drive` and put data in a shared Drive everyone is a member of, or (b) add a tiny serverless function (Cloudflare Workers, Vercel Functions) that reads the broker's Drive via a service account and serves each client only their slice. The current static-only design trades that convenience for zero infrastructure.

---

## File overview

```
index.html   — page shell, all views
style.css    — dark dashboard theme
app.js       — all logic: OAuth, Drive API, broker views, client view
config.js    — the ONLY file you edit (Client ID + broker emails)
README.md    — this file
```

## Troubleshooting

- **"Sign in failed: access_denied"** — your email isn't a Test User on the OAuth consent screen. Add it in Google Cloud Console.
- **"redirect_uri_mismatch" / origin not allowed** — you didn't add the site URL to Authorized JavaScript origins. Add it (including the exact path for GitHub Pages projects).
- **Client sees "no record found"** — the client's Google email doesn't exactly match what you entered in the client's Email field. Emails are case-insensitive but must match otherwise.
- **Button says "⚠ Set CLIENT_ID in config.js"** — you skipped step 2. Fill in `config.js`.
