
import { useSyncExternalStore } from 'react';
import {
  makeInterfaceLanguage,
  getInterfaceText,
} from '../../shared/interface-language';

export const interfaceLanguage = makeInterfaceLanguage();

export function useLanguageCode() {
  return useSyncExternalStore(
    interfaceLanguage.subscribe,
    interfaceLanguage.read,
    interfaceLanguage.read
  );
}

export function useInterfaceLanguage() {
  return getInterfaceText(useLanguageCode());
}
