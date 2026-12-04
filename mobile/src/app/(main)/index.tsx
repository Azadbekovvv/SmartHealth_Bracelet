
import { useInterfaceLanguage } from '../../interface-language';
import { ScreenBackdrop } from '../../components/screen-backdrop';
import { palette } from '../../smarthealth-theme';
import { router, useFocusEffect } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import AirQualityCard from '../../components/air-quality-card';
import { BraceletArt } from '../../components/bracelet-art';
import {
  GlowPulse,
  MotionPressable,
  Reveal,
} from '../../components/smarthealth-motion';
import {
  HealthTrend,
  healthMetrics,
} from '../../components/health-trend';
import type {
  HealthMetric,
  HealthSummary,
} from '../../components/health-trend';
import { mainScreenStyles } from '../../components/main-screen-styles';
import {
  WellnessButton,
  wellnessStyles as styles,
} from '../../components/wellness-ui';
import {
  messageOf,
  wellnessApi,
  WellnessError,
} from '../../wellness-api';

type Language = 'ru' | 'kk' | 'en';

type Device = {
  id: number;
  name: string;
  last_seen_at: string | null;
  detached_at: string | null;
};

type Reading = {
  heart_rate: number | null;
  battery_level: number | null;
  measured_at: string;
};

type Dashboard = {
  name: string;
  device?: Device;
  latest?: Reading;
  trend?: HealthSummary;
  unread?: number;
  error?: string;
};

const translations = {
  ru: {
    night: 'Доброй ночи',
    morning: 'Доброе утро',
    afternoon: 'Добрый день',
    evening: 'Добрый вечер',
    battery: 'Заряд',
    lastSeen: 'Последняя связь',
    bracelet: 'Браслет',
    connect: 'Подключить браслет',
    waiting: 'Ожидает синхронизации',
    heartRate: 'Пульс',
    trend: 'Динамика пульса',
    oldReadings:
      'Последние показания доступны в истории здоровья.',
    noMeasurements: 'Пока нет измерений.',
    connectForMeasurements:
      'Подключи браслет для получения измерений.',
    measurementError:
      'Не удалось загрузить часть измерений.',
    details: 'Подробная статистика ›',
    retry: 'Повторить',
    loading: 'Загружаем данные…',
  },
  kk: {
    night: 'Қайырлы түн',
    morning: 'Қайырлы таң',
    afternoon: 'Қайырлы күн',
    evening: 'Қайырлы кеш',
    battery: 'Қуат деңгейі',
    lastSeen: 'Соңғы байланыс',
    bracelet: 'Білезік',
    connect: 'Білезікті қосу',
    waiting: 'Синхрондауды күтуде',
    heartRate: 'Тамыр соғысы',
    trend: 'Тамыр соғысының өзгеруі',
    oldReadings:
      'Соңғы көрсеткіштер денсаулық тарихында қолжетімді.',
    noMeasurements: 'Әзірге өлшемдер жоқ.',
    connectForMeasurements:
      'Өлшемдерді алу үшін білезікті қосыңыз.',
    measurementError:
      'Кейбір өлшемдерді жүктеу мүмкін болмады.',
    details: 'Толық статистика ›',
    retry: 'Қайталау',
    loading: 'Деректер жүктелуде…',
  },
  en: {
    night: 'Good night',
    morning: 'Good morning',
    afternoon: 'Good afternoon',
    evening: 'Good evening',
    battery: 'Battery',
    lastSeen: 'Last seen',
    bracelet: 'Bracelet',
    connect: 'Connect bracelet',
    waiting: 'Waiting to sync',
    heartRate: 'Heart rate',
    trend: 'Heart rate trend',
    oldReadings:
      'Previous readings are available in your health history.',
    noMeasurements: 'No measurements yet.',
    connectForMeasurements:
      'Connect a bracelet to receive measurements.',
    measurementError:
      'Some measurements could not be loaded.',
    details: 'Detailed statistics ›',
    retry: 'Retry',
    loading: 'Loading data…',
  },
} as const;

const locales: Record<Language, string> = {
  ru: 'ru-RU',
  kk: 'kk-KZ',
  en: 'en-US',
};

export default function HomeScreen() {
  const ui = useInterfaceLanguage();

  const language: Language =
    ui.code === 'kk' || ui.code === 'en'
      ? ui.code
      : 'ru';

  const words = translations[language];

  const [data, setData] = useState<Dashboard>();
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    const interval = setInterval(
      () => setNow(Date.now()),
      30000
    );

    return () => clearInterval(interval);
  }, []);

  useFocusEffect(
    useCallback(() => {
      let active = true;

      if (retry) setError('');

      const unread = wellnessApi<{ count: number }>(
        '/notifications/unread-count?exclude_spo2=true'
      ).catch(() => undefined);

      void Promise.all([
        wellnessApi<{ name: string }>('/auth/me'),
        wellnessApi<Device[]>('/bracelets'),
      ])
        .then(async ([user, devices]) => {
          const device = devices.find(
            (item) => !item.detached_at
          );

          if (!device) {
            const unreadCount = await unread;

            if (active) {
              setData({
                name: user.name,
                unread: unreadCount?.count,
              });
            }

            return;
          }

          const base = '/bracelets/' + device.id;

          const [latest, trend, result] =
            await Promise.allSettled([
              wellnessApi<Reading>(
                base + '/measurements/latest'
              ),
              wellnessApi<HealthSummary>(
                base + '/health-summary'
              ),
              unread,
            ]);

          if (active) {
            setData({
              name: user.name,
              device,
              latest:
                latest.status === 'fulfilled'
                  ? latest.value
                  : undefined,
              trend:
                trend.status === 'fulfilled'
                  ? trend.value
                  : undefined,
              unread:
                result.status === 'fulfilled'
                  ? result.value?.count
                  : undefined,
              error:
                trend.status === 'rejected' ||
                (latest.status === 'rejected' &&
                  !(
                    latest.reason instanceof WellnessError &&
                    latest.reason.status === 404
                  ))
                  ? 'measurement_load_error'
                  : undefined,
            });
          }
        })
        .catch((reason: unknown) => {
          if (active) setError(messageOf(reason));
        });

      return () => {
        active = false;
      };
    }, [retry])
  );

  const hour = new Date(now).getHours();

  const greeting =
    hour < 6
      ? words.night
      : hour < 12
        ? words.morning
        : hour < 18
          ? words.afternoon
          : words.evening;

  const latestTime = data?.latest
    ? Date.parse(data.latest.measured_at)
    : NaN;

  const age = now - latestTime;

  const todayReading =
    age >= 0 && age < 60 * 60 * 1000
      ? data?.latest
      : undefined;

  function openHealth(metric: HealthMetric) {
    if (data?.device) {
      router.push({
        pathname: '/health',
        params: {
          id: String(data.device.id),
          metric,
        },
      });
    }
  }

  function formatDate(value: string) {
    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {
      return '—';
    }

    return date.toLocaleString(locales[language]);
  }

  function translateError(value: string) {
    const translated = ui.t(value);

    return translated;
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
        <View style={homeStyles.header}>
          <Text
            accessibilityRole="header"
            style={[
              styles.heading,
              homeStyles.heading,
            ]}
          >
            {data
              ? `${greeting}, ${data.name}!`
              : greeting}
          </Text>

          <MotionPressable
            accessibilityRole="button"
            accessibilityLabel={`${
              ui.notifications
            }${
              data?.unread
                ? ' · ' +
                  ui.unread +
                  ' ' +
                  data.unread
                : ''
            }`}
            onPress={() =>
              router.push('/notifications')
            }
            style={homeStyles.bell}
          >
            <SymbolView
              name={{
                ios: 'bell',
                android: 'notifications',
                web: 'notifications',
              }}
              size={22}
              tintColor={palette.text}
            />

            {!!data?.unread && (
              <Text
                style={{
                  color: palette.accent,
                  fontWeight: '800',
                }}
              >
                {data.unread}
              </Text>
            )}
          </MotionPressable>
        </View>

        {!!error && (
          <View style={styles.card}>
            <Text
              accessibilityRole="alert"
              style={styles.error}
            >
              {translateError(error)}
            </Text>

            <WellnessButton
              quiet
              title={words.retry}
              onPress={() =>
                setRetry(retry + 1)
              }
            />
          </View>
        )}

        {!data && !error && (
          <Text style={styles.note}>
            {words.loading}
          </Text>
        )}

        {data && (
          <>
            <Reveal>
              <MotionPressable
                accessibilityRole="button"
                onPress={() =>
                  router.push('/bracelet')
                }
                style={[
                  styles.card,
                  homeStyles.device,
                ]}
              >
                <View
                  style={[
                    styles.row,
                    { flexWrap: 'nowrap' },
                  ]}
                >
                  <View
                    style={{
                      flex: 1,
                      gap: 4,
                    }}
                  >
                    <Text style={styles.title}>
                      {data.device?.name ??
                        'SmartHealth Bracelet'}
                    </Text>

                    <Text style={styles.text}>
                      {data.device
                        ? `${
                            words.battery
                          } ${
                            data.latest
                              ?.battery_level ??
                            '—'
                          }${
                            data.latest
                              ?.battery_level !=
                            null
                              ? '%'
                              : ''
                          }`
                        : words.connect}
                    </Text>

                    {data.device && (
                      <Text style={styles.note}>
                        {data.device.last_seen_at
                          ? `${
                              words.lastSeen
                            } · ${formatDate(
                              data.device
                                .last_seen_at
                            )}`
                          : words.waiting}
                      </Text>
                    )}
                  </View>

                  <BraceletArt />
                </View>
              </MotionPressable>
            </Reveal>

            <Reveal delay={45}>
              <MotionPressable
                accessibilityRole="button"
                disabled={!data.device}
                onPress={() =>
                  openHealth('heart_rate')
                }
                style={[
                  styles.card,
                  homeStyles.metric,
                  homeStyles.heart,
                ]}
              >
                <GlowPulse
                  duration={1000}
                  style={{
                    alignSelf: 'flex-start',
                  }}
                >
                  <SymbolView
                    name={{
                      ios: 'heart.fill',
                      android: 'favorite',
                      web: 'favorite',
                    }}
                    tintColor={palette.danger}
                    size={23}
                  />
                </GlowPulse>

                <Text style={styles.text}>
                  {words.heartRate}
                </Text>

                <Text
                  style={homeStyles.metricValue}
                >
                  {todayReading?.heart_rate ??
                    '—'}
                </Text>

                <Text style={styles.note}>
                  {healthMetrics.heart_rate.unit}
                  {' · '}
                  {words.bracelet}
                </Text>
              </MotionPressable>
            </Reveal>

            {data.latest && !todayReading && (
              <Text style={styles.note}>
                {words.oldReadings}
              </Text>
            )}

            <Reveal
              delay={90}
              style={styles.card}
            >
              <Text style={styles.title}>
                {words.trend}
              </Text>

              {data.trend ? (
                <HealthTrend
                  data={data.trend}
                  metric="heart_rate"
                  period="day"
                />
              ) : (
                <Text style={styles.note}>
                  {data.device
                    ? data.error ===
                      'measurement_load_error'
                      ? words.measurementError
                      : words.noMeasurements
                    : words.connectForMeasurements}
                </Text>
              )}

              {data.device && (
                <WellnessButton
                  quiet
                  title={words.details}
                  onPress={() =>
                    openHealth('heart_rate')
                  }
                />
              )}
            </Reveal>
          </>
        )}

        <Reveal delay={125}>
          <AirQualityCard />
        </Reveal>
      </ScrollView>
    </SafeAreaView>
  );
}

const homeStyles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
    paddingBottom: 4,
  },
  heading: {
    flex: 1,
    paddingTop: 4,
  },
  bell: {
    minWidth: 48,
    minHeight: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: palette.surface,
  },
  device: {
    backgroundColor: palette.emeraldDark,
    backgroundImage:
      'linear-gradient(135deg, #203231, #0C3E32)',
  },
  metric: {
    flex: 1,
    gap: 4,
    padding: 13,
  },
  heart: {
    backgroundColor: '#38272F',
    borderColor: '#66404A',
    backgroundImage:
      'linear-gradient(150deg, #4A3039, #27232A)',
  },
  metricValue: {
    color: palette.text,
    fontWeight: '800',
    fontSize: 35,
    fontVariant: ['tabular-nums'],
    letterSpacing: -1,
  },
});
