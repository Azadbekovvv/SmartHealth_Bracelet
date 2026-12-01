import { AppState, Platform, Vibration } from 'react-native';
import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import * as SecureStore from 'expo-secure-store';
import * as TaskManager from 'expo-task-manager';
import { inactiveTracking, readableError } from '../../shared/geofencing';
import type { Position, TrackingState, ZoneEvent } from '../../shared/geofencing';
import { API_URL, getToken, onSessionChange } from './session';

const task = 'smarthealth-safe-zone-location';
const cacheKey = 'smarthealth_safe_zone_session';
const backgroundChannel = 'smarthealth-zone-exit';
const foregroundChannel = 'smarthealth-zone-foreground';
type Grant = { token: string; tracker: string };
const storageOptions = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY };
let snapshot = inactiveTracking;
let active: Grant | undefined;
let subscription: Location.LocationSubscription | undefined;
let sending = false;
let lastSubmission = 0;
let generation = 0;
let request: AbortController | undefined;
let stopping: Promise<void> | undefined;
const listeners = new Set<() => void>();

export const canTrackInBackground = true;

export async function createZoneChannels() {
  if (Platform.OS !== 'android') return;
  const { AndroidImportance } = await import('expo-notifications');
  await Notifications.setNotificationChannelAsync(foregroundChannel, {
    name: 'Безопасные зоны · приложение открыто', importance: AndroidImportance.HIGH, enableVibrate: false, sound: null,
  });
  await Notifications.setNotificationChannelAsync(backgroundChannel, {
    name: 'Выход из безопасной зоны', importance: AndroidImportance.HIGH,
    enableVibrate: true, vibrationPattern: [0, 350, 140, 350], sound: 'default',
  });
}

Notifications.setNotificationHandler({
  async handleNotification(notification) {
    const { geofence, audible } = notification.request.content.data ?? {};
    return {
      shouldShowBanner: geofence === true, shouldShowList: geofence === true,
      shouldPlaySound: geofence === true && audible === true, shouldSetBadge: false,
    };
  },
});

function update(state: Partial<TrackingState>) {
  snapshot = { ...snapshot, ...state };
  listeners.forEach((listener) => listener());
}

async function call<T>(token: string, suffix: string, method: string, body?: object, controller = new AbortController()): Promise<T> {
  const timeout = setTimeout(() => controller.abort(), 12_000);
  try {
    const response = await fetch(API_URL + '/geofences/' + suffix, {
      method, signal: controller.signal,
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (response.status === 204) return undefined as T;
    const data = await response.json().catch(() => null);
    if (!response.ok) throw Object.assign(new Error(typeof data?.detail === 'string' ? data.detail : 'Не удалось связаться с сервером.'), { status: response.status });
    return data as T;
  } finally {
    clearTimeout(timeout);
  }
}

async function cached(): Promise<Grant | undefined> {
  const value = await SecureStore.getItemAsync(cacheKey, storageOptions);
  if (!value) return;
  try { return JSON.parse(value) as Grant; } catch { return; }
}

function stop(note = ''): Promise<void> {
  generation++;
  request?.abort();
  subscription?.remove();
  subscription = undefined;
  const captured = active;
  active = undefined;
  update({ mode: 'off', busy: false, exits: [], note });
  if (stopping) return stopping;
  stopping = (async () => {
    const previous = captured ?? await cached().catch(() => undefined);
    await SecureStore.deleteItemAsync(cacheKey, storageOptions).catch(() => {});
    if (await Location.hasStartedLocationUpdatesAsync(task).catch(() => false)) {
      await Location.stopLocationUpdatesAsync(task).catch(() => {});
    }
    if (previous) await call(previous.token, 'monitor/' + previous.tracker, 'DELETE').catch(() => {});
  })().finally(() => { stopping = undefined; });
  return stopping;
}

async function deliver(exits: ZoneEvent[], current: number) {
  if (!exits.length || current !== generation) return;
  const foreground = AppState.currentState === 'active';
  if (foreground) Vibration.vibrate(400);
  update({ exits, note: '' });
  if (!(await Notifications.getPermissionsAsync()).granted || current !== generation) return;
  await Notifications.scheduleNotificationAsync({
    identifier: 'smarthealth-zone-event-' + exits[0].id,
    content: {
      title: 'SmartHealth', body: exits.length === 1 ? 'Выход из безопасной зоны' : 'Выход из нескольких безопасных зон',
      sound: foreground ? false : 'default', data: { geofence: true, audible: !foreground },
    },
    trigger: Platform.OS === 'android' ? { channelId: foreground ? foregroundChannel : backgroundChannel } : null,
  });
}

async function submit(grant: Grant, locations: Location.LocationObject[]) {
  if (sending || Date.now() - lastSubmission < 6000 || !locations.length) return;
  sending = true;
  lastSubmission = Date.now();
  const current = generation;
  const controller = new AbortController();
  request = controller;
  try {
    const positions: Position[] = locations.slice(-20).map(({ coords, timestamp }) => ({
      latitude: coords.latitude, longitude: coords.longitude,
      accuracy_m: coords.accuracy && coords.accuracy > 0 ? coords.accuracy : null,
      recorded_at: new Date(timestamp).toISOString(),
    }));
    const events = await call<ZoneEvent[]>(grant.token, 'positions', 'POST', { tracker_id: grant.tracker, positions }, controller);
    await deliver(events.filter(({ transition }) => transition === 'exit'), current);
  } catch (error) {
    if (current !== generation) return;
    const status = (error as { status?: number })?.status;
    if (status === 401) await stop('Сеанс закончился. Войди и включи отслеживание снова.');
    else if (status === 409) await stop(readableError(error));
    else update({ note: 'Не удалось обработать точку. Проверка продолжится при следующем сигнале.' });
  } finally {
    if (request === controller) request = undefined;
    sending = false;
  }
}

TaskManager.defineTask<{ locations: Location.LocationObject[] }>(task, async ({ data, error }) => {
  if (error || !data) return;
  const grant = await cached().catch(() => undefined);
  if (grant) await submit(grant, data.locations);
});

async function foregroundPermission() {
  if (!(await Location.requestForegroundPermissionsAsync()).granted) {
    throw new Error('Разреши приложению доступ к точному местоположению.');
  }
}

export async function currentZoneCenter() {
  await foregroundPermission();
  const { coords } = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
  return { latitude: coords.latitude, longitude: coords.longitude };
}

async function start(background = false) {
  if (snapshot.busy || snapshot.mode !== 'off') return;
  if (stopping) await stopping;
  if (snapshot.busy || snapshot.mode !== 'off') return;
  const token = getToken();
  if (!token) { update({ note: 'Войди в аккаунт.' }); return; }
  const current = ++generation;
  update({ busy: true, note: '', exits: [] });
  try {
    await foregroundPermission();
    await createZoneChannels();
    const granted = (await Notifications.requestPermissionsAsync()).granted;
    if (background) {
      if (!await TaskManager.isAvailableAsync()) throw new Error('Для фоновой работы нужна нативная сборка SmartHealth.');
      if (!granted) throw new Error('Для фонового режима разреши уведомления.');
      if (!(await Location.requestBackgroundPermissionsAsync()).granted) {
        throw new Error('Для фонового режима разреши доступ к местоположению «Всегда».');
      }
    }
    if (current !== generation || getToken() !== token) return;
    const grant = await call<{ tracker_id: string }>(token, 'monitor', 'POST', { source: 'phone' });
    if (current !== generation) {
      void call(token, 'monitor/' + grant.tracker_id, 'DELETE').catch(() => {});
      return;
    }
    active = { token, tracker: grant.tracker_id };
    lastSubmission = 0;
    const options = { accuracy: Location.Accuracy.High, timeInterval: 6000, distanceInterval: 0 };
    if (background) {
      await SecureStore.setItemAsync(cacheKey, JSON.stringify(active), storageOptions);
      await Location.startLocationUpdatesAsync(task, {
        ...options, pausesUpdatesAutomatically: false, showsBackgroundLocationIndicator: true,
        foregroundService: {
          notificationTitle: 'SmartHealth · безопасные зоны',
          notificationBody: 'Телефон проверяет границы твоих зон.',
          killServiceOnDestroy: true,
        },
      });
      if (current !== generation) {
        await SecureStore.deleteItemAsync(cacheKey, storageOptions).catch(() => {});
        await Location.stopLocationUpdatesAsync(task).catch(() => {});
        return;
      }
    } else {
      const watch = await Location.watchPositionAsync(options, (location) => {
        if (active && current === generation && AppState.currentState === 'active') void submit(active, [location]);
      }, () => update({ note: 'Ожидаем сигнал GPS.' }));
      if (current !== generation) { watch.remove(); return; }
      subscription = watch;
    }
    update({ mode: background ? 'background' : 'foreground', busy: false });
  } catch (error) {
    if (current === generation) await stop(readableError(error));
  }
}

onSessionChange(() => { void stop(); });

export const zoneTracker = {
  start, stop, getSnapshot: () => snapshot,
  subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
  dismiss() { update({ exits: [] }); },
};
