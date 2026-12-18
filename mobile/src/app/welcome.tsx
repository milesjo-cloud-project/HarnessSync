// First screen: sign in with a code from the web app, or look around with
// sample climbs. The older phone link still works, under "Other ways".

import { Redirect, router } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, Card, Field } from '@/components/ui';
import { DEFAULT_SERVER } from '@/lib/api';
import { useHarness } from '@/lib/store';
import { radius, space, type, usePalette } from '@/theme/tokens';

export default function Welcome() {
  const p = usePalette();
  const insets = useSafeAreaInsets();
  const { ready, mode, signIn, connect, exploreSample } = useHarness();
  const [code, setCode] = useState('');
  const [server, setServer] = useState(DEFAULT_SERVER);
  const [showServer, setShowServer] = useState(false);
  const [link, setLink] = useState('');
  const [showLink, setShowLink] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (ready && mode !== 'none') return <Redirect href="/" />;

  async function run(action: () => Promise<string | null>) {
    setBusy(true);
    setError(null);
    const problem = await action();
    setBusy(false);
    if (problem) setError(problem);
    else router.replace('/');
  }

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

      <Card style={{ gap: space.md }}>
        <Text style={[type.title, { color: p.ink }]}>Sign in with a code</Text>
        <Step n={1} text="Open HarnessSync on the web and sign in." />
        <Step n={2} text="Go to More, then Phone App, and tap Get a sign-in code." />
        <Step n={3} text="Type the code here. It works once and expires in 10 minutes." />
        <Field label="Sign-in code" value={code} onChangeText={setCode} placeholder="ABCD-2345"
          autoCapitalize="characters" autoCorrect={false} maxLength={12} />
        {showServer ? (
          <Field label="Server" value={server} onChangeText={setServer} autoCapitalize="none" autoCorrect={false} keyboardType="url"
            hint="Only change this to test against your own HarnessSync server." />
        ) : null}
        {error ? <Text accessibilityLiveRegion="polite" style={[type.body, { color: p.danger }]}>{error}</Text> : null}
        <Button label="Sign in" onPress={() => run(() => signIn(code, server))} busy={busy} disabled={!code.trim()} />
        <Text style={[type.small, { color: p.inkSoft }]}>
          The first sign-in can take up to a minute while the server wakes up. This phone stays signed in for 90 days, and you can sign it out from the web app.
        </Text>
      </Card>

      <Card style={{ gap: space.md }}>
        <Text style={[type.heading, { color: p.ink }]}>Other ways</Text>
        {showLink ? (
          <>
            <Field label="Phone link" value={link} onChangeText={setLink} placeholder="https://…/offline/#device=…"
              autoCapitalize="none" autoCorrect={false} keyboardType="url"
              hint="From More > Phone App > Connect this device for offline use on the web." />
            <Button label="Connect with link" kind="secondary" onPress={() => run(() => connect(link))} busy={busy} disabled={!link.trim()} />
          </>
        ) : (
          <Text accessibilityRole="button" onPress={() => setShowLink(true)} style={[type.body, { color: p.accent, fontWeight: '700' }]}>
            Use a phone link instead
          </Text>
        )}
        {!showServer ? (
          <Text accessibilityRole="button" onPress={() => setShowServer(true)} style={[type.body, { color: p.accent, fontWeight: '700' }]}>
            Use a different server
          </Text>
        ) : null}
      </Card>

      <Button label="Explore with sample climbs" kind="secondary" onPress={exploreSample} />
    </ScrollView>
  );
}

function Step({ n, text }: { n: number; text: string }) {
  const p = usePalette();
  return (
    <View style={styles.step}>
      <View style={[styles.stepNumber, { backgroundColor: p.accentSoft }]}>
        <Text style={[type.small, { color: p.accent, fontWeight: '800' }]}>{n}</Text>
      </View>
      <Text style={[type.body, { color: p.ink, flex: 1 }]}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  hero: { borderRadius: radius.lg, padding: space.xl, gap: space.md },
  logo: { width: 56, height: 56, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  step: { flexDirection: 'row', gap: space.md, alignItems: 'center' },
  stepNumber: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
});
