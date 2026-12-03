import { palette } from '../smarthealth-theme';
import { useMemo, useState } from 'react';
import { Image } from 'expo-image';
import { Linking, PanResponder, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import type { Coordinates } from '../../../shared/geofencing';
import { WellnessButton, wellnessStyles as styles } from './wellness-ui';

const tile = 256;
const height = 282;
const defaultCenter: Coordinates = { latitude: 48, longitude: 67 };
const mercatorLimit = 85.05112878;

function worldPoint(point: Coordinates, zoom: number) {
  const world = tile * 2 ** zoom;
  const latitude = Math.min(mercatorLimit, Math.max(-mercatorLimit, point.latitude));
  const sine = Math.sin(latitude * Math.PI / 180);
  return { x: world * (point.longitude + 180) / 360, y: world * (0.5 - Math.log((1 + sine) / (1 - sine)) / (4 * Math.PI)) };
}

function earthPoint(x: number, y: number, zoom: number): Coordinates {
  const world = tile * 2 ** zoom;
  const ratio = Math.min(1, Math.max(0, y / world));
  return { longitude: ((x / world % 1 + 1) % 1) * 360 - 180, latitude: Math.atan(Math.sinh(Math.PI * (1 - 2 * ratio))) * 180 / Math.PI };
}

export default function ZoneMap({ point, radius, onSelect }: { point?: Coordinates; radius: number; onSelect: (point: Coordinates) => void }) {
  const [manualCenter, setCenter] = useState<Coordinates>();
  const [zoom, setZoom] = useState(point ? 14 : 5);
  const [width, setWidth] = useState(0);
  const center = manualCenter ?? point ?? defaultCenter;
  const world = worldPoint(center, zoom);
  const left = world.x - width / 2;
  const top = world.y - height / 2;
  const count = 2 ** zoom;
  const tiles = [];
  for (let x = Math.floor(left / tile); width > 0 && x <= Math.floor((left + width) / tile); x++) {
    for (let y = Math.max(0, Math.floor(top / tile)); y < count && y <= Math.floor((top + height) / tile); y++) {
      const column = (x % count + count) % count;
      tiles.push({ key: x + ':' + y, x: x * tile - left, y: y * tile - top,
        uri: `https://tile.openstreetmap.org/${zoom}/${column}/${y}.png` });
    }
  }
  const selected = point && worldPoint(point, zoom);
  const offset = selected ? selected.x - world.x : 0;
  const worldWidth = tile * count;
  const x = width / 2 + ((offset + worldWidth / 2) % worldWidth + worldWidth) % worldWidth - worldWidth / 2;
  const y = selected ? selected.y - top : 0;
  const metersPerPixel = (2 * Math.PI * 6371000 * Math.cos((point?.latitude ?? 0) * Math.PI / 180)) / worldWidth;
  const pixels = Number.isFinite(radius) && radius > 0 && radius <= 100000 ? Math.min(8000, radius / Math.max(0.01, metersPerPixel)) : 0;
  const pan = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_, state) => Math.abs(state.dx) + Math.abs(state.dy) > 8,
    onPanResponderRelease: (_, state) => setCenter(earthPoint(world.x - state.dx, world.y - state.dy, zoom)),
  }), [world.x, world.y, zoom]);
  return <View style={{ gap: 8 }}>
    <View accessibilityLabel="Карта безопасной зоны" onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      style={mapStyles.frame} {...pan.panHandlers}>
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        {tiles.map((entry) => <Image key={zoom + ':' + entry.key}
          source={Platform.OS === 'web' ? { uri: entry.uri } : { uri: entry.uri, headers: { 'User-Agent': 'SmartHealth-Bracelet/2.0' } }}
          cachePolicy="disk" style={{ position: 'absolute', left: entry.x, top: entry.y, width: tile, height: tile, opacity: 0.53 }} />)}
        <View style={[StyleSheet.absoluteFill, { backgroundColor: '#10252D66' }]} />
        {selected && <>
          {!!pixels && <View style={[mapStyles.circle, { width: pixels * 2, height: pixels * 2, borderRadius: pixels, left: x - pixels, top: y - pixels }]} />}
          <View style={[mapStyles.marker, { left: x - 5, top: y - 5 }]} />
        </>}
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel="Выбрать точку на карте" style={StyleSheet.absoluteFill}
        onPress={({ nativeEvent: event }) => onSelect(earthPoint(left + event.locationX, top + event.locationY, zoom))} />
    </View>
    <Text style={styles.note} accessibilityRole="link" onPress={() => void Linking.openURL('https://www.openstreetmap.org/copyright')}>© OpenStreetMap</Text>
    <View style={styles.row}>
      <WellnessButton quiet title="Приблизить" disabled={zoom >= 18} onPress={() => setZoom(zoom + 1)} />
      <WellnessButton quiet title="Отдалить" disabled={zoom <= 3} onPress={() => setZoom(zoom - 1)} />
      <WellnessButton quiet title="Выбрать центр карты" onPress={() => onSelect(center)} />
      {point && <WellnessButton quiet title="Показать зону" onPress={() => setCenter(point)} />}
    </View>
  </View>;
}

const mapStyles = StyleSheet.create({
  frame: { height, borderRadius: 16, overflow: 'hidden', backgroundColor: palette.surface },
  circle: { position: 'absolute', borderColor: palette.accent, borderWidth: 2, backgroundColor: '#087F7033' },
  marker: { position: 'absolute', borderRadius: 5, width: 10, height: 10, backgroundColor: palette.accent, borderColor: palette.text, borderWidth: 2 },
});
