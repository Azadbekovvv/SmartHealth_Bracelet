
import { useInterfaceLanguage } from '../../interface-language';
import { ScreenBackdrop } from '../../components/screen-backdrop';
import { palette } from '../../smarthealth-theme';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SymbolView } from 'expo-symbols';
import type { SymbolViewProps } from 'expo-symbols';
import {
  MotionPressable,
  Reveal,
} from '../../components/smarthealth-motion';
import { SafeAreaView } from 'react-native-safe-area-context';
import { mainScreenStyles } from '../../components/main-screen-styles';
import AvatarPreview from '../../components/avatar-preview';
import {
  WellnessButton,
  wellnessStyles as styles,
} from '../../components/wellness-ui';
import { unregisterPush } from '../../push-registration';
import { clearToken } from '../../session';
import { messageOf, wellnessApi } from '../../wellness-api';

type Profile = {
  name: string;
  email: string;
  braceletCount: number;
  braceletId?: number;
};

type ActivityInfo = {
  current_streak: number;
  longest_streak: number;
  month: {
    days_goal_reached: number;
  };
};

type Language = 'ru' | 'kk' | 'en';

const translations = {
  ru: {
    bracelets: 'Браслетов',
    streak: 'Серия',
    record: 'Рекорд',
    monthlyGoals: 'Целей за месяц',
    days: 'дн.',
    help:
      'Подключай зарегистрированный браслет в разделе «Мой браслет». История шагов и здоровья доступна в аккаунте.',
    about:
      'SmartHealth 2.0 · здоровье, активность и личный планировщик.',
  },
  kk: {
    bracelets: 'Білезіктер саны',
    streak: 'Қатарынан',
    record: 'Рекорд',
    monthlyGoals: 'Бір айда орындалған мақсаттар',
    days: 'күн',
    help:
      'Тіркелген білезікті «Менің білезігім» бөлімінде қосыңыз. Қадамдар мен денсаулық тарихы аккаунтыңызда қолжетімді.',
    about:
      'SmartHealth 2.0 · денсаулық, белсенділік және жеке жоспарлаушы.',
  },
  en: {
    bracelets: 'Bracelets',
    streak: 'Streak',
    record: 'Best streak',
    monthlyGoals: 'Goals reached this month',
    days: 'days',
    help:
      'Connect your registered bracelet in the “My bracelet” section. Your step and health history is available in your account.',
    about:
      'SmartHealth 2.0 · health, activity, and personal planner.',
  },
} as const;

export default function ProfileScreen() {
  const ui = useInterfaceLanguage();

  const language: Language =
    ui.code === 'kk' || ui.code === 'en'
      ? ui.code
      : 'ru';

  const words = translations[language];

  const [profile, setProfile] = useState<Profile>();
  const [error, setError] = useState('');
  const [signingOut, setSigningOut] = useState(false);
  const [activity, setActivity] = useState<ActivityInfo>();
  const [information, setInformation] =
    useState<'help' | 'about'>();

  useFocusEffect(
    useCallback(() => {
      let active = true;

      void Promise.all([
        wellnessApi<{
          name: string;
          email: string;
        }>('/auth/me'),

        wellnessApi<
          {
            id: number;
            detached_at?: string | null;
          }[]
        >('/bracelets'),
      ])
        .then(([user, devices]) => {
          if (!active) return;

          setProfile({
            ...user,
            braceletCount: devices.filter(
              (device) => !device.detached_at
            ).length,
            braceletId:
              devices.find(
                (device) => !device.detached_at
              )?.id ?? devices[0]?.id,
          });

          setError('');
        })
        .catch((reason: unknown) => {
          if (active) {
            setError(messageOf(reason));
          }
        });

      void wellnessApi<ActivityInfo>('/activity')
        .then((result) => {
          if (active) setActivity(result);
        })
        .catch(() => {});

      return () => {
        active = false;
      };
    }, [])
  );

  async function logout() {
    if (signingOut) return;

    setSigningOut(true);

    await unregisterPush().catch(() => {});

    clearToken();

    router.replace('/login');
  }

  return (
    <SafeAreaView
      style={mainScreenStyles.safeArea}
      edges={['top', 'left', 'right']}
    >
      <ScreenBackdrop bottom />

      <ScrollView
        style={mainScreenStyles.column}
        contentContainerStyle={styles.shell}
      >
        <Reveal style={styles.card}>
          <Text
            accessibilityRole="header"
            style={styles.heading}
          >
            {ui.profile}
          </Text>

          {profile ? (
            <>
              <AvatarPreview
                initials={profile.name
                  .trim()
                  .slice(0, 1)
                  .toUpperCase()}
              />

              <Text style={styles.title}>
                {profile.name}
              </Text>

              <Text style={styles.text}>
                {profile.email}
              </Text>

              <Text style={styles.note}>
                {words.bracelets}: {profile.braceletCount}
              </Text>
            </>
          ) : (
            !error && (
              <ActivityIndicator
                color={palette.accent}
              />
            )
          )}

          {!!error && (
            <Text
              accessibilityRole="alert"
              style={styles.error}
            >
              {ui.t(error)}
            </Text>
          )}

          {activity && (
            <Text style={styles.note}>
              {words.streak}{' '}
              {activity.current_streak}{' '}
              {words.days}
              {' · '}
              {words.record}{' '}
              {activity.longest_streak}{' '}
              {words.days}
              {' · '}
              {words.monthlyGoals}{' '}
              {activity.month.days_goal_reached}
            </Text>
          )}
        </Reveal>

        <Reveal
          delay={55}
          style={profileStyles.links}
        >
          <ProfileLink
            icon={{
              ios: 'applewatch',
              android: 'watch',
              web: 'watch',
            }}
            title={ui.t('Мой браслет')}
            onPress={() =>
              router.push('/bracelet')
            }
          />

          <ProfileLink
            icon={{
              ios: 'heart.text.square',
              android: 'monitor_heart',
              web: 'monitor_heart',
            }}
            title={ui.t('История здоровья')}
            onPress={() =>
              router.push({
                pathname: '/health',
                params: {
                  id: String(
                    profile?.braceletId ?? ''
                  ),
                },
              })
            }
          />

          <ProfileLink
            icon={{
              ios: 'figure.walk',
              android: 'directions_walk',
              web: 'directions_walk',
            }}
            title={ui.t(
              'Активность и достижения'
            )}
            onPress={() =>
              router.push('/activity')
            }
          />

          <ProfileLink
            icon={{
              ios: 'bell',
              android: 'notifications',
              web: 'notifications',
            }}
            title={ui.notifications}
            onPress={() =>
              router.push('/notifications')
            }
          />

          <ProfileLink
            icon={{
              ios: 'location',
              android: 'location_on',
              web: 'location_on',
            }}
            title={ui.t('Безопасные зоны')}
            onPress={() =>
              router.push('/safe-zones')
            }
          />

          <ProfileLink
            icon={{
              ios: 'slider.horizontal.3',
              android: 'tune',
              web: 'tune',
            }}
            title={ui.t('Умные правила')}
            disabled={!profile?.braceletId}
            onPress={() =>
              router.push({
                pathname: '/alert-rules',
                params: {
                  braceletId: String(
                    profile?.braceletId
                  ),
                },
              })
            }
          />

          <ProfileLink
            icon={{
              ios: 'phone',
              android: 'call',
              web: 'call',
            }}
            title={ui.t(
              'Экстренные контакты'
            )}
            onPress={() =>
              router.push('/sos')
            }
          />

          <ProfileLink
            icon={{
              ios: 'gearshape',
              android: 'settings',
              web: 'settings',
            }}
            title={ui.t(
              'Профиль, безопасность и язык'
            )}
            onPress={() =>
              router.push('/settings')
            }
          />
        </Reveal>

        <Reveal
          delay={90}
          style={styles.card}
        >
          <View style={styles.row}>
            <WellnessButton
              quiet
              title={ui.t('Помощь')}
              onPress={() =>
                setInformation(
                  information === 'help'
                    ? undefined
                    : 'help'
                )
              }
            />

            <WellnessButton
              quiet
              title={ui.t('О приложении')}
              onPress={() =>
                setInformation(
                  information === 'about'
                    ? undefined
                    : 'about'
                )
              }
            />
          </View>

          {information === 'help' && (
            <Reveal>
              <Text style={styles.note}>
                {words.help}
              </Text>
            </Reveal>
          )}

          {information === 'about' && (
            <Reveal>
              <Text style={styles.note}>
                {words.about}
              </Text>
            </Reveal>
          )}

          <WellnessButton
            quiet
            title={ui.t('Выйти')}
            disabled={signingOut}
            onPress={() =>
              void logout()
            }
          />
        </Reveal>
      </ScrollView>
    </SafeAreaView>
  );
}

function ProfileLink({
  icon,
  title,
  onPress,
  disabled = false,
}: {
  icon: SymbolViewProps['name'];
  title: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <MotionPressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[
        profileStyles.link,
        disabled && {
          opacity: 0.48,
        },
      ]}
    >
      <SymbolView
        name={icon}
        size={19}
        tintColor={palette.accent}
      />

      <Text style={profileStyles.label}>
        {title}
      </Text>

      <SymbolView
        name={{
          ios: 'chevron.right',
          android: 'chevron_right',
          web: 'chevron_right',
        }}
        size={17}
        tintColor={palette.muted}
      />
    </MotionPressable>
  );
}

const profileStyles = StyleSheet.create({
  links: {
    gap: 5,
  },
  link: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: palette.surface,
    borderWidth: 1,
    borderColor: palette.border,
  },
  label: {
    flex: 1,
    color: palette.text,
    fontWeight: '700',
    fontSize: 14,
  },
});
