import { StyleSheet, Pressable, Text, TextInput } from 'react-native';
import type { TextInputProps } from 'react-native';
import { useAppearance } from '../appearance';

export const wellnessStyles = StyleSheet.create({
  shell: { padding: 20, gap: 16, backgroundColor: '#F4F8F7', flexGrow: 1 },
  card: { padding: 18, gap: 12, borderRadius: 24, backgroundColor: '#fff', boxShadow: '0 5px 20px #1634420C' },
  heading: { fontWeight: '800', fontSize: 24, color: '#163442' },
  title: { fontWeight: '700', fontSize: 19, color: '#163442' },
  text: { fontSize: 15, color: '#163442' },
  note: { fontSize: 14, color: '#526379' },
  error: { color: '#B42318', fontSize: 14 },
  input: { minHeight: 48, padding: 12, borderColor: '#BFD4CF', borderWidth: 1, borderRadius: 12, color: '#163442', backgroundColor: '#fff' },
  button: { minHeight: 48, justifyContent: 'center', padding: 12, borderRadius: 12, backgroundColor: '#087F70' },
  buttonLabel: { color: '#fff', fontWeight: '700', textAlign: 'center' },
  quiet: { minHeight: 48, justifyContent: 'center', padding: 10, borderWidth: 1, borderColor: '#087F70', borderRadius: 12 },
  quietLabel: { color: '#087F70', textAlign: 'center', fontWeight: '600' },
  row: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
});

export function WellnessButton({ title, onPress, disabled = false, quiet = false }: {
  title: string; onPress: () => void; disabled?: boolean; quiet?: boolean;
}) {
  const contrast = useAppearance() === 'contrast';
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled }}
      onPress={onPress} disabled={disabled}
      style={[quiet ? wellnessStyles.quiet : wellnessStyles.button,
        contrast && (quiet ? { borderColor: '#163442', borderWidth: 2 } : { backgroundColor: '#163442' }),
        disabled && { opacity: 0.5 }]}>
      <Text style={[quiet ? wellnessStyles.quietLabel : wellnessStyles.buttonLabel, contrast && quiet && { color: '#163442' }]}>{title}</Text>
    </Pressable>
  );
}

export function WellnessInput({ style, ...props }: TextInputProps) {
  const contrast = useAppearance() === 'contrast';
  return <TextInput placeholderTextColor={contrast ? '#163442' : '#526D66'}
    style={[wellnessStyles.input, contrast && { borderColor: '#163442', borderWidth: 2 }, style]} {...props} />;
}
