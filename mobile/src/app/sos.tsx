import { ScreenBackdrop } from '../components/screen-backdrop';
import { palette } from '../smarthealth-theme';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Linking, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { homeHref } from '../main-navigation';
import { WellnessButton, WellnessInput, wellnessStyles as styles } from '../components/wellness-ui';
import { messageOf, wellnessApi } from '../wellness-api';

type Contact = { id: number; name: string; email: string };
type Event = {
  event_id: string; bracelet_id: number; received_at: string;
  latitude: number | null; longitude: number | null; deliveries: string[];
};
const deliveryStates: Record<string, string> = {
  queued: 'В очереди', sending: 'Отправляется', submitted: 'Принято почтовым сервисом',
  failed: 'Ошибка отправки', unknown: 'Отправка не подтверждена',
  not_configured: 'Канал не настроен', contact_removed: 'Контакт удалён',
};

export default function SosScreen() {
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [events, setEvents] = useState<Event[]>([]);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    void Promise.all([wellnessApi<Contact[]>('/sos/contacts'), wellnessApi<Event[]>('/sos/events')])
      .then(([people, history]) => { if (active) { setContacts(people); setEvents(history); } })
      .catch((reason: unknown) => { if (active) setError(messageOf(reason)); })
      .finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, []);

  async function action(work?: () => Promise<unknown>) {
    if (busy) return;
    setError(''); setBusy(true);
    try {
      if (work) await work();
      const [people, history] = await Promise.all([wellnessApi<Contact[]>('/sos/contacts'), wellnessApi<Event[]>('/sos/events')]);
      setContacts(people); setEvents(history);
    } catch (reason) { setError(messageOf(reason)); } finally { setBusy(false); }
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: palette.background }}>
      <ScreenBackdrop bottom />
      <ScrollView contentContainerStyle={styles.shell} keyboardShouldPersistTaps="handled">
        <WellnessButton quiet title="Назад" onPress={() => router.canGoBack() ? router.back() : router.replace(homeHref)} />
        <Text style={styles.heading}>SOS</Text>
        <Text style={styles.note}>Чтобы отправить SOS, нажми физическую кнопку браслета. Получение события зависит от Bluetooth, сети и разрешений. Статус почтового сервиса не гарантирует доставку.</Text>
        <View style={styles.card}>
          <Text style={styles.title}>Экстренные контакты</Text>
          {contacts.map((contact) => (
            <View key={contact.id} style={styles.row}>
              <Text style={styles.text}>{contact.name} · {contact.email}</Text>
              <WellnessButton quiet title="Удалить" disabled={busy} onPress={() => void action(() => wellnessApi('/sos/contacts/' + contact.id, 'DELETE'))} />
            </View>
          ))}
          <WellnessInput accessibilityLabel="Имя контакта" placeholder="Имя контакта" value={name} onChangeText={setName} maxLength={100} />
          <WellnessInput accessibilityLabel="Email контакта" placeholder="Email" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" />
          <WellnessButton title="Добавить контакт" disabled={busy || !name.trim() || !email.trim()} onPress={() => void action(async () => {
            await wellnessApi('/sos/contacts', 'POST', { name: name.trim(), email: email.trim() });
            setName(''); setEmail('');
          })} />
        </View>
        <View style={styles.card}>
          <Text style={styles.title}>История SOS</Text>
          <WellnessButton quiet title={busy ? 'Загрузка…' : 'Обновить'} disabled={busy} onPress={() => void action()} />
          {!events.length && !busy && <Text style={styles.note}>Событий пока нет.</Text>}
          {events.map((event) => (
            <View key={event.bracelet_id + event.event_id} style={{ gap: 6 }}>
              <Text style={styles.text}>{new Date(event.received_at).toLocaleString()} · Браслет №{event.bracelet_id}</Text>
              <Text style={styles.note}>{event.deliveries.length
                ? event.deliveries.map((status) => deliveryStates[status] ?? status).join(', ') : 'Экстренные контакты не настроены.'}</Text>
              {event.latitude !== null && event.longitude !== null && <WellnessButton quiet title="Открыть координаты на карте"
                onPress={() => void Linking.openURL('https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(event.latitude + ',' + event.longitude)).catch(() => setError('Не удалось открыть карту.'))} />}
            </View>
          ))}
        </View>
        {error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
      </ScrollView>
    </SafeAreaView>
  );
}
