
import {
  interfaceLanguage,
  useInterfaceLanguage,
} from '../../interface-language';
import { useSmartHealthReducedMotion } from '../../components/smarthealth-motion';
import { palette } from '../../smarthealth-theme';
import { Tabs } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import type { SymbolViewProps } from 'expo-symbols';
import { useEffect } from 'react';
import {
  Platform,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  setAppearance,
  useAppearance,
} from '../../appearance';
import type { Appearance } from '../../appearance';
import { getToken } from '../../session';
import { wellnessApi } from '../../wellness-api';

function tabIcon(name: SymbolViewProps['name']) {
  return function TabIcon({
    color,
  }: {
    color: SymbolViewProps['tintColor'];
  }) {
    return (
      <SymbolView
        name={name}
        size={22}
        tintColor={color}
      />
    );
  };
}

export const unstable_settings = {
  anchor: 'index',
};

function hiddenTabButton() {
  return null;
}

export default function MainLayout() {
  const reduce = useSmartHealthReducedMotion();
  const contrast = useAppearance() === 'contrast';
  const { bottom } = useSafeAreaInsets();
  const ui = useInterfaceLanguage();
  const { fontScale, width } = useWindowDimensions();

  const tabBarHeight =
    Math.max(64, Math.ceil(22 + 28 * fontScale + 16)) +
    bottom;

  useEffect(() => {
    let active = true;

    // Запоминаем язык в момент загрузки.
    // Если пользователь переключит язык до ответа сервера,
    // старый ответ не должен сбрасывать его выбор.
    const initialLanguage = interfaceLanguage.read();

    if (getToken()) {
      void wellnessApi<{
        preferences: {
          theme?: Appearance;
          language?: string;
        };
      }>('/settings')
        .then(({ preferences }) => {
          if (!active) return;

          setAppearance(preferences.theme);

          if (
            interfaceLanguage.read() === initialLanguage
          ) {
            interfaceLanguage.set(preferences.language);
          }
        })
        .catch(() => {});
    }

    return () => {
      active = false;
      setAppearance();
    };
  }, []);

  const aiAccessibilityLabel =
    ui.code === 'kk'
      ? 'Жасанды интеллект көмекшісі'
      : ui.code === 'en'
        ? 'AI Assistant'
        : 'ИИ-ассистент';

  return (
    <Tabs
      backBehavior="history"
      detachInactiveScreens={false}
      screenOptions={{
        headerShown: false,
        animation: reduce ? 'none' : 'fade',
        sceneStyle: {
          backgroundColor: palette.background,
        },
        tabBarPosition: 'bottom',
        tabBarHideOnKeyboard: Platform.OS !== 'web',
        tabBarLabelPosition: 'below-icon',
        tabBarActiveTintColor: palette.accent,
        tabBarActiveBackgroundColor: palette.emeraldDark,
        tabBarInactiveTintColor: contrast
          ? palette.text
          : palette.muted,
        tabBarLabelStyle: {
          fontSize: width < 375 ? 9 : 10,
          textAlign: 'center',
          fontWeight: '700',
        },
        tabBarItemStyle: {
          minWidth: 0,
          minHeight: 48,
          marginHorizontal: width < 375 ? 1 : 3,
          borderRadius: 12,
        },
        tabBarStyle: {
          height: tabBarHeight,
          paddingTop: 4,
          backgroundColor: palette.surface,
          borderTopColor: contrast
            ? palette.text
            : palette.border,
          width: '100%',
          maxWidth: 720,
          alignSelf: 'center',
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: ui.home,
          tabBarLabel: ui.home,
          tabBarAccessibilityLabel: ui.home,
          tabBarIcon: tabIcon({
            ios: 'house',
            android: 'home',
            web: 'home',
          }),
        }}
      />

      <Tabs.Screen
        name="activity"
        options={{
          title: ui.activity,
          tabBarLabel: ui.activity,
          tabBarAccessibilityLabel: ui.activity,
          tabBarIcon: tabIcon({
            ios: 'figure.walk',
            android: 'directions_walk',
            web: 'directions_walk',
          }),
        }}
      />

      <Tabs.Screen
        name="my-day"
        options={{
          title: ui.planner,
          tabBarLabel: ui.planner,
          tabBarAccessibilityLabel: ui.planner,
          tabBarIcon: tabIcon({
            ios: 'calendar',
            android: 'calendar_today',
            web: 'calendar_today',
          }),
        }}
      />

      <Tabs.Screen
        name="assistant"
        options={{
          title: 'AI',
          tabBarLabel: 'AI',
          tabBarAccessibilityLabel: aiAccessibilityLabel,
          tabBarIcon: tabIcon({
            ios: 'sparkles',
            android: 'auto_awesome',
            web: 'auto_awesome',
          }),
        }}
      />

      <Tabs.Screen
        name="profile"
        options={{
          title: ui.profile,
          tabBarLabel: ui.profile,
          tabBarAccessibilityLabel: ui.profile,
          tabBarIcon: tabIcon({
            ios: 'person',
            android: 'person',
            web: 'person',
          }),
        }}
      />

      <Tabs.Screen
        name="bracelet"
        options={{
          tabBarButton: hiddenTabButton,
          tabBarItemStyle: {
            display: 'none',
          },
        }}
      />
    </Tabs>
  );
}
