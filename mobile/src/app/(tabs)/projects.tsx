import { StyleSheet, Text, View } from 'react-native';

import { AngleGlyph } from '@/components/angle';
import { Card, Empty, GradeBadge, Screen } from '@/components/ui';
import { formatDay } from '@/lib/climbing';
import { useHarness } from '@/lib/store';
import { disciplineColor, space, type, usePalette } from '@/theme/tokens';

export default function ProjectsScreen() {
  const p = usePalette();
  const { projects } = useHarness();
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
        projects.map((pr) => {
          const color = disciplineColor(p, pr.discipline);
          return (
            <Card key={pr.key} style={styles.row}>
              <GradeBadge grade={pr.grade} color={color} />
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={[type.heading, { color: p.ink }]} numberOfLines={1}>
                  {pr.route_name || `${pr.discipline === 'Rope' ? 'Route' : 'Problem'} at ${pr.grade}`}
                </Text>
                <Text style={[type.small, { color: p.inkSoft }]} numberOfLines={1}>
                  {[pr.location || pr.environment, `since ${formatDay(pr.date)}`].join(' · ')}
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
            </Card>
          );
        })
      )}
      {projects.length ? (
        <Text style={[type.small, { color: p.inkSoft }]}>
          Adding a try to a project or marking it sent works in the web app for now. It comes to the phone app next.
        </Text>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  side: { flexDirection: 'row', alignItems: 'center', gap: space.md },
});
