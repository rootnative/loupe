import { useEffect, useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { sideInsets } from './patterns'

/** The pause before each step, in ms: longer than two screenshots apart. */
const STEP_MS = 500
const ROWS = 5

// An entry in steps, with a still pause before each one: five rows, then a
// button of 24 dp. A check in a pause sees part of the screen, and passes;
// the whole screen fails touch-target on the button.
export function StepsScreen() {
  const insets = useSafeAreaInsets()
  const sides = sideInsets(insets)
  const [shown, setShown] = useState(0)

  useEffect(() => {
    if (shown > ROWS) return
    const timer = setTimeout(() => setShown(shown + 1), STEP_MS)
    return () => clearTimeout(timer)
  }, [shown])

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
      <Text testID="steps-title">Steps</Text>
      {Array.from({ length: Math.min(shown, ROWS) }, (_, index) => (
        <Text key={index} testID={`step-${index + 1}`} style={styles.row}>
          {`Step ${index + 1}`}
        </Text>
      ))}
      {shown > ROWS && (
        <Pressable
          testID="late-button"
          accessibilityRole="button"
          accessibilityLabel="Late button"
          onPress={() => {}}
          style={styles.late}
        />
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  page: { flex: 1, gap: 16, backgroundColor: '#ffffff' },
  row: { fontSize: 18 },
  late: { width: 24, height: 24, backgroundColor: '#1d1d1f' },
})
