import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { sideInsets } from './patterns'

// Three buttons that the tree gives as too small. The 40 dp one has a 4 dp
// hitSlop on each side, as an icon button often has, and the 32 dp one an
// 8 dp hitSlop, as a chip has: a finger gets 48 dp from each. The tree
// doesn't show the hitSlop; the probe reports it. The 24 dp one has none.
export function SlopScreen() {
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
      <Text testID="slop-caption">Slop</Text>
      <View style={styles.row}>
        <Pressable
          testID="slop-button"
          accessibilityRole="button"
          accessibilityLabel="Slop button"
          hitSlop={4}
          onPress={() => {}}
          style={[styles.button, styles.slop]}
        />
        <Pressable
          testID="chip-button"
          accessibilityRole="button"
          accessibilityLabel="Chip button"
          hitSlop={8}
          onPress={() => {}}
          style={[styles.button, styles.chip]}
        />
        <Pressable
          testID="small-button"
          accessibilityRole="button"
          accessibilityLabel="Small button"
          onPress={() => {}}
          style={[styles.button, styles.small]}
        />
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  page: { flex: 1, gap: 24, backgroundColor: '#ffffff' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 48 },
  button: { backgroundColor: '#1d1d1f' },
  slop: { width: 40, height: 40 },
  chip: { width: 32, height: 32 },
  small: { width: 24, height: 24 },
})
