export async function platformFetch(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  if ('__TAURI_INTERNALS__' in window) {
    const { fetch } = await import('@tauri-apps/plugin-http')
    return fetch(input instanceof Request ? input.url : input.toString(), init)
  }
  return window.fetch(input, init)
}
