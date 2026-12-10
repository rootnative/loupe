/**
 * The app reports its state in the accessibility label of one hidden view:
 * this prefix, then the report as JSON. loupe finds the label in the UI tree
 * it already reads, so the report needs no network and no port.
 */
export const PROBE_PREFIX = 'loupe:'

/** Goes up when a field changes its meaning, so loupe can refuse an old app. */
export const PROBE_FORMAT = 1

export interface ProbeInsets {
  top: number
  right: number
  bottom: number
  left: number
}

/**
 * The hitSlop of one view, with the names that loupe matches to an element
 * of the UI tree. The UI tree doesn't show hitSlop.
 */
export interface ProbeHitSlop {
  /** `testID`, else `nativeID`. */
  id?: string
  /** `accessibilityLabel`, else `aria-label`. */
  label?: string
  /** The text inside the view: iOS gives it as the label of a view with none. */
  text?: string
  slop: ProbeInsets
}

/**
 * The box of one link on a web page, in CSS px, with the names that loupe
 * matches to an element of the UI tree. Safari's tree gives a link the frame
 * of its text, not of its box.
 */
export interface ProbeLink {
  /** `aria-label`. */
  label?: string
  /** The text inside the link. */
  text?: string
  width: number
  height: number
}

/** Sizes are in pt on iOS and in dp on Android. */
export interface ProbeReport {
  /**
   * The safe-area insets of the current orientation. Left out when the probe
   * has no `SafeAreaProvider` above it.
   */
  insets?: ProbeInsets
  window: { width: number; height: number }
  /** Pixels per pt or dp. */
  scale: number
  direction: 'ltr' | 'rtl'
  /** Left out when the system gives no colour scheme. */
  colorScheme?: 'light' | 'dark'
  /** The current route, when the app passes it. */
  route?: string
  /** The views with a hitSlop. Left out when the probe can't read them. */
  hitSlops?: ProbeHitSlop[]
  /**
   * True when `hitSlops` stopped at its limit, so a view with a hitSlop can
   * be missing. Left out otherwise.
   */
  hitSlopsCut?: boolean
  /** The links of a web page. Left out of a native app. */
  links?: ProbeLink[]
  /**
   * True when `links` stopped at its limit, so a link can be missing. Left
   * out otherwise.
   */
  linksCut?: boolean
  /**
   * True when a stack shows a see-through modal in front, such as
   * `transparentModal`: the screen below it stays mounted. Left out
   * otherwise.
   */
  seeThrough?: boolean
}

export function encodeProbeReport(report: ProbeReport): string {
  const {
    insets,
    window,
    scale,
    direction,
    colorScheme,
    route,
    hitSlops,
    hitSlopsCut,
    links,
    linksCut,
    seeThrough,
  } = report

  // The fields are named one by one. A caller can pass a larger object, and
  // the label must carry nothing else from the app.
  return (
    PROBE_PREFIX +
    JSON.stringify({
      v: PROBE_FORMAT,
      insets: insets && {
        top: insets.top,
        right: insets.right,
        bottom: insets.bottom,
        left: insets.left,
      },
      window: { width: window.width, height: window.height },
      scale,
      direction,
      colorScheme,
      route,
      hitSlops: hitSlops?.map(({ id, label, text, slop }) => ({
        id,
        label,
        text,
        slop: {
          top: slop.top,
          right: slop.right,
          bottom: slop.bottom,
          left: slop.left,
        },
      })),
      hitSlopsCut: hitSlopsCut === true ? true : undefined,
      links: links?.map(({ label, text, width, height }) => ({
        label,
        text,
        width,
        height,
      })),
      linksCut: linksCut === true ? true : undefined,
      seeThrough: seeThrough === true ? true : undefined,
    })
  )
}
