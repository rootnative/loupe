const { getDefaultConfig } = require('expo/metro-config')
const { withRootNative } = require('@rootnative/web-expo/metro.cjs')

// The web build runs on react-native-web, Expo's default. With
// PROBE_APP_WEB=rootnative, it runs on @rootnative/web. Android and iOS don't
// change: withRootNative maps names only on the web.
const config = getDefaultConfig(__dirname)

module.exports =
  process.env.PROBE_APP_WEB === 'rootnative' ? withRootNative(config) : config
