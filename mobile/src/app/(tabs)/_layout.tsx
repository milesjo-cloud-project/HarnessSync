import Ionicons from '@expo/vector-icons/Ionicons';
import { Redirect } from 'expo-router';
import { Tabs } from 'expo-router/js-tabs';
import { ActivityIndicator, View } from 'react-native';

import { useHarness } from '@/lib/store';
import { usePalette } from '@/theme/tokens';

type IconName = keyof typeof Ionicons.glyphMap;

const TABS: { name: string; title: string; icon: IconName; iconActive: IconName }[] = [
  { name: 'index', title: 'Log', icon: 'add-circle-outline', iconActive: 'add-circle' },
  { name: 'projects', title: 'Projects', icon: 'flag-outline', iconActive: 'flag' },
  { name: 'progress', title: 'Progress', icon: 'stats-chart-outline', iconActive: 'stats-chart' },
  { name: 'passport', title: 'Passport', icon: 'map-outline', iconActive: 'map' },
];

export default function TabLayout() {
  const p = usePalette();
  const { ready, mode } = useHarness();

  if (!ready) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: p.bg }}>
        <ActivityIndicator color={p.brand} />
      </View>
    );
  }
  if (mode === 'none') return <Redirect href="/welcome" />;

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: p.accent,
        tabBarInactiveTintColor: p.inkSoft,
        tabBarStyle: { backgroundColor: p.surface, borderTopColor: p.line, height: 64, paddingTop: 6 },
        tabBarLabelStyle: { fontSize: 12, fontWeight: '700' },
      }}>
      {TABS.map((tab) => (
        <Tabs.Screen
          key={tab.name}
          name={tab.name}
          options={{
            title: tab.title,
            tabBarIcon: ({ color, focused }) => <Ionicons name={focused ? tab.iconActive : tab.icon} size={24} color={color as string} />,
          }}
        />
      ))}
    </Tabs>
  );
}
