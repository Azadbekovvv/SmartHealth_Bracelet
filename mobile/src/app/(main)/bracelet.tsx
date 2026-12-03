import { ScreenBackdrop } from '../../components/screen-backdrop';
import { BraceletArt } from '../../components/bracelet-art';
import { Reveal } from '../../components/smarthealth-motion';
import { palette } from '../../smarthealth-theme';
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { API_URL, clearToken, getToken } from '../../session';
import BraceletConnection from '../../components/bracelet-connection';
import TrendChart from '../../components/trend-chart';
import { WellnessButton } from '../../components/wellness-ui';
import { messageOf, wellnessApi } from '../../wellness-api';

type Profile = {
  id: number;
  name: string;
  email: string;
};

type Bracelet = {
  id: number;
  serial_number: string;
  name?: string | null;
  last_seen_at?: string | null;
  detached_at?: string | null;
};

type CreatedBracelet = Bracelet & {
  device_key: string;
};

type Measurement = {
  id: number;
  heart_rate?: number | null;
  spo2?: number | null;
  battery_level?: number | null;
  measured_at?: string | null;
  received_at?: string | null;
  source?: string;
};

class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isProfile(value: unknown): value is Profile {
  return (
    isObject(value) &&
    typeof value.id === 'number' &&
    typeof value.name === 'string' &&
    typeof value.email === 'string'
  );
}

function isBracelet(value: unknown): value is Bracelet {
  return (
    isObject(value) &&
    typeof value.id === 'number' &&
    typeof value.serial_number === 'string' &&
    (value.name == null || typeof value.name === 'string')
  );
}

function isCreatedBracelet(value: unknown): value is CreatedBracelet {
  if (!isObject(value)) {
    return false;
  }

  const deviceKey = value.device_key;

  return (
    isBracelet(value) &&
    typeof deviceKey === 'string' &&
    deviceKey.length > 0
  );
}

function isMeasurement(value: unknown): value is Measurement {
  if (!isObject(value) || typeof value.id !== 'number') {
    return false;
  }

  const validNumbers = [
    value.heart_rate,
    value.spo2,
    value.battery_level,
  ].every(
    (item) =>
      item == null ||
      (typeof item === 'number' && Number.isFinite(item)),
  );

  const validDates = [
    value.measured_at,
    value.received_at,
  ].every((item) => item == null || typeof item === 'string');

  return validNumbers && validDates;
}

async function request(
  path: string,
  token: string,
  signal: AbortSignal,
): Promise<unknown> {
  const response = await fetch(`${API_URL}${path}`, {
    headers: {
      Authorization: `Bearer ${token}`,
    },
    signal,
  });

  if (!response.ok) {
    throw new ApiError(
      response.status === 401
        ? 'Сессия закончилась. Войди снова.'
        : `Не удалось загрузить данные: ${response.status}.`,
      response.status,
    );
  }

  return response.json();
}

function measurementTime(item: Measurement): number {
  for (const value of [item.measured_at, item.received_at]) {
    if (typeof value !== 'string' || !value) continue;

    const timestamp = Date.parse(value);

    if (Number.isFinite(timestamp)) {
      return timestamp;
    }
  }

  return NaN;
}

function latestMeasurement(items: Measurement[]): Measurement | null {
  return [...items].sort((a, b) => {
    const first = measurementTime(a);
    const second = measurementTime(b);

    if (Number.isFinite(first) && Number.isFinite(second)) {
      return second - first || b.id - a.id;
    }

    if (Number.isFinite(first)) return -1;
    if (Number.isFinite(second)) return 1;

    return b.id - a.id;
  })[0] ?? null;
}

function showValue(
  value: number | null | undefined,
  unit: string,
): string {
  return typeof value === 'number'
    ? `${value} ${unit}`
    : 'Нет данных';
}

export default function BraceletScreen() {
  const [allowTestDevice, setAllowTestDevice] = useState(false);
  const [confirmDetach, setConfirmDetach] = useState(false);
  const [detachError, setDetachError] = useState('');
  const [detaching, setDetaching] = useState(false);
  useEffect(() => {
    void wellnessApi<{ test_creation: boolean }>('/bracelets/capabilities')
      .then(({ test_creation }) => setAllowTestDevice(test_creation)).catch(() => {});
  }, []);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [bracelets, setBracelets] = useState<Bracelet[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [measurement, setMeasurement] =
    useState<Measurement | null>(null);
  const [history, setHistory] = useState<Measurement[]>([]);

  const [loading, setLoading] = useState(true);
  const [measurementsLoading, setMeasurementsLoading] = useState(false);
  const [error, setError] = useState('');
  const [measurementError, setMeasurementError] = useState('');
  const [reload, setReload] = useState(0);

  const [braceletName, setBraceletName] = useState('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');
  const [deviceKey, setDeviceKey] = useState('');
  const [createdName, setCreatedName] = useState('');

  const creatingRef = useRef(false);
  const mountedRef = useRef(true);
  const createControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    mountedRef.current = true;

    return () => {
      mountedRef.current = false;
      createControllerRef.current?.abort();
    };
  }, []);

  const logout = useCallback(() => {
    createControllerRef.current?.abort();
    clearToken();
    setDeviceKey('');
    router.replace('/login');
  }, []);

  useEffect(() => {
    const token = getToken();

    if (!token) {
      router.replace('/login');
      return;
    }

    const authToken = token;
    let active = true;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 90_000);

    async function loadAccount() {
      setLoading(true);
      setError('');
      setMeasurementError('');
      setMeasurement(null);
      setProfile(null);
      setBracelets([]);

      try {
        const [user, devices] = await Promise.all([
          request('/auth/me', authToken, controller.signal),
          request('/bracelets', authToken, controller.signal),
        ]);

        if (!isProfile(user)) {
          throw new Error('Неожиданный формат профиля.');
        }

        if (!Array.isArray(devices) || !devices.every(isBracelet)) {
          throw new Error('Неожиданный формат списка браслетов.');
        }

        if (!active) return;

        setProfile(user);
        setBracelets(devices);
        setSelectedId((previous) =>
          devices.some((device) => device.id === previous)
            ? previous
            : devices[0]?.id ?? null,
        );
      } catch (err) {
        if (!active) return;

        if (err instanceof ApiError && err.status === 401) {
          logout();
          return;
        }

        setError(
          controller.signal.aborted
            ? 'Сервер долго отвечает. Нажми «Обновить».'
            : err instanceof Error
              ? err.message
              : 'Не удалось загрузить аккаунт.',
        );
      } finally {
        clearTimeout(timeout);
        if (active) setLoading(false);
      }
    }

    queueMicrotask(() => { if (active) void loadAccount(); });

    return () => {
      active = false;
      clearTimeout(timeout);
      controller.abort();
    };
  }, [reload, logout]);

  useEffect(() => {
    if (loading || !profile || selectedId === null) return;

    const token = getToken();

    if (!token) {
      clearToken();
      router.replace('/login');
      return;
    }

    const authToken = token;
    let active = true;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 90_000);

    async function loadMeasurements() {
      setMeasurement(null);
      setMeasurementError('');
      setMeasurementsLoading(true);
      try {
        const result = await request(
          `/bracelets/${selectedId}/measurements`,
          authToken,
          controller.signal,
        );

        if (!Array.isArray(result) || !result.every(isMeasurement)) {
          throw new Error('Неожиданный формат измерений.');
        }

        if (active) {
          setMeasurement(latestMeasurement(result));

          const sorted = [...result].sort((a, b) => {
            const first = measurementTime(a);
            const second = measurementTime(b);

            if (Number.isFinite(first) && Number.isFinite(second)) {
              return second - first || b.id - a.id;
            }

            if (Number.isFinite(first)) return -1;
            if (Number.isFinite(second)) return 1;

            return b.id - a.id;
          });

          setHistory(sorted);
        }
      } catch (err) {
        if (!active) return;

        if (err instanceof ApiError && err.status === 401) {
          logout();
          return;
        }

        setMeasurementError(
          controller.signal.aborted
            ? 'Сервер долго отвечает. Нажми «Обновить».'
            : err instanceof Error
              ? err.message
              : 'Не удалось загрузить измерения.',
        );
      } finally {
        clearTimeout(timeout);
        if (active) setMeasurementsLoading(false);
      }
    }

    queueMicrotask(() => { if (active) void loadMeasurements(); });

    return () => {
      active = false;
      clearTimeout(timeout);
      controller.abort();
    };
  }, [selectedId, loading, profile, logout]);

  async function createBracelet() {
    if (creatingRef.current) return;

    const name = braceletName.trim();

    if (!name) {
      setCreateError('Введи название браслета.');
      return;
    }

    const token = getToken();

    if (!token) {
      logout();
      return;
    }

    creatingRef.current = true;
    setCreating(true);
    setCreateError('');

    const controller = new AbortController();
    createControllerRef.current = controller;
    const timeout = setTimeout(() => controller.abort(), 90_000);

    try {
      const response = await fetch(`${API_URL}/bracelets`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ name }),
        signal: controller.signal,
      });

      if (!mountedRef.current) return;

      if (response.status === 401) {
        logout();
        return;
      }

      if (response.status === 422) {
        throw new Error('Сервер не принял название браслета.');
      }

      if (!response.ok) {
        throw new Error(
          `Ошибка создания: ${response.status}. Обнови список перед повторной попыткой.`,
        );
      }

      const result: unknown = await response.json();

      if (!mountedRef.current) return;

      if (!isCreatedBracelet(result)) {
        throw new Error(
          'Неожиданный ответ сервера. Обнови список перед повторным созданием.',
        );
      }

      const newBracelet: Bracelet = {
        id: result.id,
        serial_number: result.serial_number,
        name: result.name,
      };

      setBracelets((previous) => [
        newBracelet,
        ...previous.filter((item) => item.id !== newBracelet.id),
      ]);
      setSelectedId(newBracelet.id);
      setCreatedName(newBracelet.name || name);
      setDeviceKey(result.device_key);
      setBraceletName('');
    } catch (err) {
      if (!mountedRef.current) return;

      setCreateError(
        controller.signal.aborted || err instanceof TypeError
          ? 'Ответ не получен. Нажми «Обновить» и проверь список: браслет мог уже создаться. Если ключ потерян, его можно заменить через сервер.'
          : err instanceof Error
            ? err.message
            : 'Не удалось создать браслет.',
      );
    } finally {
      clearTimeout(timeout);
      createControllerRef.current = null;
      creatingRef.current = false;
      if (mountedRef.current) setCreating(false);
    }
  }

  const selected = bracelets.find(
    (bracelet) => bracelet.id === selectedId,
  );

  const timestamp = measurement ? measurementTime(measurement) : NaN;

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
      <ScreenBackdrop bottom />
      <View style={styles.container}>
        <View style={styles.header}>
          <Text accessibilityRole="header" style={styles.brand}>Мой браслет</Text>

          <Pressable
            accessibilityRole="button"
            disabled={loading || creating}
            onPress={() => setReload((value) => value + 1)}
          >
            <Text style={styles.link}>Обновить</Text>
          </Pressable>
        </View>

        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
        >
          {loading ? (
            <View style={styles.card}>
              <ActivityIndicator color={palette.accent} />
              <Text style={styles.description}>
                Загружаем аккаунт с сервера…
              </Text>
            </View>
          ) : null}

          {error ? (
            <Text accessibilityRole="alert" style={styles.error}>
              {error}
            </Text>
          ) : null}

          {!loading && profile ? (
            <>
              <View style={styles.card}>
                <SymbolView name={{ ios: 'applewatch', android: 'watch', web: 'watch' }} size={56} tintColor={palette.accent} />
                <Text style={styles.sectionTitle}>{selected?.name || 'SmartHealth Bracelet'}</Text>
                <Text style={styles.note}>{selected?.detached_at ? 'Устройство отвязано. История доступна.' : selected?.last_seen_at
                  ? 'Последняя синхронизация · ' + new Date(selected.last_seen_at).toLocaleString('ru-RU')
                  : 'Синхронизации пока не было.'}</Text>
                {selected && <Text style={styles.note}>Последний известный заряд · {showValue(measurement?.battery_level, '%')}</Text>}
                <WellnessButton quiet title="Уведомления" onPress={() => router.push('/notifications')} />

                <Pressable
                  accessibilityRole="button"
                  onPress={() => router.push('/sos')}
                >
                  <Text style={styles.link}>
                    Экстренные контакты и история SOS
                  </Text>
                </Pressable>

                {allowTestDevice && (deviceKey ? (
                  <View style={styles.keyBox}>
                    <Text style={styles.deviceName}>
                      Браслет создан: {createdName}
                    </Text>

                    <Text style={styles.note}>
                      Сохрани ключ в надёжном месте. Он нужен для
                      отправки данных от устройства. После закрытия
                      сообщения или перезагрузки страницы ключ здесь
                      больше не появится. Не публикуй его.
                    </Text>

                    <Text selectable style={styles.keyText}>
                      {deviceKey}
                    </Text>

                    <Pressable
                      accessibilityRole="button"
                      style={styles.button}
                      onPress={() => setDeviceKey('')}
                    >
                      <Text style={styles.buttonText}>
                        Сохранил ключ — закрыть
                      </Text>
                    </Pressable>
                  </View>
                ) : (
                  <>
                    <TextInput
                      accessibilityLabel="Название нового браслета"
                      placeholder="Например: Мой SmartHealth"
                      placeholderTextColor={palette.muted}
                      value={braceletName}
                      onChangeText={setBraceletName}
                      editable={!creating}
                      style={styles.input}
                      onSubmitEditing={() => void createBracelet()}
                    />

                    {createError ? (
                      <Text
                        accessibilityRole="alert"
                        style={styles.error}
                      >
                        {createError}
                      </Text>
                    ) : null}

                    <Pressable
                      accessibilityRole="button"
                      disabled={creating}
                      onPress={() => void createBracelet()}
                      style={[
                        styles.button,
                        creating && styles.disabled,
                      ]}
                    >
                      {creating ? (
                        <ActivityIndicator color="#FFFFFF" />
                      ) : (
                        <Text style={styles.buttonText}>
                          Создать тестовую запись
                        </Text>
                      )}
                    </Pressable>
                  </>
                ))}

                {bracelets.length === 0 ? (
                  <Text style={styles.description}>
                    У аккаунта нет зарегистрированного устройства. Для подключения нужен зарегистрированный SmartHealth Bracelet.
                  </Text>
                ) : (
                  bracelets.map((bracelet) => (
                    <Pressable
                      key={bracelet.id}
                      accessibilityRole="button"
                      accessibilityState={{
                        selected: selectedId === bracelet.id,
                      }}
                      onPress={() => { setConfirmDetach(false); setDetachError(''); setSelectedId(bracelet.id); }}
                      style={[
                        styles.device,
                        selectedId === bracelet.id &&
                        styles.selectedDevice,
                      ]}
                    >
                      <Text style={styles.deviceName}>
                        {bracelet.name || `Браслет №${bracelet.id}`}{bracelet.detached_at ? ' · отвязан' : ''}
                      </Text>
                    </Pressable>
                  ))
                )}
              </View>

              <Reveal style={styles.deviceHero}>
                <BraceletArt size={158} />
                {selected && <Text style={styles.heroName}>{selected.name || `Браслет №${selected.id}`}</Text>}
              </Reveal>
              <BraceletConnection key={profile.id + ':' + (selected?.id ?? 0) + ':' + !!selected?.detached_at} userId={profile.id}
                bracelet={selected?.detached_at ? undefined : selected} show />

              {selected ? (
                <View style={styles.card}>
                  <Text style={styles.sectionTitle}>
                    Последние измерения
                  </Text>
                  <Text style={styles.description}>
                    {selected.name || `Браслет №${selected.id}`}
                  </Text>

                  <Pressable
                    accessibilityRole="button"
                    onPress={() =>
                      router.push({
                        pathname: '/alert-rules',
                        params: {
                          braceletId: String(selected.id),
                        },
                      })
                    }
                    style={styles.button}
                  >
                    <Text style={styles.buttonText}>
                      Настроить предупреждения
                    </Text>
                  </Pressable>

                  <WellnessButton quiet title="История здоровья" onPress={() => router.push({ pathname: '/health', params: { id: String(selected.id) } })} />

                  <Pressable
                    accessibilityRole="button"
                    onPress={() =>
                      router.push({
                        pathname: '/location',
                        params: {
                          braceletId: String(selected.id),
                        },
                      })
                    }
                    style={styles.button}
                  >
                    <Text style={styles.buttonText}>
                      Местоположение
                    </Text>
                  </Pressable>

                  {measurementsLoading ? (
                    <>
                      <ActivityIndicator color={palette.accent} />
                      <Text style={styles.note}>
                        Загружаем измерения…
                      </Text>
                    </>
                  ) : measurementError ? (
                    <Text
                      accessibilityRole="alert"
                      style={styles.error}
                    >
                      {measurementError}
                    </Text>
                  ) : (
                    <>
                      <View style={styles.metricRow}>
                        <Text style={styles.description}>Пульс</Text>
                        <Text style={styles.value}>
                          {showValue(measurement?.heart_rate, 'уд/мин')}
                        </Text>
                      </View>

                      <View style={styles.metricRow}>
                        <Text style={styles.description}>SpO₂</Text>
                        <Text style={styles.value}>
                          {showValue(measurement?.spo2, '%')}
                        </Text>
                      </View>

                      <View style={styles.metricRow}>
                        <Text style={styles.description}>Заряд</Text>
                        <Text style={styles.value}>
                          {showValue(measurement?.battery_level, '%')}
                        </Text>
                      </View>

                      <Text style={styles.note}>
                        {!measurement
                          ? 'Для этого браслета измерений пока нет.'
                          : Number.isFinite(timestamp)
                            ? (measurement.source === 'ble_signed' ? 'Получено телефоном · ' : 'Время измерения · ') +
                              new Date(timestamp).toLocaleString('ru-RU')
                            : 'Время измерения отсутствует.'}
                      </Text>

                      {measurement && <Text style={styles.note}>
                        {measurement.source === 'ble_signed' ? 'Источник · подписано браслетом' : 'Источник · API устройства'}
                      </Text>}
                      <Text style={styles.sectionTitle}>
                        История измерений
                      </Text>

                      {history.length > 1 && <TrendChart readings={history} />}
                      {history.length === 0 ? (
                        <Text style={styles.description}>
                          Измерений пока нет.
                        </Text>
                      ) : (
                        history.slice(0, 20).map((item) => {
                          const time = measurementTime(item);

                          return (
                            <View key={item.id} style={styles.device}>
                              <Text style={styles.deviceName}>
                                {Number.isFinite(time)
                                  ? new Date(time).toLocaleString('ru-RU')
                                  : `Измерение №${item.id}`}
                              </Text>

                              <Text style={styles.description}>
                                Пульс: {showValue(item.heart_rate, 'уд/мин')}
                              </Text>

                              <Text style={styles.description}>
                                SpO₂: {showValue(item.spo2, '%')}
                              </Text>

                              <Text style={styles.description}>
                                Заряд: {showValue(item.battery_level, '%')}
                              </Text>
                            </View>
                          );
                        })
                      )}

                      {history.length > 20 ? (
                        <Text style={styles.note}>
                          Показаны последние 20 измерений из загруженного списка.
                        </Text>
                      ) : null}
                    </>
                  )}
                </View>
              ) : null}
            </>
          ) : null}

          {selected && !selected.detached_at && (
            <View style={styles.card}>
              <WellnessButton quiet disabled={detaching} title={confirmDetach ? 'Подтвердить отвязку' : 'Отвязать устройство'} onPress={() => {
                if (!confirmDetach) { setConfirmDetach(true); return; }
                setDetaching(true);
                void wellnessApi('/bracelets/' + selected.id + '/detach', 'POST').then(() => {
                  setConfirmDetach(false); setReload((value) => value + 1);
                }).catch((reason: unknown) => setDetachError(messageOf(reason))).finally(() => setDetaching(false));
              }} />
              {confirmDetach && <Text style={styles.note}>Устройство потеряет доступ к синхронизации. Измерения останутся в истории.</Text>}
              {confirmDetach && <WellnessButton quiet title="Отмена" onPress={() => setConfirmDetach(false)} />}
              {!!detachError && <Text accessibilityRole="alert" style={styles.error}>{detachError}</Text>}
            </View>
          )}

        </ScrollView>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  deviceHero: { alignItems: 'center', paddingVertical: 4, marginBottom: 12 },
  heroName: { color: palette.text, fontSize: 17, fontWeight: '800', textAlign: 'center' },
  safeArea: {
    flex: 1,
    backgroundColor: palette.background,
  },
  container: {
    flex: 1,
    width: '100%',
    maxWidth: 600,
    alignSelf: 'center',
  },
  header: {
    paddingHorizontal: 22,
    paddingVertical: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  brand: {
    color: palette.accent,
    fontSize: 23,
    fontWeight: '800',
  },
  link: {
    color: palette.accent,
    fontSize: 14,
    fontWeight: '600',
    paddingVertical: 10,
  },
  content: {
    padding: 22,
    gap: 18,
    paddingBottom: 36,
  },
  title: {
    color: palette.text,
    fontSize: 28,
    fontWeight: '800',
  },
  sectionTitle: {
    color: palette.text,
    fontSize: 20,
    fontWeight: '700',
  },
  description: {
    color: palette.muted,
    fontSize: 15,
    lineHeight: 23,
  },
  card: {
    backgroundColor: palette.surface,
    borderRadius: 24,
    padding: 22,
    gap: 14,
    borderWidth: 1,
    borderColor: palette.border,
  },
  input: {
    minHeight: 52,
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: 14,
    paddingHorizontal: 15,
    paddingVertical: 13,
    fontSize: 16,
    color: palette.text,
    backgroundColor: palette.surfaceRaised,
  },
  keyBox: {
    padding: 16,
    borderRadius: 16,
    backgroundColor: palette.emeraldDark,
    gap: 12,
  },
  keyText: {
    color: palette.text,
    fontSize: 14,
    lineHeight: 22,
  },
  device: {
    padding: 16,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: palette.border,
  },
  selectedDevice: {
    backgroundColor: palette.emeraldDark,
    borderColor: palette.accent,
  },
  deviceName: {
    color: palette.accent,
    fontSize: 15,
    fontWeight: '600',
  },
  metricRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 10,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: palette.surfaceRaised,
  },
  value: {
    color: palette.accent,
    fontSize: 19,
    fontWeight: '700',
  },
  note: {
    color: palette.muted,
    fontSize: 13,
    lineHeight: 20,
  },
  error: {
    color: palette.danger,
    backgroundColor: palette.dangerSurface,
    padding: 16,
    borderRadius: 14,
    lineHeight: 22,
  },
  button: {
    backgroundColor: palette.emerald,
    padding: 16,
    borderRadius: 15,
    alignItems: 'center',
    marginTop: 12,
  },
  buttonText: {
    color: palette.text,
    fontSize: 16,
    fontWeight: '700',
    textAlign: 'center',
  },
  disabled: {
    opacity: 0.6,
  },
});
