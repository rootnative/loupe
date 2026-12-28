import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { sideInsets } from './patterns'

// Presses that the iOS tree doesn't show as one: React Native gives iOS no
// trait for a tab, a radio button or a Pressable with no role. The probe
// reports them. Three are 32 pt high, which is too small, and the first gets
// its name from the text in it. The other two are large enough: one by its
// size, one by its hitSlop.
export function PressesScreen() {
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
      <Text testID="presses-caption">Presses</Text>
      <Pressable
        testID="small-tab"
        role="tab"
        accessibilityState={{ selected: true }}
        onPress={() => {}}
        style={[styles.press, styles.small]}
      >
        <Text style={styles.name}>Small tab</Text>
      </Pressable>
      <Pressable
        testID="small-radio"
        accessibilityRole="radio"
        accessibilityLabel="Small radio"
        onPress={() => {}}
        style={[styles.press, styles.small]}
      />
      <Pressable
        testID="small-plain"
        accessibilityLabel="Small plain"
        onPress={() => {}}
        style={[styles.press, styles.small]}
      />
      <Pressable
        testID="slop-tab"
        role="tab"
        accessibilityLabel="Slop tab"
        hitSlop={8}
        onPress={() => {}}
        style={[styles.press, styles.small]}
      />
      <Pressable
        testID="large-tab"
        role="tab"
        accessibilityLabel="Large tab"
        onPress={() => {}}
        style={[styles.press, styles.large]}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  page: {
    flex: 1,
    alignItems: 'flex-start',
    gap: 32,
    backgroundColor: '#ffffff',
  },
  press: {
    width: 120,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#1d1d1f',
  },
  small: { height: 32 },
  large: { height: 48 },
  name: { fontSize: 14, color: '#ffffff' },
})
