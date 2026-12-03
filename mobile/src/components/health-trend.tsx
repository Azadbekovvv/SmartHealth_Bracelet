import { palette } from '../smarthealth-theme';
import { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { Reveal } from './smarthealth-motion';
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
  const [chartWidth, setChartWidth] = useState(0);
  if (!data.points.length) return <Text style={styles.note}>Измерений за этот период пока нет.</Text>;
  const min = data.minimum ?? 0;
  const max = data.maximum ?? min;
  const selected = data.points.find((item) => item.time === selectedTime);
  const unit = healthMetrics[metric].unit;
  const color = metric === 'spo2' ? palette.oxygen : palette.danger;
  const column = Math.max(48, chartWidth / data.points.length);
  const plotHeight = 112;
  const levels = data.points.map(({ value }) => plotHeight - 12 - (max === min ? 0.65 : (value - min) / (max - min)) * 92);
  return (
    <Reveal style={{ gap: 8 }}>
      <Text style={styles.note}>Средние значения · {unit} · {data.time_zone}</Text>
      <View style={{ flexDirection: 'row', minHeight: 148 }}>
        <View style={{ justifyContent: 'space-between', paddingBottom: 28, paddingEnd: 8 }}>
          <Text style={styles.note}>{max}</Text>
          <Text style={styles.note}>{min}</Text>
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator style={{ flex: 1 }}
          onLayout={({ nativeEvent }) => setChartWidth(nativeEvent.layout.width)}>
          <View style={{ flexDirection: 'row', paddingBottom: 4 }}>
          <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, height: plotHeight, width: column * data.points.length }}>
            {levels.slice(1).map((level, index) => {
              const rise = level - levels[index];
              const length = Math.hypot(column, rise);
              return <View key={data.points[index + 1].time} style={{
                position: 'absolute', width: length, height: 2, borderRadius: 2, backgroundColor: color,
                left: column * (index + 1) - length / 2, top: (level + levels[index]) / 2 - 1,
                transform: [{ rotate: `${Math.atan2(rise, column)}rad` }],
              }} />;
            })}
          </View>
          {data.points.map((sample, index) => {
            const time = period === 'day' ? sample.time.slice(11, 16) : sample.time.slice(5, 10).split('-').reverse().join('.');
            return <Pressable key={sample.time} accessibilityRole="button"
              accessibilityState={{ selected: sample.time === selectedTime }}
              accessibilityLabel={`${time} · ${sample.value} ${unit}`} onPress={() => setSelectedTime(sample.time)}
              style={{ width: column, paddingTop: plotHeight + 6, alignItems: 'center' }}>
              <View style={{
                position: 'absolute', top: levels[index] - 4, width: 8, height: 8, borderRadius: 4,
                backgroundColor: sample.time === selectedTime ? palette.text : color, borderWidth: 1, borderColor: color,
              }} />
              <Text style={styles.note}>{time}</Text>
            </Pressable>;
          })}
          </View>
        </ScrollView>
      </View>
      {selected && <Text style={styles.text}>{selected.time.replace('T', ' ').slice(0, 16)} · {selected.value} {unit}</Text>}
    </Reveal>
  );
}
