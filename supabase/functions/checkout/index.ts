// ============================================================
// DealDex — Stripe Checkout (Supabase Edge Function)
//
// Creates a Stripe Checkout Session for a workspace owner to buy
// or upgrade a plan. The workspace id travels in session metadata
// so the webhook can attach the resulting subscription.
//
// Deploy:  supabase functions deploy checkout
// Secrets: STRIPE_SECRET_KEY=sk_...
// ============================================================

import { createClient } from "npm:@supabase/supabase-js@2";
import Stripe from "npm:stripe@14";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, "content-type": "application/json" } });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  const stripeKey = Deno.env.get("STRIPE_SECRET_KEY");
  if (!stripeKey) return json({ error: "Server missing STRIPE_SECRET_KEY." }, 500);

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_ANON_KEY")!,
    { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } },
  );
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return json({ error: "Not signed in." }, 401);

  const { workspaceId, priceId, successUrl, cancelUrl } = await req.json().catch(() => ({}));
  if (!workspaceId || !priceId) return json({ error: "workspaceId and priceId required." }, 400);

  // Only the workspace owner may purchase.
  const { data: ws } = await supabase.from("workspaces").select("id, owner, stripe_customer_id").eq("id", workspaceId).single();
  if (!ws || ws.owner !== user.id) return json({ error: "Only the workspace owner can manage billing." }, 403);

  const stripe = new Stripe(stripeKey, { apiVersion: "2023-10-16" });
  const session = await stripe.checkout.sessions.create({
    mode: "subscription",
    line_items: [{ price: priceId, quantity: 1 }],
    customer: ws.stripe_customer_id || undefined,
    customer_email: ws.stripe_customer_id ? undefined : user.email,
    success_url: (successUrl || "https://example.com") + "?billing=success",
    cancel_url: (cancelUrl || "https://example.com") + "?billing=cancel",
    metadata: { workspace_id: workspaceId },
    subscription_data: { metadata: { workspace_id: workspaceId } },
  });

  return json({ url: session.url });
});
