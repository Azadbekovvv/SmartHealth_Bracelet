import { useEffect, useRef, useState } from 'react';
import { AppState, PermissionsAndroid, Platform, Text, View } from 'react-native';
import type { BleManager, Device, Subscription } from 'react-native-ble-plx';
import * as Location from 'expo-location';
import * as Store from 'expo-secure-store';

import { asciiFromBase64, BRACELET_CHARACTERISTIC, BRACELET_SERVICE, makeBraceletParser } from '../ble-protocol';
import type { EventFrame } from '../ble-protocol';
import { WellnessError, wellnessApi } from '../wellness-api';
import type { ConnectionProps } from './bracelet-connection';
import { WellnessButton, wellnessStyles as styles } from './wellness-ui';

type QueuedEvent = EventFrame & { latitude?: number; longitude?: number; observed_at?: string };
type Timer = ReturnType<typeof setTimeout>;

async function permission() {
  if (Platform.OS !== 'android') return true;
  if (Number(Platform.Version) >= 31) {
    const states = await PermissionsAndroid.requestMultiple([
      PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN, PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
    ]);
    return Object.values(states).every((state) => state === PermissionsAndroid.RESULTS.GRANTED);
  }
  return await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION) === PermissionsAndroid.RESULTS.GRANTED;
}

async function sosPosition(): Promise<{ latitude?: number; longitude?: number }> {
  try {
    if (!(await Location.getForegroundPermissionsAsync()).granted) return {};
    const location = await Location.getLastKnownPositionAsync({ maxAge: 120000, requiredAccuracy: 1000 })
      ?? await Promise.race([
        Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 3500)),
      ]);
    return location ? { latitude: location.coords.latitude, longitude: location.coords.longitude } : {};
  } catch {
    return {};
  }
}

export default function BraceletConnection({ userId, bracelet, show }: ConnectionProps) {
  const [status, setStatus] = useState('Bluetooth не подключён.');
  const [devices, setDevices] = useState<Device[]>([]);
  const [busy, setBusy] = useState(false);
  const [demo, setDemo] = useState('');
  const [pending, setPending] = useState(0);
  const manager = useRef<BleManager | null>(null);
  const listeners = useRef<Subscription[]>([]);
  const timer = useRef<Timer | undefined>(undefined);
  const activeDevice = useRef<string | undefined>(undefined);
  const generation = useRef(0);
  const operations = useRef<Promise<void>>(Promise.resolve());
  const queueKey = 'sh_ble_' + userId + '_' + (bracelet?.id ?? 0);

  function disconnect() {
    generation.current += 1;
    clearTimeout(timer.current);
    listeners.current.forEach((listener) => listener.remove());
    listeners.current = [];
    const ble = manager.current;
    const id = activeDevice.current;
    activeDevice.current = undefined;
    if (ble) {
      void ble.stopDeviceScan().catch(() => {});
      if (id) void ble.cancelDeviceConnection(id).catch(() => {});
    }
  }

  async function manage() {
    if (!await permission()) throw new Error('Разреши доступ к Bluetooth в настройках.');
    if (!manager.current) {
      try {
        const native = await import('react-native-ble-plx');
        manager.current = new native.BleManager();
      } catch {
        throw new Error('Для Bluetooth нужна нативная сборка SmartHealth.');
      }
    }
    if (await manager.current.state() !== 'PoweredOn') throw new Error('Bluetooth выключен или недоступен.');
    return manager.current;
  }

  async function partition(frame?: EventFrame, current = generation.current) {
    if (!bracelet) return;
    const key = queueKey;
    const index = JSON.parse(await Store.getItemAsync(key) ?? '[]') as string[];
    if (frame) {
      const id = frame.payload.split(':')[2];
      if (!index.includes(id)) {
        const isSos = frame.payload.endsWith(':sos');
        if (index.length >= 25) {
          const samples = await Promise.all(index.map((id) => Store.getItemAsync(key + '_' + id)));
          const firstSample = samples.findIndex((value) => value && !(JSON.parse(value) as QueuedEvent).payload.endsWith(':sos'));
          if (isSos && firstSample >= 0) {
            const [discarded] = index.splice(firstSample, 1);
            await Store.setItemAsync(key, JSON.stringify(index));
            await Store.deleteItemAsync(key + '_' + discarded);
          } else {
            setStatus('Очередь браслета заполнена. Проверь соединение с интернетом.');
            await flushIndex(index, key, current);
            return;
          }
        }
        const observedAt = new Date().toISOString();
        const location = isSos ? await sosPosition() : {};
        if (current !== generation.current) return;
        await Store.setItemAsync(key + '_' + id, JSON.stringify({ ...frame, ...location, observed_at: observedAt }));
        if (isSos) index.unshift(id);
        else index.push(id);
        await Store.setItemAsync(key, JSON.stringify(index));
      }
    }
    await flushIndex(index, key, current);
  }

  async function flushIndex(index: string[], key: string, current: number) {
    if (!bracelet) return;
    setPending(index.length);
    while (current === generation.current && index.length) {
      const id = index[0];
      const stored = await Store.getItemAsync(key + '_' + id);
      if (stored) {
        const event = JSON.parse(stored) as QueuedEvent;
        try {
          await wellnessApi('/bracelets/' + bracelet.id + '/device-events', 'POST', event);
          setStatus(event.payload.endsWith(':sos') ? 'Событие SOS сохранено на сервере.' : 'Измерение синхронизировано.');
        } catch (reason) {
          if (!(reason instanceof WellnessError) || ![403, 404, 422].includes(reason.status)) {
            setStatus('События ожидают синхронизации.');
            return;
          }
          setStatus('Событие отклонено. Проверь регистрацию устройства.');
        }
      }
      if (current !== generation.current) return;
      index.shift();
      await Store.setItemAsync(key, JSON.stringify(index));
      await Store.deleteItemAsync(key + '_' + id);
      setPending(index.length);
    }
  }

  function enqueue(frame?: EventFrame) {
    const current = generation.current;
    operations.current = operations.current.then(async () => {
      if (current === generation.current) await partition(frame, current);
    }).catch(() => {
      if (current === generation.current) setStatus('Не удалось обработать очередь браслета.');
    });
  }

  useEffect(() => () => {
    disconnect();
    const ble = manager.current;
    manager.current = null;
    if (ble) void ble.destroy().catch(() => {});
  }, []);

  useEffect(() => {
    const poll = setInterval(() => {
      if (AppState.currentState === 'active') enqueue();
    }, 30000);
    return () => clearInterval(poll);
  });

  async function scan() {
    disconnect();
    const current = generation.current;
    setDevices([]); setDemo(''); setBusy(true);
    try {
      const ble = await manage();
      if (current !== generation.current) return;
      setStatus('Ищем браслеты…');
      await ble.startDeviceScan([BRACELET_SERVICE], { allowDuplicates: false }, (error, device) => {
        if (current !== generation.current) return;
        if (error) { setStatus('Поиск Bluetooth прерван.'); setBusy(false); return; }
        if (device) setDevices((previous) => previous.some((item) => item.id === device.id) ? previous : [...previous, device]);
      });
      timer.current = setTimeout(() => {
        void ble.stopDeviceScan().catch(() => {});
        if (current === generation.current) { setStatus('Выбери найденный браслет.'); setBusy(false); }
      }, 8000);
    } catch (reason) {
      if (current !== generation.current) return;
      setStatus(reason instanceof Error ? reason.message : 'Не удалось начать поиск.');
      setBusy(false);
    }
  }

  async function connect(device: Device, current = generation.current, retries = 0) {
    if (!bracelet) return;
    try {
      const ble = await manage();
      if (current !== generation.current) return;
      activeDevice.current = device.id;
      setStatus('Подключаем браслет…');
      const connected = await ble.connectToDevice(device.id, { timeout: 10000 });
      if (current !== generation.current) {
        await ble.cancelDeviceConnection(device.id);
        return;
      }
      await connected.discoverAllServicesAndCharacteristics();
      if (current !== generation.current) return;
      setStatus('Bluetooth подключён. Ожидаем подписанные события.');
      setBusy(false);
      const parse = makeBraceletParser();
      listeners.current.push(
        ble.onDeviceDisconnected(connected.id, () => {
          if (current !== generation.current) return;
          listeners.current.forEach((listener) => listener.remove());
          listeners.current = [];
          setStatus('Связь потеряна. Переподключаем браслет…');
          void wellnessApi('/bracelets/' + bracelet.id + '/connection', 'POST', { connected: false }).catch(() => {});
          timer.current = setTimeout(() => void connect(device, current, 1), 2500);
        }),
        connected.monitorCharacteristicForService(BRACELET_SERVICE, BRACELET_CHARACTERISTIC, (error, characteristic) => {
          if (current !== generation.current || error || !characteristic?.value) return;
          for (const item of parse(asciiFromBase64(characteristic.value))) {
            if (item.type === 'demo') setDemo(item.readings);
            else if (item.frame.payload.split(':')[1] === bracelet.serial_number) enqueue(item.frame);
            else setStatus('Пакет получен от другого браслета.');
          }
        }),
      );
      enqueue();
    } catch (reason) {
      if (current !== generation.current) return;
      if (retries > 0 && retries < 4) {
        timer.current = setTimeout(() => void connect(device, current, retries + 1), 2500 * retries);
      } else {
        setBusy(false);
        setStatus(reason instanceof Error ? reason.message : 'Связь потеряна. Запусти поиск снова.');
      }
    }
  }

  if (!show) return null;
  return (
    <View style={styles.card}>
      <Text style={styles.title}>Подключение браслета</Text>
      <Text style={styles.text}>{bracelet ? status : 'Сначала выбери браслет в аккаунте.'}</Text>
      {bracelet && <Text style={styles.note} selectable>Серийный номер · {bracelet.serial_number}</Text>}
      {pending > 0 && <Text style={styles.note}>В очереди синхронизации {pending}</Text>}
      {demo && <Text style={styles.note}>Демонстрационный пакет: {demo}. В историю не сохраняется.</Text>}
      <View style={styles.row}>
        <WellnessButton quiet title="Поиск Bluetooth" disabled={!bracelet || busy} onPress={() => void scan()} />
        <WellnessButton quiet title="Синхронизировать данные" disabled={!bracelet || busy} onPress={() => enqueue()} />
        <WellnessButton quiet title="Отключить" disabled={!bracelet} onPress={() => {
          disconnect(); setDevices([]); setDemo(''); setBusy(false); setStatus('Bluetooth отключён.');
        }} />
      </View>
      {devices.map((device) => <WellnessButton quiet key={device.id} title={device.name ?? 'SmartHealth Bracelet'} disabled={busy}
        onPress={() => { disconnect(); setBusy(true); void connect(device); }} />)}
      <WellnessButton quiet title="Разрешить геолокацию для SOS" onPress={() => {
        void Location.requestForegroundPermissionsAsync().then((result) => setStatus(result.granted
          ? 'Геолокация разрешена.' : 'Геолокация недоступна без разрешения.'))
          .catch(() => setStatus('Не удалось запросить геолокацию.'));
      }} />
      <Text style={styles.note}>Для получения SOS нужна подписанная прошивка и активное соединение.</Text>
    </View>
  );
}
