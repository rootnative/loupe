import {
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { scrollDocumentTo, useDocumentScroll } from './document-shell'
import { sideInsets } from './patterns'

const ROW_HEIGHT = 48

// Rows 4 windows tall in a document that scrolls. On the web, "Scroll the
// page" scrolls the document 2 windows down, the same in each browser. On
// Android and iOS it's a long page that doesn't scroll.
export function DocumentScrollScreen() {
  useDocumentScroll()
  const insets = useSafeAreaInsets()
  const sides = sideInsets(insets)
  const { height } = useWindowDimensions()
  const rows = Math.ceil((4 * height) / ROW_HEIGHT)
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
      <Text testID="caption">document scroll</Text>
      {/* On the web, testID becomes data-testid, which no browser's tree
          gives, and nativeID becomes the HTML id, which Chrome gives as
          the node's id. The smoke taps the button by that id. */}
      <Pressable
        testID="scroll-page"
        nativeID="scroll-page"
        accessibilityRole="button"
        accessibilityLabel="Scroll the page"
        onPress={() => scrollDocumentTo(2 * height)}
        style={styles.row}
      >
        <Text style={styles.text}>Scroll the page</Text>
      </Pressable>
      {Array.from({ length: rows }, (_, index) => (
        <Pressable
          key={index}
          testID={`item-${index + 1}`}
          accessibilityRole="button"
          accessibilityLabel={`Item ${index + 1}`}
          onPress={() => {}}
          style={styles.row}
        >
          <Text style={styles.text}>{`Item ${index + 1}`}</Text>
        </Pressable>
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#ffffff' },
  row: { height: ROW_HEIGHT, justifyContent: 'center' },
  text: { fontSize: 16, color: '#1d1d1f' },
})
