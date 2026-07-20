# 📖 DealDex — your pocket dex for finance, deals & markets

<img src="assets/logo.svg" width="96" alt="DealDex logo">

DealDex is a personal **finance & real-estate knowledge hub** that runs entirely in your
browser — no server, no build step, no dependencies. Host it free on GitHub Pages, install it
on your phone like an app, and grow your own dictionary of terms, formulas, companies,
markets, and roles with the help of **Dexter**, the built-in AI librarian.

## What it does

| Section | What you store |
|---|---|
| 📖 **Definitions** | Term, definition, when to use, how to model in Excel, institutional vs boutique vs corporate usage |
| 🧮 **Formulas** | The formula, variables explained, what it measures, Excel modeling notes, when to use |
| 🏢 **Companies** | Goals & strategy, time-stamped performance datapoints (charted), deals, linked roles |
| 🌆 **Markets** | Markets → submarkets (nested), asset types, service lines (leasing / capital markets / lender…), time-stamped stats with a **custom filterable dashboard** (trend + latest-value charts) |
| 🧑‍💼 **Roles** | General roles or firm-specific roles: responsibilities, skills, comp, characteristics |

Plus:

- 🔎 **Global search** across everything, segmented by section
- 📌 **Pin** any entry to your personal dashboard
- 🤖 **Ask Dexter** — chat by typing **or talking** (mic + spoken replies); save any answer straight into your dex as structured entries
- 📄 **Analyze documents** — upload market reports, deal memos, job postings (`.txt`, `.md`, `.csv`, `.pdf`) or paste text; Dexter extracts terms, stats, companies, and roles
- ✅ **Readback & confirm** — before anything is saved, Dexter repeats its overall takeaway and a line-by-line breakdown of exactly what it interpreted; you approve or reject each item
- 👤 **Profiles with PIN lock**, data stored per profile on your device
- 💾 **Export / import JSON** to back up or sync between phone and computer
- 📱 **Installable PWA** — works offline once loaded

## Two modes

- **Local mode (default)** — zero setup: profiles with PIN lock, data on the device, sync via export/import. Works the moment you deploy.
- **Cloud mode** — real accounts: email/password login that works on every device, a shared
  workspace you can invite people into (editor / read-only), ~500 MB free storage, and Dexter
  running through a secure proxy so members never need an API key. One 15-minute setup on
  Supabase's free tier — see **[SETUP.md](SETUP.md)**. Flip on by filling in `js/config.js`.

## Sellable plans

DealDex is built to be commercialized. Every account has two independent levers, chosen at sign-up:

| Lever | Options |
|---|---|
| **Team size** | **Solo** (1 seat, no invites) · **Team** (multiple seats, invite editors/viewers) |
| **Content** | **Blank** (start empty) · **Preloaded** (seeded with a curated ~190-entry CRE starter library) |

That's three sellable tiers out of the box — solo-blank, team, and preloaded — priced however you choose.
Owners can set plans by hand (for testing, comps, or invite-only beta) or wire **Stripe Checkout** for
automatic billing; a webhook flips the plan on payment. The **CRE Starter Pack** ([`content/cre-starter-pack.json`](content/cre-starter-pack.json))
ships ~190 fact-checked entries: definitions, formulas (with Excel modeling), company profiles, major
markets, and career roles. All setup steps are in **[SETUP.md](SETUP.md)**.

## Getting started

### Option A — GitHub Pages (recommended)

1. In this repo: **Settings → Pages → Source: Deploy from a branch → `main` / root → Save**
2. Open the URL GitHub gives you (e.g. `https://<user>.github.io/<repo>/`)
3. On your phone, open that URL → Share → **Add to Home Screen**

### Option B — download & run locally

Download the repo (green **Code** button → Download ZIP), unzip, then serve the folder:

```bash
cd DealDex
python3 -m http.server 8080   # then open http://localhost:8080
```

(Opening `index.html` directly via `file://` mostly works too, but a local server enables
the offline cache and voice features reliably.)

## Enabling Dexter (the AI)

1. Get an API key at [console.anthropic.com](https://console.anthropic.com)
2. In DealDex: **Settings → Dexter (AI agent)** → paste key → **Save** → **Test connection**

Your key is stored only in your browser's local storage and is sent only to Anthropic's API,
directly from your device. Without a key, everything else (manual entries, dashboards,
search, export/import) still works.

## Syncing phone ↔ computer

Data lives on each device (browser local storage — private, free, offline-friendly).
To sync: **Settings → Export data (JSON)** on one device → send the file to the other
(AirDrop, email, drive) → **Import & merge**. Merging never duplicates entries with the
same name.

> ⚠️ Clearing your browser's site data deletes your library — export backups regularly.

## Tech

Plain HTML/CSS/JS, zero dependencies (pdf.js is lazy-loaded from a CDN only when you
upload a PDF). Canvas-based charts. Web Speech API for voice in/out. Service worker for
offline use. Anthropic Messages API called directly from the browser.

## Files

```
index.html                     app entry
css/style.css                  theme & layout
js/config.js                   cloud + Stripe config (empty = local mode)
js/store.js                    profiles, PIN login, data, search, export/import
js/cloud.js                    Supabase: auth, workspaces, plans, seats, sync, AI proxy
js/content.js                  CRE starter-pack loader & seeding
js/charts.js                   dependency-free canvas charts
js/ai.js                       Dexter: chat, voice, document analysis, extraction
js/app.js                      UI: pages, forms, dashboards, plan chooser, review flow
content/cre-starter-pack.json  the ~190-entry curated CRE library
assets/logo.svg                logo
manifest.webmanifest           PWA manifest
sw.js                          offline cache
supabase/migrations/*.sql      database schema (run in Supabase)
supabase/functions/*           Dexter AI proxy + Stripe checkout/webhook
```
