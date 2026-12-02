/**
 * On the web, a page link with `?cover=1` adds `viewport-fit=cover` to the
 * page's viewport, so the page goes under the browser's bars and the
 * cutout, and the safe-area insets aren't 0. With no `?cover`, the page
 * keeps Expo's viewport. Call it before the app renders. On Android and iOS
 * it does nothing.
 */
export function coverViewportOnRequest(): void {
  if (typeof document === 'undefined') return
  if (!new URLSearchParams(window.location.search).has('cover')) return
  const meta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]')
  if (meta && !meta.content.includes('viewport-fit')) {
    meta.content = `${meta.content}, viewport-fit=cover`
  }
}
