import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { WellnessButton, WellnessInput, wellnessStyles as styles } from '../components/wellness-ui';
import { messageOf, wellnessApi } from '../wellness-api';

type Language = 'ru' | 'kk' | 'en';
type Message = { id: number; role: 'user' | 'assistant'; text: string };

export default function AssistantScreen() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [language, setLanguage] = useState<Language>('ru');
  const [draft, setDraft] = useState('');
  const [mode, setMode] = useState('');
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    void Promise.all([
      wellnessApi<Message[]>('/assistant/messages'),
      wellnessApi<{ preferences: { language: Language } }>('/settings'),
    ]).then(([history, account]) => {
      if (active) { setMessages(history); setLanguage(account.preferences.language); }
    }).catch((reason: unknown) => { if (active) setError(messageOf(reason)); })
      .finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, []);

  async function send() {
    const text = draft.trim();
    if (busy || !text) return;
    setBusy(true);
    setError('');
    try {
      const response = await wellnessApi<{ messages: Message[]; mode: string }>('/assistant/messages', 'POST', { text, language });
      setMessages((history) => [...history, ...response.messages]);
      setMode(response.mode === 'local_model' ? 'Локальная модель' : 'Справочный режим');
      setDraft('');
    } catch (reason) {
      setError(messageOf(reason));
    } finally {
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: '#F4F8F7' }}>
      <ScrollView contentContainerStyle={styles.shell} keyboardShouldPersistTaps="handled">
        <WellnessButton quiet title="Назад" onPress={() => router.canGoBack() ? router.back() : router.replace('/')} />
        <Text style={styles.heading}>AI Assistant</Text>
        <Text style={styles.note}>Общие ответы о пульсе, SpO₂, шагах и AQI. История сохраняется в аккаунте. Используй общие вопросы без медицинских сведений.</Text>
        <View style={styles.row}>
          {([['ru', 'Русский'], ['kk', 'Қазақша'], ['en', 'English']] as const).map(([id, label]) => (
            <WellnessButton key={id} quiet={language !== id} title={label} onPress={() => setLanguage(id)} />
          ))}
        </View>
        {mode ? <Text accessibilityRole="text" style={styles.note}>{mode}</Text> : null}
        {messages.map((message) => (
          <View style={[styles.card, { alignSelf: message.role === 'user' ? 'flex-end' : 'stretch' }]} key={message.id}>
            <Text style={styles.title}>{message.role === 'user' ? 'Ты' : 'SmartHealth'}</Text>
            <Text style={styles.text}>{message.text}</Text>
          </View>
        ))}
        <WellnessInput multiline placeholder="Напиши вопрос" accessibilityLabel="Вопрос" value={draft} onChangeText={setDraft} maxLength={600} />
        <WellnessButton title={busy ? 'Загрузка…' : 'Отправить'} disabled={busy || !draft.trim()} onPress={() => void send()} />
        {error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
      </ScrollView>
    </SafeAreaView>
  );
}
