import { ScreenBackdrop } from '../components/screen-backdrop';
import { router } from 'expo-router';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { ScrollView, Switch, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { emptyDraft, parseCoordinates, parseZone, readableError, zoneDraft } from '../../../shared/geofencing';
import type { Coordinates, Zone, ZoneDraft, ZoneEvent } from '../../../shared/geofencing';
import { mainScreenStyles } from '../components/main-screen-styles';
import { WellnessButton, WellnessInput, wellnessStyles as styles } from '../components/wellness-ui';
import ZoneMap from '../components/zone-map';
import { wellnessApi } from '../wellness-api';
import { canTrackInBackground, currentZoneCenter, zoneTracker } from '../zone-tracker';

export default function SafeZones() {
  const tracking = useSyncExternalStore(zoneTracker.subscribe, zoneTracker.getSnapshot, zoneTracker.getSnapshot);
  const [zones, setZones] = useState<Zone[]>([]);
  const [events, setEvents] = useState<ZoneEvent[]>([]);
  const [draft, setDraft] = useState<ZoneDraft>(emptyDraft);
  const [editing, setEditing] = useState<number>();
  const [confirm, setConfirm] = useState<number>();
  const [map, setMap] = useState(false);
  const [older, setOlder] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const point = parseCoordinates(draft);
  const hasEnabled = zones.some((zone) => zone.enabled);
  useEffect(() => {
    let active = true;
    void Promise.all([
      wellnessApi<Zone[]>('/geofences'),
      wellnessApi<ZoneEvent[]>('/geofences/events'),
    ]).then(([saved, rows]) => {
      if (active) { setZones(saved); setEvents(rows); setOlder(rows.length === 50); }
    }).catch((reason: unknown) => { if (active) setError(readableError(reason)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  async function action(work: () => Promise<void>) {
    if (busy) return;
    setBusy(true); setError('');
    try { await work(); } catch (reason) { setError(readableError(reason)); }
    finally { setBusy(false); }
  }
  function setPoint(value: Coordinates) {
    setDraft((current) => ({ ...current, latitude: value.latitude.toFixed(6), longitude: value.longitude.toFixed(6) }));
  }
  function edit(zone?: Zone) {
    setEditing(zone?.id); setDraft(zone ? zoneDraft(zone) : emptyDraft); setConfirm(undefined); setError('');
  }
  async function loadHistory(before?: number) {
    const rows = await wellnessApi<ZoneEvent[]>('/geofences/events' + (before ? '?before=' + before : ''));
    setEvents((current) => before ? [...current, ...rows] : rows);
    setOlder(rows.length === 50);
  }

  return <SafeAreaView style={mainScreenStyles.safeArea}>
    <ScreenBackdrop bottom />
    <ScrollView style={mainScreenStyles.column} contentContainerStyle={styles.shell} keyboardShouldPersistTaps="handled">
      <WellnessButton quiet title="Назад в профиль" onPress={() => router.canGoBack() ? router.back() : router.replace('/profile')} />
      <Text accessibilityRole="header" style={styles.heading}>Безопасные зоны</Text>
      {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
      <View style={styles.card}>
        <Text style={styles.title}>Отслеживание местоположения</Text>
        <Text style={styles.text}>{tracking.mode === 'background' ? 'Фоновое отслеживание включено.' : tracking.mode === 'foreground'
          ? 'Отслеживание включено, пока приложение открыто.' : 'Отслеживание выключено.'}</Text>
        <Text style={styles.note}>{canTrackInBackground
          ? 'Для фонового режима разреши точную геолокацию «Всегда» и уведомления. После окончания сеанса входа включи отслеживание снова.'
          : 'Вибрация зависит от браузера. Проверка при закрытии или сворачивании вкладки недоступна.'}</Text>
        <Text style={styles.note}>Включение на другом устройстве завершает текущий сеанс.</Text>
        {!!tracking.note && <Text accessibilityLiveRegion="polite" style={styles.note}>{tracking.note}</Text>}
        {tracking.mode === 'off' ? <View style={styles.row}>
          <WellnessButton title="Включить отслеживание" disabled={!hasEnabled || tracking.busy} onPress={() => void zoneTracker.start()} />
          {canTrackInBackground && <WellnessButton quiet title="Включить в фоне" disabled={!hasEnabled || tracking.busy} onPress={() => void zoneTracker.start(true)} />}
        </View> : <WellnessButton quiet title="Остановить отслеживание" onPress={() => void zoneTracker.stop()} />}
      </View>
      <View style={styles.card}>
        <Text style={styles.title}>Мои зоны</Text>
        {loading ? <Text style={styles.note}>Загружаем зоны…</Text> : !zones.length && <Text style={styles.note}>Безопасных зон пока нет.</Text>}
        {zones.map((zone) => <View key={zone.id} style={{ gap: 8, paddingVertical: 8 }}>
          <Text style={styles.title}>{zone.name}</Text>
          <Text style={styles.note}>{zone.center_latitude.toFixed(5)}, {zone.center_longitude.toFixed(5)} · {zone.radius_m} м · {zone.enabled ? 'Включена' : 'Выключена'}</Text>
          <View style={styles.row}>
            <WellnessButton quiet disabled={busy} title="Изменить зону" onPress={() => { edit(zone); setMap(true); }} />
            <WellnessButton quiet disabled={busy} title={confirm === zone.id ? 'Подтвердить удаление зоны' : 'Удалить зону'} onPress={() => {
              if (confirm !== zone.id) { setConfirm(zone.id); return; }
              void action(async () => {
                await wellnessApi('/geofences/' + zone.id, 'DELETE');
                setZones((current) => current.filter(({ id }) => id !== zone.id));
                if (editing === zone.id) edit();
                setConfirm(undefined);
              });
            }} />
            {confirm === zone.id && <WellnessButton quiet title="Отмена" onPress={() => setConfirm(undefined)} />}
          </View>
        </View>)}
      </View>
      <View style={styles.card}>
        <Text style={styles.title}>{editing === undefined ? 'Создать зону' : 'Редактирование зоны'}</Text>
        <Text style={styles.note}>Название зоны</Text>
        <WellnessInput accessibilityLabel="Название зоны" value={draft.name} maxLength={100} onChangeText={(name) => setDraft({ ...draft, name })} />
        <Text style={styles.note}>Широта</Text>
        <WellnessInput accessibilityLabel="Широта" value={draft.latitude} keyboardType="numbers-and-punctuation"
          onChangeText={(latitude) => setDraft({ ...draft, latitude })} />
        <Text style={styles.note}>Долгота</Text>
        <WellnessInput accessibilityLabel="Долгота" value={draft.longitude} keyboardType="numbers-and-punctuation"
          onChangeText={(longitude) => setDraft({ ...draft, longitude })} />
        <Text style={styles.note}>Радиус, м</Text>
        <WellnessInput accessibilityLabel="Радиус, м" value={draft.radius} keyboardType="decimal-pad"
          onChangeText={(radius) => setDraft({ ...draft, radius })} />
        <View style={styles.row}>
          <Switch accessibilityLabel="Зона включена" value={draft.enabled} onValueChange={(enabled) => setDraft({ ...draft, enabled })} />
          <Text style={styles.text}>Зона включена</Text>
        </View>
        <View style={styles.row}>
          <WellnessButton quiet title={map ? 'Скрыть карту' : 'Выбрать центр на карте'} onPress={() => setMap(!map)} />
          <WellnessButton quiet title="Моё местоположение" disabled={busy} onPress={() => void action(async () => setPoint(await currentZoneCenter()))} />
        </View>
        {map && <ZoneMap key={editing ?? 'new'} point={point} radius={Number(draft.radius.replace(',', '.'))} onSelect={setPoint} />}
        <WellnessButton title="Сохранить зону" disabled={busy} onPress={() => void action(async () => {
          const exists = editing !== undefined;
          const saved = await wellnessApi<Zone>(exists ? '/geofences/' + editing : '/geofences', exists ? 'PUT' : 'POST', parseZone(draft));
          setZones((current) => exists ? current.map((zone) => zone.id === saved.id ? saved : zone) : [...current, saved]);
          edit();
        })} />
        {editing !== undefined && <WellnessButton quiet title="Отмена редактирования" onPress={() => edit()} />}
      </View>
      <View style={styles.card}>
        <Text style={styles.title}>История входов и выходов</Text>
        {!events.length && !loading && <Text style={styles.note}>Подтверждённых событий пока нет.</Text>}
        {events.map((event) => <Text key={event.id} style={styles.text}>
          {event.transition === 'exit' ? 'Выход' : 'Вход'} · {event.zone_name} · {new Date(event.recorded_at).toLocaleString('ru-RU')}
        </Text>)}
        <WellnessButton quiet title="Обновить историю" disabled={busy} onPress={() => void action(() => loadHistory())} />
        {older && <WellnessButton quiet title="Более ранние события" disabled={busy} onPress={() => void action(() => loadHistory(events.at(-1)?.id))} />}
      </View>
    </ScrollView>
  </SafeAreaView>;
}
