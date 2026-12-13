// =============================================================================
// CONFIGURAÇÃO DO SUPABASE
// =============================================================================
// Dados do projeto (Supabase → Project Settings → API).
// A chave "anon" é PÚBLICA por natureza: ela vai para o navegador de qualquer
// visitante e a segurança é garantida pelas regras (RLS) do banco. Por isso
// pode ficar no GitHub.
//
// ⚠️ NUNCA coloque aqui a chave "service_role" (ela ignora todas as regras).
//
// Se quiser usar outro projeto sem editar este arquivo, crie "frontend/.env"
// com VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY (eles têm prioridade).
// =============================================================================

export const SUPABASE_URL: string =
  import.meta.env.VITE_SUPABASE_URL || 'https://tjitjmimepbveuypklxi.supabase.co'

export const SUPABASE_ANON_KEY: string =
  import.meta.env.VITE_SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InRqaXRqbWltZXBidmV1eXBrbHhpIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTcxODkyNTIsImV4cCI6MjExMjc2NTI1Mn0.ddvbjs-IH8G4fyd-dsCoMfhfuYPLKCIkpmNimogBWwkeyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InRqaXRqbWltZXBidmV1eXBrbHhpIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTcxODkyNTIsImV4cCI6MjExMjc2NTI1Mn0.ddvbjs-IH8G4fyd-dsCoMfhfuYPLKCIkpmNimogBWwkeyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InRqaXRqbWltZXBidmV1eXBrbHhpIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTcxODkyNTIsImV4cCI6MjExMjc2NTI1Mn0.ddvbjs-IH8G4fyd-dsCoMfhfuYPLKCIkpmNimogBWwk'
