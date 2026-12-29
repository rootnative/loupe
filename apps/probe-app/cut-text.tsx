import { StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { sideInsets } from './patterns'

const LONG = 'Buy 40 shares of the sample company at 500 rupees each'

// Five texts that the screen cuts with a "…": the last one is in a card that
// is one element, so on iOS the tree has only the card. Then four that show
// whole: one with a "…" of its own, a version, whose dots have digits between
// them, and a menu icon, whose dots have no text beside them.
export function CutTextScreen() {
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
      <Text testID="cut-line" numberOfLines={1} style={styles.line}>
        {LONG}
      </Text>
      <Text testID="cut-lines" numberOfLines={2} style={styles.lines}>
        {LONG}
      </Text>
      <View style={styles.dark}>
        <Text testID="cut-dark" numberOfLines={1} style={styles.light}>
          {LONG}
        </Text>
      </View>
      <Text
        testID="cut-middle"
        numberOfLines={1}
        ellipsizeMode="middle"
        style={styles.line}
      >
        {LONG}
      </Text>
      <View testID="card" accessible style={styles.card}>
        <Text testID="cut-in-card" numberOfLines={1} style={styles.line}>
          {LONG}
        </Text>
      </View>
      <Text testID="whole" numberOfLines={1} style={styles.line}>
        Buy 40 shares
      </Text>
      <Text testID="own-dots" numberOfLines={1} style={styles.line}>
        Loading…
      </Text>
      <Text testID="version" numberOfLines={1} style={styles.line}>
        Version 1.2.3.4
      </Text>
      <View
        testID="menu-icon"
        accessible
        accessibilityLabel="Menu"
        style={styles.menu}
      >
        <View style={styles.dot} />
        <View style={styles.dot} />
        <View style={styles.dot} />
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  page: { flex: 1, gap: 12, backgroundColor: '#ffffff' },
  line: { width: 208, fontSize: 16, color: '#1d1d1f' },
  lines: { width: 144, fontSize: 12, color: '#6e6e73' },
  dark: { width: 240, padding: 16, backgroundColor: '#1d1d1f' },
  light: { fontSize: 20, fontWeight: '600', color: '#f5f5f7' },
  card: {
    width: 240,
    padding: 12,
    borderWidth: 1,
    borderRadius: 12,
    borderColor: '#1d1d1f',
  },
  menu: {
    width: 48,
    height: 24,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  dot: { width: 4, height: 4, borderRadius: 2, backgroundColor: '#1d1d1f' },
})
