# HarnessSync phone app

The first version of the HarnessSync app for iPhone and Android, built with
[Expo](https://expo.dev) and React Native. It has a new design and four tabs:

- **Log:** pick boulder or rope, the grade, how it went and the wall angle, then save in a couple of taps.
- **Projects:** the problems and routes you are still working on, with how many tries each has.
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
4. Tap **Explore with sample climbs** to look around, or connect your account.

## Connecting your account

This version uses the same phone link as the offline logger, so it works with
the live HarnessSync account today and needs no server changes:

1. Sign in on the HarnessSync website.
2. Go to **More > Phone App** and press **Connect this device for offline use**.
3. Press and hold **Open offline log on this device**, copy the link, and paste it into the app.

The link lasts 30 days and can be revoked from the same page. The app keeps it
in the phone's secure storage. Climbs logged without signal wait on the phone
and sync the next time the app opens with a connection. The server must have
`HARNESSSYNC_OFFLINE_ENABLED=1`, as it does for the offline logger.

Not in this version yet: adding a try to an existing project, marking a project
sent, goals, sessions and changing the language. Those need the JSON API that
comes next.

## How it is put together

- `src/app/` holds the screens (Expo Router: every file is a route).
- `src/lib/` holds the logic: `api.ts` talks to `/offline/api/sync`,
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
