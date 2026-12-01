import { inactiveTracking, readableError } from './geofencing';
import type { Coordinates, TrackingState, ZoneApi, ZoneEvent } from './geofencing';

function geolocation(): Geolocation {
  if (typeof navigator === 'undefined' || !navigator.geolocation) throw new Error('Браузер не предоставляет геолокацию.');
  return navigator.geolocation;
}

export function browserCenter(): Promise<Coordinates> {
  return new Promise((resolve, reject) => geolocation().getCurrentPosition(
    ({ coords }) => resolve({ latitude: coords.latitude, longitude: coords.longitude }),
    () => reject(new Error('Не удалось определить местоположение. Проверь разрешение браузера.')),
    { timeout: 12_000, enableHighAccuracy: true, maximumAge: 0 },
  ));
}

export function createBrowserTracker(api: ZoneApi) {
  let snapshot = inactiveTracking;
  let watch: number | undefined;
  let tracker: string | undefined;
  let generation = 0;
  let lastSubmission = 0;
  let sending = false;
  let waiting: AbortController | undefined;
  const listeners = new Set<() => void>();

  function update(state: Partial<TrackingState>) {
    snapshot = { ...snapshot, ...state };
    listeners.forEach((listener) => listener());
  }
  function stop(note = '', revoke = true) {
    generation++;
    waiting?.abort();
    waiting = undefined;
    if (watch !== undefined) geolocation().clearWatch(watch);
    watch = undefined;
    const previous = tracker;
    tracker = undefined;
    update({ mode: 'off', busy: false, note, exits: [] });
    if (previous && revoke) void api('/geofences/monitor/' + previous, 'DELETE').catch(() => {});
  }
  async function start() {
    if (snapshot.mode !== 'off' || snapshot.busy) return;
    const current = ++generation;
    try {
      const location = geolocation();
      update({ busy: true, note: '', exits: [] });
      // Request notification permission from the user's gesture. In-app alerts work independently.
      if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
        void Notification.requestPermission().catch(() => {});
      }
      const grant = await api<{ tracker_id: string }>('/geofences/monitor', 'POST', { source: 'web' });
      if (generation !== current) {
        void api('/geofences/monitor/' + grant.tracker_id, 'DELETE').catch(() => {});
        return;
      }
      tracker = grant.tracker_id;
      lastSubmission = 0;
      watch = location.watchPosition(async ({ coords, timestamp }) => {
        if (document.visibilityState !== 'visible' || sending || !tracker || Date.now() - lastSubmission < 6000) return;
        lastSubmission = Date.now();
        const controller = new AbortController();
        waiting = controller;
        sending = true;
        try {
          const events = await api<ZoneEvent[]>('/geofences/positions', 'POST', { tracker_id: tracker, positions: [{
            latitude: coords.latitude, longitude: coords.longitude, accuracy_m: coords.accuracy > 0 ? coords.accuracy : null,
            recorded_at: new Date(timestamp).toISOString(),
          }] }, controller.signal);
          if (generation !== current) return;
          const exits = events.filter(({ transition }) => transition === 'exit');
          if (!exits.length) return;
          try { navigator.vibrate?.(400); } catch { /* Some browsers omit vibration. */ }
          if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
            try { new Notification('SmartHealth', { body: 'Выход из безопасной зоны', tag: 'smarthealth-zone-' + exits[0].id }); }
            catch { /* The in-app notice also works in browsers requiring a service worker. */ }
          }
          update({ exits, note: '' });
        } catch (error) {
          if (generation !== current) return;
          const code = (error as { status?: number })?.status;
          if (code === 409 || code === 401) stop(readableError(error), false);
          else update({ note: 'Не удалось отправить координаты. Отслеживание продолжится при восстановлении связи.' });
        } finally {
          sending = false;
          if (waiting === controller) waiting = undefined;
        }
      }, (error) => {
        if (generation !== current) return;
        if (error.code === 1) stop('Разреши доступ к геолокации в браузере.');
        else update({ note: 'Не удалось получить координаты. Ожидаем следующий сигнал.' });
      }, { enableHighAccuracy: true, maximumAge: 0, timeout: 20_000 });
      update({ mode: 'foreground', busy: false });
    } catch (error) {
      if (generation === current) stop(readableError(error));
    }
  }

  return {
    start, stop, getSnapshot: () => snapshot,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    dismiss() { update({ exits: [] }); },
  };
}
