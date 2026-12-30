/** Trees of Springboard with what iOS shows over an app, for the tests. */
const node = (
  type: string,
  [x, y, width, height]: [number, number, number, number],
  rest: object = {},
) => ({ type, frame: { x, y, width, height }, ...rest })

const SCREEN: [number, number, number, number] = [0, 0, 402, 874]

const springboard = (...children: object[]) =>
  node('application', SCREEN, {
    label: ' ',
    children: [node('window', SCREEN, { children })],
  })

const button = (label: string, y: number) =>
  node('button', [66, y, 270, 44], { label })

/**
 * The question of iOS for the location over Safari: the nodes with a name and
 * their scroll views, as the runner gave them (iPhone 16 Pro, iOS 18.6).
 */
export const locationAlert = () => {
  const label = 'Allow “Safari” to use your location?'
  return springboard(
    node('alert', [66, 321, 270, 260], {
      label,
      children: [
        node('scrollView', [66, 321, 270, 127], {
          children: [node('staticText', [82, 339, 238, 50], { label })],
        }),
        node('scrollView', [66, 448, 270, 133], {
          children: [
            button('Allow Once', 448),
            button('Allow While Using App', 493),
            button('Don’t Allow', 537),
          ],
        }),
      ],
    }),
  )
}

/** The passcode sheet over Expo Go. Its keyboard isn't in the tree. */
export const passcodeSheet = () =>
  springboard(
    node('other', SCREEN, {
      identifier: 'authentication_ui',
      children: [
        node('staticText', [20, 179, 362, 26], {
          label: 'Enter iPhone Passcode for “Expo Go”',
        }),
        node('secureTextField', [44, 241, 314, 38], {
          label: 'Passcode field',
          value: '',
        }),
      ],
    }),
  )
