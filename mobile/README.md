# HarnessSync phone app

The first version of the HarnessSync app for iPhone and Android, built with
[Expo](https://expo.dev) and React Native. It has a new design and four tabs:

- **Log:** pick boulder or rope, the grade, how it went and the wall angle, then save in a couple of taps.
- **Projects:** the problems and routes you are still working on. Add a try or mark one sent.
- **Progress:** sends, climbing days, hardest grades, the grade pyramid and how you send.
- **Passport:** the state stamps you have earned from outdoor and gym climbs.

## Try it on your phone

1. Install **Expo Go** from the App Store or Google Play.
2. On a computer with Node 22:

   ```bash
   cd mobile
   npm install
   npx expo start
   ```

3. Scan the QR code with the phone camera (iPhone) or with Expo Go (Android).
4. Tap **Explore with sample climbs** to look around, or sign in with a code.

## Test builds on real phones

These builds install like a normal app, so testers don't need Expo Go. The
setup is in `eas.json` ([EAS Build](https://docs.expo.dev/build/introduction/)).
Version numbers live on Expo's servers and go up by one on every store build,
and Expo keeps the signing keys, so nothing secret is in this repo.

The app IDs are `com.harnesssync.app` on both platforms (`app.json`). Pick
for good before the first store build: Apple and Google don't let an app
change its ID once it's registered.

### Once, on a computer with Node 22

```bash
cd mobile
npm install
npx eas-cli@latest login     # an Expo account (free plan: 15 Android and 15 iOS builds a month)
npx eas-cli@latest init      # links the app to the Expo account; commit the app.json change it makes
```

### Android test build (no Play Console needed)

```bash
npm run build:android-test
```

When it finishes, Expo gives a link and QR code to an APK. Testers open it on
their phone and allow installing from that browser. Run it again for a new version.

### iPhone through TestFlight (needs the Apple Developer Program)

```bash
npm run build:ios-testflight
```

The first run signs in to the Apple Developer account, makes the signing
certificate and, on submit, the App Store Connect app record. After Apple
processes the build (usually 5 to 10 minutes), add testers in App Store Connect
under TestFlight. Internal testers (up to 100 people on the App Store Connect
team) can install right away; external testers (anyone, by email or public link)
need Apple's beta review for the first build of each version.

App Store Connect asks about encryption on each build. The app only uses
HTTPS, which Apple exempts; setting `ios.config.usesNonExemptEncryption` to
`false` in `app.json` answers that for every build, but it's a statement to
Apple, so only add it if that's true.

### Android through Google Play (optional, needs Play Console)

```bash
npm run build:android-play
```

Google needs the first upload done by hand: make the app in Play Console and
upload that `.aab` to the Internal testing track. After that,
`npm run submit:android-play` uploads new builds to Internal testing as a draft,
using a Google service account key added on the Expo website (never in this repo).

## Signing in

The app talks to the server's JSON API under `/api/v1` (see
`harnesssync/app_api_routes.py`):

1. Sign in on the HarnessSync website.
2. Go to **More > Phone App** and press **Get a sign-in code**.
3. Type the 8-character code into the app within 10 minutes. Each code works once.

The app then holds a sign-in that lasts 90 days, in the phone's secure storage.
**Revoke all offline device connections** on the same web page signs every phone
out, and so does **Sign out of this phone** in the app. A phone link from the
offline logger still works too (under **Other ways** on the sign-in screen).
The server must have `HARNESSSYNC_OFFLINE_ENABLED=1`, as it does for the offline logger.

New climbs, tries on a project (with how high you got) and sends all save on the
phone first and sync the next time the app has a connection. Retrying a sync is
safe: the server keeps a receipt for each change.

Not in this version yet: goals, sessions, changing the language, and signing in
with Google inside the app.

## How it is put together

- `src/app/` holds the screens (Expo Router: every file is a route).
- `src/lib/` holds the logic: `api.ts` talks to `/api/v1`,
  `store.tsx` keeps the queue and snapshot, `climbing.ts` works out progress and stamps.
- `src/lib/grades.ts` and `src/lib/states.ts` are generated from the Python app,
  so grades, statuses and states always match the server. After changing
  `harnesssync/grades.py`, `states.py` or the field limits, run
  `python3 mobile/scripts/build-shared.py` from the repo root.
  `tests/test_mobile_shared.py` fails if they are out of date.
- `src/theme/tokens.ts` holds the colors, spacing and type for light and dark mode.

## Checks

```bash
npm run typecheck   # TypeScript
npm test            # logic and sync tests (Node's built-in test runner)
```
