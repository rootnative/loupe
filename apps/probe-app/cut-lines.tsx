import { StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { sideInsets } from './patterns'

// Two texts that the screen cuts at the top or the bottom of a line: one in
// a box of its own that is lower than its line, and one in a view that clips
// it. Then two that show whole: one that runs past a view that doesn't clip
// it, and one plain line.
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
    </View>
  )
}

const styles = StyleSheet.create({
  page: { flex: 1, gap: 32, backgroundColor: '#ffffff' },
  line: { width: 208, fontSize: 24, color: '#1d1d1f' },
  low: { height: 16 },
  box: { width: 208, height: 16 },
  clip: { overflow: 'hidden' },
})
