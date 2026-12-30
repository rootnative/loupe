import { type Selector } from '../core/element'
import { LoupeError } from '../core/errors'
import { isExpoGoOverlay, type UiNode } from '../core/ui'
import { type Platform } from '../core/units'

/** The package of Expo Go on Android. */
export const EXPO_GO = 'host.exp.exponent'

/** The bundle id of Expo Go on iOS. */
export const EXPO_GO_IOS = 'host.exp.Exponent'

/** Expo Go on each platform. */
export const expoGoOf = (platform: Platform): string =>
  platform === 'ios' ? EXPO_GO_IOS : EXPO_GO

/** A screen of Expo Go that hides the app. */
export type ExpoGoScreen = 'onboarding' | 'dev-menu' | 'loading'

/** The button that closes each Expo Go sheet, as an agent taps it. */
export const CLOSE_BUTTON: Readonly<
  Record<Exclude<ExpoGoScreen, 'loading'>, Selector>
> = {
  onboarding: { by: 'text', value: 'Continue' },
  'dev-menu': { by: 'label', value: 'Close' },
}

function* eachNode(nodes: readonly UiNode[]): Generator<UiNode> {
  for (const node of nodes) {
    yield node
    yield* eachNode(node.children ?? [])
  }
}

/**
 * The Expo Go screen in a tree (round 10): the onboarding sheet of the first
 * open ("Continue" under the intro of the developer menu), the developer
 * menu ("Go home" and "Close"), or the loading screen (Expo Go's progress
 * bar on Android, "Opening project..." on iOS in round 11). While one
 * shows, the tree has none of the app.
 */
export function expoGoScreenOf(
  nodes: readonly UiNode[],
): ExpoGoScreen | undefined {
  const all = [...eachNode(nodes)]
  const has = (test: (node: UiNode) => boolean) => all.some(test)
  if (
    has((node) => node.text === 'Continue') &&
    has((node) => node.text?.startsWith('This is the developer menu') === true)
  ) {
    return 'onboarding'
  }
  if (
    has((node) => node.text === 'Go home') &&
    has((node) => node.label === 'Close')
  ) {
    return 'dev-menu'
  }
  if (
    has((node) => node.id === 'host.exp.exponent:id/progressBar') ||
    has((node) => node.text === 'Opening project...')
  ) {
    return 'loading'
  }
  return undefined
}

/** The name of the activity that shows Expo Go's error page on Android. */
export const ERROR_ACTIVITY = 'ErrorActivity'

/** What Expo Go's error page says. */
export interface ExpoGoError {
  /** Its header and its message. Left out when loupe finds none. */
  text?: string
  /**
   * False when the page shows its text and no reload button: Expo Go leaves
   * the button out for an error that a new try can't pass.
   */
  canRetry: boolean
}

/** The most characters of the error page that a message quotes. */
const ERROR_TEXT_LIMIT = 500

/** The texts as one line, cut at the limit. Undefined for none. */
function errorText(texts: readonly (string | undefined)[]): string | undefined {
  const text = texts.filter(Boolean).join(' ').replace(/\s+/g, ' ').trim()
  if (!text) return undefined
  return text.length > ERROR_TEXT_LIMIT
    ? `${text.slice(0, ERROR_TEXT_LIMIT)}…`
    : text
}

/** Reads Expo Go's error page on Android by the ids of its layout (SDK 58). */
export function expoGoErrorOf(nodes: readonly UiNode[]): ExpoGoError {
  const all = [...eachNode(nodes)]
  const byId = (id: string) =>
    all.find((node) => node.id === `${EXPO_GO}:id/${id}`)
  const text = errorText([
    byId('error_header')?.text,
    byId('error_message')?.text,
  ])
  return {
    ...(text && { text }),
    canRetry: !text || byId('reload_button') !== undefined,
  }
}

/** The titles of Expo Go's error page on iOS. */
const ERROR_TITLE =
  /^(There was a problem (loading|running) .+\.|(Project|This Snack) is incompatible with (this version of )?Expo Go)$/s

/**
 * Reads Expo Go's error page on iOS, or gives undefined for another screen.
 * The page is in Expo Go's own window, with no id: loupe knows it by its
 * title and its "Go home" button (SDK 57 and 58). An app can have such a
 * button too, so the button alone says nothing.
 */
export function expoGoErrorIos(
  nodes: readonly UiNode[],
): ExpoGoError | undefined {
  const all = [...eachNode(nodes)]
  const hasButton = (label: string) =>
    all.some((node) => node.type === 'button' && node.label === label)
  const title = all.findIndex(({ text }) => ERROR_TITLE.test(text ?? ''))
  if (title === -1 || !hasButton('Go home')) return undefined
  const text = errorText(
    all
      .slice(title)
      .map((node) => node.text)
      .filter((each) => each !== 'Try again' && each !== 'Go home'),
  )
  return { ...(text && { text }), canRetry: hasButton('Try again') }
}

/** The error page as the last thing that loupe saw. */
export const describeError = ({ text }: ExpoGoError): string =>
  `Expo Go's error page${text ? `: ${JSON.stringify(text)}` : ''}`

/** The error for an error page that a new start of Expo Go doesn't pass. */
export function expoGoFailed(
  link: string,
  { text }: ExpoGoError,
  startedAgain: boolean,
): LoupeError {
  const says = text
    ? `: ${JSON.stringify(text)}.`
    : ', and loupe finds no text on it. Take a screenshot to see it.'
  const again = startedAgain
    ? ` loupe stopped Expo Go and opened ${link} again, and the page came back.`
    : ''
  return new LoupeError(
    'tool_failed',
    `Expo Go shows its error page, not the app${says}${again} Read the log of Metro for the cause.`,
  )
}

/**
 * True when the tree has an element that a person can read or use: text, a
 * label or a touch, with an area. Expo Go's own overlay (the "Tools"
 * button) doesn't count. The loading screen has none, also while it shows
 * no progress bar. On iOS, after a restart, Expo Go shows a blank screen
 * whose tree holds one hidden text, the app's name (M3.12): with
 * `appName`, a text that is only that name doesn't count.
 */
export function hasAppContent(
  nodes: readonly UiNode[],
  platform: Platform,
  appName?: string,
): boolean {
  return nodes.some(
    (node) =>
      !isExpoGoOverlay(node, expoGoOf(platform), platform) &&
      (((node.text || node.label || node.clickable || node.longClickable) &&
        !onlyName(node, appName) &&
        node.frame.width > 0 &&
        node.frame.height > 0) ||
        hasAppContent(node.children ?? [], platform, appName)),
  )
}

/** A text that is the app's name and nothing more, with no touch. */
function onlyName(node: UiNode, name: string | undefined): boolean {
  return (
    name !== undefined &&
    node.text === name &&
    (node.label === undefined || node.label === name) &&
    !node.clickable &&
    !node.longClickable
  )
}

/**
 * The link that opens the app in Expo Go on 127.0.0.1, through `adb
 * reverse` of the port: `exp://127.0.0.1:8081/--/settings` for `settings`.
 */
export function expoLink(port: number, route = '/'): string {
  const path = route.replace(/^\/+/, '')
  return path ? `exp://127.0.0.1:${port}/--/${path}` : `exp://127.0.0.1:${port}`
}

const majorOf = (version: string): string => version.split('.')[0] ?? ''

/**
 * A warning when Expo Go isn't for the SDK of the app. Expo Go runs one
 * SDK, and shows an error for an app on another one.
 */
export function sdkWarning(
  expoGo: string | undefined,
  sdk: string | undefined,
): string | undefined {
  if (!expoGo || !sdk || majorOf(expoGo) === majorOf(sdk)) return undefined
  return `Expo Go ${expoGo} is for SDK ${majorOf(expoGo)}, and the app is on SDK ${sdk}, so Expo Go shows an error, not the app. Ask the user to install the Expo Go of SDK ${majorOf(sdk)}: press "a" in "npx expo start".`
}

/**
 * What to do when the app kept another route: start it again on the route,
 * or, after loupe did that, look at where the app sends the link.
 */
export function otherRouteAdvice(
  otherRoute: string | undefined,
  route: string | undefined,
  restartedFrom: string | undefined,
): string {
  if (otherRoute === undefined) return ''
  return restartedFrom === undefined
    ? ` A link doesn't always move an app that is open on another route: run loupe expo-reload --route ${route ?? '/'}, which starts the app again on that route.`
    : ` loupe stopped Expo Go and opened the link again, and the app still showed ${otherRoute}: the app can send this link to another route.`
}
