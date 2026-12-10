import { Platform, Pressable, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { sideInsets } from './patterns'

// On the web a view with `href` renders as a link. React Native's types
// have no `href`, and a native view has no use for it.
const LINK = Platform.OS === 'web' ? ({ href: '/link-button' } as object) : {}

// Two links. "Open the map" is a button of 48 dp around one line of text,
// as a router's link around a button renders on the web: Safari's tree
// gives it the frame of its text, so loupe takes its box from the probe.
// "Small link" is a link whose box is its text: a finding in each browser.
export function LinkButtonScreen() {
  const insets = useSafeAreaInsets()
  const sides = sideInsets(insets)
  return (
    <View
      style={[
        styles.page,
        {
          paddingTop: insets.top + 16,
          paddingLeft: sides.left + 16,
          paddingRight: sides.right + 16,
        },
      ]}
    >
      <Text testID="caption">link button</Text>
      <Pressable
        testID="map-link"
        accessibilityRole="link"
        {...LINK}
        style={styles.button}
      >
        <Text style={styles.buttonText}>Open the map</Text>
      </Pressable>
      <Text
        testID="small-link"
        accessibilityRole="link"
        {...LINK}
        style={styles.small}
      >
        Small link
      </Text>
    </View>
  )
}

const styles = StyleSheet.create({
  page: { flex: 1, gap: 24, backgroundColor: '#ffffff' },
  button: {
    alignSelf: 'flex-start',
    justifyContent: 'center',
    height: 48,
    paddingHorizontal: 24,
    borderWidth: 1,
    borderColor: '#1d1d1f',
    borderRadius: 24,
  },
  buttonText: { fontSize: 16 },
  // Its box hugs its text, as a link in a sentence.
  small: { alignSelf: 'flex-start', fontSize: 14 },
})
