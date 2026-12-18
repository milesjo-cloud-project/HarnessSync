// Wall angle picker: a small drawing of the wall for each angle, so climbers
// pick by shape instead of reading four words.

import { Pressable, StyleSheet, Text, View } from 'react-native';

import { WALL_ANGLES } from '@/lib/grades';
import { radius, space, type, usePalette } from '@/theme/tokens';

const TILT: Record<string, { rotate: string; top?: boolean }> = {
  Slab: { rotate: '28deg' },
  Vertical: { rotate: '0deg' },
  Overhang: { rotate: '-28deg' },
  Roof: { rotate: '90deg', top: true },
};

export function AngleGlyph({ angle, color, size = 30 }: { angle: string; color: string; size?: number }) {
  const tilt = TILT[angle] ?? TILT.Vertical;
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: tilt.top ? 'flex-start' : 'center' }}>
      <View style={{
        width: 5, height: size * 0.95, borderRadius: 3, backgroundColor: color,
        transform: [{ rotate: tilt.rotate }], marginTop: tilt.top ? -size * 0.42 : 0,
      }} />
      <View style={[styles.ground, { backgroundColor: color, width: size }]} />
    </View>
  );
}

export function AnglePicker({ value, onChange }: { value: string; onChange: (angle: string) => void }) {
  const p = usePalette();
  return (
    <View accessibilityRole="radiogroup" style={styles.row}>
      {WALL_ANGLES.map((angle) => {
        const selected = angle === value;
        return (
          <Pressable
            key={angle}
            onPress={() => onChange(angle)}
            accessibilityRole="radio"
            accessibilityState={{ selected }}
            accessibilityLabel={`${angle} wall`}
            style={({ pressed }) => [styles.tile, {
              backgroundColor: selected ? p.brand : p.surface, borderColor: selected ? p.brand : p.line, opacity: pressed ? 0.8 : 1,
            }]}>
            <AngleGlyph angle={angle} color={selected ? p.onBrand : p.ink} />
            <Text style={[type.small, { color: selected ? p.onBrand : p.ink, fontWeight: '700' }]}>{angle}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: space.sm },
  tile: { flex: 1, alignItems: 'center', gap: space.sm, paddingVertical: space.md, borderRadius: radius.md, borderWidth: 1.5, minHeight: 80 },
  ground: { position: 'absolute', bottom: -2, height: 2, opacity: 0.35 },
});
