import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { mainScreenStyles } from '../../components/main-screen-styles';
import { WellnessButton, wellnessStyles as styles } from '../../components/wellness-ui';
import { unregisterPush } from '../../push-registration';
import { clearToken } from '../../session';
import { messageOf, wellnessApi } from '../../wellness-api';

type Profile = { name: string; email: string; braceletCount: number; braceletId?: number };
type ActivityInfo = { current_streak: number; longest_streak: number; month: { days_goal_reached: number } };

export default function ProfileScreen() {
  const [profile, setProfile] = useState<Profile>();
  const [error, setError] = useState('');
  const [signingOut, setSigningOut] = useState(false);
  const [activity, setActivity] = useState<ActivityInfo>();
  const [information, setInformation] = useState<'help' | 'about'>();

  useFocusEffect(useCallback(() => {
    let active = true;
    void Promise.all([
      wellnessApi<{ name: string; email: string }>('/auth/me'),
      wellnessApi<{ id: number; detached_at?: string | null }[]>('/bracelets'),
    ]).then(([user, devices]) => {
      if (!active) return;
      setProfile({ ...user, braceletCount: devices.filter((device) => !device.detached_at).length,
        braceletId: devices.find((device) => !device.detached_at)?.id ?? devices[0]?.id });
      setError('');
    }).catch((reason: unknown) => { if (active) setError(messageOf(reason)); });
    void wellnessApi<ActivityInfo>('/activity').then((result) => { if (active) setActivity(result); }).catch(() => {});
    return () => { active = false; };
  }, []));

  async function logout() {
    if (signingOut) return;
    setSigningOut(true);
    await unregisterPush().catch(() => {});
    clearToken();
    router.replace('/login');
  }

  return (
    <SafeAreaView style={mainScreenStyles.safeArea} edges={['top', 'left', 'right']}>
      <ScrollView style={mainScreenStyles.column} contentContainerStyle={styles.shell}>
        <View style={styles.card}>
          <Text accessibilityRole="header" style={styles.heading}>Профиль</Text>
          {profile ? (
            <>
              <View style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: '#BDECE2', alignItems: 'center', justifyContent: 'center' }}>
                <Text style={styles.title}>{profile.name.trim().slice(0, 1).toUpperCase()}</Text>
              </View>
              <Text style={styles.title}>{profile.name}</Text>
              <Text style={styles.text}>{profile.email}</Text>
              <Text style={styles.note}>Браслетов: {profile.braceletCount}</Text>
            </>
          ) : !error && <ActivityIndicator color="#087F70" />}
          {error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
          {activity && <Text style={styles.note}>Серия {activity.current_streak} дн. · Рекорд {activity.longest_streak} дн. · Целей за месяц {activity.month.days_goal_reached}</Text>}
          <WellnessButton quiet title="Мой браслет" onPress={() => router.push('/bracelet')} />
          <WellnessButton quiet title="История здоровья" onPress={() => router.push({ pathname: '/health', params: { id: String(profile?.braceletId ?? '') } })} />
          <WellnessButton quiet title="Активность и достижения" onPress={() => router.push('/activity')} />
          <WellnessButton quiet title="Уведомления" onPress={() => router.push('/notifications')} />
          <WellnessButton quiet title="Безопасные зоны" onPress={() => router.push('/safe-zones')} />
          <WellnessButton quiet title="Умные правила" disabled={!profile?.braceletId} onPress={() => router.push({ pathname: '/alert-rules', params: { braceletId: String(profile?.braceletId) } })} />
          <WellnessButton quiet title="Экстренные контакты" onPress={() => router.push('/sos')} />
          <WellnessButton title="Профиль, безопасность и язык" onPress={() => router.push('/settings')} />
          <View style={styles.row}>
            <WellnessButton quiet title="Помощь" onPress={() => setInformation(information === 'help' ? undefined : 'help')} />
            <WellnessButton quiet title="О приложении" onPress={() => setInformation(information === 'about' ? undefined : 'about')} />
          </View>
          {information === 'help' && <Text style={styles.note}>Подключай зарегистрированный браслет в разделе «Мой браслет». История шагов и здоровья доступна в аккаунте.</Text>}
          {information === 'about' && <Text style={styles.note}>SmartHealth 2.0 · здоровье, активность и личный планировщик.</Text>}
          <WellnessButton quiet title="Выйти" disabled={signingOut} onPress={() => void logout()} />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
