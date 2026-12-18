// Log a climb: discipline, grade, how it went and the wall, then one button.
// Everything else is tucked under "More details", like the web app's quick log.

import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { AnglePicker } from '@/components/angle';
import { Button, Card, Chip, Field, Screen, SectionLabel } from '@/components/ui';
import { formatDay, isProjectStatus, isSent, lastUsed, localDate, shiftDate } from '@/lib/climbing';
import {
  DISCIPLINES, ENVIRONMENTS, GRADES_BY_DISCIPLINE, HOLD_TYPES, LOCATION_MAX, NOTES_MAX, ROUTE_MAX, type Discipline,
} from '@/lib/grades';
import { useHarness } from '@/lib/store';
import { disciplineColor, radius, space, type, usePalette } from '@/theme/tokens';

const RESULTS: { status: string; hint: string }[] = [
  { status: 'Flash', hint: 'First go, with beta' },
  { status: 'Onsight', hint: 'First go, no beta' },
  { status: 'Redpoint', hint: 'Sent after tries' },
  { status: 'Sent', hint: 'Topped it' },
  { status: 'Project', hint: 'Coming back for it' },
  { status: 'Attempt', hint: 'Just a try' },
];

export default function LogScreen() {
  const p = usePalette();
  const { climbs, logClimb, mode } = useHarness();
  const today = localDate();

  const [discipline, setDiscipline] = useState<Discipline>('Boulder');
  const [grade, setGrade] = useState('V3');
  const [status, setStatus] = useState('Sent');
  const [angle, setAngle] = useState('Vertical');
  const [date, setDate] = useState(today);
  const [details, setDetails] = useState(false);
  const [route, setRoute] = useState('');
  const [location, setLocation] = useState('');
  const [environment, setEnvironment] = useState('Gym');
  const [holds, setHolds] = useState('Mixed');
  const [notes, setNotes] = useState('');
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);
  const [saving, setSaving] = useState(false);

  // Start each discipline at the grade and place used last, like the web app.
  useEffect(() => {
    const last = lastUsed(climbs, discipline);
    const scale = GRADES_BY_DISCIPLINE[discipline];
    setGrade(last.grade && scale.includes(last.grade) ? last.grade : discipline === 'Boulder' ? 'V3' : '5.10a');
    if (last.location) setLocation(last.location);
    // Only when the discipline changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [discipline]);

  const color = disciplineColor(p, discipline);
  const scale = GRADES_BY_DISCIPLINE[discipline];
  const todayCount = useMemo(() => climbs.filter((c) => c.date === today && isSent(c.status)).length, [climbs, today]);

  async function save() {
    setSaving(true);
    const problem = await logClimb({
      discipline, grade, status, date, route_name: route.trim(), location: location.trim(),
      environment, angle, hold_type: holds, notes: notes.trim(),
    });
    setSaving(false);
    if (problem) {
      setMessage({ text: problem, ok: false });
      return;
    }
    const where = isProjectStatus(status) ? 'Added to your projects' : 'Logged';
    setMessage({ text: `${where}: ${grade} ${status.toLowerCase()}${mode === 'live' ? '' : ' (sample, stays on this phone)'}`, ok: true });
    setRoute('');
    setNotes('');
  }

  return (
    <Screen title="Log a climb" kicker={todayCount ? `${todayCount} send${todayCount === 1 ? '' : 's'} today` : formatDay(today, today)}>
      <View accessibilityRole="radiogroup" style={styles.segment}>
        {DISCIPLINES.map((d) => {
          const selected = d === discipline;
          const c = disciplineColor(p, d);
          return (
            <Pressable key={d} onPress={() => setDiscipline(d)} accessibilityRole="radio" accessibilityState={{ selected }}
              style={[styles.segmentItem, { backgroundColor: selected ? c : p.surfaceAlt }]}>
              <Text style={[type.heading, { color: selected ? '#FFFFFF' : p.ink }]}>{d === 'Boulder' ? 'Boulder' : 'Rope'}</Text>
              <Text style={[type.small, { color: selected ? '#FFFFFF' : p.inkSoft }]}>{d === 'Boulder' ? 'V-scale' : 'YDS'}</Text>
            </Pressable>
          );
        })}
      </View>

      <View style={{ gap: space.sm }}>
        <SectionLabel>Grade</SectionLabel>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm, paddingRight: space.lg }}
          accessibilityRole="radiogroup">
          {scale.map((g) => (
            <Chip key={g} label={g} selected={g === grade} onPress={() => setGrade(g)} color={color} size="lg" />
          ))}
        </ScrollView>
      </View>

      <View style={{ gap: space.sm }}>
        <SectionLabel>How did it go?</SectionLabel>
        <View style={styles.grid} accessibilityRole="radiogroup">
          {RESULTS.map((r) => {
            const selected = r.status === status;
            const project = isProjectStatus(r.status);
            return (
              <Pressable key={r.status} onPress={() => setStatus(r.status)} accessibilityRole="radio" accessibilityState={{ selected }}
                accessibilityLabel={`${r.status}. ${r.hint}`}
                style={({ pressed }) => [styles.result, {
                  backgroundColor: selected ? (project ? p.brand : p.accent) : p.surface,
                  borderColor: selected ? (project ? p.brand : p.accent) : p.line,
                  opacity: pressed ? 0.85 : 1,
                }]}>
                <Text style={[type.heading, { color: selected ? (project ? p.onBrand : p.onAccent) : p.ink }]}>{r.status}</Text>
                <Text style={[type.small, { color: selected ? (project ? p.onBrand : p.onAccent) : p.inkSoft }]}>{r.hint}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={{ gap: space.sm }}>
        <SectionLabel>Wall</SectionLabel>
        <AnglePicker value={angle} onChange={setAngle} />
      </View>

      <View style={{ gap: space.sm }}>
        <SectionLabel>When</SectionLabel>
        <View style={styles.wrap}>
          {[today, shiftDate(today, -1), shiftDate(today, -2)].map((d) => (
            <Chip key={d} label={formatDay(d, today)} selected={d === date} onPress={() => setDate(d)} />
          ))}
        </View>
      </View>

      <Card style={{ gap: space.md }}>
        <Pressable onPress={() => setDetails(!details)} accessibilityRole="button" accessibilityState={{ expanded: details }}
          style={styles.detailsToggle}>
          <Text style={[type.heading, { color: p.ink, flex: 1 }]}>More details</Text>
          <Text style={[type.small, { color: p.inkSoft }]}>{details ? 'Hide' : 'Route, place, holds, notes'}</Text>
        </Pressable>
        {details ? (
          <View style={{ gap: space.md }}>
            <Field label="Route or problem name" value={route} onChangeText={setRoute} maxLength={ROUTE_MAX} placeholder="Optional" />
            <Field label="Gym or crag" value={location} onChangeText={setLocation} maxLength={LOCATION_MAX} placeholder="Optional" />
            <View style={styles.wrap}>
              {ENVIRONMENTS.map((e) => <Chip key={e} label={e} selected={e === environment} onPress={() => setEnvironment(e)} />)}
            </View>
            <Text style={[type.small, { color: p.ink, fontWeight: '700' }]}>Holds</Text>
            <View style={styles.wrap}>
              {HOLD_TYPES.map((h) => <Chip key={h} label={h} selected={h === holds} onPress={() => setHolds(h)} />)}
            </View>
            <Field label="Notes" value={notes} onChangeText={setNotes} maxLength={NOTES_MAX} multiline placeholder="Beta, how it felt" />
          </View>
        ) : null}
      </Card>

      {message ? (
        <View accessibilityLiveRegion="polite" style={[styles.toast, { backgroundColor: message.ok ? p.brandSoft : p.accentSoft }]}>
          <Text style={[type.body, { color: message.ok ? p.ink : p.danger, fontWeight: '600' }]}>{message.text}</Text>
        </View>
      ) : null}

      <Button label={isProjectStatus(status) ? `Save ${grade} as a project` : `Log ${grade} ${status.toLowerCase()}`} onPress={save} busy={saving} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  segment: { flexDirection: 'row', gap: space.sm },
  segmentItem: { flex: 1, borderRadius: radius.md, paddingVertical: space.md, alignItems: 'center', gap: 2 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  result: { flexBasis: '47%', flexGrow: 1, borderRadius: radius.md, borderWidth: 1.5, padding: space.md, gap: 2, minHeight: 64 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  detailsToggle: { flexDirection: 'row', alignItems: 'center', minHeight: 32 },
  toast: { borderRadius: radius.md, padding: space.md },
});
