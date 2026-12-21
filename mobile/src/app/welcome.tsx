// First screen, matching the website's sign-in: Apple (iPhone), Google, an
// emailed code (which also makes the account), or an email and password under
// "Sign in with a password". The older ways (a code from the website, a phone
// link, another server) sit under "Other ways", and "Explore with sample
// climbs" still works without an account.

import * as AppleAuthentication from 'expo-apple-authentication';
import { Redirect } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Switch, Text, View, useColorScheme } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, Card, Field } from '@/components/ui';
import { DEFAULT_SERVER } from '@/lib/api';
import { appleAvailable, googleConfigured } from '@/lib/social';
import { useHarness } from '@/lib/store';
import { radius, space, type, usePalette } from '@/theme/tokens';

type Busy = null | 'apple' | 'google' | 'email' | 'code' | 'password' | 'webcode' | 'link' | 'name';

export default function Welcome() {
  const p = usePalette();
  const insets = useSafeAreaInsets();
  const { ready, mode, pendingProfile } = useHarness();

  if (ready && mode !== 'none') return <Redirect href="/" />;

  return (
    <ScrollView style={{ backgroundColor: p.bg }} keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ paddingTop: insets.top + space.xl, paddingBottom: space.xxl, paddingHorizontal: space.lg, gap: space.lg, maxWidth: 640, width: '100%', alignSelf: 'center' }}>
      <View style={[styles.hero, { backgroundColor: p.brand }]}>
        <View style={[styles.logo, { backgroundColor: p.lime }]}>
          <Text style={{ fontSize: 30 }}>🧗</Text>
        </View>
        <Text style={[type.display, { color: p.onBrand }]}>HarnessSync</Text>
        <Text style={[type.body, { color: p.onBrand, opacity: 0.9 }]}>
          Log sends, keep your projects, and watch your grades climb. Works at the gym even with no signal.
        </Text>
      </View>
      {pendingProfile ? <PickName /> : <GetStarted />}
    </ScrollView>
  );
}

function GetStarted() {
  const p = usePalette();
  const scheme = useColorScheme();
  const { signIn, emailStart, emailVerify, signInPassword, signInGoogle, signInApple, connect, exploreSample } = useHarness();
  const [server, setServer] = useState(DEFAULT_SERVER);
  const [showServer, setShowServer] = useState(false);
  const [email, setEmail] = useState('');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [password, setPassword] = useState('');
  const [webCode, setWebCode] = useState('');
  const [showWebCode, setShowWebCode] = useState(false);
  const [link, setLink] = useState('');
  const [showLink, setShowLink] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const [apple, setApple] = useState(false);
  const google = googleConfigured();

  useEffect(() => {
    appleAvailable().then(setApple);
  }, []);

  // Success moves on by itself: the store switches to live (and this screen
  // redirects) or asks for a climber name.
  async function run(which: Busy, action: () => Promise<string | null>) {
    setBusy(which);
    setError(null);
    const problem = await action();
    setBusy(null);
    if (problem) setError(problem);
  }

  async function sendCode() {
    await run('email', async () => {
      const problem = await emailStart(email, server);
      if (!problem) {
        setSentTo(email.trim());
        setCode('');
      }
      return problem;
    });
  }

  const errorText = error ? <Text accessibilityLiveRegion="polite" style={[type.body, { color: p.danger }]}>{error}</Text> : null;

  return (
    <>
      <Card style={{ gap: space.md }}>
        <Text style={[type.title, { color: p.ink }]}>Sign in or make a free account</Text>
        <Text style={[type.body, { color: p.inkSoft }]}>
          Same account as the website. Used HarnessSync before? The same email brings back your climbs, whichever way you sign in.
        </Text>

        {apple ? (
          <AppleAuthentication.AppleAuthenticationButton
            buttonType={AppleAuthentication.AppleAuthenticationButtonType.CONTINUE}
            buttonStyle={scheme === 'dark' ? AppleAuthentication.AppleAuthenticationButtonStyle.WHITE : AppleAuthentication.AppleAuthenticationButtonStyle.BLACK}
            cornerRadius={radius.md}
            style={styles.apple}
            onPress={() => busy || run('apple', () => signInApple(server))}
          />
        ) : null}
        {google ? (
          <Button label="Continue with Google" kind="secondary" busy={busy === 'google'} disabled={Boolean(busy)}
            onPress={() => run('google', () => signInGoogle(server))} />
        ) : null}
        {apple || google ? <Text style={[type.small, { color: p.inkSoft, textAlign: 'center' }]}>or use your email</Text> : null}

        {sentTo ? (
          <>
            <Text style={[type.body, { color: p.ink }]}>
              We sent an 8-digit code to {sentTo}. It works for 10 minutes. Check spam if it isn’t there.
            </Text>
            <Field label="Code from the email" value={code} onChangeText={setCode} placeholder="1234 5678"
              keyboardType="number-pad" textContentType="oneTimeCode" autoComplete="one-time-code" maxLength={12} autoFocus />
            {errorText}
            <Button label="Continue" busy={busy === 'code'} disabled={!code.trim() || Boolean(busy)}
              onPress={() => run('code', () => emailVerify(sentTo, code, server))} />
            <View style={styles.row}>
              <Text accessibilityRole="button" onPress={() => { setSentTo(null); setError(null); }} style={[type.body, { color: p.accent, fontWeight: '700' }]}>
                Use a different email
              </Text>
              <Text accessibilityRole="button" onPress={() => busy || sendCode()} style={[type.body, { color: p.accent, fontWeight: '700' }]}>
                Send a new code
              </Text>
            </View>
          </>
        ) : (
          <>
            <Field label="Email" value={email} onChangeText={setEmail} placeholder="you@example.com"
              keyboardType="email-address" textContentType="emailAddress" autoComplete="email"
              autoCapitalize="none" autoCorrect={false} maxLength={254} />
            {errorText}
            <Button label="Email me a sign-in code" kind={apple || google ? 'secondary' : 'primary'} busy={busy === 'email'}
              disabled={!email.trim() || Boolean(busy)} onPress={sendCode} />
          </>
        )}
        {showPassword ? (
          <View style={{ gap: space.md }}>
            <Text style={[type.heading, { color: p.ink }]}>Sign in with a password</Text>
            {sentTo ? (
              <Field label="Email" value={email} onChangeText={setEmail} placeholder="you@example.com"
                keyboardType="email-address" textContentType="emailAddress" autoComplete="email"
                autoCapitalize="none" autoCorrect={false} maxLength={254} />
            ) : null}
            <Field label="Password" value={password} onChangeText={setPassword} secureTextEntry
              textContentType="password" autoComplete="current-password" autoCapitalize="none" autoCorrect={false} maxLength={128}
              hint="Only if you set a password on the website. No password? The emailed code above works instead." />
            <Button label="Sign in" kind="secondary" busy={busy === 'password'}
              disabled={!email.trim() || !password || Boolean(busy)}
              onPress={() => run('password', async () => {
                const problem = await signInPassword(email, password, server);
                if (!problem) setPassword('');
                return problem;
              })} />
          </View>
        ) : (
          <Text accessibilityRole="button" onPress={() => { setShowPassword(true); setError(null); }}
            style={[type.body, { color: p.accent, fontWeight: '700' }]}>
            Sign in with a password
          </Text>
        )}
        <Text style={[type.small, { color: p.inkSoft }]}>
          No password to remember. The first sign-in can take up to a minute while the server wakes up. This phone stays signed in for 90 days.
        </Text>
      </Card>

      <Card style={{ gap: space.md }}>
        <Text style={[type.heading, { color: p.ink }]}>Other ways</Text>
        {showWebCode ? (
          <>
            <Text style={[type.body, { color: p.inkSoft }]}>
              On the HarnessSync website, go to More, then Phone App, and tap Get a sign-in code.
            </Text>
            <Field label="Sign-in code from the website" value={webCode} onChangeText={setWebCode} placeholder="ABCD-2345"
              autoCapitalize="characters" autoCorrect={false} maxLength={12} />
            <Button label="Sign in with code" kind="secondary" busy={busy === 'webcode'} disabled={!webCode.trim() || Boolean(busy)}
              onPress={() => run('webcode', () => signIn(webCode, server))} />
          </>
        ) : (
          <Text accessibilityRole="button" onPress={() => setShowWebCode(true)} style={[type.body, { color: p.accent, fontWeight: '700' }]}>
            Use a code from the website
          </Text>
        )}
        {showLink ? (
          <>
            <Field label="Phone link" value={link} onChangeText={setLink} placeholder="https://…/offline/#device=…"
              autoCapitalize="none" autoCorrect={false} keyboardType="url"
              hint="From More > Phone App > Connect this device for offline use on the web." />
            <Button label="Connect with link" kind="secondary" busy={busy === 'link'} disabled={!link.trim() || Boolean(busy)}
              onPress={() => run('link', () => connect(link))} />
          </>
        ) : (
          <Text accessibilityRole="button" onPress={() => setShowLink(true)} style={[type.body, { color: p.accent, fontWeight: '700' }]}>
            Use a phone link instead
          </Text>
        )}
        {showServer ? (
          <Field label="Server" value={server} onChangeText={setServer} autoCapitalize="none" autoCorrect={false} keyboardType="url"
            hint="Only change this to test against your own HarnessSync server." />
        ) : (
          <Text accessibilityRole="button" onPress={() => setShowServer(true)} style={[type.body, { color: p.accent, fontWeight: '700' }]}>
            Use a different server
          </Text>
        )}
      </Card>

      <Button label="Explore with sample climbs" kind="secondary" onPress={exploreSample} />
    </>
  );
}

/** A brand-new account: the name other climbers see, like on the website. */
function PickName() {
  const p = usePalette();
  const { pendingProfile, chooseName, cancelPendingProfile } = useHarness();
  const [name, setName] = useState(pendingProfile?.suggestedName ?? '');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setBusy(true);
    setError(null);
    const problem = await chooseName(name, show);
    setBusy(false);
    if (problem) setError(problem);
  }

  return (
    <Card style={{ gap: space.md }}>
      <Text style={[type.title, { color: p.ink }]}>Pick your climber name</Text>
      <Text style={[type.body, { color: p.inkSoft }]}>
        This is the only thing other climbers can see, and only if you join the leaderboard. Your log stays private.
      </Text>
      <Field label="Climber name" value={name} onChangeText={setName} placeholder="e.g. Crimp Queen" maxLength={30} autoFocus />
      <View style={styles.row}>
        <Text style={[type.body, { color: p.ink, flex: 1 }]}>Show me on the leaderboard</Text>
        <Switch value={show} onValueChange={setShow} accessibilityLabel="Show me on the leaderboard" />
      </View>
      {error ? <Text accessibilityLiveRegion="polite" style={[type.body, { color: p.danger }]}>{error}</Text> : null}
      <Button label="Start logging" busy={busy} disabled={!name.trim()} onPress={save} />
      <Text accessibilityRole="button" onPress={cancelPendingProfile} style={[type.body, { color: p.accent, fontWeight: '700' }]}>
        Start over
      </Text>
    </Card>
  );
}

const styles = StyleSheet.create({
  hero: { borderRadius: radius.lg, padding: space.xl, gap: space.md },
  logo: { width: 56, height: 56, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  apple: { width: '100%', height: 52 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space.md },
});
