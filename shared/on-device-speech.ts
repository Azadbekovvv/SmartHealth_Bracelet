type Language = 'ru' | 'kk' | 'en';
type Recognition = {
  processLocally?: boolean;
  lang: string;
  onresult: ((event: { results: { [index: number]: { [index: number]: { transcript: string } } } }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  abort: () => void;
};
type RecognitionAPI = {
  new(): Recognition;
  available?: (options: { langs: string[]; processLocally: true }) => Promise<string>;
};
const locale = { ru: 'ru-RU', kk: 'kk-KZ', en: 'en-US' } as const;

function recognitionAPI() {
  const browser = globalThis as typeof globalThis & {
    SpeechRecognition?: RecognitionAPI; webkitSpeechRecognition?: RecognitionAPI;
  };
  return browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
}

export function supportsLocalDictation() {
  const api = recognitionAPI();
  return !!api?.available && 'processLocally' in api.prototype;
}

export async function localDictation(language: Language, callbacks: {
  onText: (text: string) => void;
  onError: () => void;
  onEnd: () => void;
}, signal: AbortSignal) {
  const Api = recognitionAPI();
  if (!Api?.available || !supportsLocalDictation()) throw new Error('Этот браузер не поддерживает локальную диктовку.');
  const lang = locale[language];
  if (await Api.available({ langs: [lang], processLocally: true }) !== 'available') {
    throw new Error('Для выбранного языка нет установленного пакета офлайн-распознавания.');
  }
  if (signal.aborted) return;
  const recognizer = new Api();
  recognizer.processLocally = true;
  recognizer.lang = lang;
  recognizer.onresult = (event) => {
    if (!signal.aborted) callbacks.onText(event.results[0][0].transcript);
  };
  recognizer.onerror = () => { if (!signal.aborted) callbacks.onError(); };
  const abort = () => recognizer.abort();
  const onEnd = () => {
    signal.removeEventListener('abort', abort);
    callbacks.onEnd();
  };
  recognizer.onend = onEnd;
  signal.addEventListener('abort', abort, { once: true });
  try {
    recognizer.start();
  } catch (error) {
    onEnd();
    throw error;
  }
}
