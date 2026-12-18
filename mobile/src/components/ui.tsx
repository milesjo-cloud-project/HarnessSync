// Building blocks for every screen, so the new look stays consistent.

import { Link, type Href } from 'expo-router';
import type { ReactNode } from 'react';
import {
  ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View,
  type StyleProp, type TextInputProps, type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useHarness } from '@/lib/store';
import { radius, space, type, usePalette } from '@/theme/tokens';

export function Screen({ title, kicker, children, right }: {
  title: string; kicker?: string; children: ReactNode; right?: ReactNode;
}) {
  const p = usePalette();
  const insets = useSafeAreaInsets();
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: p.bg }}
      contentContainerStyle={{ paddingTop: insets.top + space.lg, paddingBottom: space.xxl * 2, paddingHorizontal: space.lg, gap: space.lg, maxWidth: 640, width: '100%', alignSelf: 'center' }}
      keyboardShouldPersistTaps="handled">
      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          {kicker ? <Text style={[type.label, { color: p.inkSoft }]}>{kicker}</Text> : null}
          <Text accessibilityRole="header" style={[type.display, { color: p.ink }]}>{title}</Text>
        </View>
        {right ?? <HeaderStatus />}
      </View>
      <Notice />
      {children}
    </ScrollView>
  );
}

/** Sync status in the corner of every screen; tapping it opens Account. */
export function HeaderStatus() {
  const p = usePalette();
  const { mode, queue, sync } = useHarness();
  let label = 'Synced';
  let tone = { bg: p.brandSoft, fg: p.ink };
  if (mode === 'sample') label = 'Sample';
  else if (sync.busy) label = 'Syncing';
  else if (sync.needsReconnect) { label = 'Reconnect'; tone = { bg: p.accentSoft, fg: p.accent }; }
  else if (queue.length) { label = `${queue.length} waiting`; tone = { bg: p.warnSoft, fg: p.warn }; }
  return (
    <Link href="/account" asChild>
      <Pressable accessibilityRole="button" accessibilityLabel={`Account. ${label}`} hitSlop={8}
        style={({ pressed }) => [styles.pill, { backgroundColor: tone.bg, opacity: pressed ? 0.7 : 1 }]}>
        {sync.busy ? <ActivityIndicator size="small" color={tone.fg} /> : <View style={[styles.dot, { backgroundColor: tone.fg }]} />}
        <Text style={[type.small, { color: tone.fg, fontWeight: '700' }]}>{label}</Text>
      </Pressable>
    </Link>
  );
}

/** What the server said after a sync (a new personal best, or a change it skipped), until dismissed. */
export function Notice() {
  const p = usePalette();
  const { notice, clearNotice } = useHarness();
  if (!notice) return null;
  return (
    <Pressable onPress={clearNotice} accessibilityRole="button" accessibilityLabel={`${notice}. Dismiss`}
      accessibilityLiveRegion="polite" style={[styles.card, { backgroundColor: p.brandSoft, borderColor: p.line, gap: space.xs }]}>
      <Text style={[type.body, { color: p.ink, fontWeight: '700' }]}>{notice}</Text>
      <Text style={[type.small, { color: p.inkSoft }]}>Tap to dismiss</Text>
    </Pressable>
  );
}

export function Card({ children, style, tint }: { children: ReactNode; style?: StyleProp<ViewStyle>; tint?: string }) {
  const p = usePalette();
  return <View style={[styles.card, { backgroundColor: tint ?? p.surface, borderColor: p.line }, style]}>{children}</View>;
}

export function SectionLabel({ children, right }: { children: ReactNode; right?: ReactNode }) {
  const p = usePalette();
  return (
    <View style={styles.headerRow}>
      <Text style={[type.label, { color: p.inkSoft, flex: 1 }]}>{children}</Text>
      {right}
    </View>
  );
}

export function Chip({ label, selected, onPress, color, size = 'md', accessibilityLabel }: {
  label: string; selected: boolean; onPress: () => void; color?: string; size?: 'md' | 'lg'; accessibilityLabel?: string;
}) {
  const p = usePalette();
  const active = color ?? p.brand;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      accessibilityLabel={accessibilityLabel ?? label}
      style={({ pressed }) => [
        styles.chip,
        size === 'lg' && styles.chipLarge,
        { backgroundColor: selected ? active : p.surface, borderColor: selected ? active : p.line, opacity: pressed ? 0.75 : 1 },
      ]}>
      <Text style={[size === 'lg' ? type.heading : type.small, { color: selected ? (color ? '#FFFFFF' : p.onBrand) : p.ink, fontWeight: '700' }]}>
        {label}
      </Text>
    </Pressable>
  );
}

export function Button({ label, onPress, kind = 'primary', busy, disabled }: {
  label: string; onPress: () => void; kind?: 'primary' | 'secondary' | 'danger'; busy?: boolean; disabled?: boolean;
}) {
  const p = usePalette();
  const colors = {
    primary: { bg: p.accent, fg: p.onAccent, border: p.accent },
    secondary: { bg: p.surface, fg: p.ink, border: p.line },
    danger: { bg: p.surface, fg: p.danger, border: p.line },
  }[kind];
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || busy}
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled || busy, busy }}
      style={({ pressed }) => [styles.button, {
        backgroundColor: colors.bg, borderColor: colors.border, opacity: disabled ? 0.45 : pressed ? 0.85 : 1,
      }]}>
      {busy ? <ActivityIndicator color={colors.fg} /> : <Text style={[type.heading, { color: colors.fg }]}>{label}</Text>}
    </Pressable>
  );
}

export function Field({ label, hint, ...props }: TextInputProps & { label: string; hint?: string }) {
  const p = usePalette();
  return (
    <View style={{ gap: space.xs }}>
      <Text style={[type.small, { color: p.ink, fontWeight: '700' }]}>{label}</Text>
      <TextInput
        placeholderTextColor={p.inkSoft}
        accessibilityLabel={label}
        {...props}
        style={[styles.input, { color: p.ink, backgroundColor: p.surface, borderColor: p.line }, props.multiline && { minHeight: 88, textAlignVertical: 'top' }]}
      />
      {hint ? <Text style={[type.small, { color: p.inkSoft }]}>{hint}</Text> : null}
    </View>
  );
}

export function Empty({ title, body, action }: { title: string; body: string; action?: { label: string; href: Href } }) {
  const p = usePalette();
  return (
    <Card style={{ alignItems: 'flex-start', gap: space.sm }}>
      <Text style={[type.heading, { color: p.ink }]}>{title}</Text>
      <Text style={[type.body, { color: p.inkSoft }]}>{body}</Text>
      {action ? (
        <Link href={action.href} style={[type.heading, { color: p.accent, paddingVertical: space.sm }]}>{action.label}</Link>
      ) : null}
    </Card>
  );
}

/** A grade in a rounded square, coloured by discipline. */
export function GradeBadge({ grade, color, size = 52 }: { grade: string; color: string; size?: number }) {
  return (
    <View style={[styles.badge, { width: size, height: size, backgroundColor: color }]}>
      <Text style={{ color: '#FFFFFF', fontWeight: '800', fontSize: grade.length > 3 ? size * 0.28 : size * 0.36 }}>{grade}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, minHeight: 36, borderRadius: radius.pill },
  dot: { width: 8, height: 8, borderRadius: 4 },
  card: { borderRadius: radius.lg, padding: space.lg, borderWidth: StyleSheet.hairlineWidth },
  chip: { paddingHorizontal: 14, minHeight: 44, borderRadius: radius.pill, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  chipLarge: { minHeight: 56, paddingHorizontal: 18, borderRadius: radius.md },
  button: { minHeight: 56, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, paddingHorizontal: space.lg },
  input: { minHeight: 48, borderWidth: 1.5, borderRadius: radius.sm, paddingHorizontal: space.md, fontSize: 16 },
  badge: { borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
});
