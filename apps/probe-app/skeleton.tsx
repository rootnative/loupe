import { useEffect, useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { sideInsets } from './patterns'

/** How long the data takes, in ms: longer than the still wait of a sweep. */
const LOAD_MS = 6000

// A screen that waits for its data behind a still skeleton, then shows a
// button of 24 dp. A check of the skeleton passes; the loaded screen fails
// touch-target on the button.
export function SkeletonScreen() {
  const insets = useSafeAreaInsets()
  const sides = sideInsets(insets)
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    const timer = setTimeout(() => setLoaded(true), LOAD_MS)
    return () => clearTimeout(timer)
  }, [])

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
      <Text testID="skeleton-title">Skeleton</Text>
      {loaded ? (
        <Pressable
          testID="loaded-button"
          accessibilityRole="button"
          accessibilityLabel="Loaded button"
          onPress={() => {}}
          style={styles.loaded}
        />
      ) : (
        <View style={styles.bar} />
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  page: { flex: 1, gap: 16, backgroundColor: '#ffffff' },
  bar: { height: 24, borderRadius: 4, backgroundColor: '#e5e5ea' },
  loaded: { width: 24, height: 24, backgroundColor: '#1d1d1f' },
})
