import { palette } from '../smarthealth-theme';
import '../zone-tracker';
import { useEffect } from 'react';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import BiometricGate from '../components/biometric-gate';
import ZoneAlert from '../components/zone-alert';
import { MotionProvider, useSmartHealthReducedMotion } from '../components/smarthealth-motion';

export default function RootLayout() {
  useEffect(() => {
    void SplashScreen.hideAsync();
  }, []);

  return <MotionProvider><Navigation /></MotionProvider>;
}

function Navigation() {
  const reduce = useSmartHealthReducedMotion();
  return (
    <>
      <StatusBar style="light" />
      <Stack
        screenOptions={{
          headerShown: false,
          animation: reduce ? 'none' : 'fade_from_bottom',
          contentStyle: {
            backgroundColor: palette.background,
          },
        }}
      />
      <ZoneAlert />
      <BiometricGate />
    </>
  );
}
