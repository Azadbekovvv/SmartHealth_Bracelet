import { API_URL } from './session';

export const googleClientId = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;

export type GoogleButtonProps = {
  onToken?: (token: string) => Promise<void> | void;
  onLinked?: () => void;
  token?: string;
  password?: string;
};

export async function googleRequest(
  path: string, token?: string, body?: object, signal?: AbortSignal,
): Promise<Record<string, unknown>> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = 'Bearer ' + token;

  const response = await fetch(API_URL + '/auth/google' + (token ? '/link' : '') + path, {
    method: 'POST', headers, signal, body: body ? JSON.stringify(body) : undefined,
  });
  const result = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(typeof result?.detail === 'string' ? result.detail : 'Google временно недоступен.');
  }
  return result;
}
