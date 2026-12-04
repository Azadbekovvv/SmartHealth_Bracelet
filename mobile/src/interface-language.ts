import { useSyncExternalStore } from 'react';
import { makeInterfaceLanguage } from '../../shared/interface-language';

export const interfaceLanguage = makeInterfaceLanguage();
export function useInterfaceLanguage() {
  useSyncExternalStore(interfaceLanguage.subscribe, interfaceLanguage.read, interfaceLanguage.read);
  return interfaceLanguage.text();
}
export function useLanguageCode() {
  return useSyncExternalStore(interfaceLanguage.subscribe, interfaceLanguage.read, interfaceLanguage.read);
}
