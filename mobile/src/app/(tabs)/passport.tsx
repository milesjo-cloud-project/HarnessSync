// The climbing passport: a stamp for every state with a climb or project.
// Same rules as the web app's passport (harnesssync/stamps.py).

import { useMemo, useState } from 'react';
import { StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';

import { Card, Screen, SectionLabel } from '@/components/ui';
import { earnedStamps, formatDay } from '@/lib/climbing';
import { MAP_COLS, MAP_ROWS, STATES } from '@/lib/states';
import { useHarness } from '@/lib/store';
import { radius, space, type, usePalette } from '@/theme/tokens';

const GAP = 3;

export default function PassportScreen() {
  const p = usePalette();
  const { climbs, projects } = useHarness();
  const [width, setWidth] = useState(0);
  const stamps = useMemo(() => earnedStamps([...climbs, ...projects]), [climbs, projects]);
  const earned = new Set(stamps.map((s) => s.code));
  const tile = width ? (width - GAP * (MAP_COLS - 1)) / MAP_COLS : 0;

  return (
    <Screen title="Passport" kicker={`${stamps.length} of 50 states`}>
      <Card style={{ padding: space.md }}>
        <View
          onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}
          style={{ height: tile ? MAP_ROWS * tile + (MAP_ROWS - 1) * GAP : 220 }}
          accessible
          accessibilityLabel={`Map of states. Stamps earned: ${stamps.map((s) => s.name).join(', ') || 'none yet'}.`}>
          {tile
            ? Object.entries(STATES).map(([code, s]) => {
                const has = earned.has(code);
                return (
                  <View
                    key={code}
                    style={[styles.tile, {
                      width: tile, height: tile, left: s.col * (tile + GAP), top: s.row * (tile + GAP),
                      backgroundColor: has ? s.color : p.tileLocked, borderColor: has ? s.accent : 'transparent',
                    }]}>
                    {has && tile > 26 ? <Text style={{ fontSize: tile * 0.34 }}>{s.emblem}</Text> : null}
                    <Text style={{ fontSize: Math.max(8, tile * 0.26), fontWeight: '800', color: has ? '#FFFFFF' : p.tileLockedText }}>{code}</Text>
                  </View>
                );
              })
            : null}
        </View>
      </Card>

      <SectionLabel>{stamps.length ? 'Stamps' : 'No stamps yet'}</SectionLabel>
      {stamps.length === 0 ? (
        <Text style={[type.body, { color: p.inkSoft }]}>
          Climb in a new state and its stamp shows up here. Stamps come from the state on each climb, which you can set in the web app.
        </Text>
      ) : (
        stamps.map((s) => (
          <View key={s.code} style={[styles.stamp, { backgroundColor: s.color }]}>
            <Text style={{ fontSize: 30 }}>{s.emblem}</Text>
            <View style={{ flex: 1 }}>
              <Text style={[type.heading, { color: '#FFFFFF' }]}>{s.name}</Text>
              <Text style={[type.small, { color: '#FFFFFF', opacity: 0.9 }]}>{s.tagline}</Text>
            </View>
            <Text style={[type.small, { color: '#FFFFFF', fontWeight: '700' }]}>{formatDay(s.earnedOn)}</Text>
          </View>
        ))
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  tile: { position: 'absolute', borderRadius: 6, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  stamp: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.lg, borderRadius: radius.lg },
});
