
import { useState } from 'react';
import { Platform, Text, View } from 'react-native';
import * as Location from 'expo-location';
import { SymbolView } from 'expo-symbols';
import { palette } from '../smarthealth-theme';

import { messageOf, wellnessApi } from '../wellness-api';
import { WellnessButton, wellnessStyles as styles } from './wellness-ui';

type Air = {
  us_aqi: number;
  pm2_5: number;
  pm10: number;
  time: string;
  category: string;
  stale: boolean;
};

const labels: Record<string, string> = {
  good: 'Хорошее',
  moderate: 'Умеренное',
  sensitive: 'Риск для чувствительных групп',
  unhealthy: 'Нездоровое',
  very_unhealthy: 'Очень нездоровое',
  hazardous: 'Опасное',
};

async function coordinates() {
  if (Platform.OS !== 'web') {
    const permission = await Location.requestForegroundPermissionsAsync();

    if (!permission.granted) {
      throw new Error('Разреши доступ к геолокации в настройках.');
    }

    const location = await Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.Balanced,
    });

    return location.coords;
  }

  if (!navigator.geolocation) {
    throw new Error('Браузер не поддерживает определение местоположения.');
  }

  return await new Promise<GeolocationCoordinates>((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => resolve(coords),
      () => reject(
        new Error('Не удалось получить местоположение. Проверь разрешение.')
      ),
      { maximumAge: 300000, timeout: 8000 }
    );
  });
}

export default function AirQualityCard() {
  const [data, setData] = useState<Air | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function load() {
    setBusy(true);
    setError('');

    try {
      const position = await coordinates();

      const result = await wellnessApi<Air>('/air-quality', 'POST', {
        latitude: Math.round(position.latitude * 10) / 10,
        longitude: Math.round(position.longitude * 10) / 10,
      });

      setData(result);
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : messageOf(reason)
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <SymbolView name={{ ios: 'shield.checkered', android: 'verified_user', web: 'verified_user' }} size={22} tintColor={palette.accent} />
        <Text style={styles.title}>Качество воздуха</Text>
      </View>

      {data !== null ? (
        <>
          <Text style={styles.text}>
            US AQI {data.us_aqi} · {labels[data.category] ?? data.category}
          </Text>

          <Text style={styles.text}>
            PM2.5 {data.pm2_5} мкг/м³ · PM10 {data.pm10} мкг/м³
          </Text>

          <Text style={styles.note}>
            {data.stale || Boolean(error)
              ? 'Последняя доступная оценка'
              : 'Обновлено'}
            {' · '}
            {new Date(data.time).toLocaleString()}
          </Text>

          {data.us_aqi > 100 ? (
            <Text style={styles.note}>
              Перед интенсивной нагрузкой на улице проверь рекомендации
              местной службы качества воздуха.
            </Text>
          ) : null}
        </>
      ) : null}

      <Text style={styles.note}>
        Оценка наружного воздуха для приблизительного местоположения.
        Источник — Open-Meteo / CAMS.
      </Text>

      <WellnessButton
        quiet
        title={
          busy
            ? 'Загрузка…'
            : 'Разрешить геолокацию и обновить'
        }
        disabled={busy}
        onPress={() => void load()}
      />

      {error !== '' ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      ) : null}
    </View>
  );
}
