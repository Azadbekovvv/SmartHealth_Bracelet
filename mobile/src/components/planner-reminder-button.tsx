import { useState } from 'react';
import { Text, View } from 'react-native';
import { useInterfaceLanguage } from '../interface-language';
import { schedulePlannerReminder } from '../planner-reminders';
import { WellnessButton, wellnessStyles as styles } from './wellness-ui';

export default function PlannerReminderButton({ kind, id }: { kind: 'task' | 'habit'; id: number }) {
  const ui = useInterfaceLanguage();
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  async function schedule() {
    if (busy) return;
    setBusy(true);
    try {
      await schedulePlannerReminder(kind, id);
      setStatus('Напоминание запланировано на этом устройстве.');
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Не удалось запланировать напоминание.');
    } finally {
      setBusy(false);
    }
  }
  return <View>
    <WellnessButton quiet title={ui.t('Напомнить через час')} disabled={busy} onPress={() => void schedule()} />
    {!!status && <Text style={styles.note} accessibilityLiveRegion="polite">{ui.t(status)}</Text>}
  </View>;
}
