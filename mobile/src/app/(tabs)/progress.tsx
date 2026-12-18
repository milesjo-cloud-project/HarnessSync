import { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Card, Chip, Empty, GradeBadge, Screen, SectionLabel } from '@/components/ui';
import { bestGrade, formatDay, isSent, pyramid, sendStyles, totals } from '@/lib/climbing';
import { DISCIPLINES, type Discipline } from '@/lib/grades';
import { useHarness } from '@/lib/store';
import { disciplineColor, radius, space, type, usePalette } from '@/theme/tokens';

export default function ProgressScreen() {
  const p = usePalette();
  const { climbs } = useHarness();
  const [discipline, setDiscipline] = useState<Discipline>('Boulder');

  const stats = useMemo(() => totals(climbs), [climbs]);
  const bars = useMemo(() => pyramid(climbs, discipline), [climbs, discipline]);
  const styles_ = useMemo(() => sendStyles(climbs, discipline), [climbs, discipline]);
  const recent = useMemo(() => climbs.filter((c) => isSent(c.status)).slice(0, 6), [climbs]);
  const most = Math.max(1, ...bars.map((b) => b.count));
  const color = disciplineColor(p, discipline);
  const styleTotal = styles_.reduce((s, x) => s + x.count, 0);

  if (!stats.sends) {
    return (
      <Screen title="Progress" kicker="Your sends add up here">
        <Empty title="Nothing sent yet" body="Your grade pyramid, hardest sends and climbing days show up after your first send." action={{ label: 'Log a climb', href: '/' }} />
      </Screen>
    );
  }

  return (
    <Screen title="Progress" kicker="All time">
      <View style={styles.stats}>
        <Stat label="Sends" value={String(stats.sends)} />
        <Stat label="Climbing days" value={String(stats.days)} />
      </View>
      <View style={styles.stats}>
        <Stat label="Hardest boulder" value={bestGrade(climbs, 'Boulder') ?? '–'} color={p.boulder} />
        <Stat label="Hardest rope" value={bestGrade(climbs, 'Rope') ?? '–'} color={p.rope} />
      </View>

      <View style={styles.wrap} accessibilityRole="radiogroup">
        {DISCIPLINES.map((d) => (
          <Chip key={d} label={d} selected={d === discipline} onPress={() => setDiscipline(d)} color={disciplineColor(p, d)} />
        ))}
      </View>

      <Card style={{ gap: space.md }}>
        <SectionLabel>Grade pyramid</SectionLabel>
        {bars.length === 0 ? (
          <Text style={[type.body, { color: p.inkSoft }]}>No {discipline.toLowerCase()} sends yet.</Text>
        ) : (
          [...bars].reverse().map((b) => (
            <View key={b.grade} style={styles.barRow} accessible accessibilityLabel={`${b.grade}: ${b.count} sends`}>
              <Text style={[type.small, styles.barLabel, { color: p.ink }]}>{b.grade}</Text>
              <View style={[styles.track, { backgroundColor: p.surfaceAlt }]}>
                <View style={[styles.bar, { width: `${(b.count / most) * 100}%`, backgroundColor: color, opacity: b.count ? 1 : 0 }]} />
              </View>
              <Text style={[type.small, styles.barCount, { color: p.inkSoft }]}>{b.count}</Text>
            </View>
          ))
        )}
      </Card>

      {styleTotal ? (
        <Card style={{ gap: space.md }}>
          <SectionLabel>How you send</SectionLabel>
          <View style={[styles.stack, { backgroundColor: p.surfaceAlt }]}>
            {styles_.filter((s) => s.count).map((s, i) => (
              <View key={s.status} style={{ flex: s.count, backgroundColor: color, opacity: 1 - i * 0.2 }} />
            ))}
          </View>
          <View style={styles.wrap}>
            {styles_.map((s) => (
              <Text key={s.status} style={[type.small, { color: p.ink }]}>
                <Text style={{ fontWeight: '800' }}>{s.count}</Text> {s.status.toLowerCase()}
              </Text>
            ))}
          </View>
        </Card>
      ) : null}

      <SectionLabel>Recent sends</SectionLabel>
      {recent.map((c) => (
        <Card key={c.key} style={styles.recent}>
          <GradeBadge grade={c.grade} color={disciplineColor(p, c.discipline)} size={44} />
          <View style={{ flex: 1 }}>
            <Text style={[type.heading, { color: p.ink }]} numberOfLines={1}>{c.route_name || `${c.grade} ${c.status.toLowerCase()}`}</Text>
            <Text style={[type.small, { color: p.inkSoft }]} numberOfLines={1}>
              {[c.status, c.location || c.environment, formatDay(c.date)].join(' · ')}
            </Text>
          </View>
          {c.pending ? <Text style={[type.small, { color: p.warn, fontWeight: '700' }]}>Waiting</Text> : null}
        </Card>
      ))}
    </Screen>
  );
}

function Stat({ label, value, color }: { label: string; value: string; color?: string }) {
  const p = usePalette();
  return (
    <Card style={{ flex: 1, gap: 2 }}>
      <Text style={[type.stat, { color: color ?? p.ink }]}>{value}</Text>
      <Text style={[type.small, { color: p.inkSoft }]}>{label}</Text>
    </Card>
  );
}

const styles = StyleSheet.create({
  stats: { flexDirection: 'row', gap: space.md },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  barRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  barLabel: { width: 48, fontWeight: '700' },
  barCount: { width: 28, textAlign: 'right' },
  track: { flex: 1, height: 22, borderRadius: radius.sm, overflow: 'hidden' },
  bar: { height: '100%', borderRadius: radius.sm },
  stack: { flexDirection: 'row', height: 14, borderRadius: radius.pill, overflow: 'hidden', gap: 2 },
  recent: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md },
});
