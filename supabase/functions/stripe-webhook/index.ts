// ============================================================
// DealDex — Stripe webhook (Supabase Edge Function)
//
// Listens for Stripe subscription events and writes plan +
// subscription status onto the workspace (via the service role,
// bypassing RLS). Point your Stripe webhook endpoint at:
//   https://<project>.supabase.co/functions/v1/stripe-webhook
//
// Deploy:  supabase functions deploy stripe-webhook --no-verify-jwt
// Secrets: STRIPE_SECRET_KEY=sk_...  STRIPE_WEBHOOK_SECRET=whsec_...
//          (SUPABASE_SERVICE_ROLE_KEY is provided automatically)
//
// In js/config.js the 'team' price maps a subscription to a Team
// plan; anything else is treated as Solo. Adjust TEAM_SEATS if you
// sell a different seat count.
// ============================================================

import { createClient } from "npm:@supabase/supabase-js@2";
import Stripe from "npm:stripe@14";

const TEAM_SEATS = 5;

Deno.serve(async (req) => {
  const stripeKey = Deno.env.get("STRIPE_SECRET_KEY");
  const whSecret = Deno.env.get("STRIPE_WEBHOOK_SECRET");
  if (!stripeKey || !whSecret) return new Response("Missing Stripe secrets", { status: 500 });

  const stripe = new Stripe(stripeKey, { apiVersion: "2023-10-16" });
  const sig = req.headers.get("stripe-signature") ?? "";
  const body = await req.text();

  let event: Stripe.Event;
  try {
    event = await stripe.webhooks.constructEventAsync(body, sig, whSecret);
  } catch (err) {
    return new Response("Bad signature: " + (err as Error).message, { status: 400 });
  }

  const admin = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  async function applySubscription(sub: Stripe.Subscription, wsId?: string) {
    const workspaceId = wsId || (sub.metadata && sub.metadata.workspace_id);
    if (!workspaceId) return;
    const active = sub.status === "active" || sub.status === "trialing";
    const priceId = sub.items.data[0]?.price?.id ?? "";
    const isTeam = priceId && priceId === Deno.env.get("STRIPE_TEAM_PRICE_ID");
    await admin.from("workspaces").update({
      plan: active && isTeam ? "team" : "solo",
      seat_limit: active && isTeam ? TEAM_SEATS : 1,
      subscription_status: sub.status,
      stripe_customer_id: String(sub.customer),
      stripe_subscription_id: sub.id,
    }).eq("id", workspaceId);
  }

  try {
    if (event.type === "checkout.session.completed") {
      const session = event.data.object as Stripe.Checkout.Session;
      if (session.subscription) {
        const sub = await stripe.subscriptions.retrieve(String(session.subscription));
        await applySubscription(sub, session.metadata?.workspace_id);
      }
    } else if (event.type.startsWith("customer.subscription.")) {
      await applySubscription(event.data.object as Stripe.Subscription);
    }
  } catch (err) {
    return new Response("Handler error: " + (err as Error).message, { status: 500 });
  }

  return new Response(JSON.stringify({ received: true }), { headers: { "content-type": "application/json" } });
});
