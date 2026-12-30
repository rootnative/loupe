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

/**
 * The same question over Safari in landscape, as the runner gave it on each
 * side. The root is in landscape, and each node under the window is still in
 * portrait. On the screen, the alert is at (302, 60.67), 270 × 260.
 */
export const landscapeAlert = (side: 'landscape-left' | 'landscape-right') => {
  const [left, once, always, never] =
    side === 'landscape-left'
      ? [81.33, 170, 125.67, 81.33]
      : [60.67, 188, 232.33, 276.67]
  const turned = (label: string, x: number) =>
    node('button', [x, 302, 44, 270], { label })
  return node('application', [0, 0, 874, 402], {
    children: [
      node('window', SCREEN, {
        children: [
          node('other', SCREEN, {
            children: [
              node('alert', [left, 302, 260, 270], {
                label: 'Allow “Safari” to use your location?',
                children: [
                  turned('Allow Once', once),
                  turned('Allow While Using App', always),
                  turned('Don’t Allow', never),
                ],
              }),
            ],
          }),
        ],
      }),
    ],
  })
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
