import { describe, expect, it } from 'vitest'
import {
  appLink,
  isWebLink,
  pickScheme,
  routeOfLink,
  routeOfWebLink,
} from './link'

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

describe('appLink', () => {
  it.each([
    ['/settings', 'myapp://settings'],
    ['settings/', 'myapp://settings'],
    ['/', 'myapp://'],
    ['/inset/defect?x=1', 'myapp://inset/defect'],
  ])('opens %s with %s', (route, link) => {
    expect(appLink('myapp', route)).toBe(link)
  })
})

describe('pickScheme', () => {
  it('takes the one scheme that names routes', () => {
    expect(pickScheme(['https', 'loupeprobe'], 'com.app')).toEqual({
      scheme: 'loupeprobe',
    })
  })

  it("leaves out Expo's development client and web links", () => {
    expect(pickScheme(['exp+probe-app', 'http', 'https'], 'com.app')).toEqual(
      {},
    )
  })

  it('takes the first of more than one, and names them all', () => {
    const picked = pickScheme(['first', 'second', 'first'], 'com.app')
    expect(picked.scheme).toBe('first')
    expect(picked.warning).toContain('first, second')
    expect(picked.warning).toContain('Give link')
  })
})

describe('isWebLink and routeOfWebLink', () => {
  it.each([
    ['http://localhost:8081/inset/defect', '/inset/defect'],
    ['https://example.com/settings/?tab=1#top', '/settings'],
    ['HTTP://localhost:8081', '/'],
    ['exp://127.0.0.1:8081/--/a', undefined],
    ['myapp://settings', undefined],
  ])('gives the route of %j: %j', (url, route) => {
    expect(isWebLink(url)).toBe(route !== undefined)
    expect(routeOfWebLink(url)).toBe(route)
  })
})
