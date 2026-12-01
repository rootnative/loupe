import { useCallback, useContext, useEffect, useRef, useState } from 'react'
import {
  I18nManager,
  StyleSheet,
  useColorScheme,
  useWindowDimensions,
  View,
} from 'react-native'
import { SafeAreaInsetsContext } from 'react-native-safe-area-context'
import { afterCommits } from './commits'
import { readHitSlops, type HitSlopReading } from './hit-slop'
import { encodeProbeReport } from './report'

/**
 * How long after a commit of the app the probe reads the views. A sheet
 * that opens commits many times in a row, and the probe reads once for
 * them; loupe reads the screen later than this after an action.
 */
const COMMIT_READ_MS = 200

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
 * colour scheme and the hitSlop of each view to loupe. Render it once, near
 * the root, inside your `SafeAreaProvider`. It renders nothing unless
 * `__DEV__` is true.
 */
export function LoupeProbe(props: LoupeProbeProps) {
  return __DEV__ ? <Probe {...props} /> : null
}

function Probe({ route, colorScheme: appScheme }: LoupeProbeProps) {
  // Not `useSafeAreaInsets`: it throws with no provider, and a development
  // helper must never crash the app.
  const insets = useContext(SafeAreaInsetsContext)
  const { width, height, scale } = useWindowDimensions()
  const colorScheme = useColorScheme()
  const [hitSlops, setHitSlops] = useState<HitSlopReading>()
  const read = useRef<string>(undefined)

  // The probe renders again only when the views give another answer.
  const refresh = useCallback(() => {
    const next = readHitSlops()
    const text = JSON.stringify(next)
    if (text === read.current) return
    read.current = text
    setHitSlops(next)
  }, [])

  // After each render of the probe, so the views of a new route are in the
  // tree at once.
  useEffect(refresh)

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
    hitSlops: hitSlops?.hitSlops,
    hitSlopsCut: hitSlops?.cut,
  })

  // No `accessible` prop: with it, the view is an accessibility element on
  // iOS, and VoiceOver reads the report aloud. Without it, XCUITest still
  // gives the label, and a screen reader skips the view.
  return (
    <View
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
