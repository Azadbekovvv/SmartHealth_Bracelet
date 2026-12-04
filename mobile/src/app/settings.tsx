import { interfaceLanguage, useInterfaceLanguage } from '../interface-language';
import { ScreenBackdrop } from '../components/screen-backdrop';
import { palette } from '../smarthealth-theme';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Platform, ScrollView, Switch, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import GoogleButton from '../components/google-button';
import { configureBiometrics } from '../components/biometric-gate';
import { WellnessButton, WellnessInput, wellnessStyles as styles } from '../components/wellness-ui';
import { googleClientId } from '../google-api';
import { registerPush, unregisterPush } from '../push-registration';
import { clearToken, getToken } from '../session';
import { messageOf, wellnessApi } from '../wellness-api';
import { setAppearance } from '../appearance';
import type { Appearance } from '../appearance';

type Lang = 'ru' | 'kk' | 'en';
type Preferences = {
  language: Lang; theme?: Appearance; battery: boolean; connection: boolean; activity: boolean; measurement_alerts: boolean; sos: boolean;
};
type Account = { name: string; has_password: boolean; google_linked: boolean; preferences: Preferences };
const labels = {
  battery: 'Низкий заряд', connection: 'Потеря подключения', activity: 'Достижение цели',
  measurement_alerts: 'Правила показателей', sos: 'SOS',
} as const;

export default function SettingsScreen() {
  const ui = useInterfaceLanguage();
  const [account, setAccount] = useState<Account>();
  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [linking, setLinking] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    void wellnessApi<Account>('/settings').then((data) => { if (active) setAccount(data); })
      .catch((reason: unknown) => { if (active) setError(messageOf(reason)); });
    return () => { active = false; };
  }, []);

  async function action(work: () => Promise<void>) {
    if (busy) return;
    setError(''); setStatus(''); setBusy(true);
    try { await work(); }
    catch (reason) { setError(reason instanceof Error && !(reason instanceof TypeError) ? reason.message : messageOf(reason)); }
    finally { setBusy(false); }
  }
  async function exit() {
    await unregisterPush().catch(() => {});
    clearToken();
    router.replace('/login');
  }
  const token = getToken();
  const supportsGoogle = googleClientId && (Platform.OS !== 'ios' || process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: palette.background }}>
      <ScreenBackdrop bottom />
      <ScrollView contentContainerStyle={styles.shell} keyboardShouldPersistTaps="handled">
        <WellnessButton quiet title={ui.t("Назад")} onPress={() => router.back()} />
        <Text style={styles.heading}>{ui.settings}</Text>
        {!account && !error && <Text style={styles.note}>{ui.t("Загрузка…")}</Text>}
        {account && <>
          <View style={styles.card}>
            <Text style={styles.title}>Профиль</Text>
            <WellnessInput accessibilityLabel="Имя" value={account.name} onChangeText={(name) => setAccount({ ...account, name })} maxLength={100} />
            <Text style={styles.note}>{ui.t('Язык интерфейса и ответов AI')}</Text>
            <View style={styles.row}>
              {([['ru', 'Русский'], ['kk', 'Қазақша'], ['en', 'English']] as const).map(([language, label]) => (
                <WellnessButton key={language} quiet={language !== account.preferences.language} title={label}
                  onPress={() => setAccount({ ...account, preferences: { ...account.preferences, language } })} />
              ))}
            </View>
            <Text style={styles.note}>{ui.t("Тема оформления")}</Text>
            <View style={styles.row}>
              {([['light', 'Тёмная'], ['contrast', 'Повышенный контраст']] as const).map(([theme, label]) => (
                <WellnessButton key={theme} quiet={theme !== (account.preferences.theme ?? 'light')} title={ui.t(label)}
                  onPress={() => setAccount({ ...account, preferences: { ...account.preferences, theme } })} />
              ))}
            </View>
            <Text style={styles.title}>Push-уведомления</Text>
            {Object.entries(labels).map(([key, label]) => {
              const preference = key as keyof typeof labels;
              return (
                <View style={styles.row} key={key}>
                  <Switch accessibilityLabel={label} value={account.preferences[preference]}
                    onValueChange={(value) => setAccount({ ...account, preferences: { ...account.preferences, [preference]: value } })} />
                  <Text style={styles.text}>{label}</Text>
                </View>
              );
            })}
            <WellnessButton title={ui.save} disabled={busy} onPress={() => void action(async () => {
              const saved = await wellnessApi<Account>('/settings', 'PUT', { name: account.name, preferences: account.preferences });
              setAccount(saved); setAppearance(saved.preferences.theme); interfaceLanguage.set(saved.preferences.language);
              setStatus('Настройки сохранены.');
            })} />
            {Platform.OS !== 'web' && <WellnessButton quiet title="Разрешить push на этом устройстве" disabled={busy}
              onPress={() => void action(async () => { await registerPush(); setStatus('Устройство зарегистрировано для push.'); })} />}
          </View>
          <View style={styles.card}>
            <Text style={styles.title}>Аккаунт</Text>
            <Text style={styles.note}>{account.google_linked ? 'Аккаунт Google привязан.' : 'Аккаунт Google ещё не привязан.'}</Text>
            {account.has_password && (
              <>
                <WellnessInput accessibilityLabel={ui.t("Текущий пароль")} placeholder={ui.t("Текущий пароль")} value={password}
                  onChangeText={setPassword} secureTextEntry autoComplete="current-password" maxLength={128} />
                {supportsGoogle && !account.google_linked && <WellnessButton quiet title="Привязать Google" disabled={!password || busy}
                  onPress={() => setLinking(!linking)} />}
                {linking && token && <GoogleButton token={token} password={password} onLinked={() => {
                  setLinking(false); setPassword(''); setAccount({ ...account, google_linked: true });
                  setStatus('Google привязан.');
                }} />}
                <WellnessInput accessibilityLabel={ui.t("Новый пароль")} placeholder={ui.t("Новый пароль")} value={newPassword}
                  onChangeText={setNewPassword} secureTextEntry autoComplete="new-password" maxLength={128} />
                <WellnessButton quiet title={ui.t("Сменить пароль")} disabled={busy || !password || newPassword.length < 8} onPress={() => void action(async () => {
                  await wellnessApi('/settings/password', 'POST', { current_password: password, new_password: newPassword });
                  clearToken();
                  router.replace('/login');
                })} />
              </>
            )}
            <WellnessButton quiet title="Экстренные контакты и история SOS" onPress={() => router.push('/sos')} />
            {Platform.OS !== 'web' && <>
              <WellnessButton quiet title="Включить биометрическую блокировку" disabled={busy} onPress={() => void action(async () => {
                await configureBiometrics(true);
                setStatus('Биометрия включена на этом устройстве.');
              })} />
              <WellnessButton quiet title="Выключить биометрическую блокировку" disabled={busy} onPress={() => void action(async () => {
                await configureBiometrics(false);
                setStatus('Биометрия выключена.');
              })} />
            </>}
            <WellnessButton quiet title={ui.t("Выйти")} disabled={busy} onPress={() => void action(exit)} />
          </View>
        </>}
        {status && <Text style={styles.note}>{status}</Text>}
        {error && <Text accessibilityRole="alert" style={styles.error}>{ui.t(error)}</Text>}
      </ScrollView>
    </SafeAreaView>
  );
}
