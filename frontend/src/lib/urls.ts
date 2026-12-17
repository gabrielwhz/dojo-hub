export function urlApp(caminho: string) {
  return `${window.location.origin}${window.location.pathname}#${caminho.startsWith('/') ? caminho : '/' + caminho}`
}

export const urlBase = () => `${window.location.origin}${window.location.pathname}`
