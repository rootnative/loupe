import { type ComponentRef, useRef } from 'react'
import {
  Keyboard,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  type TextInputProps,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { sideInsets } from './patterns'

// Three inputs of 24 dp, which is too small. Two are in a box of 56 dp that
// focuses them, as many text field components have; the probe reports the
// reach of that box, also for the input with no name. The third has only the
// pressable around the screen, which closes the keyboard, so it stays too
// small.
export function FieldsScreen() {
  const insets = useSafeAreaInsets()
  const sides = sideInsets(insets)
  return (
    <Pressable
      accessible={false}
      focusable={false}
      onPress={Keyboard.dismiss}
      style={[
        styles.page,
        {
          paddingTop: insets.top + 16,
          paddingLeft: sides.left + 16,
          paddingRight: sides.right + 16,
        },
      ]}
    >
      <Text testID="fields-caption">Fields</Text>
      <BoxedField testID="boxed-field" accessibilityLabel="Boxed field" />
      <BoxedField placeholder="No name" />
      <TextInput
        testID="bare-field"
        accessibilityLabel="Bare field"
        style={[styles.input, styles.bare]}
      />
    </Pressable>
  )
}

function BoxedField(props: TextInputProps) {
  const input = useRef<ComponentRef<typeof TextInput>>(null)
  return (
    <Pressable
      accessible={false}
      focusable={false}
      onPress={() => input.current?.focus()}
      style={styles.box}
    >
      <TextInput ref={input} {...props} style={styles.input} />
    </Pressable>
  )
}

const styles = StyleSheet.create({
  page: { flex: 1, gap: 32, backgroundColor: '#ffffff' },
  box: {
    width: 240,
    height: 56,
    justifyContent: 'center',
    paddingHorizontal: 16,
    borderWidth: 1,
    borderColor: '#1d1d1f',
  },
  input: { height: 24, padding: 0, fontSize: 14, color: '#1d1d1f' },
  bare: { width: 208, backgroundColor: '#e5e5ea' },
})
