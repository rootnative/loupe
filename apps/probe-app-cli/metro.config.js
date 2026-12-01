const path = require('node:path')
const { getDefaultConfig, mergeConfig } = require('@react-native/metro-config')

// The app renders the screens of ../probe-app, and the hoisted linker keeps
// node_modules at the workspace root, so Metro watches the whole workspace.
const workspaceRoot = path.resolve(__dirname, '../..')

module.exports = mergeConfig(getDefaultConfig(__dirname), {
  watchFolders: [workspaceRoot],
})
