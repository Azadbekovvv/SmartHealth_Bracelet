import { Tabs } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import type { SymbolViewProps } from 'expo-symbols';
import { useEffect } from 'react';
import { useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { setAppearance, useAppearance } from '../../appearance';
import type { Appearance } from '../../appearance';
import { getToken } from '../../session';
import { wellnessApi } from '../../wellness-api';

function tabIcon(name: SymbolViewProps['name']) {
  return function TabIcon({ color }: { color: SymbolViewProps['tintColor'] }) {
    return <SymbolView name={name} size={22} tintColor={color} />;
  };
}

export const unstable_settings = { anchor: 'index' };
function hiddenTabButton() { return null; }

export default function MainLayout() {
  const contrast = useAppearance() === 'contrast';
  const { bottom } = useSafeAreaInsets();
  const { fontScale } = useWindowDimensions();
  const tabBarHeight = Math.max(64, Math.ceil(22 + 28 * fontScale + 16)) + bottom;
  useEffect(() => {
    let active = true;
    if (getToken()) void wellnessApi<{ preferences: { theme?: Appearance } }>('/settings').then(({ preferences }) => {
      if (active) setAppearance(preferences.theme);
    }).catch(() => {});
    return () => { active = false; setAppearance(); };
  }, []);
  return (
    <Tabs
      backBehavior="history"
      detachInactiveScreens={false}
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: '#F4F8F7' },
        tabBarPosition: 'bottom',
        tabBarLabelPosition: 'below-icon',
        tabBarActiveTintColor: contrast ? '#163442' : '#115E59',
        tabBarActiveBackgroundColor: contrast ? '#BDECE2' : '#F4F8F7',
        tabBarInactiveTintColor: '#163442',
        tabBarLabelStyle: { fontSize: 11, fontWeight: '700' },
        tabBarItemStyle: { minWidth: 48, minHeight: 48 },
        tabBarStyle: { height: tabBarHeight, paddingTop: 4, backgroundColor: '#FFFFFF', borderTopColor: contrast ? '#163442' : '#BFD4CF',
          width: '100%', maxWidth: 720, alignSelf: 'center' },
      }}>
      <Tabs.Screen name="index" options={{ title: 'Главная', tabBarIcon: tabIcon({ ios: 'house', android: 'home', web: 'home' }) }} />
      <Tabs.Screen name="activity" options={{ title: 'Активность', tabBarIcon: tabIcon({ ios: 'waveform.path', android: 'show_chart', web: 'show_chart' }) }} />
      <Tabs.Screen name="my-day" options={{ title: 'Мой день', tabBarIcon: tabIcon({ ios: 'calendar', android: 'calendar_today', web: 'calendar_today' }) }} />
      <Tabs.Screen name="assistant" options={{ title: 'AI', tabBarAccessibilityLabel: 'AI Assistant', tabBarIcon: tabIcon({ ios: 'sparkles', android: 'auto_awesome', web: 'auto_awesome' }) }} />
      <Tabs.Screen name="profile" options={{ title: 'Профиль', tabBarIcon: tabIcon({ ios: 'person', android: 'person', web: 'person' }) }} />
      <Tabs.Screen name="bracelet" options={{ tabBarButton: hiddenTabButton, tabBarItemStyle: { display: 'none' } }} />
    </Tabs>
  );
}
