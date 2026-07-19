// ============================================================
// DealDex — Dexter AI proxy (Supabase Edge Function)
//
// Holds the workspace's Anthropic API key server-side so members
// never see it. Only signed-in workspace members can call it.
//
// Deploy:   supabase functions deploy dexter
// Secret:   supabase secrets set ANTHROPIC_API_KEY=sk-ant-...
// (both also doable from the Supabase dashboard — see SETUP.md)
// ============================================================

import { createClient } from "npm:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const ALLOWED_MODELS = [
  "claude-sonnet-5",
  "claude-opus-4-8",
  "claude-haiku-4-5-20251001",
];

const MAX_TOKENS_CAP = 4096;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "content-type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  const apiKey = Deno.env.get("ANTHROPIC_API_KEY");
  if (!apiKey) {
    return json({ error: "Server is missing the ANTHROPIC_API_KEY secret — set it in the Supabase dashboard." }, 500);
  }

  // Identify the caller from their JWT and verify workspace membership.
  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_ANON_KEY")!,
    { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } },
  );

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return json({ error: "Not signed in." }, 401);

  let body: {
    workspaceId?: string;
    messages?: Array<{ role: string; content: string }>;
    system?: string;
    model?: string;
    max_tokens?: number;
  };
  try {
    body = await req.json();
  } catch {
    return json({ error: "Invalid JSON body." }, 400);
  }

  if (!body.workspaceId || !Array.isArray(body.messages) || !body.messages.length) {
    return json({ error: "workspaceId and messages are required." }, 400);
  }

  const { data: isMember, error: memberErr } = await supabase.rpc("is_member", {
    ws: body.workspaceId,
  });
  if (memberErr || !isMember) return json({ error: "Not a member of this workspace." }, 403);

  const model = ALLOWED_MODELS.includes(body.model ?? "") ? body.model : ALLOWED_MODELS[0];
  const maxTokens = Math.min(Math.max(1, body.max_tokens ?? 1500), MAX_TOKENS_CAP);

  const upstream = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model,
      max_tokens: maxTokens,
      system: typeof body.system === "string" ? body.system : undefined,
      messages: body.messages.map((m) => ({
        role: m.role === "assistant" ? "assistant" : "user",
        content: String(m.content ?? ""),
      })),
    }),
  });

  const data = await upstream.json();
  return json(data, upstream.status);
});
