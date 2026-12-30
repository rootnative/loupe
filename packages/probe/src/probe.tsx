import { useCallback, useContext, useEffect, useRef, useState } from 'react'
import {
  I18nManager,
  Platform,
  StyleSheet,
  useColorScheme,
  useWindowDimensions,
  View,
} from 'react-native'
import { SafeAreaInsetsContext } from 'react-native-safe-area-context'
import { afterCommits } from './commits'
import { readHitSlops, type HitSlopReading } from './hit-slop'
import { readLinks, type LinkReading } from './links'
import { encodeProbeReport } from './report'

/**
 * How long after a commit of the app the probe reads the views. A sheet
 * that opens commits many times in a row, and the probe reads once for
 * them; loupe reads the screen later than this after an action.
 */
const COMMIT_READ_MS = 200

/**
 * The probe's box on the web, as CSS declarations. loupe takes the probe's
 * place as the page's top-left corner. `fixed` keeps it at the corner of
 * the browser's view when the document scrolls; `absolute` put it at the
 * top of the document, which a scroll moves off the screen.
 */
const WEB_BOX = [
  ['position', 'fixed'],
  ['top', '0px'],
  ['left', '0px'],
  ['width', '1px'],
  ['height', '1px'],
  ['min-width', '0px'],
  ['min-height', '0px'],
  ['max-width', 'none'],
  ['max-height', 'none'],
  ['margin', '0px'],
  ['padding', '0px'],
  ['border-width', '0px'],
] as const

interface WebElement {
  style: { setProperty(name: string, value: string, priority: string): void }
}

function isWebElement(node: unknown): node is WebElement {
  const style = (node as Partial<WebElement> | null)?.style
  return typeof style?.setProperty === 'function'
}

/**
 * A stylesheet rule of the app can reach the probe's element on the web,
 * for example a rule by depth under `#root`, and an id selector beats the
 * runtime's classes. Then the 1 × 1 view can grow to a blank box. An inline
 * declaration with `!important` beats each rule of a stylesheet. On native,
 * the node has no `style`, and this does nothing.
 */
function keepWebBox(node: unknown): void {
  if (!isWebElement(node)) return
  for (const [name, value] of WEB_BOX) {
    node.style.setProperty(name, value, 'important')
  }
}

export interface LoupeProbeProps {
  /** The current route, for example the path that your router gives. */
  route?: string
  /**
   * The theme that the app shows, when the app keeps its own theme state,
   * for example a theme that a button switches. Left out: the system's
   * colour scheme, from `useColorScheme`.
   */
  colorScheme?: 'light' | 'dark'
}

/**
 * Reports the safe-area insets, the window, the layout direction, the
 * colour scheme, the hitSlop of each view and, on the web, the box of each
 * link to loupe. Render it once, near the root, inside your
 * `SafeAreaProvider`. It renders nothing unless `__DEV__` is true.
 */
export function LoupeProbe(props: LoupeProbeProps) {
  return __DEV__ ? <Probe {...props} /> : null
}

interface ViewsReading {
  hitSlops?: HitSlopReading
  links?: LinkReading
}

function Probe({ route, colorScheme: appScheme }: LoupeProbeProps) {
  // Not `useSafeAreaInsets`: it throws with no provider, and a development
  // helper must never crash the app.
  const insets = useContext(SafeAreaInsetsContext)
  const { width, height, scale } = useWindowDimensions()
  const colorScheme = useColorScheme()
  const [views, setViews] = useState<ViewsReading>({})
  const read = useRef<string>(undefined)
  const shownWindow = useRef({ width, height })
  shownWindow.current = { width, height }

  // The probe renders again only when the views give another answer.
  const refresh = useCallback(() => {
    const next = {
      hitSlops: readHitSlops(undefined, {
        window: shownWindow.current,
        pressables: Platform.OS === 'ios',
        scrolls: Platform.OS === 'android',
      }),
      links: readLinks(),
    }
    const text = JSON.stringify(next)
    if (text === read.current) return
    read.current = text
    setViews(next)
  }, [])

  // After a render that can show other views, so the views of a new route
  // are in the tree at once. Not after the render of its own `setViews`:
  // while a scroll moves the views, each read differs, and that loop ran
  // until React stopped it with "Maximum update depth exceeded".
  useEffect(refresh, [
    refresh,
    route,
    appScheme,
    colorScheme,
    insets,
    width,
    height,
  ])

  // After each commit of the app: a view that mounts later on the same
  // route, such as a sheet or a menu, doesn't render the probe.
  useEffect(() => afterCommits(refresh, COMMIT_READ_MS), [refresh])

  const label = encodeProbeReport({
    insets: insets ?? undefined,
    window: { width, height },
    scale,
    direction: I18nManager.isRTL ? 'rtl' : 'ltr',
    colorScheme:
      appScheme ??
      (colorScheme === 'light' || colorScheme === 'dark'
        ? colorScheme
        : undefined),
    route,
    hitSlops: views.hitSlops?.hitSlops,
    origin: views.hitSlops?.origin,
    hitSlopsCut: views.hitSlops?.cut,
    links: views.links?.links,
    linksCut: views.links?.cut,
    seeThrough: views.hitSlops?.seeThrough,
    turned: views.hitSlops?.turned,
    turnedCut: views.hitSlops?.turnedCut,
    pressables: views.hitSlops?.pressables,
    pressablesCut: views.hitSlops?.pressablesCut,
    scrolls: views.hitSlops?.scrolls,
  })

  // No `accessible` prop: with it, the view is an accessibility element on
  // iOS, and VoiceOver reads the report aloud. Without it, XCUITest still
  // gives the label, and a screen reader skips the view.
  return (
    <View
      ref={keepWebBox}
      accessibilityLabel={label}
      importantForAccessibility="no"
      collapsable={false}
      style={styles.probe}
    />
  )
}

const styles = StyleSheet.create({
  // uiautomator leaves a node out of its dump when the user can't see it: an
  // empty frame, alpha 0, or a hidden parent. So the view is 1 × 1, and it
  // draws nothing because it has no background.
  probe: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: 1,
    height: 1,
    pointerEvents: 'none',
  },
})
