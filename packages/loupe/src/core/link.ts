import { normalRoute } from './probe'

/**
 * The route of a link, as the app's probe reports it: `/settings` for
 * `exp://127.0.0.1:8081/--/settings` (Expo Go) and for `myapp://settings`
 * (an app with its own scheme), and `/` for a link with no route.
 * Undefined for a web link (`http:`, `https:`) and for a link of Expo's
 * development client (`exp+<slug>:`), which name no route of the app.
 */
export function routeOfLink(link: string): string | undefined {
  const match = /^([a-z][a-z0-9+.-]*):\/\/(.*)$/is.exec(link)
  if (!match) return undefined
  const scheme = (match[1] ?? '').toLowerCase()
  const rest = match[2] ?? ''
  if (scheme === 'exp' || scheme === 'exps') {
    // The host and the port are Metro's; the route comes after `/--/`.
    const at = rest.indexOf('/--/')
    return at === -1 ? '/' : normalRoute(rest.slice(at + 3))
  }
  if (scheme === 'http' || scheme === 'https' || scheme.startsWith('exp+')) {
    return undefined
  }
  return normalRoute(rest)
}
