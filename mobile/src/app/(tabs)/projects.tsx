// Projects: climbs you're working on. Tap one to add a try (with how high you
// got) or mark it sent. Both save on the phone first and sync like a new climb.

import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { AngleGlyph } from '@/components/angle';
import { Button, Card, Chip, Empty, GradeBadge, Screen } from '@/components/ui';
import { formatDay, isSynced, type ShownProject } from '@/lib/climbing';
import { HIGH_POINTS, SENT_STATUSES } from '@/lib/grades';
import { useHarness } from '@/lib/store';
import { disciplineColor, space, type, usePalette } from '@/theme/tokens';

export default function ProjectsScreen() {
  const p = usePalette();
  const { projects } = useHarness();
  const [open, setOpen] = useState<string | null>(null);
  const tries = projects.reduce((sum, pr) => sum + (pr.attempts || 0), 0);

  return (
    <Screen title="Projects" kicker={projects.length ? `${projects.length} open · ${tries} tries` : 'Climbs you’re working on'}>
      {projects.length === 0 ? (
        <Empty
          title="No projects yet"
          body="Log a climb as Project or Attempt and it lands here, so you can keep track of the ones you're coming back for."
          action={{ label: 'Log a climb', href: '/' }}
        />
      ) : (
        projects.map((pr) => (
          <ProjectCard key={pr.key} project={pr} open={open === pr.key}
            onToggle={() => setOpen(open === pr.key ? null : pr.key)} />
        ))
      )}
      {projects.length ? (
        <Text style={[type.small, { color: p.inkSoft }]}>Tap a project to add a try or mark it sent.</Text>
      ) : null}
    </Screen>
  );
}

function ProjectCard({ project: pr, open, onToggle }: { project: ShownProject; open: boolean; onToggle: () => void }) {
  const p = usePalette();
  const { addTry, markSent } = useHarness();
  const [highPoint, setHighPoint] = useState('');
  const [sendStyle, setSendStyle] = useState('Redpoint');
  const [message, setMessage] = useState<string | null>(null);
  const color = disciplineColor(p, pr.discipline);
  const name = pr.route_name || `${pr.discipline === 'Rope' ? 'Route' : 'Problem'} at ${pr.grade}`;

  async function act(action: () => Promise<string | null>, done: string) {
    const problem = await action();
    setMessage(problem ?? done);
  }

  return (
    <Card style={{ gap: space.md }}>
      <Pressable onPress={onToggle} accessibilityRole="button" accessibilityState={{ expanded: open }}
        accessibilityLabel={`${name}, ${pr.attempts} ${pr.attempts === 1 ? 'try' : 'tries'}`} style={styles.row}>
        <GradeBadge grade={pr.grade} color={color} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={[type.heading, { color: p.ink }]} numberOfLines={1}>{name}</Text>
          <Text style={[type.small, { color: p.inkSoft }]} numberOfLines={1}>
            {[pr.location || pr.environment, `since ${formatDay(pr.date)}`, pr.best_high_point ? `best: ${pr.best_high_point.toLowerCase()}` : '']
              .filter(Boolean).join(' · ')}
          </Text>
          {pr.pending ? <Text style={[type.small, { color: p.warn, fontWeight: '700' }]}>Waiting to sync</Text> : null}
        </View>
        <View style={styles.side}>
          <AngleGlyph angle={pr.angle} color={p.inkSoft} size={22} />
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={[type.title, { color: p.ink }]}>{pr.attempts}</Text>
            <Text style={[type.small, { color: p.inkSoft }]}>{pr.attempts === 1 ? 'try' : 'tries'}</Text>
          </View>
        </View>
      </Pressable>

      {open && !isSynced(pr) ? (
        <Text style={[type.body, { color: p.inkSoft }]}>This project is still waiting to sync. You can add tries once it has.</Text>
      ) : null}

      {open && isSynced(pr) ? (
        <View style={{ gap: space.md }}>
          <Text style={[type.label, { color: p.inkSoft }]}>How high did you get?</Text>
          <View style={styles.chips}>
            <Chip label="Not noted" selected={highPoint === ''} onPress={() => setHighPoint('')} />
            {HIGH_POINTS.map((h) => <Chip key={h} label={h} selected={highPoint === h} onPress={() => setHighPoint(h)} />)}
          </View>
          <Button label="Add a try" kind="secondary"
            onPress={() => act(() => addTry(pr.id, highPoint), 'Try saved.')} />

          <Text style={[type.label, { color: p.inkSoft }]}>Sent it? How?</Text>
          <View style={styles.chips}>
            {SENT_STATUSES.map((s) => <Chip key={s} label={s} selected={sendStyle === s} onPress={() => setSendStyle(s)} />)}
          </View>
          <Button label="Mark sent today" onPress={() => act(() => markSent(pr.id, sendStyle), 'Sent! It’s in your log now.')} />
          {message ? <Text accessibilityLiveRegion="polite" style={[type.body, { color: p.ink }]}>{message}</Text> : null}
        </View>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  side: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
});
