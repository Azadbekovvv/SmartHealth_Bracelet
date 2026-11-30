import { Text, View } from 'react-native';
import { wellnessStyles as styles } from './wellness-ui';

export type ConnectionProps = { userId: number; bracelet?: { id: number; serial_number: string }; show: boolean };

export default function BraceletConnection({ show }: ConnectionProps) {
  if (!show) return null;
  return (
    <View style={styles.card}>
      <Text style={styles.title}>Bluetooth</Text>
      <Text style={styles.note}>Для подключения браслета нужна нативная сборка iOS или Android. В браузере доступны синхронизированные данные.</Text>
    </View>
  );
}
