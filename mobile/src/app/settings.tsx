
import {
  interfaceLanguage,
  useInterfaceLanguage,
} from '../interface-language';
import { ScreenBackdrop } from '../components/screen-backdrop';
import { palette } from '../smarthealth-theme';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  Platform,
  ScrollView,
  Switch,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import GoogleButton from '../components/google-button';
import { configureBiometrics } from '../components/biometric-gate';
import {
  WellnessButton,
  WellnessInput,
  wellnessStyles as styles,
} from '../components/wellness-ui';
import { googleClientId } from '../google-api';
import {
  registerPush,
  unregisterPush,
} from '../push-registration';
import { clearToken, getToken } from '../session';
import {
  messageOf,
  wellnessApi,
} from '../wellness-api';
import { setAppearance } from '../appearance';
import type { Appearance } from '../appearance';

type Lang = 'ru' | 'kk' | 'en';

type Preferences = {
  language: Lang;
  theme?: Appearance;
  battery: boolean;
  connection: boolean;
  activity: boolean;
  measurement_alerts: boolean;
  sos: boolean;
};

type Account = {
  name: string;
  has_password: boolean;
  google_linked: boolean;
  preferences: Preferences;
};

const labels = {
  battery: 'Низкий заряд',
  connection: 'Потеря подключения',
  activity: 'Достижение цели',
  measurement_alerts: 'Правила показателей',
  sos: 'SOS',
} as const;

const translations = {
  ru: {
    profile: 'Профиль',
    name: 'Имя',
    push: 'Push-уведомления',
    account: 'Аккаунт',
    battery: 'Низкий заряд',
    connection: 'Потеря подключения',
    activity: 'Достижение цели',
    measurement_alerts: 'Правила показателей',
    sos: 'SOS',
    saved: 'Настройки сохранены.',
    pushAllow: 'Разрешить push на этом устройстве',
    pushRegistered:
      'Устройство зарегистрировано для push.',
    googleLinked: 'Аккаунт Google привязан.',
    googleNotLinked: 'Аккаунт Google ещё не привязан.',
    connectGoogle: 'Привязать Google',
    googleSuccess: 'Google привязан.',
    emergency: 'Экстренные контакты и история SOS',
    bioOn: 'Включить биометрическую блокировку',
    bioOff: 'Выключить биометрическую блокировку',
    bioEnabled: 'Биометрия включена на этом устройстве.',
    bioDisabled: 'Биометрия выключена.',
    languageHint:
      'Выбранный язык применяется сразу. Нажмите «Сохранить настройки», чтобы сохранить его в аккаунте.',
    saveFailed:
      'Не удалось сохранить настройки. Проверь соединение.',
  },
  kk: {
    profile: 'Профиль',
    name: 'Аты',
    push: 'Push-хабарландырулар',
    account: 'Аккаунт',
    battery: 'Батарея заряды төмен',
    connection: 'Қосылым үзілді',
    activity: 'Мақсатқа жету',
    measurement_alerts: 'Көрсеткіштер ережелері',
    sos: 'SOS',
    saved: 'Баптаулар сақталды.',
    pushAllow: 'Осы құрылғыда push-қа рұқсат беру',
    pushRegistered:
      'Құрылғы push-хабарландыруларға тіркелді.',
    googleLinked: 'Google аккаунты байланыстырылған.',
    googleNotLinked:
      'Google аккаунты әлі байланыстырылмаған.',
    connectGoogle: 'Google аккаунтын байланыстыру',
    googleSuccess: 'Google байланыстырылды.',
    emergency: 'Төтенше байланыстар және SOS тарихы',
    bioOn: 'Биометриялық құлыпты қосу',
    bioOff: 'Биометриялық құлыпты өшіру',
    bioEnabled: 'Бұл құрылғыда биометрия қосылды.',
    bioDisabled: 'Биометрия өшірілді.',
    languageHint:
      'Таңдалған тіл бірден қолданылады. Оны аккаунтта сақтау үшін «Баптауларды сақтау» батырмасын басыңыз.',
    saveFailed:
      'Баптаулар сақталмады. Байланысты тексеріңіз.',
  },
  en: {
    profile: 'Profile',
    name: 'Name',
    push: 'Push notifications',
    account: 'Account',
    battery: 'Low battery',
    connection: 'Connection lost',
    activity: 'Goal reached',
    measurement_alerts: 'Measurement rules',
    sos: 'SOS',
    saved: 'Settings saved.',
    pushAllow: 'Enable push on this device',
    pushRegistered:
      'Device registered for push notifications.',
    googleLinked: 'Google account is linked.',
    googleNotLinked: 'Google account is not linked yet.',
    connectGoogle: 'Link Google account',
    googleSuccess: 'Google account linked.',
    emergency: 'Emergency contacts and SOS history',
    bioOn: 'Enable biometric lock',
    bioOff: 'Disable biometric lock',
    bioEnabled: 'Biometrics enabled on this device.',
    bioDisabled: 'Biometrics disabled.',
    languageHint:
      'The selected language applies immediately. Select “Save settings” to save it to your account.',
    saveFailed:
      'Could not save settings. Check your connection.',
  },
} as const;

export default function SettingsScreen() {
  const ui = useInterfaceLanguage();

  const language: Lang =
    ui.code === 'kk' || ui.code === 'en'
      ? ui.code
      : 'ru';

  const words = translations[language];

  const [account, setAccount] = useState<Account>();
  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [linking, setLinking] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;

    void wellnessApi<Account>('/settings')
      .then((data) => {
        if (!active) return;

        setAccount(data);

        // Применяем язык, сохранённый в аккаунте.
        interfaceLanguage.set(data.preferences.language);
      })
      .catch((reason: unknown) => {
        if (active) {
          setError(messageOf(reason));
        }
      });

    return () => {
      active = false;
    };
  }, []);

  // Язык применяется сразу после выбора.
  function changeLanguage(next: Lang) {
    if (!account || busy) return;

    setAccount((current) =>
      current
        ? {
            ...current,
            preferences: {
              ...current.preferences,
              language: next,
            },
          }
        : current
    );

    interfaceLanguage.set(next);
    setStatus('');
    setError('');
  }

  async function action(
    work: () => Promise<void>
  ) {
    if (busy) return;

    setError('');
    setStatus('');
    setBusy(true);

    try {
      await work();
    } catch (reason) {
      setError(
        reason instanceof Error &&
          !(reason instanceof TypeError)
          ? reason.message
          : messageOf(reason)
      );
    } finally {
      setBusy(false);
    }
  }

  async function exit() {
    await unregisterPush().catch(() => {});

    clearToken();
    router.replace('/login');
  }

  const token = getToken();

  const supportsGoogle =
    googleClientId &&
    (Platform.OS !== 'ios' ||
      process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID);

  function updatePreference<K extends keyof Preferences>(
    key: K,
    value: Preferences[K]
  ) {
    setAccount((current) =>
      current
        ? {
            ...current,
            preferences: {
              ...current.preferences,
              [key]: value,
            },
          }
        : current
    );
  }

  function saveSettings() {
    if (!account) return;

    void action(async () => {
      const saved = await wellnessApi<Account>(
        '/settings',
        'PUT',
        {
          name: account.name,
          preferences: account.preferences,
        }
      );

      setAccount(saved);
      setAppearance(saved.preferences.theme);
      interfaceLanguage.set(saved.preferences.language);
      setStatus(translations[saved.preferences.language].saved);
    });
  }

  return (
    <SafeAreaView
      style={{
        flex: 1,
        backgroundColor: palette.background,
      }}
    >
      <ScreenBackdrop bottom />

      <ScrollView
        contentContainerStyle={styles.shell}
        keyboardShouldPersistTaps="handled"
      >
        <WellnessButton
          quiet
          title={ui.back}
          onPress={() => router.back()}
        />

        <Text style={styles.heading}>
          {ui.settings}
        </Text>

        {!account && !error && (
          <Text style={styles.note}>
            {ui.loading}
          </Text>
        )}

        {account && (
          <>
            <View style={styles.card}>
              <Text style={styles.title}>
                {words.profile}
              </Text>

              <WellnessInput
                accessibilityLabel={words.name}
                value={account.name}
                onChangeText={(name) =>
                  setAccount((current) =>
                    current
                      ? { ...current, name }
                      : current
                  )
                }
                maxLength={100}
              />

              <Text style={styles.note}>
                {ui.t('Язык интерфейса и ответов AI')}
              </Text>

              <View style={styles.row}>
                {(
                  [
                    ['ru', 'Русский'],
                    ['kk', 'Қазақша'],
                    ['en', 'English'],
                  ] as const
                ).map(([nextLanguage, label]) => (
                  <WellnessButton
                    key={nextLanguage}
                    quiet={
                      nextLanguage !==
                      account.preferences.language
                    }
                    title={label}
                    disabled={busy}
                    onPress={() =>
                      changeLanguage(nextLanguage)
                    }
                  />
                ))}
              </View>

              <Text style={styles.note}>
                {words.languageHint}
              </Text>

              <Text style={styles.note}>
                {ui.t('Тема оформления')}
              </Text>

              <View style={styles.row}>
                {(
                  [
                    ['light', 'Тёмная'],
                    ['contrast', 'Повышенный контраст'],
                  ] as const
                ).map(([theme, label]) => (
                  <WellnessButton
                    key={theme}
                    quiet={
                      theme !==
                      (account.preferences.theme ?? 'light')
                    }
                    title={ui.t(label)}
                    onPress={() =>
                      updatePreference('theme', theme)
                    }
                  />
                ))}
              </View>

              <Text style={styles.title}>
                {words.push}
              </Text>

              {Object.entries(labels).map(([key]) => {
                const preference =
                  key as keyof typeof labels;

                return (
                  <View
                    style={styles.row}
                    key={key}
                  >
                    <Switch
                      accessibilityLabel={
                        words[preference]
                      }
                      value={
                        account.preferences[preference]
                      }
                      onValueChange={(value) =>
                        updatePreference(
                          preference,
                          value
                        )
                      }
                    />

                    <Text style={styles.text}>
                      {words[preference]}
                    </Text>
                  </View>
                );
              })}

              <WellnessButton
                title={ui.save}
                disabled={busy}
                onPress={saveSettings}
              />

              {Platform.OS !== 'web' && (
                <WellnessButton
                  quiet
                  title={words.pushAllow}
                  disabled={busy}
                  onPress={() =>
                    void action(async () => {
                      await registerPush();
                      setStatus(
                        words.pushRegistered
                      );
                    })
                  }
                />
              )}
            </View>

            <View style={styles.card}>
              <Text style={styles.title}>
                {words.account}
              </Text>

              <Text style={styles.note}>
                {account.google_linked
                  ? words.googleLinked
                  : words.googleNotLinked}
              </Text>

              {account.has_password && (
                <>
                  <WellnessInput
                    accessibilityLabel={ui.t(
                      'Текущий пароль'
                    )}
                    placeholder={ui.t(
                      'Текущий пароль'
                    )}
                    value={password}
                    onChangeText={setPassword}
                    secureTextEntry
                    autoComplete="current-password"
                    maxLength={128}
                  />

                  {supportsGoogle &&
                    !account.google_linked && (
                      <WellnessButton
                        quiet
                        title={words.connectGoogle}
                        disabled={!password || busy}
                        onPress={() =>
                          setLinking(!linking)
                        }
                      />
                    )}

                  {linking && token && (
                    <GoogleButton
                      token={token}
                      password={password}
                      onLinked={() => {
                        setLinking(false);
                        setPassword('');

                        setAccount((current) =>
                          current
                            ? {
                                ...current,
                                google_linked: true,
                              }
                            : current
                        );

                        setStatus(words.googleSuccess);
                      }}
                    />
                  )}

                  <WellnessInput
                    accessibilityLabel={ui.t(
                      'Новый пароль'
                    )}
                    placeholder={ui.t(
                      'Новый пароль'
                    )}
                    value={newPassword}
                    onChangeText={setNewPassword}
                    secureTextEntry
                    autoComplete="new-password"
                    maxLength={128}
                  />

                  <WellnessButton
                    quiet
                    title={ui.t('Сменить пароль')}
                    disabled={
                      busy ||
                      !password ||
                      newPassword.length < 8
                    }
                    onPress={() =>
                      void action(async () => {
                        await wellnessApi(
                          '/settings/password',
                          'POST',
                          {
                            current_password:
                              password,
                            new_password:
                              newPassword,
                          }
                        );

                        clearToken();
                        router.replace('/login');
                      })
                    }
                  />
                </>
              )}

              <WellnessButton
                quiet
                title={words.emergency}
                onPress={() =>
                  router.push('/sos')
                }
              />

              {Platform.OS !== 'web' && (
                <>
                  <WellnessButton
                    quiet
                    title={words.bioOn}
                    disabled={busy}
                    onPress={() =>
                      void action(async () => {
                        await configureBiometrics(true);
                        setStatus(
                          words.bioEnabled
                        );
                      })
                    }
                  />

                  <WellnessButton
                    quiet
                    title={words.bioOff}
                    disabled={busy}
                    onPress={() =>
                      void action(async () => {
                        await configureBiometrics(false);
                        setStatus(
                          words.bioDisabled
                        );
                      })
                    }
                  />
                </>
              )}

              <WellnessButton
                quiet
                title={ui.t('Выйти')}
                disabled={busy}
                onPress={() =>
                  void action(exit)
                }
              />
            </View>
          </>
        )}

        {!!status && (
          <Text style={styles.note}>
            {status}
          </Text>
        )}

        {!!error && (
          <Text
            accessibilityRole="alert"
            style={styles.error}
          >
            {ui.t(error)}
          </Text>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
