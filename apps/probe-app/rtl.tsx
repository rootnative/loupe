import { useState } from 'react'
import { I18nManager, Pressable, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { sideInsets } from './patterns'

// React Native keeps the forceRTL flag on the device, and the app reads it
// at its next start. A recorder taps each button, then reads where the app
// keeps the flag and in which form, so that loupe can write it while the app
// is stopped.
export function RtlScreen() {
  const insets = useSafeAreaInsets()
  const sides = sideInsets(insets)
  const [stored, setStored] = useState('none')
  const store = (rtl: boolean) => {
    I18nManager.forceRTL(rtl)
    setStored(rtl ? 'rtl' : 'ltr')
  }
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
      <Text testID="rtl-now">{`now ${I18nManager.isRTL ? 'rtl' : 'ltr'}`}</Text>
      <Text testID="rtl-stored">{`stored ${stored}`}</Text>
      <Pressable
        testID="force-rtl"
        accessibilityRole="button"
        onPress={() => store(true)}
        style={styles.button}
      >
        <Text style={styles.label}>Force RTL</Text>
      </Pressable>
      <Pressable
        testID="force-ltr"
        accessibilityRole="button"
        onPress={() => store(false)}
        style={styles.button}
      >
        <Text style={styles.label}>Force LTR</Text>
      </Pressable>
    </View>
  )
}

const styles = StyleSheet.create({
  page: { flex: 1, gap: 24, backgroundColor: '#ffffff' },
  button: {
    minHeight: 48,
    justifyContent: 'center',
    paddingHorizontal: 16,
    backgroundColor: '#1d1d1f',
  },
  label: { fontSize: 16, color: '#ffffff' },
})
