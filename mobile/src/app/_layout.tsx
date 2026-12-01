import '../zone-tracker';
import { useEffect } from 'react';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import BiometricGate from '../components/biometric-gate';
import ZoneAlert from '../components/zone-alert';

export default function RootLayout() {
  useEffect(() => {
    void SplashScreen.hideAsync();
  }, []);

  return (
    <>
      <StatusBar style="dark" />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: {
            backgroundColor: '#F4F8F7',
          },
        }}
      />
      <ZoneAlert />
      <BiometricGate />
    </>
  );
}
