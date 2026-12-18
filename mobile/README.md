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
