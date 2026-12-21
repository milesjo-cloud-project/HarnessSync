# Sign-in setup: email, Google and Apple

Climbers can sign up and sign in three ways. All three land in the same account
when they use the same email, so nobody loses their log by switching.

| Way | Website | Phone app | What it needs |
| --- | --- | --- | --- |
| Email code | yes | yes | Outgoing email that works on Render (see below) |
| Google | yes, once set up | yes, once set up | A Google Cloud project with OAuth clients |
| Apple | not yet | iPhone only | The Apple Developer Program |

Google and Apple stay hidden until their setup below is done, so deploying
first is safe. Email codes need outgoing email that Render allows (below).

None of the values below are typed into chat or committed to the repo, except
client IDs and the app ID, which are public by design.

## Email codes

The website shows **Email me a sign-in code** and the phone app shows **Email me
a code**. We send 8 digits; typing them signs in, or creates the account the
first time, already named (the climber can rename it under their name in the
sidebar) and off the leaderboard. Codes last 10 minutes, allow five tries, and
one can be requested per minute per email. Passwords still work for anyone who
set one, under **Sign in with a password** on the website.

### Getting the emails out

Render's free web services block outbound SMTP (ports 25, 465 and 587), so the
Gmail app-password setup can't send from the free plan: the code never leaves
the server. Since this change a failed send is logged as
`Email not sent through Gmail SMTP: ...` in Render's logs. Pick one:

- **Free: Brevo.** Make a free Brevo account (300 emails a day), verify a sender
  address under **Senders, domains and IPs**, and create an API key under
  **SMTP & API > API keys**. On Render, add the environment variable
  `HARNESSSYNC_BREVO_API_KEY` with that key, and make sure the secret file's
  `[email] address` is the verified sender. Brevo sends over HTTPS, which Render
  allows. When the key is set it's used instead of Gmail SMTP.
- **Paid: a Render instance type above Free** (Starter or higher). SMTP on ports
  465 and 587 is allowed there, so the existing Gmail setup works with no other
  change, and the app also stops going to sleep.

Either way, test it by requesting a code for your own email and checking Render's
logs if nothing arrives.

## Google

1. In Google Cloud Console, open the HarnessSync project (or make one) and its
   **Google Auth Platform**. Under **Branding** set the app name, support email,
   and links to the privacy policy and terms. Under **Audience** choose
   *External* and publish the app; asking only for name and email doesn't need
   Google's verification review.
2. Under **Clients**, make three clients:
   - **Web application.** Authorized redirect URI:
     `https://harnesssync.onrender.com/oauth2callback`. This one's client ID is
     also the one the phone app's tokens are issued for.
   - **iOS.** Bundle ID `com.harnesssync.app`.
   - **Android.** Package name `com.harnesssync.app`, plus the SHA-1
     certificate fingerprint of the app's signing key. EAS shows it with
     `eas credentials --platform android` (pick the build profile). Add a second
     Android client later for the Play Store's app-signing key, from the Play
     Console's **App integrity** page.
3. On Render (HarnessSync service, **Environment**), add
   `HARNESSSYNC_GOOGLE_CLIENT_IDS` = the **Web application** client ID. Phone
   tokens are checked against it.
4. For **Continue with Google on the website**, add to the Render secret file
   (`secrets.toml`), alongside what's there:

   ```toml
   [auth]
   redirect_uri = "https://harnesssync.onrender.com/oauth2callback"
   cookie_secret = "a long random string"   # python -c "import secrets; print(secrets.token_hex(32))"

   [auth.google]
   client_id = "the Web application client ID"
   client_secret = "the Web application client secret"
   server_metadata_url = "https://accounts.google.com/.well-known/openid-configuration"
   ```

   The button only appears when `[auth.google]` is there. Older top-level
   `[auth]` Google settings are ignored. After deploying, try it once: sign in
   with Google, check you land in the right log, then log out.
5. For the phone app, put the two client IDs in `mobile/eas.json`, in the `env`
   block of each build profile you use:

   ```json
   "env": {
     "EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID": "the Web application client ID",
     "EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID": "the iOS client ID"
   }
   ```

   Then make a new build. Builds without them just don't show the Google button.

## Apple (iPhone app)

Apple requires apps that offer Google sign-in to also offer Sign in with Apple,
so it ships together with Google on iPhone.

1. Join the Apple Developer Program.
2. The app ID `com.harnesssync.app` needs the **Sign in with Apple** capability.
   EAS turns it on when it builds (`ios.usesAppleSignIn` is set in `app.json`);
   if it asks, let it manage the capability.
3. Nothing to add on Render: the server accepts Apple sign-ins for
   `com.harnesssync.app` by default. If the app ID changes before the first
   store build, set `HARNESSSYNC_APPLE_AUDIENCES` to the new one.

Someone who picks **Hide My Email** gets an Apple relay address, so their account
is separate from one made with their real email.

## How it's kept safe

- The server checks every Google and Apple token itself: signature against the
  provider's published keys, issuer, our own client or app ID, and expiry.
  Apple sign-ins also carry a one-time nonce, so a copied token can't be reused.
- Only emails the provider has verified are used to find an existing account.
  After the first sign-in, the Google or Apple account ID decides, even if its
  email changes later.
- Codes and tokens are stored only as hashes. Deleting an account removes its
  Google and Apple links too.
- The only database change is one new table, `sign_in_identities`, added on
  start-up. Existing tables and data aren't touched.
