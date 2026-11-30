import type { ConfigContext, ExpoConfig } from 'expo/config';

export default function config({ config }: ConfigContext): ExpoConfig {
  const iosClientId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;
  const iosScheme = iosClientId?.split('.').reverse().join('.');

  return {
    ...config,
    name: config.name ?? 'mobile',
    slug: config.slug ?? 'mobile',
    ios: {
      ...config.ios,
      bundleIdentifier: process.env.SMARTHEALTH_IOS_BUNDLE_ID || config.ios?.bundleIdentifier,
    },
    android: {
      ...config.android,
      package: process.env.SMARTHEALTH_ANDROID_PACKAGE || config.android?.package,
    },
    plugins: [
      ...(config.plugins ?? []),
      ...(iosScheme ? [['react-native-nitro-google-signin', { iosUrlScheme: iosScheme }] as [string, Record<string, string>]] : []),
    ],
  };
}
