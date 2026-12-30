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
 * A view's place in the app's window, in pt on iOS and in dp on Android;
 * on the web, in CSS px of the browser's view.
 */
export interface ProbeFrame {
  x: number
  y: number
  width: number
  height: number
}

/** One view, with the names that loupe matches to an element of the UI tree. */
export interface ProbeView {
  /** `testID`, else `nativeID`. */
  id?: string
  /** `accessibilityLabel`, else `aria-label`. */
  label?: string
  /** The text inside the view: iOS gives it as the label of a view with none. */
  text?: string
  /**
   * The view's frame, so loupe can tell apart views with the same name.
   * Left out when the probe can't measure it at once.
   */
  frame?: ProbeFrame
}

/**
 * The hitSlop of one view. The UI tree doesn't show hitSlop. For a text input
 * in a pressable that takes the press for it, `slop` reaches to the edges of
 * that pressable.
 */
export interface ProbeHitSlop extends ProbeView {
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

/**
 * One of the lowest views in a scroll view, by one name that no other view
 * in it has.
 */
export interface ProbeLastView {
  /** `testID`. */
  id?: string
  /** `accessibilityLabel`, else `aria-label`. */
  label?: string
  /** The text of a `Text`. */
  text?: string
  height: number
  /** From the bottom of the view to the end of the content. */
  below: number
}

/**
 * A scroll view along y whose content is higher than it. The Android tree
 * gives no scroll position. `below` stays the same while the view scrolls,
 * so loupe finds one of the `last` views on the screen, and knows from it
 * where the content ends.
 */
export interface ProbeScroll {
  frame: ProbeFrame
  /** The lowest one first. */
  last: ProbeLastView[]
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
   * The probe's own place in the window, in the unit of each hitSlop's
   * `frame`: loupe finds the probe on the screen, and moves each frame by
   * the same step. Left out when the probe can't measure itself.
   */
  origin?: { x: number; y: number }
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
  /**
   * The views in a turned view: one with a `rotate`, a `skew` or a `matrix`
   * in its `transform`, which turns the views in it too. The UI tree gives
   * each of them the box around it, which can be larger than the view. Left
   * out when there is none, or when the probe can't read them.
   */
  turned?: ProbeView[]
  /**
   * True when `turned` stopped at its limit, so a view in a turned view can
   * be missing. Left out otherwise.
   */
  turnedCut?: boolean
  /**
   * On iOS: the views that take a press, where iOS doesn't show it: a tab, a
   * radio button, a checkbox, or a `Pressable` with no role. Empty when there
   * is none. Left out on Android and on the web, and when the probe can't
   * read the views.
   */
  pressables?: ProbeView[]
  /**
   * True when `pressables` stopped at its limit, so a view that takes a
   * press can be missing. Left out otherwise.
   */
  pressablesCut?: boolean
  /**
   * On Android: the scroll views that show. Left out when there is none, on
   * iOS and on the web, and when the probe can't measure the views.
   */
  scrolls?: ProbeScroll[]
}

function onlyView({ id, label, text, frame }: ProbeView): ProbeView {
  return {
    id,
    label,
    text,
    frame: frame && {
      x: frame.x,
      y: frame.y,
      width: frame.width,
      height: frame.height,
    },
  }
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
    origin,
    hitSlopsCut,
    links,
    linksCut,
    seeThrough,
    turned,
    turnedCut,
    pressables,
    pressablesCut,
    scrolls,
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
      hitSlops: hitSlops?.map(({ id, label, text, slop, frame }) => ({
        id,
        label,
        text,
        slop: {
          top: slop.top,
          right: slop.right,
          bottom: slop.bottom,
          left: slop.left,
        },
        frame: frame && {
          x: frame.x,
          y: frame.y,
          width: frame.width,
          height: frame.height,
        },
      })),
      origin: origin && { x: origin.x, y: origin.y },
      hitSlopsCut: hitSlopsCut === true ? true : undefined,
      links: links?.map(({ label, text, width, height }) => ({
        label,
        text,
        width,
        height,
      })),
      linksCut: linksCut === true ? true : undefined,
      seeThrough: seeThrough === true ? true : undefined,
      turned: turned?.map(onlyView),
      turnedCut: turnedCut === true ? true : undefined,
      pressables: pressables?.map(onlyView),
      pressablesCut: pressablesCut === true ? true : undefined,
      scrolls: scrolls?.map(({ frame, last }) => ({
        frame: {
          x: frame.x,
          y: frame.y,
          width: frame.width,
          height: frame.height,
        },
        last: last.map(({ id, label, text, height, below }) => ({
          id,
          label,
          text,
          height,
          below,
        })),
      })),
    })
  )
}
