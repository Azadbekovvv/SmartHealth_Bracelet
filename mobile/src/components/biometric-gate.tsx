import { useEffect, useRef, useState } from 'react';
import { AppState, Modal, Platform, Text, View } from 'react-native';
import { router } from 'expo-router';
import { clearToken, getToken } from '../session';
import { WellnessButton, wellnessStyles as styles } from './wellness-ui';

const STORE_KEY = 'smarthealth_biometric_lock';

export async function configureBiometrics(enabled: boolean) {
  if (Platform.OS === 'web') throw new Error('Биометрия доступна только в нативном приложении.');
  const store = await import('expo-secure-store');
  if (!enabled) {
    await store.deleteItemAsync(STORE_KEY);
    return;
  }
  const auth = await import('expo-local-authentication');
  if (!await auth.hasHardwareAsync() || !await auth.isEnrolledAsync()) {
    throw new Error('На устройстве нет настроенной биометрии.');
  }
  const result = await auth.authenticateAsync({
    promptMessage: 'Включить блокировку SmartHealth', disableDeviceFallback: true,
  });
  if (!result.success) throw new Error('Не удалось подтвердить биометрию.');
  await store.setItemAsync(STORE_KEY, '1');
}

export default function BiometricGate() {
  const [locked, setLocked] = useState(false);
  const [message, setMessage] = useState('');
  const authenticating = useRef(false);
  const wentToBackground = useRef(false);

  useEffect(() => {
    if (Platform.OS === 'web') return;
    let active = true;
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'background' && !authenticating.current) wentToBackground.current = true;
      if (state !== 'active' || !getToken() || !wentToBackground.current) return;
      wentToBackground.current = false;
      void import('expo-secure-store').then(async (store) => {
        if (await store.getItemAsync(STORE_KEY) === '1' && active) setLocked(true);
      }).catch(() => {});
    });
    return () => { active = false; sub.remove(); };
  }, []);

  async function unlock() {
    if (authenticating.current) return;
    authenticating.current = true;
    try {
      const auth = await import('expo-local-authentication');
      const result = await auth.authenticateAsync({ promptMessage: 'Разблокировать SmartHealth', disableDeviceFallback: true });
      setMessage(result.success ? '' : 'Не удалось подтвердить биометрию.');
      if (result.success) setLocked(false);
    } catch {
      setMessage('Биометрия недоступна.');
    } finally {
      authenticating.current = false;
    }
  }
  return (
    <Modal visible={locked} animationType="none" presentationStyle="fullScreen" onRequestClose={() => {}}>
      <View style={[styles.shell, { justifyContent: 'center' }]}>
        <Text style={styles.heading}>SmartHealth заблокирован</Text>
        <WellnessButton title="Разблокировать биометрией" onPress={() => void unlock()} />
        <WellnessButton quiet title="Выйти и войти заново" onPress={() => {
          clearToken();
          setLocked(false);
          setMessage('');
          router.replace('/login');
        }} />
        {message && <Text accessibilityRole="alert" style={styles.error}>{message}</Text>}
      </View>
    </Modal>
  );
}
