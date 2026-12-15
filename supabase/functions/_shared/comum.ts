// Utilitários compartilhados pelas edge functions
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

/** Cliente com service role: ignora RLS. Usar só no backend. */
export function adminClient(): SupabaseClient {
  return createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });
}

/** Cliente com o JWT de quem chamou: respeita RLS. */
export function userClient(req: Request): SupabaseClient {
  return createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    auth: { persistSession: false },
  });
}

export type Integracao = { provedor: string; config: Record<string, any>; segredo: string | null };

const cache = new Map<string, Integracao | null>();

/** Lê a integração (e o segredo do Vault) de uma academia. */
export async function integracao(db: SupabaseClient, academyId: string, tipo: "pagamento" | "whatsapp" | "assinatura") {
  const chave = `${academyId}:${tipo}`;
  if (cache.has(chave)) return cache.get(chave)!;
  const { data, error } = await db.rpc("obter_integracao", { p_academy: academyId, p_tipo: tipo });
  if (error) throw error;
  const item = (data?.[0] as Integracao) ?? null;
  cache.set(chave, item);
  return item;
}

/** Compara strings em tempo constante (tokens de webhook). */
export function mesmoToken(a: string | null | undefined, b: string | null | undefined) {
  if (!a || !b || a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

/**
 * Confere se quem chamou usou uma chave de serviço (service_role) válida deste projeto.
 * Aceita tanto a chave igual à do ambiente quanto qualquer outra chave de serviço
 * válida (ex.: a "legacy" eyJ... guardada no Vault quando o ambiente usa a nova
 * sb_secret_...). A validação é feita pelo próprio Supabase Auth, então uma chave
 * falsa ou a chave pública (anon) é recusada.
 */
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
  } catch { /* rede: trata como não autorizado */ }
  return false;
}
