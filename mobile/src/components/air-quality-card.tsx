
import { useInterfaceLanguage } from '../interface-language';
import { useState } from 'react';
import { Platform, Text, View } from 'react-native';
import * as Location from 'expo-location';
import { SymbolView } from 'expo-symbols';
import { palette } from '../smarthealth-theme';
import { locateForAirQuality } from '../../../shared/air-quality-location';
import { messageOf, wellnessApi } from '../wellness-api';
import {
  WellnessButton,
  wellnessStyles as styles,
} from './wellness-ui';

type Air = {
  us_aqi: number;
  pm2_5: number;
  pm10: number;
  time: string;
  category: string;
  stale: boolean;
};

type Language = 'ru' | 'kk' | 'en';

const translations = {
  ru: {
    good: 'Хорошее',
    moderate: 'Умеренное',
    sensitive: 'Риск для чувствительных групп',
    unhealthy: 'Нездоровое',
    very_unhealthy: 'Очень нездоровое',
    hazardous: 'Опасное',
    updated: 'Обновлено',
    lastAvailable: 'Последняя доступная оценка',
    recommendation:
      'Перед интенсивной нагрузкой на улице проверь рекомендации местной службы качества воздуха.',
    description:
      'Оценка наружного воздуха для приблизительного местоположения.',
    source: 'Источник — Open-Meteo / CAMS.',
    unit: 'мкг/м³',
    locationError:
      'Разреши доступ к геолокации в настройках.',
    unknownError:
      'Не удалось загрузить качество воздуха.',
  },
  kk: {
    good: 'Жақсы',
    moderate: 'Орташа',
    sensitive: 'Сезімтал топтар үшін қауіпті',
    unhealthy: 'Денсаулыққа зиянды',
    very_unhealthy: 'Денсаулыққа өте зиянды',
    hazardous: 'Өте қауіпті',
    updated: 'Жаңартылды',
    lastAvailable: 'Соңғы қолжетімді бағалау',
    recommendation:
      'Сыртта қарқынды жаттығу жасамас бұрын жергілікті ауа сапасы қызметінің ұсынымдарын тексеріңіз.',
    description:
      'Шамамен анықталған орналасқан жер бойынша сыртқы ауа сапасының бағасы.',
    source: 'Дереккөз — Open-Meteo / CAMS.',
    unit: 'мкг/м³',
    locationError:
      'Баптауларда геолокацияға рұқсат беріңіз.',
    unknownError:
      'Ауа сапасы деректерін жүктеу мүмкін болмады.',
  },
  en: {
    good: 'Good',
    moderate: 'Moderate',
    sensitive: 'Unhealthy for sensitive groups',
    unhealthy: 'Unhealthy',
    very_unhealthy: 'Very unhealthy',
    hazardous: 'Hazardous',
    updated: 'Updated',
    lastAvailable: 'Last available estimate',
    recommendation:
      'Before intense outdoor exercise, check recommendations from your local air quality authority.',
    description:
      'Outdoor air quality estimate based on your approximate location.',
    source: 'Source — Open-Meteo / CAMS.',
    unit: 'µg/m³',
    locationError:
      'Allow location access in Settings.',
    unknownError:
      'Could not load air quality data.',
  },
} as const;

const dateLocales: Record<Language, string> = {
  ru: 'ru-RU',
  kk: 'kk-KZ',
  en: 'en-US',
};

async function coordinates() {
  if (Platform.OS === 'web') {
    return locateForAirQuality();
  }

  const permission =
    await Location.requestForegroundPermissionsAsync();

  if (!permission.granted) {
    throw new Error(
      'Разреши доступ к геолокации в настройках.'
    );
  }

  const location = await Location.getCurrentPositionAsync({
    accuracy: Location.Accuracy.Balanced,
  });

  return location.coords;
}

export default function AirQualityCard() {
  const ui = useInterfaceLanguage();

  const language: Language =
    ui.code === 'kk' || ui.code === 'en'
      ? ui.code
      : 'ru';

  const words = translations[language];

  const [data, setData] = useState<Air | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  function translateCategory(category: string) {
    if (Object.prototype.hasOwnProperty.call(words, category)) {
      const key = category as keyof typeof words;

      if (
        key === 'good' ||
        key === 'moderate' ||
        key === 'sensitive' ||
        key === 'unhealthy' ||
        key === 'very_unhealthy' ||
        key === 'hazardous'
      ) {
        return words[key];
      }
    }

    return category;
  }

  function translateError(value: string) {
    if (
      value ===
      'Разреши доступ к геолокации в настройках.'
    ) {
      return words.locationError;
    }

    const translated = ui.t(value);

    if (translated !== value) {
      return translated;
    }

    return value;
  }

  function formatDate(value: string) {
    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {
      return value;
    }

    return date.toLocaleString(dateLocales[language]);
  }

  async function load() {
    setBusy(true);
    setError('');

    try {
      const position = await coordinates();

      const result = await wellnessApi<Air>(
        '/air-quality',
        'POST',
        {
          latitude:
            Math.round(position.latitude * 10) / 10,
          longitude:
            Math.round(position.longitude * 10) / 10,
        }
      );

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
        <SymbolView
          name={{
            ios: 'shield.checkered',
            android: 'verified_user',
            web: 'verified_user',
          }}
          size={22}
          tintColor={palette.accent}
        />

        <Text style={styles.title}>
          {ui.t('Качество воздуха')}
        </Text>
      </View>

      {data !== null ? (
        <>
          <Text style={styles.text}>
            US AQI {data.us_aqi} ·{' '}
            {translateCategory(data.category)}
          </Text>

          <Text style={styles.text}>
            PM2.5 {data.pm2_5} {words.unit}
            {' · '}
            PM10 {data.pm10} {words.unit}
          </Text>

          <Text style={styles.note}>
            {data.stale || Boolean(error)
              ? words.lastAvailable
              : words.updated}
            {' · '}
            {formatDate(data.time)}
          </Text>

          {data.us_aqi > 100 && (
            <Text style={styles.note}>
              {words.recommendation}
            </Text>
          )}
        </>
      ) : (
        <Text style={styles.note}>
          {ui.t('Нет данных')}
        </Text>
      )}

      <Text style={styles.note}>
        {words.description}
        {' '}
        {words.source}
      </Text>

      <WellnessButton
        quiet
        title={
          busy
            ? ui.loading
            : error
              ? ui.retry
              : data
                ? ui.t('Обновить')
                : ui.t(
                    'Разрешить геолокацию и обновить'
                  )
        }
        disabled={busy}
        onPress={() => void load()}
      />

      {error !== '' && (
        <Text
          accessibilityRole="alert"
          style={styles.error}
        >
          {translateError(error)}
        </Text>
      )}
    </View>
  );
}
