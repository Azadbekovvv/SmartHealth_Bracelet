import { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { wellnessStyles as styles } from './wellness-ui';

export type HealthMetric = 'heart_rate' | 'spo2';
export type HealthPeriod = 'day' | 'week' | 'month' | 'year';
type Sample = { time: string; value: number };
export type HealthSummary = {
  minimum: number | null; maximum: number | null; average: number | null; count: number;
  time_zone: string; points: Sample[]; measurements: Sample[];
};

export const healthMetrics = { heart_rate: { title: 'Пульс', unit: 'уд/мин' }, spo2: { title: 'Кислород', unit: '%' } } as const;

export function HealthTrend({ data, metric, period }: { data: HealthSummary; metric: HealthMetric; period: HealthPeriod }) {
  const [selectedTime, setSelectedTime] = useState<string>();
  if (!data.points.length) return <Text style={styles.note}>Измерений за этот период пока нет.</Text>;
  const min = data.minimum ?? 0;
  const max = data.maximum ?? min;
  const selected = data.points.find((item) => item.time === selectedTime);
  const unit = healthMetrics[metric].unit;
  return (
    <View style={{ gap: 8 }}>
      <Text style={styles.note}>Средние значения · {unit} · {data.time_zone}</Text>
      <View style={{ flexDirection: 'row', minHeight: 148 }}>
        <View style={{ justifyContent: 'space-between', paddingBottom: 28, paddingEnd: 8 }}>
          <Text style={styles.note}>{max}</Text>
          <Text style={styles.note}>{min}</Text>
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1 }}>
          {data.points.map((sample) => {
            const time = period === 'day' ? sample.time.slice(11, 16) : sample.time.slice(5, 10).split('-').reverse().join('.');
            return <Pressable key={sample.time} accessibilityRole="button"
              accessibilityLabel={`${time} · ${sample.value} ${unit}`} onPress={() => setSelectedTime(sample.time)}
              style={{ minWidth: 48, flexGrow: 1, alignItems: 'center', justifyContent: 'flex-end', gap: 6 }}>
              <View style={{ width: 14, borderRadius: 8, height: 12 + (max === min ? 0.65 : (sample.value - min) / (max - min)) * 92,
                backgroundColor: sample.time === selectedTime ? '#115E59' : '#2A9D8F' }} />
              <Text style={styles.note}>{time}</Text>
            </Pressable>;
          })}
        </ScrollView>
      </View>
      {selected && <Text style={styles.text}>{selected.time.replace('T', ' ').slice(0, 16)} · {selected.value} {unit}</Text>}
    </View>
  );
}
