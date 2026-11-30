import { router } from 'expo-router';
import { API_URL, clearToken, getToken } from './session';

export class WellnessError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export async function wellnessApi<T>(path: string, method = 'GET', data?: object): Promise<T> {
  const token = getToken();
  if (!token) {
    router.replace('/login');
    throw new WellnessError(401, 'Войди в аккаунт.');
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  let response: Response;
  try {
    response = await fetch(API_URL + path, {
      method,
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: data ? JSON.stringify(data) : undefined,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timeout);
  }
  if (response.status === 401 && getToken() === token) {
    clearToken();
    router.replace('/login');
  }
  if (response.status === 204) return undefined as T;
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new WellnessError(response.status, typeof body?.detail === 'string' ? body.detail : 'Не удалось выполнить запрос.');
  return body as T;
}

export function messageOf(error: unknown) {
  if (error instanceof WellnessError) return error.message;
  return 'Не удалось выполнить запрос. Проверь соединение.';
}
