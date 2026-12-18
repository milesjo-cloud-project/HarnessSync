// HarnessSync 2027 look: chalk-white paper, deep forest ink (the brand green,
// carried over from the web app), and a hold-orange accent for actions.
// Every text colour here passes WCAG AA on the surface it's used on.

import { useColorScheme } from 'react-native';

const light = {
  bg: '#F5F2EC', // chalk
  surface: '#FFFFFF',
  surfaceAlt: '#ECE7DE',
  ink: '#10241E',
  inkSoft: '#56665F',
  line: '#E2DCD1',
  brand: '#173E36', // forest
  brandSoft: '#D9E8DF',
  onBrand: '#FFFFFF',
  accent: '#C2410C', // hold orange, AA on white
  accentBright: '#F06A35',
  accentSoft: '#FDE7DC',
  onAccent: '#FFFFFF',
  boulder: '#C2410C',
  rope: '#0F6B7A',
  lime: '#D5EF83', // brand highlight from the web app
  danger: '#B42318',
  warn: '#8A5A00',
  warnSoft: '#FFF2CC',
  tileLocked: '#E9EDDF',
  tileLockedText: '#53665E',
};

const dark: typeof light = {
  bg: '#0B1512',
  surface: '#14211D',
  surfaceAlt: '#1C2C27',
  ink: '#EEF4F0',
  inkSoft: '#A7B8B0',
  line: '#26372F',
  brand: '#D5EF83',
  brandSoft: '#22362E',
  onBrand: '#0B1512',
  accent: '#FF8A57',
  accentBright: '#FF8A57',
  accentSoft: '#3A2219',
  onAccent: '#1A0D07',
  boulder: '#FF8A57',
  rope: '#5CC6D6',
  lime: '#D5EF83',
  danger: '#FF8B7E',
  warn: '#F5C451',
  warnSoft: '#33290F',
  tileLocked: '#1C2C27',
  tileLockedText: '#7E9188',
};

export type Palette = typeof light;

export function usePalette(): Palette {
  return useColorScheme() === 'dark' ? dark : light;
}

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 };
export const radius = { sm: 10, md: 16, lg: 24, pill: 999 };

export const type = {
  display: { fontSize: 34, fontWeight: '800' as const, letterSpacing: -0.8 },
  title: { fontSize: 22, fontWeight: '700' as const, letterSpacing: -0.3 },
  heading: { fontSize: 17, fontWeight: '700' as const },
  body: { fontSize: 16, fontWeight: '400' as const },
  label: { fontSize: 13, fontWeight: '700' as const, letterSpacing: 0.6, textTransform: 'uppercase' as const },
  small: { fontSize: 13, fontWeight: '500' as const },
  stat: { fontSize: 30, fontWeight: '800' as const, letterSpacing: -0.6 },
};

export const disciplineColor = (p: Palette, discipline: string) => (discipline === 'Rope' ? p.rope : p.boulder);
