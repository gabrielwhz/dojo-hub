// O sistema usa rotas com "#" (ex.: site/#/alunos) para funcionar no GitHub Pages.
/** Endereço completo de uma tela do sistema, para copiar e compartilhar. */
export function urlApp(caminho: string) {
  return `${window.location.origin}${window.location.pathname}#${caminho.startsWith('/') ? caminho : '/' + caminho}`
}
/** Endereço base do sistema (sem rota), usado nos e-mails de confirmação do Supabase. */
export const urlBase = () => `${window.location.origin}${window.location.pathname}`
