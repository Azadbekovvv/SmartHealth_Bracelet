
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
import { GlowPulse, MotionPressable, Reveal } from '../../components/smarthealth-motion';
import { HealthTrend, healthMetrics } from '../../components/health-trend';
import type { HealthMetric, HealthSummary } from '../../components/health-trend';
import { mainScreenStyles } from '../../components/main-screen-styles';
import { WellnessButton, wellnessStyles as styles } from '../../components/wellness-ui';
import { messageOf, wellnessApi, WellnessError } from '../../wellness-api';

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

type Language = 'ru' | 'kk' | 'en';

// Дополнительные переводы главной страницы.
// Уже существующие переводы берём из useInterfaceLanguage().
const homeTranslations = {
  ru: {
    loadMeasurementsError: 'Не удалось загрузить часть измерений.',
    noMeasurements: 'Пока нет измерений.',
    connectForMeasurements: 'Подключи браслет для получения измерений.',
    oldMeasurements: 'Последние показания доступны в истории здоровья.',
    details: 'Подробная статистика ›',
    battery: 'Заряд',
    lastSeen: 'Последняя связь',
    bracelet: 'Браслет',
    retry: 'Повторить',
  },
  kk: {
    loadMeasurementsError: 'Кейбір өлшемдерді жүктеу мүмкін болмады.',
    noMeasurements: 'Әзірге өлшемдер жоқ.',
    connectForMeasurements: 'Өлшемдерді алу үшін білезікті қосыңыз.',
    oldMeasurements: 'Соңғы көрсеткіштер денсаулық тарихында қолжетімді.',
    details: 'Толық статистика ›',
    battery: 'Қуат деңгейі',
    lastSeen: 'Соңғы байланыс',
    bracelet: 'Білезік',
    retry: 'Қайталау',
  },
  en: {
    loadMeasurementsError: 'Some measurements could not be loaded.',
    noMeasurements: 'No measurements yet.',
    connectForMeasurements: 'Connect a bracelet to receive measurements.',
    oldMeasurements: 'Previous readings are available in your health history.',
    details: 'Detailed statistics ›',
    battery: 'Battery',
    lastSeen: 'Last seen',
    bracelet: 'Bracelet',
    retry: 'Retry',
  },
} as const;

const dateLocales: Record<Language, string> = {
  ru: 'ru-RU',
  kk: 'kk-KZ',
  en: 'en-US',
};

export default function HomeScreen() {
  const ui = useInterfaceLanguage();
  const language: Language =
    ui.code === 'kk' || ui.code === 'en' ? ui.code : 'ru';

  const words = homeTranslations[language];

  const [data, setData] = useState<Dashboard>();
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 30000);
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
          const device = devices.find((item) => !item.detached_at);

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

          const [latest, trend, result] = await Promise.allSettled([
            wellnessApi<Reading>(base + '/measurements/latest'),
            wellnessApi<HealthSummary>(base + '/health-summary'),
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
                  ? 'loadMeasurementsError'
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
      ? 'Доброй ночи'
      : hour < 12
        ? 'Доброе утро'
        : hour < 18
          ? 'Добрый день'
          : 'Добрый вечер';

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
    return new Date(value).toLocaleString(dateLocales[language]);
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
            style={[styles.heading, homeStyles.heading]}
          >
            {data
              ? `${ui.t(greeting)}, ${data.name}!`
              : ui.t(greeting)}
          </Text>

          <MotionPressable
            accessibilityRole="button"
            accessibilityLabel={`${ui.notifications}${
              data?.unread
                ? ' · ' + ui.unread + ' ' + data.unread
                : ''
            }`}
            onPress={() => router.push('/notifications')}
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
              {ui.t(error)}
            </Text>

            <WellnessButton
              quiet
              title={words.retry}
              onPress={() => setRetry(retry + 1)}
            />
          </View>
        )}

        {!data && !error && (
          <Text style={styles.note}>
            {ui.t('Загружаем данные…')}
          </Text>
        )}

        {data && (
          <>
            <Reveal>
              <MotionPressable
                accessibilityRole="button"
                onPress={() => router.push('/bracelet')}
                style={[styles.card, homeStyles.device]}
              >
                <View
                  style={[
                    styles.row,
                    { flexWrap: 'nowrap' },
                  ]}
                >
                  <View style={{ flex: 1, gap: 4 }}>
                    <Text style={styles.title}>
                      {data.device?.name ?? 'SmartHealth Bracelet'}
                    </Text>

                    <Text style={styles.text}>
                      {data.device
                        ? `${words.battery} ${
                            data.latest?.battery_level ?? '—'
                          }${
                            data.latest?.battery_level != null
                              ? '%'
                              : ''
                          }`
                        : ui.t('Подключить браслет')}
                    </Text>

                    {data.device && (
                      <Text style={styles.note}>
                        {data.device.last_seen_at
                          ? `${words.lastSeen} · ${formatDate(
                              data.device.last_seen_at
                            )}`
                          : ui.t('Ожидает синхронизации')}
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
                onPress={() => openHealth('heart_rate')}
                style={[
                  styles.card,
                  homeStyles.metric,
                  homeStyles.heart,
                ]}
              >
                <GlowPulse
                  duration={1000}
                  style={{ alignSelf: 'flex-start' }}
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
                  {ui.t(healthMetrics.heart_rate.title)}
                </Text>

                <Text style={homeStyles.metricValue}>
                  {todayReading?.heart_rate ?? '—'}
                </Text>

                <Text style={styles.note}>
                  {healthMetrics.heart_rate.unit} · {words.bracelet}
                </Text>
              </MotionPressable>
            </Reveal>

            {data.latest && !todayReading && (
              <Text style={styles.note}>
                {words.oldMeasurements}
              </Text>
            )}

            <Reveal delay={90} style={styles.card}>
              <Text style={styles.title}>
                {ui.t('Динамика пульса')}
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
                    ? data.error === 'loadMeasurementsError'
                      ? words.loadMeasurementsError
                      : words.noMeasurements
                    : words.connectForMeasurements}
                </Text>
              )}

              {data.device && (
                <WellnessButton
                  quiet
                  title={words.details}
                  onPress={() => openHealth('heart_rate')}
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
    backgroundImage: 'linear-gradient(135deg, #203231, #0C3E32)',
  },
  metric: {
    flex: 1,
    gap: 4,
    padding: 13,
  },
  heart: {
    backgroundColor: '#38272F',
    borderColor: '#66404A',
    backgroundImage: 'linear-gradient(150deg, #4A3039, #27232A)',
  },
  metricValue: {
    color: palette.text,
    fontWeight: '800',
    fontSize: 35,
    fontVariant: ['tabular-nums'],
    letterSpacing: -1,
  },
});
