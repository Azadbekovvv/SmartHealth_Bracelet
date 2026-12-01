export type ZoneInput = {
  name: string; center_latitude: number; center_longitude: number; radius_m: number; enabled: boolean;
};

export type Zone = ZoneInput & { id: number; bracelet_id: number | null };
export type ZoneEvent = {
  id: number; zone_id: number; zone_name: string; transition: 'enter' | 'exit';
  source: 'phone' | 'bracelet' | 'web'; distance_m: number; accuracy_m: number; recorded_at: string;
};
export type Position = { latitude: number; longitude: number; accuracy_m: number | null; recorded_at: string };
export type Coordinates = { latitude: number; longitude: number };
export type ZoneApi = <T>(path: string, method?: string, body?: object, signal?: AbortSignal) => Promise<T>;

export type ZoneDraft = { name: string; latitude: string; longitude: string; radius: string; enabled: boolean };
export const emptyDraft: ZoneDraft = { name: '', latitude: '', longitude: '', radius: '200', enabled: true };

export function zoneDraft(zone: Zone): ZoneDraft {
  return { name: zone.name, latitude: String(zone.center_latitude), longitude: String(zone.center_longitude),
    radius: String(zone.radius_m), enabled: zone.enabled };
}

export function parseCoordinates(draft: ZoneDraft): Coordinates | undefined {
  const latitude = Number(draft.latitude.replace(',', '.'));
  const longitude = Number(draft.longitude.replace(',', '.'));
  if (!draft.latitude.trim() || !draft.longitude.trim() || !Number.isFinite(latitude) || !Number.isFinite(longitude)
    || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return;
  return { latitude, longitude };
}

export function parseZone(draft: ZoneDraft): ZoneInput {
  const point = parseCoordinates(draft);
  const radius = Number(draft.radius.replace(',', '.'));
  if (!draft.name.trim()) throw new Error('Введи название зоны.');
  if (!point) throw new Error('Выбери центр на карте или введи корректные координаты.');
  if (!Number.isFinite(radius) || radius <= 0 || radius > 100000) throw new Error('Укажи радиус больше 0 и не более 100 000 м.');
  return { name: draft.name.trim(), center_latitude: point.latitude, center_longitude: point.longitude, radius_m: radius, enabled: draft.enabled };
}

export type TrackingState = { mode: 'off' | 'foreground' | 'background'; busy: boolean; note: string; exits: ZoneEvent[] };
export const inactiveTracking: TrackingState = { mode: 'off', busy: false, note: '', exits: [] };

export function readableError(error: unknown) {
  return error instanceof Error ? error.message : 'Не удалось выполнить запрос.';
}
