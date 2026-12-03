import { Image } from 'expo-image';
import { StyleSheet, View } from 'react-native';

export function ScreenBackdrop({ bottom = false }: { bottom?: boolean }) {
  return <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={StyleSheet.absoluteFill}>
    <Image source={require('../../assets/images/graphite-wave.png')} contentFit="cover"
      style={[styles.wave, bottom && styles.bottom]} />
  </View>;
}

const styles = StyleSheet.create({
  wave: { position: 'absolute', alignSelf: 'center', top: 0, width: '100%', maxWidth: 740, height: 215, opacity: 0.68 },
  bottom: { top: 'auto', bottom: 0, opacity: 0.38 },
});
