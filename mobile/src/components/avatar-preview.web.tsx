import { useEffect, useRef, useState } from 'react';
import { Image } from 'expo-image';
import { Text, View } from 'react-native';
import { avatarFileTypes, cropAvatar } from '../../../shared/avatar-preview';
import { useInterfaceLanguage } from '../interface-language';
import { palette } from '../smarthealth-theme';
import { WellnessButton, wellnessStyles as styles } from './wellness-ui';

export default function AvatarPreview({ initials }: { initials: string }) {
  const ui = useInterfaceLanguage();
  const [preview, setPreview] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const active = useRef(false);
  const gallery = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);

  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  async function select(input: HTMLInputElement) {
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    setBusy(true); setError('');
    try {
      const photo = await cropAvatar(file);
      if (active.current) setPreview(URL.createObjectURL(photo));
    } catch (reason) {
      if (active.current) setError(reason instanceof Error && !(reason instanceof DOMException) ? reason.message : 'Не удалось обработать фотографию.');
    } finally {
      if (active.current) setBusy(false);
    }
  }

  return <>
    <View style={{ width: 56, height: 56, borderRadius: 28, overflow: 'hidden', backgroundColor: palette.emeraldDark, alignItems: 'center', justifyContent: 'center' }}>
      {preview ? <Image source={preview} cachePolicy="none" accessibilityLabel={ui.t('Предпросмотр фотографии')} style={{ width: 56, height: 56 }} />
        : <Text style={styles.title}>{initials}</Text>}
    </View>
    <View style={styles.row}>
      <input type="file" ref={gallery} accept={avatarFileTypes} style={{ display: 'none' }} onChange={(event) => void select(event.currentTarget)} />
      <input type="file" ref={camera} accept={avatarFileTypes} capture="user" style={{ display: 'none' }} onChange={(event) => void select(event.currentTarget)} />
      <WellnessButton quiet disabled={busy} title={ui.t(preview ? 'Заменить фотографию' : 'Выбрать фотографию')} onPress={() => gallery.current?.click()} />
      {typeof navigator !== 'undefined' && !!navigator.maxTouchPoints &&
        <WellnessButton quiet disabled={busy} title={ui.t('Камера')} onPress={() => camera.current?.click()} />}
      {preview && <WellnessButton quiet disabled={busy} title={ui.t('Убрать фотографию')} onPress={() => { setPreview(undefined); setError(''); }} />}
    </View>
    {preview && <Text style={styles.note}>{ui.t('Локальный предпросмотр. Фото с сервера не синхронизируется.')}</Text>}
    {!!error && <Text style={styles.error} accessibilityRole="alert">{ui.t(error)}</Text>}
  </>;
}
