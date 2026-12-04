import { useInterfaceLanguage } from '../interface-language';
import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import type { TextInputProps } from 'react-native';
import { palette } from '../smarthealth-theme';
import { MotionPressable } from './smarthealth-motion';

export function AuthBrand() {
  return <View style={styles.brand}>
    <SymbolView name={{ ios: 'heart', android: 'favorite_border', web: 'favorite_border' }} size={22} tintColor={palette.accent} />
    <Text style={styles.brandLabel}>SmartHealth</Text>
  </View>;
}

type Visibility = { visible: boolean; toggle: () => void };

export function PasswordField({ visibility, style, ...props }: TextInputProps & { visibility?: Visibility }) {
  const ui = useInterfaceLanguage();
  const [localVisible, setLocalVisible] = useState(false);
  const visible = visibility?.visible ?? localVisible;
  return <View style={styles.field}>
    <TextInput {...props} style={[style, styles.input]} secureTextEntry={!visible} />
    <MotionPressable accessibilityRole="button" accessibilityLabel={visible ? ui.hidePassword : ui.showPassword}
      accessibilityState={{ selected: visible, disabled: props.editable === false }}
      disabled={props.editable === false}
      onPress={visibility?.toggle ?? (() => setLocalVisible((value) => !value))} style={styles.toggle}>
      <SymbolView name={visible
        ? { ios: 'eye.slash', android: 'visibility_off', web: 'visibility_off' }
        : { ios: 'eye', android: 'visibility', web: 'visibility' }} size={20} tintColor={palette.text} />
    </MotionPressable>
  </View>;
}

const styles = StyleSheet.create({
  brand: { flexDirection: 'row', gap: 7, alignItems: 'center', marginBottom: 32 },
  brandLabel: { color: palette.accent, fontWeight: '800', fontSize: 21, letterSpacing: -0.3 },
  field: { position: 'relative' },
  input: { paddingEnd: 54 },
  toggle: { position: 'absolute', end: 3, top: 3, bottom: 3, minWidth: 46, justifyContent: 'center', alignItems: 'center' },
});
