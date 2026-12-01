import { router, useFocusEffect } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import type { SymbolViewProps } from 'expo-symbols';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import AirQualityCard from '../../components/air-quality-card';
import { HealthTrend, healthMetrics } from '../../components/health-trend';
import type { HealthMetric, HealthSummary } from '../../components/health-trend';
import { mainScreenStyles } from '../../components/main-screen-styles';
import { WellnessButton, wellnessStyles as styles } from '../../components/wellness-ui';
import { messageOf, wellnessApi, WellnessError } from '../../wellness-api';

type Device = { id: number; name: string; last_seen_at: string | null; detached_at: string | null };
type Reading = { heart_rate: number | null; spo2: number | null; battery_level: number | null; measured_at: string };
type Dashboard = { name: string; device?: Device; latest?: Reading; trend?: HealthSummary; unread?: number; error?: string };
const deviceIcon = { ios: 'applewatch', android: 'watch', web: 'watch' } as const;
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
    <ScrollView style={mainScreenStyles.column} contentContainerStyle={styles.shell}>
      <View style={[styles.row, { justifyContent: 'space-between' }]}>
        <Text style={[styles.title, { color: '#115E59' }]}>SmartHealth</Text>
        <Pressable accessibilityRole="button" accessibilityLabel={`Уведомления${data?.unread ? ', непрочитанных ' + data.unread : ''}`}
          onPress={() => router.push('/notifications')} style={[styles.row, { minWidth: 48, minHeight: 48, justifyContent: 'center' }]}>
          <SymbolView name={{ ios: 'bell', android: 'notifications', web: 'notifications' }} size={22} tintColor="#115E59" />
          {!!data?.unread && <Text style={{ color: '#115E59', fontWeight: '800' }}>{data.unread}</Text>}
        </Pressable>
      </View>
      <Text accessibilityRole="header" style={styles.heading}>{data ? `${greeting}, ${data.name}!` : greeting}</Text>
      {!!error && <View style={styles.card}><Text accessibilityRole="alert" style={styles.error}>{error}</Text>
        <WellnessButton quiet title="Повторить" onPress={() => setRetry(retry + 1)} /></View>}
      {!data && !error && <Text style={styles.note}>Загружаем данные…</Text>}
      {data && <>
        <Pressable accessibilityRole="button" onPress={() => router.push('/bracelet')} style={[styles.card, { backgroundColor: '#BDECE2' }]}>
          <View style={[styles.row, { flexWrap: 'nowrap' }]}>
            <SymbolView name={deviceIcon} size={52} tintColor="#115E59" />
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={styles.title}>{data.device?.name ?? 'SmartHealth Bracelet'}</Text>
              <Text style={styles.text}>{data.device
                ? `Заряд ${data.latest?.battery_level ?? '—'}${data.latest?.battery_level != null ? '%' : ''}`
                : 'Подключить браслет'}</Text>
              {data.device && <Text style={styles.note}>{data.device.last_seen_at ? 'Последняя связь · ' +
                new Date(data.device.last_seen_at).toLocaleString('ru-RU') : 'Ожидает синхронизации'}</Text>}
            </View>
            <Text style={styles.title}>›</Text>
          </View>
        </Pressable>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          {(['heart_rate', 'spo2'] as const).map((metric) => <Pressable key={metric} accessibilityRole="button"
            disabled={!data.device} onPress={() => openHealth(metric)}
            style={[styles.card, { flex: 1, padding: 12, backgroundColor: metric === 'heart_rate' ? '#FDEBEC' : '#E5F2FF' }]}>
            <SymbolView name={metricIcons[metric]} tintColor={metric === 'heart_rate' ? '#B04461' : '#27628E'} size={22} />
            <Text style={styles.text}>{healthMetrics[metric].title}</Text>
            <Text style={{ color: '#163442', fontWeight: '800', fontSize: 32 }}>{todayReading?.[metric] ?? '—'}</Text>
            <Text style={styles.note}>{healthMetrics[metric].unit}</Text>
          </Pressable>)}
        </View>
        {data.latest && !todayReading && <Text style={styles.note}>Последние показания доступны в истории здоровья.</Text>}
        <View style={styles.card}>
          <Text style={styles.title}>Динамика пульса</Text>
          {data.trend ? <HealthTrend data={data.trend} metric="heart_rate" period="day" />
            : <Text style={styles.note}>{data.device ? data.error || 'Пока нет измерений.' : 'Подключи браслет для получения измерений.'}</Text>}
          {data.device && <WellnessButton quiet title="Подробная статистика ›" onPress={() => openHealth('heart_rate')} />}
        </View>
      </>}
      <AirQualityCard />
    </ScrollView>
  </SafeAreaView>;
}
