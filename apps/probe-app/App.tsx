import { LoupeProbe } from '@rootnative/loupe-probe'
import { useEffect, useState } from 'react'
import {
  AppState,
  Linking,
  StyleSheet,
  Text,
  useColorScheme,
  View,
} from 'react-native'
import {
  SafeAreaProvider,
  useSafeAreaInsets,
} from 'react-native-safe-area-context'
import { CutLinesScreen } from './cut-lines'
import { CutTextScreen } from './cut-text'
import { DocumentScrollScreen } from './document-scroll'
import { FieldsScreen } from './fields'
import { LinkButtonScreen } from './link-button'
import { OverlayScreen } from './overlay'
import { PatternScreen, patternOf } from './patterns'
import { PressesScreen } from './presses'
import { ProbeChannelsScreen } from './probe-channels'
import { RtlScreen } from './rtl'
import { ScrollScreen, scrollVariantOf } from './scroll'
import { ScrollEndScreen, scrollEndVariantOf } from './scroll-end'
import { SheetsScreen } from './sheets'
import { SkeletonScreen } from './skeleton'
import { SlopScreen } from './slop'
import { StepsScreen } from './steps'

/**
 * The route of a link: `exp://127.0.0.1:8081/--/inset/defect` in Expo Go,
 * `loupeprobe://inset/defect` in an installed build and
 * `http://localhost:8081/inset/defect` on the web give `/inset/defect`. A
 * link with no path gives `/`.
 */
function routeOf(url: string | null | undefined): string {
  const path = pathOf(url ?? '').split(/[?#]/)[0] ?? ''
  return `/${path.replace(/^\/+|\/+$/g, '')}`
}

// In an Expo Go link the host and the port are Metro's, and the route comes
// after `/--/`. In the link of an installed build, all after the scheme is
// the route. On the web, the route is the page's path, after the host.
function pathOf(url: string): string {
  const expo = url.indexOf('/--/')
  if (expo !== -1) return url.slice(expo + 4)
  const scheme = url.indexOf('://')
  if (scheme === -1 || /^exps?$/.test(url.slice(0, scheme))) return ''
  const rest = url.slice(scheme + 3)
  if (!/^https?$/.test(url.slice(0, scheme))) return rest
  const path = rest.indexOf('/')
  return path === -1 ? '' : rest.slice(path + 1)
}

/**
 * The route of the link that opened the app, and of each link after it, and
 * the count of those later links.
 */
function useRoute(): { route: string; links: number } {
  const [route, setRoute] = useState('/')
  const [links, setLinks] = useState(0)
  useEffect(() => {
    void Linking.getInitialURL().then((url) => setRoute(routeOf(url)))
    const subscription = Linking.addEventListener('url', ({ url }) => {
      setRoute(routeOf(url))
      setLinks((count) => count + 1)
    })
    return () => subscription.remove()
  }, [])
  return { route, links }
}

/** Each AppState of this run of the bundle, from the first one. */
function useAppStates(): string[] {
  const [states, setStates] = useState<string[]>([
    AppState.currentState ?? 'unknown',
  ])
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) =>
      setStates((all) => [...all, state]),
    )
    return () => subscription.remove()
  }, [])
  return states
}

// A new id for each run of the bundle: a reload gives another one.
const RUN = Math.random().toString(36).slice(2, 8)

export default function App() {
  const { route, links } = useRoute()
  const states = useAppStates()
  const pattern = patternOf(route)
  const scroll = scrollVariantOf(route)
  const scrollEnd = scrollEndVariantOf(route)
  let screen = <Screen />
  if (pattern) screen = <PatternScreen {...pattern} />
  if (scroll) screen = <ScrollScreen variant={scroll} />
  // The key starts each variant at its top.
  if (scrollEnd) {
    screen = <ScrollEndScreen key={scrollEnd} variant={scrollEnd} />
  }
  if (route === '/appstate') {
    screen = <AppStateScreen states={states} links={links} />
  }
  if (route === '/sheets') screen = <SheetsScreen />
  if (route === '/overlay') screen = <OverlayScreen />
  if (route === '/slop') screen = <SlopScreen />
  if (route === '/steps') screen = <StepsScreen />
  if (route === '/skeleton') screen = <SkeletonScreen />
  if (route === '/presses') screen = <PressesScreen />
  if (route === '/fields') screen = <FieldsScreen />
  if (route === '/cut-text') screen = <CutTextScreen />
  if (route === '/cut-lines') screen = <CutLinesScreen />
  if (route === '/probe-channels') screen = <ProbeChannelsScreen />
  if (route === '/rtl') screen = <RtlScreen />
  if (route === '/document-scroll') screen = <DocumentScrollScreen />
  if (route === '/link-button') screen = <LinkButtonScreen />
  return (
    <SafeAreaProvider>
      {screen}
      <LoupeProbe route={route} />
    </SafeAreaProvider>
  )
}

// What the app saw while it went to the background and came back: the run
// (the same one, or a reload), each AppState, and the links after the first.
function AppStateScreen({
  states,
  links,
}: {
  states: readonly string[]
  links: number
}) {
  return (
    <View style={styles.appState}>
      <Text testID="run" style={styles.text}>{`run ${RUN}`}</Text>
      <Text testID="app-states" style={styles.text}>
        {states.join(' ')}
      </Text>
      <Text testID="links" style={styles.text}>{`links ${links}`}</Text>
    </View>
  )
}

// The panel fills the safe area that the app gets. So a screenshot shows the
// insets in the outer colour, and the dump gives the panel's bounds under its
// label.
function Screen() {
  const { top, right, bottom, left } = useSafeAreaInsets()
  const dark = useColorScheme() === 'dark'
  const textStyle = [styles.text, dark && styles.textDark]

  return (
    <View style={[styles.screen, dark && styles.screenDark]}>
      <View
        accessibilityLabel="safe area"
        style={[
          styles.panel,
          dark && styles.panelDark,
          { top, right, bottom, left },
        ]}
      >
        <Text style={textStyle}>Probe app</Text>
        <Text style={textStyle}>
          {`Insets: top ${top}, right ${right}, bottom ${bottom}, left ${left}`}
        </Text>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#e76f51' },
  screenDark: { backgroundColor: '#7a3b2e' },
  panel: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#ffffff',
  },
  panelDark: { backgroundColor: '#1d1d1f' },
  appState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#ffffff',
  },
  text: { fontSize: 16, color: '#1d1d1f' },
  textDark: { color: '#ffffff' },
})
