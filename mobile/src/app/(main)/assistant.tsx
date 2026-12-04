import { interfaceLanguage, useLanguageCode } from '../../interface-language';
import { ScreenBackdrop } from '../../components/screen-backdrop';
import { delivered, messageBlocks } from '../../../../shared/assistant-presentation';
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
import { GlowPulse, Reveal, useSmartHealthReducedMotion } from '../../components/smarthealth-motion';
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
    greeting: 'Персональный AI-ассистент',
    description: 'Задавай любые вопросы. История сохраняется в аккаунте.',
    input: 'Напиши вопрос',
    send: 'Отправить',
    sending: 'Отправляем…',
    retry: 'Повторить отправку',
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
    aiUnavailable: 'Локальная модель сейчас недоступна. История чатов доступна.',
  },
  kk: {
    greeting: 'Жеке AI көмекшісі',
    description: 'Кез келген сұрақ қой. Чат тарихы аккаунтта сақталады.',
    input: 'Сұрағыңды жаз',
    send: 'Жіберу',
    sending: 'Жіберіліп жатыр…',
    retry: 'Қайта жіберу',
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
    aiUnavailable: 'Жергілікті модель қолжетімсіз. Чат тарихын көруге болады.',
  },
  en: {
    greeting: 'Personal AI assistant',
    description: 'Ask any question. Chat history is saved to your account.',
    input: 'Write a question',
    send: 'Send',
    sending: 'Sending…',
    retry: 'Retry message',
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
    aiUnavailable: 'The local model is unavailable. Chat history remains accessible.',
  },
};

export default function AssistantScreen() {
  const [messages, setMessages] = useState<Message[]>([]);
  const savedLanguage = useLanguageCode();
  const [choice, setChoice] = useState<{ base: Language; language: Language }>();
  const language = choice?.base === savedLanguage ? choice.language : savedLanguage;
  const [savingLanguage, setSavingLanguage] = useState(false);
  const [languageError, setLanguageError] = useState(false);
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

  const requestInFlight = useRef<AbortController | null>(null);
  const microphone = useRef<AbortController | null>(null);
  const conversation = useRef<ComponentRef<typeof ScrollView>>(null);
  const scrollToReply = useRef(false);

  const text = copy[language];
  const reduceMotion = useSmartHealthReducedMotion();

  const path = thread
    ? `/assistant/chats/${thread}/messages`
    : '/assistant/messages';

  async function chooseLanguage(next: Language) {
    if (savingLanguage) return;
    if (next === savedLanguage) {
      setChoice(undefined);
      setLanguageError(false);
      return;
    }
    setChoice({ base: savedLanguage, language: next });
    setSavingLanguage(true);
    setLanguageError(false);
    try {
      const { language } = await wellnessApi<{ language: Language }>('/settings/language', 'PATCH', { language: next });
      interfaceLanguage.set(language);
    } catch {
      setLanguageError(true);
    } finally {
      setSavingLanguage(false);
    }
  }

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

    void wellnessApi<Message[]>(path)
      .then((history) => {
        if (active) {
          if (history.length) scrollToReply.current = true;
          setMessages(history);
        }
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
        setCloudText(result.cloud_text === true);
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


    const request = new AbortController();
    requestInFlight.current = request;
    setSending(true);
    setError('');

    let chatId = thread;
    const anchor = thread ? messages.at(-1)?.id ?? null : null;
    try {
      const available = await wellnessApi<Capabilities>('/assistant/capabilities', 'GET', undefined, request.signal);
      if (request.signal.aborted) return;
      setPrivateText(available.private_text);
      setCloudText(available.cloud_text === true);
      if (!available.private_text && !available.cloud_text) {
  setError(text.aiUnavailable);
  return;
}

if (available.cloud_text && !cloudConsent) {
  setError(text.consentRequired);
  return;
}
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
          generate: true,
          cloud_consent: available.cloud_text && cloudConsent,
          after_id: anchor,
        },
        request.signal,
      );

      if (request.signal.aborted) return;

      if (thread !== chatId) {
        setLoadingHistory(true);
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
      setDraft((value) => value === draft ? '' : value);
    } catch (reason) {
      if (request.signal.aborted) return;
      if (chatId) {
        const rows = await wellnessApi<Message[]>(`/assistant/chats/${chatId}/messages`, 'GET', undefined, request.signal)
          .catch(() => undefined);
        if (request.signal.aborted) return;
        if (thread !== chatId) {
          setLoadingHistory(true);
          setThread(chatId);
        }
        if (rows) {
          setMessages(rows);
          if (delivered(rows, anchor, question)) {
            setDraft((value) => value === draft ? '' : value);
            return;
          }
        }
      }
      setError(messageOf(reason));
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
      : cloudText
        ? text.cloud
        : privateText
          ? text.local
          : text.aiUnavailable;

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
          style={chatStyles.history}
          contentContainerStyle={styles.shell}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
          onContentSizeChange={() => {
            if (!scrollToReply.current) return;
            scrollToReply.current = false;
            conversation.current?.scrollToEnd({ animated: !reduceMotion });
          }}
        >
          <Text accessibilityRole="header" style={styles.heading}>
            SmartHealth AI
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
                disabled={savingLanguage}
                onPress={() => void chooseLanguage(id)}
              />
            ))}
          </View>
          {languageError && <Text style={styles.note} accessibilityLiveRegion="polite">
            {interfaceLanguage.text().t('Язык применён в чате. Сохранить настройку не удалось.')}
          </Text>}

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
      title={
        cloudConsent
          ? text.consentOn
          : text.consentOff
      }
      onPress={() => setCloudConsent(!cloudConsent)}
    />
  </View>
) : null}
          {!privateText && !cloudText ? (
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

              {messageBlocks(message.text).map((block, index) => block.code
                ? <ScrollView key={index} horizontal nestedScrollEnabled keyboardShouldPersistTaps="handled"
                    style={chatStyles.codeFrame}>
                    <Text style={[styles.text, chatStyles.code]}>{block.text}</Text>
                  </ScrollView>
                : <Text key={index} style={styles.text}>{block.text}</Text>)}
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
              title={sending ? text.sending : error && draft.trim() ? text.retry : text.send}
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
  history: { flex: 1, minHeight: 0 },
  avatar: {
    alignSelf: 'center',
    width: 138,
    height: 138,
    alignItems: 'center',
    justifyContent: 'center',
  },
  codeFrame: { maxWidth: '100%', borderRadius: 6, backgroundColor: palette.background },
  code: { fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }), padding: 8 },
  message: {
    minWidth: 0,
    flexShrink: 1,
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
