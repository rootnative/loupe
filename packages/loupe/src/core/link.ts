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

/** True for a link that a browser opens: http or https. */
export function isWebLink(url: string): boolean {
  return /^https?:/i.test(url)
}

/**
 * The route of a web page as its probe reports it: the path of the link,
 * `/settings` for `http://localhost:8081/settings?tab=1`. Undefined for
 * another link, or one that isn't a URL.
 */
export function routeOfWebLink(url: string): string | undefined {
  if (!isWebLink(url)) return undefined
  try {
    return normalRoute(new URL(url).pathname)
  } catch {
    return undefined
  }
}

/**
 * The link that opens `route` in an app with this scheme: `myapp://settings`
 * for `/settings`, and `myapp://` for `/`.
 */
export function appLink(scheme: string, route: string): string {
  return `${scheme}://${normalRoute(route).slice(1)}`
}

/** A scheme that can name a route of the app, as `routeOfLink` reads it. */
function namesRoutes(scheme: string): boolean {
  const lower = scheme.toLowerCase()
  return lower !== 'http' && lower !== 'https' && !lower.startsWith('exp+')
}

export interface PickedScheme {
  scheme?: string
  warning?: string
}

/**
 * The scheme of the app's links to its routes: the first one that isn't
 * `http`, `https` or Expo's `exp+…`. With more than one, a warning names
 * them all.
 */
export function pickScheme(
  schemes: readonly string[],
  app: string,
): PickedScheme {
  const usable = [...new Set(schemes.filter(namesRoutes))]
  const [scheme] = usable
  if (scheme === undefined) return {}
  if (usable.length === 1) return { scheme }
  return {
    scheme,
    warning: `${app} opens the link schemes ${usable.join(', ')}, and loupe took ${scheme}. Give link for a link of another scheme.`,
  }
}
