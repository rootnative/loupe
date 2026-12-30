import { StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { sideInsets } from './patterns'

// Two texts that the screen cuts at the top or the bottom of a line: one in
// a box of its own that is lower than its line, and one in a view that clips
// it. Then one in a view that is lower than its line and doesn't clip:
// Android cuts it as the first one, and iOS can let it run out of the view.
// Then one plain line. Then a figure with no space that is wider than its
// box, so the screen breaks it, and the same figure in a box that holds it.
export function CutLinesScreen() {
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
      <Text testID="cut-own" style={[styles.line, styles.low]}>
        Trade plan
      </Text>
      <View testID="clip-box" style={[styles.box, styles.clip]}>
        <Text testID="cut-parent" style={styles.line}>
          Trade plan
        </Text>
      </View>
      <View testID="spill-box" style={styles.box}>
        <Text testID="spill-parent" style={styles.line}>
          Trade plan
        </Text>
      </View>
      <Text testID="whole-line" style={styles.line}>
        Trade plan
      </Text>
      <Text testID="broken-figure" style={styles.narrow}>
        1,23,456.70
      </Text>
      <Text testID="whole-figure" style={styles.line}>
        1,23,456.70
      </Text>
    </View>
  )
}

const styles = StyleSheet.create({
  page: { flex: 1, gap: 32, backgroundColor: '#ffffff' },
  line: { width: 208, fontSize: 24, color: '#1d1d1f' },
  narrow: { width: 112, fontSize: 24, color: '#1d1d1f' },
  low: { height: 16 },
  box: { width: 208, height: 16 },
  clip: { overflow: 'hidden' },
})
