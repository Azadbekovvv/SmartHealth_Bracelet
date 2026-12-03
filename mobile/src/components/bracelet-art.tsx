import { Image } from 'expo-image';
import { StyleSheet, View } from 'react-native';
import { GlowPulse } from './smarthealth-motion';

export function BraceletArt({ size = 112 }: { size?: number }) {
  return <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
    style={[styles.frame, { width: size, height: size }]}>
    <GlowPulse style={[styles.glow, { width: size * 0.66, height: size * 0.66, borderRadius: size / 2 }]} />
    <Image source={require('../../assets/images/bracelet-render.png')} contentFit="contain" style={StyleSheet.absoluteFill} />
  </View>;
}

const styles = StyleSheet.create({
  frame: { alignSelf: 'center', alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  glow: { backgroundColor: '#0A9D7444', boxShadow: '0 0 25px 10px #00DF9255' },
});
