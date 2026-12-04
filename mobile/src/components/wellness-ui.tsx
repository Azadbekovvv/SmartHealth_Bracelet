import { cardGradient, palette, primaryGradient } from '../smarthealth-theme';
import { StyleSheet, Text, TextInput } from 'react-native';
import type { TextInputProps } from 'react-native';
import { SymbolView } from 'expo-symbols';
import type { SymbolViewProps } from 'expo-symbols';
import { useAppearance } from '../appearance';
import { MotionPressable } from './smarthealth-motion';

export const wellnessStyles = StyleSheet.create({
  shell: { padding: 16, gap: 12, flexGrow: 1 },
  card: { padding: 16, gap: 10, borderRadius: 17, backgroundColor: palette.surface, backgroundImage: cardGradient,
    borderWidth: 1, borderColor: '#2B3E43', boxShadow: '0 5px 16px #02090955' },
  heading: { fontWeight: '800', fontSize: 26, letterSpacing: -0.5, color: palette.text },
  title: { fontWeight: '700', fontSize: 17, color: palette.text },
  text: { fontSize: 15, lineHeight: 21, color: palette.text },
  note: { fontSize: 14, color: palette.muted },
  error: { color: palette.danger, fontSize: 14 },
  input: { minHeight: 48, padding: 12, borderColor: palette.border, borderWidth: 1, borderRadius: 12, color: palette.text, backgroundColor: palette.surface },
  button: { minHeight: 48, justifyContent: 'center', padding: 12, borderRadius: 13, backgroundColor: palette.emerald,
    backgroundImage: primaryGradient, borderWidth: 1, borderColor: '#38EAB168' },
  buttonLabel: { color: palette.text, fontWeight: '700', textAlign: 'center', flexShrink: 1 },
  quiet: { minHeight: 48, justifyContent: 'center', padding: 10, borderWidth: 1, borderColor: palette.border, borderRadius: 12,
    backgroundColor: palette.surfaceRaised },
  quietLabel: { color: palette.accent, textAlign: 'center', fontWeight: '600', flexShrink: 1 },
  row: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
});

export function WellnessButton({ title, onPress, disabled = false, quiet = false, icon }: {
  title: string; onPress: () => void; disabled?: boolean; quiet?: boolean; icon?: SymbolViewProps['name'];
}) {
  const contrast = useAppearance() === 'contrast';
  return (
    <MotionPressable accessibilityRole="button" accessibilityState={{ disabled }}
      onPress={onPress} disabled={disabled}
      style={[quiet ? wellnessStyles.quiet : wellnessStyles.button,
        icon && { flexDirection: 'row', alignItems: 'center', gap: 8 },
        { maxWidth: '100%', flexShrink: 1 },
        contrast && { borderColor: palette.text, borderWidth: 2 },
        contrast && !quiet && { backgroundColor: '#075743', backgroundImage: 'none' },
        disabled && { opacity: 0.5 }]}>
      {icon && <SymbolView name={icon} tintColor={quiet ? palette.accent : palette.text} size={17} />}
      <Text style={[quiet ? wellnessStyles.quietLabel : wellnessStyles.buttonLabel, contrast && quiet && { color: palette.text }]}>{title}</Text>
    </MotionPressable>
  );
}

export function WellnessInput({ style, ...props }: TextInputProps) {
  const contrast = useAppearance() === 'contrast';
  return <TextInput placeholderTextColor={contrast ? palette.text : palette.muted}
    style={[wellnessStyles.input, contrast && { borderColor: palette.text, borderWidth: 2 }, style]} {...props} />;
}
