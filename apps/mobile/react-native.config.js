module.exports = {
  project: {
    ios: {},
    android: {},
  },
  dependencies: {
    // iOS-only: backdrop blur for the iOS glass chrome (kit `Glass`). Android
    // uses solid Material 3 surfaces, so the module is not linked there (its
    // Android side pulls a third-party BlurView artifact we do not need).
    '@react-native-community/blur': {
      platforms: { android: null },
    },
  },
  assets: ['./assets/fonts/'],
};
