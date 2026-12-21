// Adds Google sign-in on top of app.json, only once its client IDs exist.
//
// Google sign-in needs two OAuth client IDs from Google Cloud (see the
// "Sign-in setup" part of README.md). They aren't secrets, but there's
// nothing to put here until they're made, so they come from the build's
// environment (the "env" block of each profile in eas.json):
//
//   EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID  the "Web application" client; the server
//                                     checks tokens were issued for it
//   EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID  the "iOS" client; iPhone builds need it
//
// Without them the app builds and runs as before, with no Google button.
module.exports = ({ config }) => {
  const webClientId = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID ?? '';
  const iosClientId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID ?? '';
  const plugins = [...(config.plugins ?? [])];
  if (iosClientId) {
    // The reversed iOS client ID: com.googleusercontent.apps.<number>-<id>
    const id = iosClientId.replace(/\.apps\.googleusercontent\.com$/, '');
    plugins.push(['@react-native-google-signin/google-signin', { iosUrlScheme: `com.googleusercontent.apps.${id}` }]);
  }
  return {
    ...config,
    plugins,
    extra: { ...config.extra, googleWebClientId: webClientId, googleIosClientId: iosClientId },
  };
};
