import { StyleSheet, Pressable, Text, TextInput } from 'react-native';
import type { TextInputProps } from 'react-native';

export const wellnessStyles = StyleSheet.create({
  shell: { padding: 20, gap: 16, backgroundColor: '#F4F8F7', flexGrow: 1 },
  card: { padding: 18, gap: 12, borderRadius: 20, backgroundColor: '#fff' },
  heading: { fontWeight: '800', fontSize: 24, color: '#163442' },
  title: { fontWeight: '700', fontSize: 19, color: '#163442' },
  text: { fontSize: 15, color: '#163442' },
  note: { fontSize: 14, color: '#315653' },
  error: { color: '#B42318', fontSize: 14 },
  input: { padding: 12, borderColor: '#BFD4CF', borderWidth: 1, borderRadius: 12, color: '#163442', backgroundColor: '#fff' },
  button: { padding: 12, borderRadius: 12, backgroundColor: '#087F70' },
  buttonLabel: { color: '#fff', fontWeight: '700', textAlign: 'center' },
  quiet: { padding: 8, borderWidth: 1, borderColor: '#087F70', borderRadius: 10 },
  quietLabel: { color: '#087F70', textAlign: 'center', fontWeight: '600' },
  row: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
});

export function WellnessButton({ title, onPress, disabled = false, quiet = false }: {
  title: string; onPress: () => void; disabled?: boolean; quiet?: boolean;
}) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled }}
      onPress={onPress} disabled={disabled}
      style={[quiet ? wellnessStyles.quiet : wellnessStyles.button, disabled && { opacity: 0.5 }]}>
      <Text style={quiet ? wellnessStyles.quietLabel : wellnessStyles.buttonLabel}>{title}</Text>
    </Pressable>
  );
}

export function WellnessInput({ style, ...props }: TextInputProps) {
  return <TextInput placeholderTextColor="#526D66" style={[wellnessStyles.input, style]} {...props} />;
}
