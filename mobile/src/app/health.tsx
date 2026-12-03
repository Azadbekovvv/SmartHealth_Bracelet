import { ScreenBackdrop } from '../components/screen-backdrop';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { HealthTrend, healthMetrics } from '../components/health-trend';
import type { HealthMetric, HealthPeriod, HealthSummary } from '../components/health-trend';
import { mainScreenStyles } from '../components/main-screen-styles';
import { WellnessButton, wellnessStyles as styles } from '../components/wellness-ui';
import { homeHref } from '../main-navigation';
import { messageOf, wellnessApi } from '../wellness-api';

const periods = [['day', 'День'], ['week', 'Неделя'], ['month', 'Месяц'], ['year', 'Год']] as const;

export default function HealthScreen() {
  const params = useLocalSearchParams<{ id: string; metric?: string }>();
  const [metric, setMetric] = useState<HealthMetric>(params.metric === 'spo2' ? 'spo2' : 'heart_rate');
  const [period, setPeriod] = useState<HealthPeriod>('day');
  const [offset, setOffset] = useState(0);
  const [data, setData] = useState<HealthSummary>();
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    if (!/^\d+$/.test(params.id ?? '')) return;
    void wellnessApi<HealthSummary>(`/bracelets/${params.id}/health-summary?metric=${metric}&period=${period}&offset=${offset}`)
      .then((summary) => { if (active) setData(summary); })
      .catch((reason: unknown) => { if (active) setError(messageOf(reason)); });
    return () => { active = false; };
  }, [params.id, metric, period, offset, retry]);
  const unit = healthMetrics[metric].unit;
  function reset() { setError(''); setData(undefined); }
  return <SafeAreaView style={mainScreenStyles.safeArea}>
    <ScreenBackdrop bottom />
    <ScrollView style={mainScreenStyles.column} contentContainerStyle={styles.shell}>
      <WellnessButton quiet title="Назад" onPress={() => router.canGoBack() ? router.back() : router.replace(homeHref)} />
      <Text accessibilityRole="header" style={styles.heading}>История здоровья</Text>
      <View style={styles.row}>
        {(['heart_rate', 'spo2'] as const).map((id) => <WellnessButton key={id} title={healthMetrics[id].title} quiet={id !== metric}
          onPress={() => { if (id !== metric) { reset(); setOffset(0); setMetric(id); } }} />)}
      </View>
      <View style={styles.row}>
        {periods.map(([id, label]) => <WellnessButton key={id} title={label} quiet={id !== period}
          onPress={() => { if (id !== period) { reset(); setOffset(0); setPeriod(id); } }} />)}
      </View>
      {!!error && <View style={styles.card}><Text accessibilityRole="alert" style={styles.error}>{error}</Text>
        <WellnessButton quiet title="Повторить" onPress={() => { reset(); setRetry((value) => value + 1); }} /></View>}
      {!/^\d+$/.test(params.id ?? '') ? <Text style={styles.note}>Для просмотра истории выбери браслет.</Text>
        : !data && !error && <Text style={styles.note}>Загружаем историю…</Text>}
      {data && <>
        <View style={styles.card}>
          <Text style={styles.title}>{healthMetrics[metric].title}</Text>
          <HealthTrend key={metric + period} data={data} metric={metric} period={period} />
          {data.count > 0 && <Text style={styles.text}>Мин. {data.minimum} · Макс. {data.maximum} · Среднее {data.average} {unit}</Text>}
        </View>
        <View style={styles.card}>
          <Text style={styles.title}>Измерения · {data.count}</Text>
          {data.measurements.map((sample, index) => <Text key={sample.time + index} style={styles.text}>
            {new Date(sample.time).toLocaleString('ru-RU', { timeZone: data.time_zone })} · {sample.value} {unit}
          </Text>)}
          {offset > 0 && <WellnessButton quiet title="Предыдущие 50" onPress={() => { reset(); setOffset(offset - 50); }} />}
          {offset + 50 < data.count && <WellnessButton quiet title="Следующие 50" onPress={() => { reset(); setOffset(offset + 50); }} />}
        </View>
      </>}
    </ScrollView>
  </SafeAreaView>;
}
