import { Text, View } from 'react-native';
import { palette } from '../smarthealth-theme';
import { wellnessStyles as styles } from './wellness-ui';

export default function AvatarPreview({ initials }: { initials: string }) {
  return <View style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: palette.emeraldDark, alignItems: 'center', justifyContent: 'center' }}>
    <Text style={styles.title}>{initials}</Text>
  </View>;
}
