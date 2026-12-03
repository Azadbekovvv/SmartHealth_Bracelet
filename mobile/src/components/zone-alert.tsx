import { palette } from '../smarthealth-theme';
import { useSyncExternalStore } from 'react';
import { Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getToken } from '../session';
import { zoneTracker } from '../zone-tracker';
import { WellnessButton, wellnessStyles as styles } from './wellness-ui';

export default function ZoneAlert() {
  const tracking = useSyncExternalStore(zoneTracker.subscribe, zoneTracker.getSnapshot, zoneTracker.getSnapshot);
  const insets = useSafeAreaInsets();
  if (!tracking.exits.length || !getToken()) return null;
  return <View accessibilityLiveRegion="assertive" style={[styles.card, { position: 'absolute', top: insets.top + 8,
    left: 16, right: 16, borderWidth: 2, borderColor: palette.accent, alignSelf: 'center', maxWidth: 600 }]}>
    {tracking.exits.map((event) => <Text accessibilityRole="alert" key={event.id} style={styles.title}>Выход из безопасной зоны «{event.zone_name}»</Text>)}
    <WellnessButton quiet title="Закрыть уведомление" onPress={zoneTracker.dismiss} />
  </View>;
}
