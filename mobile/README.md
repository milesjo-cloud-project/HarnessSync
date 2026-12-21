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
npx eas-cli@latest login     # the Expo account that owns the harnesssync project
```

The app is already linked to its Expo project (`extra.eas.projectId` in
`app.json`), so `eas init` isn't needed.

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
`harnesssync/app_api_routes.py`). On the first screen a climber can:

- **Continue with Apple** (iPhone only),
- **Continue with Google** (only in builds made with Google client IDs, see below),
- type their **email**, then the 8-digit code we email them (no password needed),
- or, for anyone who set a password on the website, **Sign in with a password**.

These are the same choices as the website's sign-in page, and the same accounts.

Any of these makes the account the first time; the climber then picks a climber
name in the app. An existing climber who uses the same email lands in their own
log, whichever way they sign in. The older ways still work under **Other ways**:
a sign-in code from **More > Phone App** on the website, or a phone link.

The app then holds a sign-in that lasts 90 days, in the phone's secure storage.
**Revoke all offline device connections** on the web signs every phone out, and so
does **Sign out of this phone** in the app. The server must have
`HARNESSSYNC_OFFLINE_ENABLED=1`, as it does for the offline logger.

Setup for Google and Apple (accounts, client IDs, where each goes) is in
[docs/sign-in-setup.md](../docs/sign-in-setup.md). Google and Apple sign-in need an
EAS build; in Expo Go only email and the older ways work.

New climbs, tries on a project (with how high you got) and sends all save on the
phone first and sync the next time the app has a connection. Retrying a sync is
safe: the server keeps a receipt for each change.

Not in this version yet: goals, sessions and changing the language.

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
