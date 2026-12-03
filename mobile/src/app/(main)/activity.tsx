import { ScreenBackdrop } from '../../components/screen-backdrop';
import { useEffect, useState } from 'react';
import { ScrollView, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import ActivitySteps from '../../components/activity-steps';
import { mainScreenStyles } from '../../components/main-screen-styles';
import { wellnessStyles } from '../../components/wellness-ui';
import { messageOf, wellnessApi } from '../../wellness-api';

export default function ActivityScreen() {
  const [userId, setUserId] = useState<number>();
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    void wellnessApi<{ id: number }>('/auth/me').then((user) => { if (active) setUserId(user.id); })
      .catch((reason: unknown) => { if (active) setError(messageOf(reason)); });
    return () => { active = false; };
  }, []);
  return (
    <SafeAreaView style={mainScreenStyles.safeArea} edges={['top', 'left', 'right']}>
      <ScreenBackdrop bottom />
      <ScrollView style={mainScreenStyles.column} contentContainerStyle={wellnessStyles.shell} keyboardShouldPersistTaps="handled">
        {userId ? <ActivitySteps userId={userId} /> : <Text style={error ? wellnessStyles.error : wellnessStyles.note}>{error || 'Загружаем активность…'}</Text>}
      </ScrollView>
    </SafeAreaView>
  );
}
