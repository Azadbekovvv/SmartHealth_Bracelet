import { palette } from '../smarthealth-theme';
import { StyleSheet } from 'react-native';

export const mainScreenStyles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: palette.background },
  column: { flex: 1, width: '100%', maxWidth: 600, alignSelf: 'center' },
});
