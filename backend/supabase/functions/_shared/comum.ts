import { createClient, SupabaseClient } from "npm:@supabase/supabase-js@2";

export const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

export function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });
}

export function adminClient(): SupabaseClient {
  return createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });
}

export function userClient(req: Request): SupabaseClient {
  return createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    auth: { persistSession: false },
  });
}

export type Integracao = { provedor: string; config: Record<string, any>; segredo: string | null };

const cache = new Map<string, Integracao | null>();

export async function integracao(db: SupabaseClient, academyId: string, tipo: "pagamento" | "whatsapp" | "assinatura") {
  const chave = `${academyId}:${tipo}`;
  if (cache.has(chave)) return cache.get(chave)!;
  const { data, error } = await db.rpc("obter_integracao", { p_academy: academyId, p_tipo: tipo });
  if (error) throw error;
  const item = (data?.[0] as Integracao) ?? null;
  cache.set(chave, item);
  return item;
}

export function mesmoToken(a: string | null | undefined, b: string | null | undefined) {
  if (!a || !b || a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

const chavesValidas = new Set<string>();
export async function ehChaveDeServico(req: Request): Promise<boolean> {
  const token = req.headers.get("Authorization")?.replace(/^Bearer\s+/i, "").trim();
  if (!token) return false;
  if (mesmoToken(token, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"))) return true;
  if (chavesValidas.has(token)) return true;
  try {
    const r = await fetch(`${Deno.env.get("SUPABASE_URL")}/auth/v1/admin/users?page=1&per_page=1`, {
      headers: { apikey: token, Authorization: `Bearer ${token}` },
    });
    await r.body?.cancel();
    if (r.ok) { chavesValidas.add(token); return true; }
  } catch {  }
  return false;
}
