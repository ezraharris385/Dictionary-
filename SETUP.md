# ☁️ DealDex Cloud Setup (Supabase)

Follow this once and DealDex switches from device-local storage to **real cloud
accounts**: one login that works on every device, a shared workspace you can
invite people into (editor or read-only), ~500 MB of free storage, and Dexter AI
running through a secure proxy so members never need their own API key.

Total time: **about 15 minutes.** Everything stays on free tiers.

---

## 1. Create the Supabase project (~5 min)

1. Go to [supabase.com](https://supabase.com) → **Start your project** → sign up (free, no card).
2. **New project** → name it `dealdex` → set a strong database password (save it somewhere — you rarely need it again) → pick the region closest to you → **Create**.
3. Wait ~2 minutes while it provisions.

## 2. Create the database tables (~3 min)

1. In the project's left sidebar: **SQL Editor** → **New query**.
2. Open [`supabase/migrations/0001_init.sql`](supabase/migrations/0001_init.sql) from this repo, copy the **entire file**, paste it in, hit **Run**. ("Success. No rows returned.")
3. New query again → paste all of [`supabase/migrations/0002_plans.sql`](supabase/migrations/0002_plans.sql) → **Run**. This adds the paid tiers (plan, seats, seeded flag) and the seat-limit enforcement.

That's your whole schema: workspaces with plans, members, entries, invites, seat limits, and the security rules.

## 3. Deploy the Dexter AI proxy (~4 min)

1. Left sidebar: **Edge Functions** → **Deploy a new function** → choose **Via Editor** (no CLI needed).
2. Name it exactly `dexter`.
3. Replace the sample code with the contents of [`supabase/functions/dexter/index.ts`](supabase/functions/dexter/index.ts) from this repo → **Deploy**.
4. Add your AI key as a secret: **Edge Functions → Secrets** (or Project Settings → Edge Functions) → **Add secret**:
   - Name: `ANTHROPIC_API_KEY`
   - Value: your key from [console.anthropic.com](https://console.anthropic.com)

> Skipping this step? Everything except Dexter still works — you can add the function later.

## 4. Connect the app (~2 min)

1. In Supabase: **Project Settings → API**. Copy two values:
   - **Project URL** (like `https://abcd1234.supabase.co`)
   - **anon public** key (the long one labeled `anon` / `public` — NOT `service_role`)
2. In this repo, edit [`js/config.js`](js/config.js) and paste them in:

```js
window.DEALDEX_CONFIG = {
  supabaseUrl: 'https://abcd1234.supabase.co',
  supabaseAnonKey: 'eyJhbGciOi...'
};
```

3. Commit and push (GitHub Pages redeploys automatically). The anon key is
   safe to commit — it's designed to be public; the database's row-level
   security decides what anyone can actually do.

## 5. (Recommended) Auth settings (~1 min)

In Supabase: **Authentication → Sign In / Up (or Settings)**:

- **Site URL**: set it to your GitHub Pages URL (e.g. `https://you.github.io/repo/`) so confirmation emails link back correctly.
- **Confirm email**: ON = new users must click an email link before first sign-in (safer). OFF = instant signup. Your call.

## 6. Use it

1. Open your site → **Create account** with your email. Your workspace is created automatically.
2. Had data in local mode? On the old device: Settings → **Export data (JSON)**. Signed in: Settings → **Import & merge** — it syncs everything to the cloud.
3. Invite people: **Settings → Workspace → Invite by email** (choose *editor* or *viewer*). They sign up at the same site URL with that email and land in your workspace automatically.
4. Sign in from any other device — same library, live.

---

## 7. Selling plans (optional — Stripe)

DealDex ships with two product levers you can price however you like:

- **Team size:** Solo (1 seat, no invites) vs Team (multiple seats).
- **Content:** Blank vs Preloaded (the ~190-entry CRE starter pack seeded in on creation).

New users pick these on the sign-up screen. **Even with no payment system, it works** — as the workspace owner you can set any workspace's plan by hand in **Settings → Plan & billing** (great for testing, comps, or running an invite-only beta).

To take real payments automatically:

1. Create a [Stripe](https://stripe.com) account → **Products**: make a "DealDex Team" product with a recurring price. Copy its **Price ID** (`price_...`).
2. Deploy the two billing functions the same way you deployed `dexter` (Edge Functions → Via Editor):
   - `checkout` — from [`supabase/functions/checkout/index.ts`](supabase/functions/checkout/index.ts)
   - `stripe-webhook` — from [`supabase/functions/stripe-webhook/index.ts`](supabase/functions/stripe-webhook/index.ts)
3. Add secrets (Edge Functions → Secrets): `STRIPE_SECRET_KEY` (`sk_...`), `STRIPE_WEBHOOK_SECRET` (`whsec_...`, from the next step), and `STRIPE_TEAM_PRICE_ID` (the `price_...` from step 1).
4. In Stripe → **Developers → Webhooks → Add endpoint**: URL = `https://<project>.supabase.co/functions/v1/stripe-webhook`, events = `checkout.session.completed` and `customer.subscription.*`. Copy the signing secret into `STRIPE_WEBHOOK_SECRET`.
5. In [`js/config.js`](js/config.js), fill `stripePrices.team` with your Price ID.

Now the plan panel shows an **Upgrade to Team (checkout)** button; paying flips the workspace to Team automatically via the webhook. Pricing and packaging (what Solo vs Team vs Preloaded cost) is entirely yours to set in Stripe.

> Payments involve real money, taxes, and terms — set your own pricing, refund, and terms-of-service policy before charging anyone.

## FAQ

**Where does data live now?** In *your* Supabase project's Postgres database. Free tier: 500 MB (~100× the browser cap), upgradable later.

**What's still on the device?** Chat history and your device's offline cache. Entries, pins, and shared settings are cloud-synced.

**What can invited people do?** *Editors* add/edit/delete entries. *Viewers* are read-only. Only you (owner) can invite, remove members, or change the workspace. Removing a member takes one click and doesn't affect anyone else.

**Do members need an Anthropic key?** No — Dexter calls go through the `dexter` function, which holds your key server-side and only answers signed-in workspace members.

**Free-tier gotcha:** Supabase pauses free projects after ~1 week with zero traffic; any login wakes it (or the dashboard has a Restore button). The $25/mo Pro tier removes pausing if this ever gets annoying.

**Back to local mode?** Empty the two values in `js/config.js` — DealDex falls back to the original on-device profiles, untouched.
