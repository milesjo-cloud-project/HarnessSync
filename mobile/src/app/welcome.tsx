// First screen: connect to a HarnessSync account with the phone link from the
// web app, or look around with sample climbs.

import { Redirect, router } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, Card, Field } from '@/components/ui';
import { useHarness } from '@/lib/store';
import { radius, space, type, usePalette } from '@/theme/tokens';

export default function Welcome() {
  const p = usePalette();
  const insets = useSafeAreaInsets();
  const { ready, mode, connect, exploreSample } = useHarness();
  const [link, setLink] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (ready && mode !== 'none') return <Redirect href="/" />;

  async function onConnect() {
    setBusy(true);
    setError(null);
    const problem = await connect(link);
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
        <Text style={[type.title, { color: p.ink }]}>Connect your account</Text>
        <Step n={1} text="Open HarnessSync on the web and sign in." />
        <Step n={2} text="Go to More, then Phone App, and tap Connect this device for offline use." />
        <Step n={3} text="Press and hold Open offline log on this device, copy the link, and paste it here." />
        <Field label="Phone link" value={link} onChangeText={setLink} placeholder="https://…/offline/#device=…"
          autoCapitalize="none" autoCorrect={false} keyboardType="url" />
        {error ? <Text accessibilityLiveRegion="polite" style={[type.body, { color: p.danger }]}>{error}</Text> : null}
        <Button label="Connect" onPress={onConnect} busy={busy} disabled={!link.trim()} />
        <Text style={[type.small, { color: p.inkSoft }]}>
          The first connect can take up to a minute while the server wakes up. The link works for 30 days and you can turn it off from the web app.
        </Text>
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
