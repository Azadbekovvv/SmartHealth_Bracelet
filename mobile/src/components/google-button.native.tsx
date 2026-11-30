import { useState } from 'react';
import { Platform, Pressable, Text, View } from 'react-native';
import { googleClientId, googleRequest } from '../google-api';
import type { GoogleButtonProps } from '../google-api';

export default function GoogleButton({ onToken, onLinked, token, password }: GoogleButtonProps) {
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const iosClientId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;
  if (!googleClientId || (Platform.OS === 'ios' && !iosClientId)) return null;

  async function press() {
    if (!googleClientId || sending) return;
    setSending(true);
    setError('');
    try {
      let google;
      try {
        google = await import('react-native-nitro-google-signin');
      } catch {
        throw new Error('Для входа Google нужна нативная сборка SmartHealth.');
      }
      const { nonce } = await googleRequest('/challenge', token);
      if (typeof nonce !== 'string') throw new Error('Сервер не вернул одноразовый код.');
      const { GoogleOneTapSignIn, isSuccessResponse, isCancelledResponse } = google;
      GoogleOneTapSignIn.configure({ webClientId: googleClientId, iosClientId, nonce, offlineAccess: false });
      const result = await GoogleOneTapSignIn.presentExplicitSignIn();
      if (isCancelledResponse(result)) return;
      if (!isSuccessResponse(result) || !result.data.idToken) {
        throw new Error('Google не подтвердил вход.');
      }
      const body = await googleRequest('', token, { id_token: result.data.idToken, nonce, password });
      if (token) onLinked?.();
      else if (typeof body.access_token === 'string') await onToken?.(body.access_token);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Ошибка входа через Google.');
    } finally {
      setSending(false);
    }
  }

  return (
    <View style={{ gap: 8 }}>
      <Pressable disabled={sending} accessibilityRole="button" accessibilityLabel="Продолжить через Google"
        onPress={() => void press()} style={{ borderColor: '#747775', backgroundColor: 'white', borderWidth: 1, borderRadius: 8, padding: 12 }}>
        <Text style={{ color: '#1f1f1f', textAlign: 'center', fontWeight: '600' }}>
          {sending ? 'Открываем Google…' : 'Продолжить через Google'}
        </Text>
      </Pressable>
      {error ? <Text accessibilityRole="alert" style={{ color: '#B42318' }}>{error}</Text> : null}
    </View>
  );
}
