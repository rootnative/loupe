import { describe, expect, it } from 'vitest'
import { routeOfLink } from './link'

describe('routeOfLink', () => {
  it.each([
    ['exp://127.0.0.1:8081/--/centred/defect', '/centred/defect'],
    ['exp://127.0.0.1:8081/--/settings?tab=1', '/settings'],
    ['exp://127.0.0.1:8081', '/'],
    ['exps://u.expo.dev/abc/--/home/', '/home'],
  ])('gives the route of the Expo Go link %s', (link, route) => {
    expect(routeOfLink(link)).toBe(route)
  })

  it.each([
    ['loupeprobe://inset/defect', '/inset/defect'],
    ['loupeprobe://', '/'],
    ['loupeprobe:///settings/', '/settings'],
    ['myapp://settings?tab=1#top', '/settings'],
    ['MyApp://Home', '/Home'],
  ])('gives the route of the link %s of an app scheme', (link, route) => {
    expect(routeOfLink(link)).toBe(route)
  })

  it.each([
    'https://example.com/--/a',
    'http://localhost:8081/settings',
    'exp+probe-app://expo-development-client/?url=http%3A%2F%2F127.0.0.1%3A8081',
    'mailto:someone',
    'settings',
  ])('gives none for %s', (link) => {
    expect(routeOfLink(link)).toBeUndefined()
  })
})
