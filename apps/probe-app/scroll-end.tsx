import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { sideInsets } from './patterns'

const ROW_HEIGHT = 56

export const SCROLL_END_VARIANTS = ['defect', 'fixed'] as const

export type ScrollEndVariant = (typeof SCROLL_END_VARIANTS)[number]

/** The variant of a route such as /scroll-end/defect. */
export function scrollEndVariantOf(
  route: string,
): ScrollEndVariant | undefined {
  const [, name, variant] = route.split('/')
  return name === 'scroll-end' &&
    (SCROLL_END_VARIANTS as readonly string[]).includes(variant ?? '')
    ? (variant as ScrollEndVariant)
    : undefined
}

// A page that scrolls under the system bars, with a button at its end.
// Defect: the content has no padding at its end, so the button rests under
// the bottom bar, and no scroll brings it out. The fixed one has the bottom
// inset as padding.
export function ScrollEndScreen({ variant }: { variant: ScrollEndVariant }) {
  const insets = useSafeAreaInsets()
  const { height } = useWindowDimensions()
  const rows = Math.ceil(height / ROW_HEIGHT)
  return (
    <ScrollView
      testID="page"
      style={styles.page}
      contentInsetAdjustmentBehavior="never"
      contentContainerStyle={{
        ...sideInsets(insets),
        paddingTop: insets.top,
        paddingBottom: variant === 'defect' ? 0 : insets.bottom + 16,
      }}
    >
      {Array.from({ length: rows }, (_, index) => (
        <Text key={index} testID={`row-${index + 1}`} style={styles.row}>
          {`Row ${index + 1}`}
        </Text>
      ))}
      <Pressable
        testID="last-button"
        accessibilityLabel="Last button"
        accessibilityRole="button"
        onPress={() => {}}
        style={styles.last}
      />
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#ffffff' },
  row: {
    height: ROW_HEIGHT,
    paddingHorizontal: 16,
    fontSize: 16,
    textAlignVertical: 'center',
    color: '#1d1d1f',
  },
  last: { height: 56, marginHorizontal: 16, backgroundColor: '#1d1d1f' },
})
