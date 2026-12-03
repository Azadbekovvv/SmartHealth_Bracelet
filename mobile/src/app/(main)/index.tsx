import { ScreenBackdrop } from '../../components/screen-backdrop';
import { palette } from '../../smarthealth-theme';
import { router, useFocusEffect } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import type { SymbolViewProps } from 'expo-symbols';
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

type Device = { id: number; name: string; last_seen_at: string | null; detached_at: string | null };
type Reading = { heart_rate: number | null; spo2: number | null; battery_level: number | null; measured_at: string };
type Dashboard = { name: string; device?: Device; latest?: Reading; trend?: HealthSummary; unread?: number; error?: string };
const metricIcons: Record<HealthMetric, SymbolViewProps['name']> = {
  heart_rate: { ios: 'heart.fill', android: 'favorite', web: 'favorite' },
  spo2: { ios: 'drop.fill', android: 'water_drop', web: 'water_drop' },
};

export default function HomeScreen() {
  const [data, setData] = useState<Dashboard>();
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(interval);
  }, []);
  useFocusEffect(useCallback(() => {
    let active = true;
    if (retry) setError('');
    const unread = wellnessApi<{ count: number }>('/notifications/unread-count').catch(() => undefined);
    void Promise.all([wellnessApi<{ name: string }>('/auth/me'), wellnessApi<Device[]>('/bracelets')]).then(async ([user, devices]) => {
      const device = devices.find((item) => !item.detached_at);
      if (!device) {
        const unreadCount = await unread;
        if (active) setData({ name: user.name, unread: unreadCount?.count });
        return;
      }
      const base = '/bracelets/' + device.id;
      const [latest, trend, result] = await Promise.allSettled([
        wellnessApi<Reading>(base + '/measurements/latest'), wellnessApi<HealthSummary>(base + '/health-summary'), unread,
      ]);
      if (active) setData({
        name: user.name, device, latest: latest.status === 'fulfilled' ? latest.value : undefined,
        trend: trend.status === 'fulfilled' ? trend.value : undefined,
        unread: result.status === 'fulfilled' ? result.value?.count : undefined,
        error: trend.status === 'rejected' || (latest.status === 'rejected' && !(latest.reason instanceof WellnessError && latest.reason.status === 404))
          ? 'Не удалось загрузить часть измерений.' : undefined,
      });
    }).catch((reason: unknown) => { if (active) setError(messageOf(reason)); });
    return () => { active = false; };
  }, [retry]));

  const hour = new Date(now).getHours();
  const greeting = hour < 6 ? 'Доброй ночи' : hour < 12 ? 'Доброе утро' : hour < 18 ? 'Добрый день' : 'Добрый вечер';
  const latestTime = data?.latest ? Date.parse(data.latest.measured_at) : NaN;
  const age = now - latestTime;
  const todayReading = age >= 0 && age < 60 * 60 * 1000 ? data?.latest : undefined;
  function openHealth(metric: HealthMetric) {
    if (data?.device) router.push({ pathname: '/health', params: { id: String(data.device.id), metric } });
  }
  return <SafeAreaView style={mainScreenStyles.safeArea} edges={['top', 'left', 'right']}>
    <ScreenBackdrop bottom />
    <ScrollView style={mainScreenStyles.column} contentContainerStyle={styles.shell}>
      <View style={homeStyles.header}>
        <Text accessibilityRole="header" style={[styles.heading, homeStyles.heading]}>{data ? `${greeting}, ${data.name}!` : greeting}</Text>
        <MotionPressable accessibilityRole="button" accessibilityLabel={`Уведомления${data?.unread ? ', непрочитанных ' + data.unread : ''}`}
          onPress={() => router.push('/notifications')} style={homeStyles.bell}>
          <SymbolView name={{ ios: 'bell', android: 'notifications', web: 'notifications' }} size={22} tintColor={palette.text} />
          {!!data?.unread && <Text style={{ color: palette.accent, fontWeight: '800' }}>{data.unread}</Text>}
        </MotionPressable>
      </View>
      {!!error && <View style={styles.card}><Text accessibilityRole="alert" style={styles.error}>{error}</Text>
        <WellnessButton quiet title="Повторить" onPress={() => setRetry(retry + 1)} /></View>}
      {!data && !error && <Text style={styles.note}>Загружаем данные…</Text>}
      {data && <>
        <Reveal>
        <MotionPressable accessibilityRole="button" onPress={() => router.push('/bracelet')} style={[styles.card, homeStyles.device]}>
          <View style={[styles.row, { flexWrap: 'nowrap' }]}>
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={styles.title}>{data.device?.name ?? 'SmartHealth Bracelet'}</Text>
              <Text style={styles.text}>{data.device
                ? `Заряд ${data.latest?.battery_level ?? '—'}${data.latest?.battery_level != null ? '%' : ''}`
                : 'Подключить браслет'}</Text>
              {data.device && <Text style={styles.note}>{data.device.last_seen_at ? 'Последняя связь · ' +
                new Date(data.device.last_seen_at).toLocaleString('ru-RU') : 'Ожидает синхронизации'}</Text>}
            </View>
            <BraceletArt />
          </View>
        </MotionPressable>
        </Reveal>
        <Reveal delay={45} style={{ flexDirection: 'row', gap: 10 }}>
          {(['heart_rate', 'spo2'] as const).map((metric) => <MotionPressable key={metric} accessibilityRole="button"
            disabled={!data.device} onPress={() => openHealth(metric)}
            style={[styles.card, homeStyles.metric, metric === 'heart_rate' ? homeStyles.heart : homeStyles.oxygen]}>
            {metric === 'heart_rate'
              ? <GlowPulse duration={1000} style={{ alignSelf: 'flex-start' }}><SymbolView name={metricIcons[metric]} tintColor={palette.danger} size={23} /></GlowPulse>
              : <SymbolView name={metricIcons[metric]} tintColor={palette.oxygen} size={23} />}
            <Text style={styles.text}>{healthMetrics[metric].title}</Text>
            <Text style={homeStyles.metricValue}>{todayReading?.[metric] ?? '—'}</Text>
            <Text style={styles.note}>{healthMetrics[metric].unit}</Text>
          </MotionPressable>)}
        </Reveal>
        {data.latest && !todayReading && <Text style={styles.note}>Последние показания доступны в истории здоровья.</Text>}
        <Reveal delay={90} style={styles.card}>
          <Text style={styles.title}>Динамика пульса</Text>
          {data.trend ? <HealthTrend data={data.trend} metric="heart_rate" period="day" />
            : <Text style={styles.note}>{data.device ? data.error || 'Пока нет измерений.' : 'Подключи браслет для получения измерений.'}</Text>}
          {data.device && <WellnessButton quiet title="Подробная статистика ›" onPress={() => openHealth('heart_rate')} />}
        </Reveal>
      </>}
      <Reveal delay={125}><AirQualityCard /></Reveal>
    </ScrollView>
  </SafeAreaView>;
}

const homeStyles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, paddingBottom: 4 },
  heading: { flex: 1, paddingTop: 4 },
  bell: { minWidth: 48, minHeight: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.surface },
  device: { backgroundColor: palette.emeraldDark, backgroundImage: 'linear-gradient(135deg, #203231, #0C3E32)' },
  metric: { flex: 1, gap: 4, padding: 13 },
  heart: { backgroundColor: '#38272F', borderColor: '#66404A', backgroundImage: 'linear-gradient(150deg, #4A3039, #27232A)' },
  oxygen: { backgroundColor: '#23354C', borderColor: '#364C67', backgroundImage: 'linear-gradient(150deg, #28415E, #1B263A)' },
  metricValue: { color: palette.text, fontWeight: '800', fontSize: 35, fontVariant: ['tabular-nums'], letterSpacing: -1 },
});
