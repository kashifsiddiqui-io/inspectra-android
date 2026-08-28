import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS"
};

const blockedTerms = ["fuck", "shit", "bitch", "cunt", "dick", "pussy", "porn", "nude", "rape", "terror", "bomb", "suicide"];
const refusal = "I could not take that request right now. Please use appropriate language, or ask me for help with a report, campus issue, or a normal respectful conversation.";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}

function formatPlainTextReply(value: string) {
  return value
    // Strip common LaTeX and KaTeX delimiters before saving a response.
    .replace(/\\\[[\s\S]*?\\\]|\\\([\s\S]*?\\\)|\$\$[\s\S]*?\$\$|\$[^$\n]+\$/g, "")
    // Inspectra uses plain text, not Markdown or code-table syntax.
    .replace(/[`*_#%$\\]/g, "")
    .replace(/\|/g, " — ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, 2000);
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const groqKey = Deno.env.get("GROQ_API_KEY");
  const authorization = request.headers.get("Authorization");
  if (!supabaseUrl || !supabaseAnonKey || !serviceRoleKey || !groqKey || !authorization) return json({ error: "AI service is not configured" }, 503);

  const userClient = createClient(supabaseUrl, supabaseAnonKey, { global: { headers: { Authorization: authorization } } });
  const { data: authData, error: authError } = await userClient.auth.getUser();
  if (authError || !authData.user) return json({ error: "Authentication required" }, 401);

  const payload = await request.json().catch(() => ({})) as { message?: unknown };
  const message = typeof payload.message === "string" ? payload.message.trim() : "";
  if (!message || message.length > 2000) return json({ error: "Write a message between 1 and 2000 characters" }, 400);

  const admin = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });
  const { data: conversation, error: conversationError } = await admin
    .from("ai_conversations")
    .upsert({ user_id: authData.user.id, updated_at: new Date().toISOString() }, { onConflict: "user_id" })
    .select("id")
    .single();
  if (conversationError || !conversation) return json({ error: "Unable to open AI chat" }, 500);

  const { error: saveUserError } = await admin.from("ai_messages").insert({ conversation_id: conversation.id, sender: "user", body: message });
  if (saveUserError) return json({ error: "Unable to save your message" }, 500);

  let reply = refusal;
  const hasBlockedLanguage = blockedTerms.some((term) => new RegExp(`\\b${term}\\b`, "i").test(message));
  if (!hasBlockedLanguage) {
    const { data: history } = await admin.from("ai_messages").select("sender, body").eq("conversation_id", conversation.id).order("created_at", { ascending: false }).limit(12);
    const conversationHistory = (history ?? []).reverse().map((item) => ({ role: item.sender === "assistant" ? "assistant" : "user", content: item.body }));
    const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": `Bearer ${groqKey}` },
      body: JSON.stringify({
        // Llama 3.3 70B was retired for developer/free Groq keys in August 2026.
        // GPT-OSS 120B is Groq's supported production replacement for this use case.
        model: "openai/gpt-oss-120b",
        temperature: 0.35,
        max_completion_tokens: 450,
        messages: [{
          role: "system",
          content: "You are Inspectra AI, the private assistant inside a campus monitoring and inspection app. You may hold normal, respectful conversation, but your main role is helping people write safe factual issue reports, choose categories and priorities, understand updates, and explain what to do next. Do not claim you contacted anyone or verified a repair. Never request Gmail addresses, passwords, or personal sensitive details. Reject abusive, sexual, hateful, violent, illegal, or self-harm requests with exactly: 'I could not take that request right now. Please use appropriate language, or ask me for help with a report, campus issue, or a normal respectful conversation.' Use plain text only. Never use Markdown, LaTeX, KaTeX, code blocks, Markdown pipe tables, or these characters: asterisk, hash, percent, dollar. Structure every helpful answer in this order: Definition: one short explanation. Key points: a numbered list. Quick reference: short Item — detail rows. Keep answers concise, supportive, factual, and action-oriented."
        }, ...conversationHistory]
      })
    });
    if (response.ok) {
      const result = await response.json() as { choices?: Array<{ message?: { content?: string } }> };
      const candidate = result.choices?.[0]?.message?.content?.trim();
      if (candidate) {
        const cleanReply = formatPlainTextReply(candidate);
        // Do not surface a generated response that contradicts the in-app safety boundary.
        reply = !cleanReply || hasBlockedLanguage || blockedTerms.some((term) => new RegExp(`\\b${term}\\b`, "i").test(cleanReply))
          ? refusal
          : cleanReply;
      }
    } else {
      console.error("Groq chat completion failed", { status: response.status });
      reply = "I’m temporarily unable to respond. You can still use the report form to send a verified issue to your institute.";
    }
  }

  const { data: assistantMessage, error: saveAssistantError } = await admin
    .from("ai_messages")
    .insert({ conversation_id: conversation.id, sender: "assistant", body: reply })
    .select("id, conversation_id, sender, body, created_at")
    .single();
  if (saveAssistantError || !assistantMessage) return json({ error: "Unable to save AI reply" }, 500);

  return json({ message: assistantMessage });
});
