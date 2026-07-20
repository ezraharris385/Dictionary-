/* ============================================================
   DealDex — config.js
   Cloud configuration. Leave both values empty ('') and DealDex
   runs in local mode (data stays on this device, PIN profiles).

   To enable cloud accounts (sync across devices, invite people):
   1. Follow SETUP.md to create your free Supabase project.
   2. Paste your Project URL and anon public key below.
   3. Commit & redeploy. That's it — the app switches to
      email/password accounts backed by your cloud database.

   The anon key is designed to be public (it only grants what the
   database's row-level security rules allow), so it is safe to
   commit here. Never put your Anthropic key or the Supabase
   service_role key in this file.
   ============================================================ */

window.DEALDEX_CONFIG = {
  supabaseUrl: '',      // e.g. 'https://abcdefgh.supabase.co'
  supabaseAnonKey: '',  // e.g. 'eyJhbGciOiJIUzI1NiIs...'

  // Optional — only needed to sell plans with Stripe Checkout (see SETUP.md).
  // Leave empty and owners can still set plans manually in Settings.
  // Values are Stripe Price IDs (price_...). The anon key + these are safe to commit.
  stripePrices: {
    solo: '',   // e.g. 'price_123solo'
    team: ''    // e.g. 'price_456team'
  }
};
