import { useInterfaceLanguage } from '../interface-language';
import { palette } from '../smarthealth-theme';
import { useCallback, useEffect, useState } from 'react';
import { AppState, Platform, Text, View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import { Pedometer } from 'expo-sensors';
import * as SecureStore from 'expo-secure-store';

import { messageOf, wellnessApi } from '../wellness-api';
import { WellnessButton, WellnessInput, wellnessStyles as styles } from './wellness-ui';
import { ProgressRing, Reveal } from './smarthealth-motion';

type StepDay = { day: string; steps: number; goal: number; goal_reached: boolean; source: 'ios_pedometer' | 'android_foreground' };
type Activity = {
  today: string; daily_goal: number; time_zone: string; current_streak: number; longest_streak: number;
  week: { total_steps: number }; month: { total_steps: number }; history: StepDay[];
};

function localDay(now: Date) {
  return [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
}

export default function ActivitySteps({ userId }: { userId: number }) {
  const ui = useInterfaceLanguage();
  const [activity, setActivity] = useState<Activity>();
  const [goal, setGoal] = useState('10000');
  const [error, setError] = useState('');
  const [sensorError, setSensorError] = useState('');
  const [permission, setPermission] = useState(false);
  const [loading, setLoading] = useState(true);
  const [sensed, setSensed] = useState<number>();
  const [demo, setDemo] = useState(false);
  const [period, setPeriod] = useState(7);
  const native = Platform.OS === 'ios' || Platform.OS === 'android';
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const serverZone = activity?.time_zone;

  const load = useCallback(async () => {
    const value = await wellnessApi<Activity>('/activity');
    setActivity(value);
    setGoal(String(value.daily_goal));
  }, []);
  useEffect(() => {
    let active = true;
    void wellnessApi<Activity>('/activity').then((value) => {
      if (!active) return;
      setActivity(value);
      setGoal(String(value.daily_goal));
    }).catch((reason: unknown) => { if (active) setError(messageOf(reason)); })
      .finally(() => { if (active) setLoading(false); });
    if (native) void Pedometer.getPermissionsAsync().then((value) => {
      if (active) setPermission(value.granted);
    }).catch(() => {});
    return () => { active = false; };
  }, [native]);

  useEffect(() => {
    if (!permission || !serverZone || serverZone !== zone) return;
    let active = true;
    let busy = false;
    let uploadTimer: ReturnType<typeof setTimeout> | undefined;
    let androidSubscription: { remove: () => void } | undefined;
    let previousDay = '';
    let lastValue = -1;
    async function record(day: string, steps: number) {
      if (!active || steps < 0 || (day === previousDay && steps === lastValue)) return;
      await wellnessApi('/activity/steps', 'PUT', {
        day, steps, source: Platform.OS === 'ios' ? 'ios_pedometer' : 'android_foreground',
      });
      if (!active) return;
      previousDay = day; lastValue = steps;
      setActivity(await wellnessApi<Activity>('/activity'));
    }

    async function refreshSensor() {
      if (busy || !active || AppState.currentState !== 'active') return;
      busy = true;
      try {
        const now = new Date();
        const date = localDay(now);
        if (Platform.OS === 'ios') {
          const midnight = new Date(now);
          midnight.setHours(0, 0, 0, 0);
          const { steps } = await Pedometer.getStepCountAsync(midnight, now);
          if (active) setSensed(steps);
          await record(date, steps);
        } else if (Platform.OS === 'android' && !androidSubscription) {
          const storageKey = 'smarthealth_steps_' + userId + '_' + date;
          const previous = Number(await SecureStore.getItemAsync(storageKey) || 0);
          const stored = Number.isSafeInteger(previous) && previous >= 0 ? previous : 0;
          if (!active || AppState.currentState !== 'active') return;
          let lastSegment = stored;
          androidSubscription = Pedometer.watchStepCount(({ steps }) => {
            if (!active || AppState.currentState !== 'active' || localDay(new Date()) !== date) return;
            const count = stored + steps;
            if (count <= lastSegment) return;
            lastSegment = count;
            setSensed(count);
            void SecureStore.setItemAsync(storageKey, String(count)).catch(() => {});
            if (uploadTimer) clearTimeout(uploadTimer);
            uploadTimer = setTimeout(() => {
              void record(date, lastSegment).catch((reason: unknown) => setSensorError(messageOf(reason)));
            }, 1500);
          });
          void record(date, stored).catch((reason: unknown) => setSensorError(messageOf(reason)));
        }
      } catch (reason) {
        if (active) setSensorError(messageOf(reason));
      } finally {
        busy = false;
      }
    }
    let today = localDay(new Date());
    const interval = setInterval(() => {
      if (localDay(new Date()) !== today) {
        androidSubscription?.remove();
        androidSubscription = undefined;
        today = localDay(new Date());
      }
      void refreshSensor();
    }, 30000);
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refreshSensor();
      else {
        androidSubscription?.remove();
        androidSubscription = undefined;
      }
    });
    void refreshSensor();
    return () => {
      active = false;
      clearInterval(interval);
      if (uploadTimer) clearTimeout(uploadTimer);
      appState.remove();
      androidSubscription?.remove();
    };
  }, [permission, serverZone, userId, zone]);

  async function authorize() {
    setSensorError('');
    try {
      if (!await Pedometer.isAvailableAsync()) {
        setSensorError('Шагомер недоступен на этом устройстве.');
        return;
      }
      const result = await Pedometer.requestPermissionsAsync();
      setPermission(result.granted);
      if (!result.granted) setSensorError('Разреши доступ к движению в настройках устройства.');
    } catch {
      setSensorError('Не удалось запросить доступ к шагомеру.');
    }
  }

  async function save(timeZone: string) {
    if (!/^[0-9]+$/.test(goal) || Number(goal) < 1 || Number(goal) > 100000) {
      setError('Цель должна быть целым числом от 1 до 100 000.');
      return;
    }
    setError('');
    try {
      await wellnessApi('/activity/settings', 'PUT', { daily_goal: Number(goal), time_zone: timeZone });
      await load();
    } catch (reason) { setError(messageOf(reason)); }
  }
  const today = activity?.history.find((row) => row.day === activity.today);
  const end = activity && new Date(activity.today + 'T12:00:00Z');
  const calendar = end ? Array.from({ length: 30 }, (_, index) => {
    const day = new Date(end);
    day.setUTCDate(end.getUTCDate() - 29 + index);
    const key = day.toISOString().slice(0, 10);
    return { key, row: activity?.history.find((item) => item.day === key) };
  }) : [];
  const shownSteps = today ? Math.max(today.steps, sensed ?? 0) : sensed;
  const progress = Math.min(1, (shownSteps ?? 0) / (activity?.daily_goal ?? 10000));
  const points = calendar.slice(-period);
  const maxSteps = Math.max(1, ...points.map(({ row }) => row?.steps ?? 0));

  return (
    <Reveal style={styles.card}>
      <Text accessibilityRole="header" style={styles.heading}>{ui.activity}</Text>
      <ProgressRing progress={progress}>
        <SymbolView name={{ ios: 'figure.walk', android: 'directions_walk', web: 'directions_walk' }} size={23} tintColor={palette.text} />
        <Text style={{ fontSize: 30, fontWeight: '800', textAlign: 'center', color: palette.text }}>{shownSteps?.toLocaleString() ?? '—'}</Text>
        <Text style={styles.note}>{ui.t(shownSteps !== undefined ? 'шагов сегодня' : 'Нет данных')}</Text>
      </ProgressRing>
      <Text style={styles.note}>Цель {activity?.daily_goal ?? 10000} шагов
        {shownSteps !== undefined ? ' · ' + Math.floor(shownSteps / (activity?.daily_goal ?? 10000) * 100) + '%' : ''}
      </Text>
      {activity && (
        <>
          <View style={[styles.row, { alignItems: 'stretch' }]}>
            <ActivityStat label="Серия" value={activity.current_streak + ' дн.'} icon={{ ios: 'flame.fill', android: 'local_fire_department', web: 'local_fire_department' }} color="#FFAB58" />
            <ActivityStat label="Рекорд" value={activity.longest_streak + ' дн.'} icon={{ ios: 'trophy.fill', android: 'emoji_events', web: 'emoji_events' }} color="#FFD16D" />
            <ActivityStat label="Достижения за 30 дней" value={String(calendar.filter(({ row }) => row?.goal_reached).length)} icon={{ ios: 'star.fill', android: 'star', web: 'star' }} color={palette.purple} />
          </View>
          <View style={styles.row}>
            {([[1, 'День'], [7, 'Неделя'], [30, 'Месяц']] as const).map(([days, label]) =>
              <WellnessButton key={days} quiet={period !== days} title={ui.t(label)} onPress={() => setPeriod(days)} />)}
          </View>
          <Text style={styles.title}>{ui.t("График активности")}</Text>
          {points.some(({ row }) => row) ? <Reveal key={period} style={{ flexDirection: 'row', minHeight: 87, gap: 3, alignItems: 'flex-end' }}>
            {points.map(({ key, row }) => <View key={key} accessibilityLabel={key + ' · ' + (row?.steps ?? 'нет данных')}
              style={{ flex: 1, borderRadius: 4, backgroundColor: row ? palette.emerald : palette.track,
                backgroundImage: row ? 'linear-gradient(180deg, #34DAAC, #087F70)' : undefined,
                height: 4 + (row?.steps ?? 0) / maxSteps * 80 }} />)}
          </Reveal> : <Text style={styles.note}>{ui.t("Шагов за этот период пока нет.")}</Text>}
          <Text style={styles.title}>{ui.t("История шагов")}</Text>
          {points.filter(({ row }) => row).reverse().map(({ key, row }) => <Text key={key} style={styles.text}>{key} · {row?.steps.toLocaleString()} шагов</Text>)}
            <Text style={styles.note}>{ui.t("Календарь за последние 30 дней")}</Text>
            <View style={styles.row}>
              {calendar.map(({ key, row }) => (
                <Text accessibilityLabel={key + (row ? ' шагов ' + row.steps : ' нет данных')} key={key}
                  style={{ padding: 7, borderRadius: 6, color: row?.goal_reached ? '#fff' : palette.text,
                    backgroundColor: row?.goal_reached ? '#087F70' : palette.background }}>{key.slice(-2)}</Text>
              ))}
            </View>
          <Text style={styles.note}>Часовой пояс аккаунта {activity.time_zone}</Text>
          <WellnessInput value={goal} onChangeText={setGoal} keyboardType="number-pad" maxLength={6} accessibilityLabel={ui.t("Цель по шагам")} />
          <WellnessButton quiet title={ui.t("Сохранить цель")} onPress={() => void save(activity.time_zone)} />
          {zone !== activity.time_zone && <WellnessButton quiet title={'Использовать часовой пояс устройства · ' + zone}
            onPress={() => void save(zone)} />}
        </>
      )}
      {native && !permission && <WellnessButton quiet title={ui.t("Подключить шагомер")} onPress={() => void authorize()} />}
      {Platform.OS === 'android' && <Text style={styles.note}>Android считает шаги, пока приложение открыто. Подсчёт за весь день может быть неполным.</Text>}
      {!native && <>
        <Text style={styles.note}>На этой платформе шагомер недоступен. Здесь видны данные с синхронизированного устройства.</Text>
        <WellnessButton quiet title={demo ? 'Скрыть пример' : 'Показать пример'} onPress={() => setDemo(!demo)} />
        {demo && <Text style={styles.note}>Пример · 4 200 шагов. В историю не сохраняется.</Text>}
      </>}
      {loading && <Text style={styles.note}>{ui.t("Загрузка…")}</Text>}
      {(error || sensorError) && <Text accessibilityRole="alert" style={styles.error}>{error || sensorError}</Text>}
    </Reveal>
  );
}

function ActivityStat({ label, value, icon, color }: {
  label: string; value: string; icon: React.ComponentProps<typeof SymbolView>['name']; color: string;
}) {
  return <View style={{ flex: 1, minWidth: 80, alignItems: 'center', gap: 4, padding: 8, borderRadius: 12, backgroundColor: palette.emeraldDark }}>
    <SymbolView name={icon} size={19} tintColor={color} />
    <Text style={[styles.note, { textAlign: 'center', fontSize: 12 }]}>{label}</Text>
    <Text style={styles.title}>{value}</Text>
  </View>;
}
