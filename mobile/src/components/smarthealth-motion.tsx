import { useFocusEffect } from 'expo-router';
import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { PropsWithChildren } from 'react';
import { AccessibilityInfo, Animated, Easing, Platform, Pressable, StyleSheet, View } from 'react-native';
import type { PressableProps, StyleProp, ViewStyle } from 'react-native';
import { palette } from '../smarthealth-theme';

const nativeDriver = Platform.OS !== 'web';
const MotionPreference = createContext(true);

export function MotionProvider({ children }: PropsWithChildren) {
  const [reduce, setReduce] = useState(() => Platform.OS !== 'web' || typeof window === 'undefined'
    || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches !== false);
  useEffect(() => {
    if (Platform.OS === 'web' && typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      const media = window.matchMedia('(prefers-reduced-motion: reduce)');
      const update = () => setReduce(media.matches);
      update();
      media.addEventListener('change', update);
      return () => media.removeEventListener('change', update);
    }
    if (Platform.OS === 'web') return;
    let active = true;
    let receivedChange = false;
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', (value) => {
      receivedChange = true;
      setReduce(value);
    });
    void AccessibilityInfo.isReduceMotionEnabled().then((value) => {
      if (active && !receivedChange) setReduce(value);
    }).catch(() => {});
    return () => { active = false; subscription.remove(); };
  }, []);
  return <MotionPreference.Provider value={reduce}>{children}</MotionPreference.Provider>;
}

export function useSmartHealthReducedMotion() {
  return useContext(MotionPreference);
}

export function Reveal({ children, style, delay = 0 }: PropsWithChildren<{ style?: StyleProp<ViewStyle>; delay?: number }>) {
  const reduce = useSmartHealthReducedMotion();
  const [value] = useState(() => new Animated.Value(reduce ? 1 : 0));
  useEffect(() => {
    if (reduce) { value.setValue(1); return; }
    const animation = Animated.timing(value, {
      toValue: 1, duration: 260, delay, easing: Easing.out(Easing.cubic), useNativeDriver: nativeDriver,
    });
    animation.start();
    return () => animation.stop();
  }, [delay, reduce, value]);
  return <Animated.View style={[style, {
    opacity: value,
    transform: [{ translateY: value.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }],
  }]}>{children}</Animated.View>;
}

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export function MotionPressable({ style, onPressIn, onPressOut, ...props }: Omit<PressableProps, 'style'> & {
  style?: StyleProp<ViewStyle>;
}) {
  const reduce = useSmartHealthReducedMotion();
  const [scale] = useState(() => new Animated.Value(1));
  function move(toValue: number) {
    if (reduce) { scale.setValue(1); return; }
    Animated.timing(scale, { toValue, duration: 120, useNativeDriver: nativeDriver }).start();
  }
  useEffect(() => {
    if (reduce || props.disabled) scale.setValue(1);
    return () => scale.stopAnimation();
  }, [props.disabled, reduce, scale]);
  return <AnimatedPressable {...props}
    onPressIn={(event) => { move(0.97); onPressIn?.(event); }}
    onPressOut={(event) => { move(1); onPressOut?.(event); }}
    style={[style, { transform: [{ scale }] }]} />;
}

export function GlowPulse({ children, style, duration = 1700 }: PropsWithChildren<{ style?: StyleProp<ViewStyle>; duration?: number }>) {
  const reduce = useSmartHealthReducedMotion();
  const [value] = useState(() => new Animated.Value(0));
  useFocusEffect(useCallback(() => {
    if (reduce) return;
    const timing = (toValue: number) => Animated.timing(value, {
      toValue, duration, easing: Easing.inOut(Easing.sin), useNativeDriver: nativeDriver, isInteraction: false,
    });
    const animation = Animated.loop(Animated.sequence([timing(1), timing(0)]));
    animation.start();
    return () => { animation.stop(); value.setValue(0); };
  }, [duration, reduce, value]));
  return <Animated.View style={[style, {
    transform: [{ scale: value.interpolate({ inputRange: [0, 1], outputRange: [1, 1.08] }) }],
  }]}>{children}</Animated.View>;
}

export function ProgressRing({ children, progress, diameter = 198, color = palette.accent }: PropsWithChildren<{
  progress: number; diameter?: number; color?: string;
}>) {
  const reduce = useSmartHealthReducedMotion();
  const percent = Math.max(0, Math.min(1, progress));
  const [value] = useState(() => new Animated.Value(reduce ? percent : 0));
  useEffect(() => {
    if (reduce) { value.setValue(percent); return; }
    const animation = Animated.timing(value, {
      toValue: percent, duration: 440, easing: Easing.out(Easing.cubic), useNativeDriver: nativeDriver,
    });
    animation.start();
    return () => animation.stop();
  }, [percent, reduce, value]);
  const half = diameter / 2;
  const circle = { width: diameter, height: diameter, borderRadius: half, borderWidth: 11 };

  return <View accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: Math.round(percent * 100) }}
    style={[ringStyles.frame, { width: diameter, height: diameter }]}>
    <View pointerEvents="none" style={[ringStyles.track, circle]} />
    {([false, true] as const).map((left) => {
      const rotate = value.interpolate({
        inputRange: left ? [0.5, 1] : [0, 0.5],
        outputRange: left ? ['0deg', '180deg'] : ['-180deg', '0deg'],
        extrapolate: 'clamp',
      });
      return <View key={String(left)} pointerEvents="none" style={[ringStyles.half, { left: left ? 0 : half, width: half, height: diameter }]}>
        <Animated.View style={{ position: 'absolute', left: left ? 0 : -half, width: diameter, height: diameter, transform: [{ rotate }] }}>
          <View style={[ringStyles.half, { left: half, width: half, height: diameter }]}>
            <View style={[ringStyles.track, circle, { left: -half, borderColor: color }]} />
          </View>
        </Animated.View>
      </View>;
    })}
    {children}
  </View>;
}

const ringStyles = StyleSheet.create({
  frame: { alignSelf: 'center', alignItems: 'center', justifyContent: 'center', marginVertical: 8 },
  track: { position: 'absolute', borderColor: palette.track },
  half: { position: 'absolute', top: 0, overflow: 'hidden' },
});
