import { Platform } from 'react-native';
import { createZoneChannels } from './zone-tracker';
import { wellnessApi } from './wellness-api';

let activePushToken: string | undefined;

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
  const { data } = await push.getExpoPushTokenAsync({ projectId });
  await wellnessApi('/notifications/push-token', 'PUT', { token: data });
  const store = await import('expo-secure-store');
  await store.setItemAsync('smarthealth_push_token', data);
  activePushToken = data;
}

export async function unregisterPush() {
  if (Platform.OS === 'web') return;
  const store = await import('expo-secure-store');
  const token = activePushToken ?? await store.getItemAsync('smarthealth_push_token');
  if (!token) return;
  await wellnessApi('/notifications/push-token', 'DELETE', { token });
  await store.deleteItemAsync('smarthealth_push_token');
  activePushToken = undefined;
}
