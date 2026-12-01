import type { Href } from 'expo-router';

// Expo Router serves the grouped index at `/`, which SDK 58 omits from generated href types.
export const homeHref = '/' as Href;
