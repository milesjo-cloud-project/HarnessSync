import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { HarnessProvider } from '@/lib/store';
import { usePalette } from '@/theme/tokens';

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <HarnessProvider>
        <Screens />
      </HarnessProvider>
    </SafeAreaProvider>
  );
}

function Screens() {
  const p = usePalette();
  return (
    <>
      <StatusBar style="auto" />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: p.bg } }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="welcome" />
        <Stack.Screen
          name="account"
          options={{ presentation: 'modal', headerShown: true, title: 'Account', headerStyle: { backgroundColor: p.bg }, headerTintColor: p.ink }}
        />
      </Stack>
    </>
  );
}
