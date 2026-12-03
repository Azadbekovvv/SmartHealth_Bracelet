import { palette } from '../smarthealth-theme';
import { StyleSheet, Text, View } from 'react-native';

type Points = { id: number; heart_rate?: number | null; spo2?: number | null; battery_level?: number | null };
const metrics = [['heart_rate', 'Пульс', 'уд/мин'], ['spo2', 'SpO₂', '%'], ['battery_level', 'Заряд', '%']] as const;

export default function TrendChart({ readings }: { readings: Points[] }) {
  return (
    <View style={styles.layout}>
      {metrics.map(([key, title, unit]) => {
        const values = readings.slice(0, 12).reverse().flatMap((reading) => {
          const value = reading[key];
          return typeof value === 'number' && Number.isFinite(value) ? [{ id: reading.id, value }] : [];
        });
        if (values.length < 2) return null;
        const max = key === 'heart_rate' ? Math.max(...values.map((item) => item.value), 1) : 100;
        return (
          <View key={key} accessibilityLabel={title + ', от старых к новым: ' + values.map((item) => item.value).join(', ') + ' ' + unit}>
            <Text style={styles.label}>{title} · {unit}</Text>
            <View style={styles.bars}>
              {values.map(({ id, value }) => (
                <View key={id} style={[styles.bar, { height: Math.max(2, Math.round(34 * value / max)) }]} />
              ))}
            </View>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  layout: { gap: 8 },
  label: { fontSize: 13, color: palette.text, fontWeight: '700' },
  bars: { height: 36, flexDirection: 'row', gap: 4, alignItems: 'flex-end' },
  bar: { flex: 1, maxWidth: 30, backgroundColor: palette.emerald, borderTopLeftRadius: 4, borderTopRightRadius: 4 },
});
