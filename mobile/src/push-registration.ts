import { Platform } from 'react-native';
import { createZoneChannels } from './zone-tracker';
import { getToken, onSessionChange } from './session';
import { wellnessApi } from './wellness-api';
import { clearPlannerReminders } from './planner-reminders';

const STORE_KEY = 'smarthealth_push_token';
let activePushToken: string | undefined;
let stopWatching: (() => void) | undefined;
let pendingUpdate: Promise<void> | undefined;
const supersededTokens = new Set<string>();

export async function registerPush() {
  if (Platform.OS === 'web') throw new Error('Push доступен в нативной сборке для iOS и Android.');
  const projectId = process.env.EXPO_PUBLIC_EAS_PROJECT_ID;
  if (!projectId) throw new Error('Push пока не настроен. Укажи EAS Project ID.');
  const push = await import('expo-notifications');
  if (Platform.OS === 'android') {
    await createZoneChannels();
    await push.setNotificationChannelAsync('smarthealth', { name: 'SmartHealth', importance: push.AndroidImportance.DEFAULT });
  }
  const permission = await push.requestPermissionsAsync();
  if (!permission.granted) throw new Error('Разреши уведомления в настройках устройства.');
  const session = getToken();
  if (!session) throw new Error('Войди в аккаунт.');
  const { data } = await push.getExpoPushTokenAsync({ projectId });
  if (getToken() !== session) return;
  await wellnessApi('/notifications/push-token', 'PUT', { token: data });
  const store = await import('expo-secure-store');
  await store.setItemAsync(STORE_KEY, data);
  activePushToken = data;
  if (getToken() !== session) return;

  stopWatching?.();
  let watching = true;
  const subscription = push.addPushTokenListener((devicePushToken) => {
    void push.getExpoPushTokenAsync({ projectId, devicePushToken }).then(async ({ data: updated }) => {
      await pendingUpdate?.catch(() => {});
      if (!watching || getToken() !== session || updated === activePushToken) return;
      const previous = activePushToken;
      const update = (async () => {
        await wellnessApi('/notifications/push-token', 'PUT', { token: updated });
        activePushToken = updated;
        if (previous) supersededTokens.add(previous);
        await store.setItemAsync(STORE_KEY, updated);
        if (previous && getToken() === session) {
          await wellnessApi('/notifications/push-token', 'DELETE', { token: previous });
          supersededTokens.delete(previous);
        }
      })();
      pendingUpdate = update;
      try { await update; } finally { if (pendingUpdate === update) pendingUpdate = undefined; }
    }).catch(() => {});
  });
  const unlisten = onSessionChange(() => { if (getToken() !== session) stop(); });
  function stop() {
    watching = false;
    subscription.remove();
    unlisten();
    if (stopWatching === stop) stopWatching = undefined;
  }
  stopWatching = stop;
}

export async function unregisterPush() {
  if (Platform.OS === 'web') return;
  stopWatching?.();
  await clearPlannerReminders().catch(() => {});
  await pendingUpdate?.catch(() => {});
  const store = await import('expo-secure-store');
  const token = activePushToken ?? await store.getItemAsync(STORE_KEY);
  const tokens = new Set(supersededTokens);
  if (token) tokens.add(token);
  await Promise.all([...tokens].map((value) => wellnessApi('/notifications/push-token', 'DELETE', { token: value })));
  supersededTokens.clear();
  await store.deleteItemAsync(STORE_KEY);
  activePushToken = undefined;
}
