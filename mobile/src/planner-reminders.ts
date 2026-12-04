import { Platform } from 'react-native';
import { getToken } from './session';
import { interfaceLanguage } from './interface-language';

type ReminderKind = 'task' | 'habit';
const prefix = 'smarthealth-planner-';
const channel = 'smarthealth-reminders';

function reminderId(kind: ReminderKind, id: number) {
  return prefix + kind + '-' + id;
}

export async function schedulePlannerReminder(kind: ReminderKind, id: number) {
  const session = getToken();
  if (!session) throw new Error('Войди в аккаунт.');
  const notifications = await import('expo-notifications');
  if (Platform.OS === 'android') {
    await notifications.setNotificationChannelAsync(channel, {
      name: interfaceLanguage.text().t('Напоминания планировщика'),
      importance: notifications.AndroidImportance.DEFAULT,
    });
  }
  const granted = await notifications.requestPermissionsAsync();
  if (!granted.granted && granted.ios?.status !== notifications.IosAuthorizationStatus.PROVISIONAL) {
    throw new Error('Разреши уведомления в настройках устройства.');
  }
  const identifier = reminderId(kind, id);
  const existing = await notifications.getAllScheduledNotificationsAsync();
  if (getToken() !== session) throw new Error('Войди в аккаунт.');
  if (existing.some((notification) => notification.identifier === identifier)) return;
  await notifications.scheduleNotificationAsync({
    identifier,
    content: { title: 'SmartHealth', body: interfaceLanguage.text().t('Напоминание. Открой раздел «Мой день».') },
    trigger: { type: notifications.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds: 3600, channelId: channel },
  });
  if (getToken() !== session) await notifications.cancelScheduledNotificationAsync(identifier);
}

export async function cancelPlannerReminder(kind: ReminderKind, id: number) {
  if (Platform.OS === 'web') return;
  const notifications = await import('expo-notifications');
  await notifications.cancelScheduledNotificationAsync(reminderId(kind, id));
}

export async function clearPlannerReminders() {
  if (Platform.OS === 'web') return;
  const notifications = await import('expo-notifications');
  const scheduled = await notifications.getAllScheduledNotificationsAsync();
  await Promise.all(scheduled.filter(({ identifier }) => identifier.startsWith(prefix))
    .map(({ identifier }) => notifications.cancelScheduledNotificationAsync(identifier)));
}
