import { ScreenBackdrop } from '../../components/screen-backdrop';
import { palette } from '../../smarthealth-theme';
import { Image } from 'expo-image';
import { SymbolView } from 'expo-symbols';

import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ComponentRef } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  localDictation,
  supportsLocalDictation,
} from '../../../../shared/on-device-speech';
import { mainScreenStyles } from '../../components/main-screen-styles';
import { GlowPulse, Reveal } from '../../components/smarthealth-motion';
import {
  WellnessButton,
  WellnessInput,
  wellnessStyles as styles,
} from '../../components/wellness-ui';
import { messageOf, wellnessApi } from '../../wellness-api';

type Language = 'ru' | 'kk' | 'en';

type Message = {
  id: number;
  role: 'user' | 'assistant';
  text: string;
};

type Chat = {
  id: number;
  title: string;
};

type Capabilities = {
  private_text: boolean;
  cloud_text: boolean;
  gemini_demo: boolean;
};

type Answer = {
  messages: Message[];
  mode: 'reference' | 'local_model' | 'local_text' | 'cloud_text';
};

const languages = [
  ['ru', 'Русский'],
  ['kk', 'Қазақша'],
  ['en', 'English'],
] as const;

const copy = {
  ru: {
    greeting: 'Привет! Что хочешь узнать?',
    description: 'Задавай любые вопросы. История сохраняется в аккаунте.',
    questions: [
      'Объясни Python простыми словами',
      'Помоги составить план учёбы',
      'Что такое искусственный интеллект?',
      'Как улучшить концентрацию?',
    ],
    input: 'Напиши вопрос',
    send: 'Отправить',
    sending: 'Отправляем…',
    loading: 'Загружаем историю…',
    you: 'Ты',
    reference: 'Справочный режим',
    local: 'Локальная AI-модель',
    cloud: 'Gemini AI',
    consentTitle: 'Облачный AI',
    consentDescription:
      'При включении Google получит текст вопроса и до 6 последних сообщений выбранного чата. Не отправляй медицинские данные, координаты и другую конфиденциальную информацию.',
    consentOn: 'Разрешено отправлять сообщения Google',
    consentOff: 'Разрешить облачный AI',
    consentRequired: 'Сначала разреши использование облачного AI.',
    newChat: 'Новый чат',
    chats: 'Мои чаты',
    hideChats: 'Скрыть чаты',
    oldHistory: 'Прежняя история',
    title: 'Название чата',
    rename: 'Переименовать',
    delete: 'Удалить чат',
    confirmDelete: 'Подтвердить удаление',
    cancel: 'Отмена',
    stop: 'Остановить',
    dictate: 'Продиктовать вопрос',
    stopDictation: 'Остановить диктовку',
    demoTitle: 'Тест Gemini Live',
    demoDescription:
      'Google получит только выбранный демонстрационный вопрос. Микрофон не используется.',
    demoAllow: 'Разрешить отправку примера',
    demoCancel: 'Отменить согласие',
    demoLoading: 'Gemini готовит ответ…',
    demoStudy: 'Учёба',
    demoFocus: 'Фокус',
    demoCode: 'Программирование',
    aiUnavailable: 'Облачный AI пока не настроен. Доступен справочный режим.',
  },
  kk: {
    greeting: 'Сәлем! Не білгің келеді?',
    description: 'Кез келген сұрақ қой. Чат тарихы аккаунтта сақталады.',
    questions: [
      'Python тілін қарапайым түсіндір',
      'Оқу жоспарын құруға көмектес',
      'Жасанды интеллект деген не?',
      'Зейінді қалай жақсартуға болады?',
    ],
    input: 'Сұрағыңды жаз',
    send: 'Жіберу',
    sending: 'Жіберіліп жатыр…',
    loading: 'Тарих жүктеліп жатыр…',
    you: 'Сен',
    reference: 'Анықтамалық режим',
    local: 'Жергілікті AI моделі',
    cloud: 'Gemini AI',
    consentTitle: 'Бұлттық AI',
    consentDescription:
      'Қосылғанда Google сұрағыңды және таңдалған чаттағы соңғы 6 хабарламаға дейін алады. Медициналық деректер мен орналасқан жерді жіберме.',
    consentOn: 'Google-ға хабарлама жіберуге рұқсат берілді',
    consentOff: 'Бұлттық AI-ға рұқсат беру',
    consentRequired: 'Алдымен бұлттық AI қолдануға рұқсат бер.',
    newChat: 'Жаңа чат',
    chats: 'Менің чаттарым',
    hideChats: 'Чаттарды жасыру',
    oldHistory: 'Бұрынғы тарих',
    title: 'Чат атауы',
    rename: 'Атын өзгерту',
    delete: 'Чатты жою',
    confirmDelete: 'Жоюды растау',
    cancel: 'Болдырмау',
    stop: 'Тоқтату',
    dictate: 'Сұрақты дауыстап айту',
    stopDictation: 'Диктовканы тоқтату',
    demoTitle: 'Gemini Live сынағы',
    demoDescription:
      'Google тек дайын мысалды алады. Микрофон қолданылмайды.',
    demoAllow: 'Мысалды жіберуге рұқсат',
    demoCancel: 'Рұқсатты қайтару',
    demoLoading: 'Gemini жауап дайындауда…',
    demoStudy: 'Оқу',
    demoFocus: 'Зейін',
    demoCode: 'Бағдарламалау',
    aiUnavailable: 'Бұлттық AI бапталмаған. Анықтамалық режим қолжетімді.',
  },
  en: {
    greeting: 'Hi! What would you like to know?',
    description: 'Ask any question. Chat history is saved to your account.',
    questions: [
      'Explain Python simply',
      'Help me create a study plan',
      'What is artificial intelligence?',
      'How can I improve focus?',
    ],
    input: 'Write a question',
    send: 'Send',
    sending: 'Sending…',
    loading: 'Loading history…',
    you: 'You',
    reference: 'Reference mode',
    local: 'Local AI model',
    cloud: 'Gemini AI',
    consentTitle: 'Cloud AI',
    consentDescription:
      'When enabled, Google receives your question and up to 6 recent messages from the selected chat. Do not send medical data, location or other sensitive information.',
    consentOn: 'Google message sharing allowed',
    consentOff: 'Allow cloud AI',
    consentRequired: 'Please allow cloud AI before sending.',
    newChat: 'New chat',
    chats: 'My chats',
    hideChats: 'Hide chats',
    oldHistory: 'Previous history',
    title: 'Chat title',
    rename: 'Rename',
    delete: 'Delete chat',
    confirmDelete: 'Confirm deletion',
    cancel: 'Cancel',
    stop: 'Stop',
    dictate: 'Dictate question',
    stopDictation: 'Stop dictation',
    demoTitle: 'Gemini Live demo',
    demoDescription:
      'Google receives only the selected demo prompt. The microphone is not used.',
    demoAllow: 'Allow demo prompt',
    demoCancel: 'Withdraw consent',
    demoLoading: 'Gemini is preparing a reply…',
    demoStudy: 'Study',
    demoFocus: 'Focus',
    demoCode: 'Programming',
    aiUnavailable: 'Cloud AI is not configured. Reference mode is available.',
  },
};

export default function AssistantScreen() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [language, setLanguage] = useState<Language>('ru');
  const [draft, setDraft] = useState('');
  const [mode, setMode] = useState('');
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');

  const [threads, setThreads] = useState<Chat[]>([]);
  const [thread, setThread] = useState(0);
  const [showThreads, setShowThreads] = useState(false);
  const [chatTitle, setChatTitle] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);

  const [privateText, setPrivateText] = useState(false);
  const [cloudText, setCloudText] = useState(false);
  const [cloudConsent, setCloudConsent] = useState(false);
  const [demoEnabled, setDemoEnabled] = useState(false);
  const [demoConsent, setDemoConsent] = useState(false);
  const [demo, setDemo] = useState('');
  const [demoBusy, setDemoBusy] = useState(false);
  const [listening, setListening] = useState(false);

  const languageChosen = useRef(false);
  const requestInFlight = useRef<AbortController | null>(null);
  const microphone = useRef<AbortController | null>(null);
  const conversation = useRef<ComponentRef<typeof ScrollView>>(null);
  const scrollToReply = useRef(false);

  const text = copy[language];

  const path = thread
    ? `/assistant/chats/${thread}/messages`
    : '/assistant/messages';

  useFocusEffect(
    useCallback(
      () => () => {
        microphone.current?.abort();
      },
      [],
    ),
  );

  useEffect(() => {
    let active = true;

    setLoadingHistory(true);

    void wellnessApi<Message[]>(path)
      .then((history) => {
        if (active) setMessages(history);
      })
      .catch((reason: unknown) => {
        if (active) setError(messageOf(reason));
      })
      .finally(() => {
        if (active) setLoadingHistory(false);
      });

    return () => {
      active = false;
    };
  }, [path]);

  useEffect(() => {
    let active = true;

    void wellnessApi<{
      preferences: { language: Language };
    }>('/settings')
      .then((account) => {
        if (
          active &&
          !languageChosen.current &&
          account.preferences.language in copy
        ) {
          setLanguage(account.preferences.language);
        }
      })
      .catch(() => { });

    void wellnessApi<Chat[]>('/assistant/chats')
      .then((rows) => {
        if (active) setThreads(rows);
      })
      .catch((reason: unknown) => {
        if (active) setError(messageOf(reason));
      });

    void wellnessApi<Capabilities>('/assistant/capabilities')
      .then((result) => {
        if (!active) return;
        setPrivateText(result.private_text);
        setCloudText(result.cloud_text);
        setDemoEnabled(result.gemini_demo);
      })
      .catch(() => { });

    return () => {
      active = false;
      requestInFlight.current?.abort();
      microphone.current?.abort();
    };
  }, []);

  function openThread(id: number) {
    if (id === thread) return;

    requestInFlight.current?.abort();

    setThread(id);
    setMessages([]);
    setDraft('');
    setMode('');
    setError('');
    setLoadingHistory(true);
    setConfirmDelete(false);
  }

  async function saveThread(rename: boolean) {
    const title = chatTitle.trim();
    if (!title || (rename && !thread)) return;

    try {
      const item = await wellnessApi<Chat>(
        rename
          ? `/assistant/chats/${thread}`
          : '/assistant/chats',
        rename ? 'PATCH' : 'POST',
        { title },
      );

      setThreads((all) =>
        rename
          ? all.map((row) => (row.id === item.id ? item : row))
          : [item, ...all],
      );

      if (!rename) {
        openThread(item.id);
        setShowThreads(false);
      }

      setChatTitle('');
      setError('');
    } catch (reason) {
      setError(messageOf(reason));
    }
  }

  async function deleteThread() {
    if (!thread) return;

    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }

    try {
      await wellnessApi(`/assistant/chats/${thread}`, 'DELETE');

      setThreads((all) =>
        all.filter((item) => item.id !== thread),
      );

      openThread(0);
    } catch (reason) {
      setError(messageOf(reason));
    }
  }

  async function send() {
    const question = draft.trim();

    if (
      loadingHistory ||
      requestInFlight.current ||
      !question
    ) {
      return;
    }

    if (cloudText && !cloudConsent) {
      setError(text.consentRequired);
      return;
    }

    const request = new AbortController();
    requestInFlight.current = request;
    setSending(true);
    setError('');

    try {
      let chatId = thread;

      // The legacy chat is read-only for new AI messages.
      // Create a real chat automatically on first send.
      if (!chatId) {
        const created = await wellnessApi<Chat>(
          '/assistant/chats',
          'POST',
          { title: question.slice(0, 70) },
          request.signal,
        );

        if (request.signal.aborted) return;

        chatId = created.id;
        setThreads((all) => [created, ...all]);
      }

      const response = await wellnessApi<Answer>(
        `/assistant/chats/${chatId}/messages`,
        'POST',
        {
          text: question,
          language,
          cloud_consent: cloudText && cloudConsent,
        },
        request.signal,
      );

      if (request.signal.aborted) return;

      if (thread !== chatId) {
        setThread(chatId);
      }

      scrollToReply.current = true;

      setMessages((history) =>
        thread === chatId
          ? [...history, ...response.messages]
          : response.messages,
      );

      console.log('SMARTHEALTH AI MODE:', response.mode);
      setMode(response.mode);
      setDraft('');
    } catch (reason) {
      if (!request.signal.aborted) {
        setError(messageOf(reason));
      }
    } finally {
      if (requestInFlight.current === request) {
        requestInFlight.current = null;
      }
      setSending(false);
    }
  }

  async function startDemo(
    topic: 'study' | 'focus' | 'code',
  ) {
    if (!demoConsent) return;

    setDemo('');
    setDemoBusy(true);
    setError('');

    try {
      const result = await wellnessApi<{ text: string }>(
        '/assistant/gemini-demo',
        'POST',
        { topic, language, consent: true },
        new AbortController().signal,
      );

      setDemo(result.text);
    } catch (reason) {
      setError(messageOf(reason));
    } finally {
      setDemoBusy(false);
    }
  }

  async function dictate() {
    if (microphone.current) {
      microphone.current.abort();
      microphone.current = null;
      setListening(false);
      return;
    }

    const controller = new AbortController();
    microphone.current = controller;
    setListening(true);
    setError('');

    const end = () => {
      if (microphone.current !== controller) return;
      microphone.current = null;
      setListening(false);
    };

    try {
      await localDictation(
        language,
        {
          onText: (content) =>
            setDraft((prefix) =>
              (prefix ? prefix + ' ' + content : content).slice(0, 600),
            ),
          onError: () =>
            setError(
              'Не удалось распознать речь локально. Проверь микрофон.',
            ),
          onEnd: end,
        },
        controller.signal,
      );
    } catch (reason) {
      if (!controller.signal.aborted) {
        setError(
          reason instanceof Error
            ? reason.message
            : messageOf(reason),
        );
      }
      end();
    }
  }

  const modeDescription =
    mode === 'cloud_text'
      ? text.cloud
      : mode === 'local_text'
        ? text.local
        : mode === 'local_model'
          ? text.reference
          : cloudText
            ? text.cloud
            : privateText
              ? text.local
              : text.reference;

  return (
    <SafeAreaView
      style={mainScreenStyles.safeArea}
      edges={['top', 'left', 'right']}
    >
      <ScreenBackdrop bottom />
      <KeyboardAvoidingView
        style={mainScreenStyles.column}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          ref={conversation}
          contentContainerStyle={styles.shell}
          keyboardShouldPersistTaps="handled"
          onContentSizeChange={() => {
            if (!scrollToReply.current) return;
            scrollToReply.current = false;
            conversation.current?.scrollToEnd({ animated: true });
          }}
        >
          <Text accessibilityRole="header" style={styles.heading}>
            AI Assistant
          </Text>

          <GlowPulse style={chatStyles.avatar}>
            <Image source={require('../../../assets/images/ai-orb.png')} style={StyleSheet.absoluteFill} />
            <SymbolView name={{ ios: 'sparkles', android: 'auto_awesome', web: 'auto_awesome' }} size={29} tintColor={palette.text} />
          </GlowPulse>

          <View style={styles.row}>
            {languages.map(([id, label]) => (
              <WellnessButton
                key={id}
                quiet={language !== id}
                title={label}
                onPress={() => {
                  languageChosen.current = true;
                  setLanguage(id);
                }}
              />
            ))}
          </View>

          <WellnessButton
            quiet
            title={showThreads ? text.hideChats : text.chats}
            onPress={() => setShowThreads(!showThreads)}
          />

          {showThreads ? (
            <Reveal style={styles.card}>
              <View style={styles.row}>
                <WellnessButton
                  title={text.oldHistory}
                  quiet={thread !== 0}
                  onPress={() => {
                    openThread(0);
                    setShowThreads(false);
                  }}
                />

                {threads.map((item) => (
                  <WellnessButton
                    key={item.id}
                    quiet={item.id !== thread}
                    title={item.title}
                    onPress={() => {
                      openThread(item.id);
                      setShowThreads(false);
                    }}
                  />
                ))}
              </View>

              <WellnessInput
                accessibilityLabel={text.title}
                placeholder={text.title}
                value={chatTitle}
                onChangeText={setChatTitle}
                maxLength={100}
              />

              <View style={styles.row}>
                <WellnessButton
                  quiet
                  title={text.newChat}
                  disabled={!chatTitle.trim() || sending}
                  onPress={() => void saveThread(false)}
                />

                {thread !== 0 ? (
                  <>
                    <WellnessButton
                      quiet
                      title={text.rename}
                      disabled={!chatTitle.trim() || sending}
                      onPress={() => void saveThread(true)}
                    />
                    <WellnessButton
                      quiet
                      title={
                        confirmDelete
                          ? text.confirmDelete
                          : text.delete
                      }
                      disabled={sending}
                      onPress={() => void deleteThread()}
                    />
                  </>
                ) : null}

                {confirmDelete ? (
                  <WellnessButton
                    quiet
                    title={text.cancel}
                    onPress={() => setConfirmDelete(false)}
                  />
                ) : null}
              </View>
            </Reveal>
          ) : null}

          <View style={styles.card}>
            <Text style={styles.title}>{text.greeting}</Text>
            <Text style={styles.note}>{text.description}</Text>

            <View style={styles.row}>
              {text.questions.map((question) => (
                <WellnessButton
                  key={question}
                  quiet
                  title={question}
                  onPress={() => setDraft(question)}
                />
              ))}
            </View>
          </View>

          <Text
            accessibilityLiveRegion="polite"
            style={styles.note}
          >
            {modeDescription}
          </Text>

          {cloudText ? (
            <View style={styles.card}>
              <Text style={styles.title}>
                {text.consentTitle}
              </Text>

              <Text style={styles.note}>
                {text.consentDescription}
              </Text>

              <WellnessButton
                quiet={!cloudConsent}
                title={
                  cloudConsent
                    ? text.consentOn
                    : text.consentOff
                }
                onPress={() => {
                  setCloudConsent((value) => !value);
                  setError('');
                }}
              />
            </View>
          ) : null}

          {!cloudText && !privateText ? (
            <Text style={styles.note}>
              {text.aiUnavailable}
            </Text>
          ) : null}

          {demoEnabled ? (
            <View style={styles.card}>
              <Text style={styles.title}>
                {text.demoTitle}
              </Text>

              <Text style={styles.note}>
                {text.demoDescription}
              </Text>

              <WellnessButton
                quiet
                title={
                  demoConsent
                    ? text.demoCancel
                    : text.demoAllow
                }
                onPress={() => {
                  setDemoConsent(!demoConsent);
                  setDemo('');
                }}
              />

              {demoConsent ? (
                <View style={styles.row}>
                  <WellnessButton
                    quiet
                    title={text.demoStudy}
                    disabled={demoBusy}
                    onPress={() => void startDemo('study')}
                  />
                  <WellnessButton
                    quiet
                    title={text.demoFocus}
                    disabled={demoBusy}
                    onPress={() => void startDemo('focus')}
                  />
                  <WellnessButton
                    quiet
                    title={text.demoCode}
                    disabled={demoBusy}
                    onPress={() => void startDemo('code')}
                  />
                </View>
              ) : null}

              {demoBusy ? (
                <Text style={styles.note}>
                  {text.demoLoading}
                </Text>
              ) : null}

              {demo ? (
                <Text style={styles.text}>{demo}</Text>
              ) : null}
            </View>
          ) : null}

          {loadingHistory ? (
            <Text style={styles.note}>
              {text.loading}
            </Text>
          ) : null}

          {messages.map((message) => (
            <Reveal
              key={message.id}
              style={[
                styles.card,
                chatStyles.message,
                message.role === 'user'
                  ? chatStyles.userMessage
                  : null,
              ]}
            >
              <Text style={styles.title}>
                {message.role === 'user'
                  ? text.you
                  : 'SmartHealth'}
              </Text>

              <Text style={styles.text}>
                {message.text}
              </Text>
            </Reveal>
          ))}
          {sending && <View style={styles.row} accessibilityLiveRegion="polite">
            <ActivityIndicator color={palette.purple} />
            <Text style={styles.note}>{text.sending}</Text>
          </View>}
        </ScrollView>

        <View style={chatStyles.composer}>
          {error ? (
            <Text
              accessibilityRole="alert"
              style={styles.error}
            >
              {error}
            </Text>
          ) : null}

          <WellnessInput
            multiline
            placeholder={text.input}
            accessibilityLabel={text.input}
            style={chatStyles.input}
            value={draft}
            onChangeText={setDraft}
            maxLength={600}
          />

          <View style={styles.row}>
            <WellnessButton
              title={sending ? text.sending : text.send}
              disabled={loadingHistory || sending || !draft.trim()}
              onPress={() => void send()}
            />

            {Platform.OS === 'web' &&
              supportsLocalDictation() ? (
              <WellnessButton
                quiet
                title={
                  listening
                    ? text.stopDictation
                    : text.dictate
                }
                onPress={() => void dictate()}
              />
            ) : null}

            {sending ? (
              <WellnessButton
                quiet
                title={text.stop}
                onPress={() =>
                  requestInFlight.current?.abort()
                }
              />
            ) : null}
          </View>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const chatStyles = StyleSheet.create({
  avatar: {
    alignSelf: 'center',
    width: 138,
    height: 138,
    alignItems: 'center',
    justifyContent: 'center',
  },
  message: {
    maxWidth: '94%',
    alignSelf: 'flex-start',
  },
  userMessage: {
    alignSelf: 'flex-end',
    maxWidth: '90%',
    backgroundColor: palette.emeraldDark,
    backgroundImage: 'linear-gradient(145deg, #174739, #12342F)',
  },
  composer: {
    gap: 8,
    paddingVertical: 12,
    paddingHorizontal: 20,
    backgroundColor: palette.background,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: palette.border,
  },
  input: {
    minHeight: 46,
    maxHeight: 112,
  },
});
