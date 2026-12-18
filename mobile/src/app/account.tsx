// Account: who's signed in, which server this phone syncs with, what's still
// waiting, and the way out (sign out, which also ends the app's sign-in).

import { router } from 'expo-router';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { Button, Card, SectionLabel } from '@/components/ui';
import { describeChange, formatDay } from '@/lib/climbing';
import { useHarness } from '@/lib/store';
import { space, type, usePalette } from '@/theme/tokens';

export default function Account() {
  const p = usePalette();
  const { mode, server, queue, lastSyncAt, sync, syncNow, disconnect, dropQueued, snapshot } = useHarness();
  const account = snapshot && typeof snapshot.account === 'object' ? snapshot.account : null;

  async function leave() {
    await disconnect();
    router.replace('/welcome');
  }

  const last = lastSyncAt ? new Date(lastSyncAt) : null;

  return (
    <ScrollView style={{ backgroundColor: p.bg }} contentContainerStyle={{ padding: space.lg, gap: space.lg, maxWidth: 640, width: '100%', alignSelf: 'center' }}>
      {mode === 'sample' ? (
        <Card style={{ gap: space.md }}>
          <Text style={[type.title, { color: p.ink }]}>You're looking at sample climbs</Text>
          <Text style={[type.body, { color: p.inkSoft }]}>Nothing here is sent anywhere. Sign in to log for real.</Text>
          <Button label="Sign in" onPress={leave} />
        </Card>
      ) : (
        <>
          <Card style={{ gap: space.sm }}>
            <SectionLabel>Signed in</SectionLabel>
            {account ? <Text style={[type.title, { color: p.ink }]}>{account.display_name}</Text> : null}
            <Text style={[type.heading, { color: p.ink }]}>{server ? new URL(server).host : 'Not connected'}</Text>
            <Text style={[type.body, { color: p.inkSoft }]}>
              {last ? `Last sync ${formatDay(last.toISOString().slice(0, 10))} at ${last.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : 'Not synced yet'}
              {snapshot ? ` · ${snapshot.climbs.length} climbs, ${snapshot.projects.length} projects` : ''}
            </Text>
            {sync.error ? <Text accessibilityLiveRegion="polite" style={[type.body, { color: p.danger }]}>{sync.error}</Text> : null}
            {sync.needsReconnect ? (
              <Button label="Sign in again" onPress={leave} />
            ) : (
              <Button label="Sync now" kind="secondary" onPress={syncNow} busy={sync.busy} />
            )}
          </Card>

          <Card style={{ gap: space.sm }}>
            <SectionLabel>Waiting to sync</SectionLabel>
            {queue.length === 0 ? (
              <Text style={[type.body, { color: p.inkSoft }]}>Everything on this phone is synced.</Text>
            ) : (
              queue.map((q) => (
                <View key={q.id} style={styles.queued}>
                  <Text style={[type.body, { color: p.ink, flex: 1 }]}>
                    {describeChange(q, snapshot?.projects ?? [])}
                  </Text>
                  <Text accessibilityRole="button" onPress={() => dropQueued(q.id)} style={[type.small, { color: p.danger, fontWeight: '700', padding: space.sm }]}>
                    Remove
                  </Text>
                </View>
              ))
            )}
          </Card>
        </>
      )}

      {mode === 'live' ? (
        <Button label="Sign out of this phone" kind="danger" onPress={leave} />
      ) : null}
      {mode === 'live' && queue.length ? (
        <Text style={[type.small, { color: p.inkSoft }]}>Signing out removes the {queue.length} change{queue.length === 1 ? '' : 's'} still waiting to sync.</Text>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  queued: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
});
