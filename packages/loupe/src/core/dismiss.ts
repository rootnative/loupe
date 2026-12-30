/**
 * The layers that `dismiss` closes: the keyboard, the "Try out your stylus"
 * sheet of Gboard's stylus mode, a dialog or a modal of the app, an overlay
 * that the app draws in its own window, the system share sheet, the
 * permission dialog, the notification shade (also with the quick settings
 * open), and an "isn't responding" dialog. On iOS, `system-alert`: an alert
 * of iOS itself over the app, for example the "Open in …?" of a link or a
 * permission; `passcode-sheet`: the sheet of iOS that asks for the passcode
 * for an app; Safari's search intro is an `app-dialog` of Safari.
 */
export const LAYERS = [
  'keyboard',
  'stylus-sheet',
  'app-dialog',
  'app-overlay',
  'share-sheet',
  'permission-dialog',
  'notification-shade',
  'not-responding',
  'system-alert',
  'passcode-sheet',
] as const

export type Layer = (typeof LAYERS)[number]

/**
 * How loupe closes a layer. `back`: the Back key. `escape`: the Escape key,
 * for the keyboard in Gboard's stylus mode, where Back also reaches the app.
 * `tap-cancel`: a tap on Cancel in the "Try out your stylus" sheet, which
 * Escape doesn't close. `collapse`: `cmd statusbar collapse`, which closes
 * the shade and the quick settings in one step; Back closes only one level
 * of the quick settings. `tap-wait`: a tap on "Wait" in an "isn't
 * responding" dialog, so the app gets more time. `tap-close`: a tap on
 * "Close app" there, when the dialog shows again after a tap on "Wait". On
 * iOS, `tap-button`: a tap on the button that closes an alert or a sheet
 * (its label is in `label`), and `tap-outside`: a tap above a sheet, beside
 * a popover, or on the scrim of the app's own overlay where no other element
 * is. `cancel-key`: the cancel key of the passcode sheet's keyboard.
 */
export const DISMISS_WAYS = [
  'back',
  'escape',
  'tap-cancel',
  'collapse',
  'tap-wait',
  'tap-close',
  'tap-button',
  'tap-outside',
  'cancel-key',
] as const

export type DismissWay = (typeof DISMISS_WAYS)[number]

/** The most layers that one call closes, with `all`. */
export const MAX_LAYERS = 5

export interface Closed {
  layer: Layer
  /**
   * The label of an `app-overlay`: its scrim or its outside-press region.
   * With `tap-close`, the process that loupe closed.
   * On iOS, the label of the button that loupe tapped.
   */
  label?: string
  way: DismissWay
  /** Milliseconds from the key, command or tap until the layer was gone. */
  ms: number
}

export interface Dismissed {
  /**
   * The package under the layers. Left out when a layer still shows and
   * there was no `app`.
   */
  app?: string
  /** Each layer that loupe closed, from the top. Empty: none was open. */
  closed: Closed[]
  /** The layer that shows now, when loupe stopped before the app. */
  next?: Layer
  warnings?: string[]
}

export interface DismissOptions {
  /** Close each layer, up to `MAX_LAYERS`. Default: only the top one. */
  all?: boolean
  /** Milliseconds to wait for a layer to go. Default: 5000. */
  limit?: number
  /** Milliseconds between two reads. Default: 250. */
  interval?: number
}

export const LAYER_NAMES: Record<Layer, string> = {
  keyboard: 'the keyboard',
  'stylus-sheet': `the keyboard's "Try out your stylus" sheet`,
  'app-dialog': "the app's dialog",
  'app-overlay': "the app's overlay",
  'share-sheet': 'the share sheet',
  'permission-dialog': 'the permission dialog',
  'notification-shade': 'the notification shade',
  'not-responding': `the "isn't responding" dialog`,
  'system-alert': 'the alert of iOS',
  'passcode-sheet': 'the passcode sheet of iOS',
}

export const WAY_NAMES: Record<DismissWay, string> = {
  back: 'with Back',
  escape: 'with Escape',
  'tap-cancel': 'with a tap on Cancel',
  collapse: 'with a status bar collapse',
  'tap-wait': 'with a tap on Wait',
  'tap-close': 'with a tap on Close app',
  'tap-button': 'with a tap on its button',
  'tap-outside': 'with a tap above it',
  'cancel-key': 'with the cancel key of its keyboard',
}

/** For a person, with no capital: `the share sheet`. */
export function describeLayer(layer: Layer): string {
  return LAYER_NAMES[layer]
}

/** For a person: `the share sheet with Back (152 ms)`. */
export function describeClosed({ layer, label, way, ms }: Closed): string {
  const named = label === undefined ? '' : ` "${label}"`
  return `${LAYER_NAMES[layer]}${named} ${WAY_NAMES[way]} (${ms} ms)`
}
