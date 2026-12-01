import { useEffect, useState, useSyncExternalStore } from 'react'
import { Circle, CircleMarker, MapContainer, TileLayer, useMap, useMapEvents } from 'react-leaflet'
import 'leaflet/dist/leaflet.css'
import { browserCenter, createBrowserTracker } from '../../../shared/browser-geofencing'
import { emptyDraft, parseCoordinates, parseZone, readableError, zoneDraft } from '../../../shared/geofencing'
import type { Coordinates, Zone, ZoneApi, ZoneDraft, ZoneEvent } from '../../../shared/geofencing'

type Tracker = ReturnType<typeof createBrowserTracker>

function MapSelection({ point, onSelect }: { point?: Coordinates; onSelect: (value: Coordinates) => void }) {
  const map = useMap()
  useMapEvents({ click: ({ latlng }) => onSelect({ latitude: latlng.lat, longitude: map.wrapLatLng(latlng).lng }) })
  useEffect(() => {
    if (point && !map.getBounds().contains([point.latitude, point.longitude])) {
      map.panTo([point.latitude, point.longitude], { animate: false })
    }
  }, [map, point])
  return null
}

export default function SafeZonesPage({ api, tracker, onBack }: { api: ZoneApi; tracker: Tracker; onBack: () => void }) {
  const tracking = useSyncExternalStore(tracker.subscribe, tracker.getSnapshot)
  const [zones, setZones] = useState<Zone[]>([])
  const [events, setEvents] = useState<ZoneEvent[]>([])
  const [draft, setDraft] = useState<ZoneDraft>(emptyDraft)
  const [editing, setEditing] = useState<number>()
  const [confirmation, setConfirmation] = useState<number>()
  const [loading, setLoading] = useState(true)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [mapVisible, setMapVisible] = useState(false)
  const [older, setOlder] = useState(false)
  const point = parseCoordinates(draft)
  const radius = Number(draft.radius.replace(',', '.'))
  const center = point ?? { latitude: 48, longitude: 67 }

  useEffect(() => {
    let active = true
    void Promise.all([api<Zone[]>('/geofences'), api<ZoneEvent[]>('/geofences/events')]).then(([saved, history]) => {
      if (active) { setZones(saved); setEvents(history); setOlder(history.length === 50) }
    }).catch((reason: unknown) => { if (active) setError(readableError(reason)) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [api])

  async function action(work: () => Promise<void>) {
    if (pending) return
    setPending(true); setError('')
    try { await work() } catch (reason) { setError(readableError(reason)) } finally { setPending(false) }
  }
  function setPoint(value: Coordinates) {
    setDraft((current) => ({ ...current, latitude: value.latitude.toFixed(6), longitude: value.longitude.toFixed(6) }))
  }
  function showZone(zone?: Zone) {
    setDraft(zone ? zoneDraft(zone) : emptyDraft); setEditing(zone?.id); setConfirmation(undefined); setError('')
  }
  async function history(before?: number) {
    const rows = await api<ZoneEvent[]>('/geofences/events' + (before ? '?before=' + before : ''))
    setEvents((current) => before ? [...current, ...rows] : rows)
    setOlder(rows.length === 50)
  }

  return <>
    <div className="wellness-tabs"><button type="button" className="secondary-button" onClick={onBack}>Назад в профиль</button></div>
    <h1>Безопасные зоны</h1>
    {error && <p role="alert" className="error-message">{error}</p>}
    <section className="wellness-card">
      <h2>Отслеживание местоположения</h2>
      <p>{tracking.mode === 'off' ? 'Отслеживание выключено.' : 'Отслеживание включено, пока вкладка браузера видна.'}</p>
      <p>Включение на другом устройстве завершает текущий сеанс. Вибрация зависит от браузера и телефона.</p>
      {tracking.note && <p role="status">{tracking.note}</p>}
      <button type="button" className="secondary-button" disabled={tracking.busy || (tracking.mode === 'off' && !zones.some((zone) => zone.enabled))}
        onClick={() => tracking.mode === 'off' ? void tracker.start() : tracker.stop()}>
        {tracking.mode === 'off' ? 'Включить отслеживание' : 'Остановить отслеживание'}
      </button>
    </section>
    <section className="wellness-card">
      <h2>Мои зоны</h2>
      {loading ? <p role="status">Загружаем зоны…</p> : !zones.length && <p>Безопасных зон пока нет.</p>}
      {zones.map((zone) => <article key={zone.id} className="sh-item">
        <h3>{zone.name}</h3>
        <p>{zone.center_latitude.toFixed(5)}, {zone.center_longitude.toFixed(5)} · {zone.radius_m} м · {zone.enabled ? 'Включена' : 'Выключена'}</p>
        <div className="wellness-tabs">
          <button type="button" className="secondary-button" disabled={pending} onClick={() => { showZone(zone); setMapVisible(true) }}>Изменить зону</button>
          <button type="button" className="secondary-button" disabled={pending} onClick={() => {
            if (confirmation !== zone.id) { setConfirmation(zone.id); return }
            void action(async () => {
              await api('/geofences/' + zone.id, 'DELETE')
              setZones((current) => current.filter(({ id }) => id !== zone.id))
              if (editing === zone.id) showZone()
              setConfirmation(undefined)
            })
          }}>{confirmation === zone.id ? 'Подтвердить удаление зоны' : 'Удалить зону'}</button>
          {confirmation === zone.id && <button type="button" className="secondary-button" onClick={() => setConfirmation(undefined)}>Отмена</button>}
        </div>
      </article>)}
    </section>
    <section className="wellness-card">
      <h2>{editing === undefined ? 'Создать зону' : 'Редактирование зоны'}</h2>
      <form onSubmit={(event) => {
        event.preventDefault()
        void action(async () => {
          const exists = editing !== undefined
          const saved = await api<Zone>(exists ? '/geofences/' + editing : '/geofences', exists ? 'PUT' : 'POST', parseZone(draft))
          setZones((current) => exists ? current.map((zone) => zone.id === saved.id ? saved : zone) : [...current, saved])
          showZone()
        })
      }}>
        <label>Название зоны<input value={draft.name} maxLength={100} required onChange={(event) => setDraft({ ...draft, name: event.target.value })} /></label>
        <div className="sh-fields">
          <label>Широта<input value={draft.latitude} inputMode="decimal" onChange={(event) => setDraft({ ...draft, latitude: event.target.value })} /></label>
          <label>Долгота<input value={draft.longitude} inputMode="decimal" onChange={(event) => setDraft({ ...draft, longitude: event.target.value })} /></label>
          <label>Радиус, м<input value={draft.radius} inputMode="decimal" required onChange={(event) => setDraft({ ...draft, radius: event.target.value })} /></label>
        </div>
        <label className="sh-check"><input type="checkbox" checked={draft.enabled} onChange={(event) => setDraft({ ...draft, enabled: event.target.checked })} /> Зона включена</label>
        <div className="wellness-tabs">
          <button type="button" className="secondary-button" onClick={() => setMapVisible(!mapVisible)}>{mapVisible ? 'Скрыть карту' : 'Выбрать центр на карте'}</button>
          <button type="button" className="secondary-button" disabled={pending} onClick={() => void action(async () => setPoint(await browserCenter()))}>Моё местоположение</button>
        </div>
        {mapVisible && <MapContainer className="sh-zone-map" center={[center.latitude, center.longitude]} zoom={point ? 14 : 5} aria-label="Карта безопасной зоны">
          <TileLayer url="https://tile.openstreetmap.org/{z}/{x}/{y}.png" attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' />
          <MapSelection point={point} onSelect={setPoint} />
          {point && <>
            <CircleMarker center={[point.latitude, point.longitude]} radius={6} pathOptions={{ color: '#115E59' }} interactive={false} />
            {radius > 0 && radius <= 100000 && <Circle center={[point.latitude, point.longitude]} radius={radius}
              pathOptions={{ color: '#087F70', fillOpacity: 0.18 }} interactive={false} />}
          </>}
        </MapContainer>}
        <button className="primary-button" type="submit" disabled={pending}>Сохранить зону</button>
        {editing !== undefined && <button className="secondary-button" type="button" onClick={() => showZone()}>Отмена редактирования</button>}
      </form>
    </section>
    <section className="wellness-card">
      <h2>История входов и выходов</h2>
      {!events.length && !loading && <p>Подтверждённых событий пока нет.</p>}
      {events.map((item) => <p key={item.id}><strong>{item.transition === 'exit' ? 'Выход' : 'Вход'} · {item.zone_name}</strong> · {new Date(item.recorded_at).toLocaleString('ru-RU')}</p>)}
      <div className="wellness-tabs">
        <button type="button" className="secondary-button" disabled={pending} onClick={() => void action(() => history())}>Обновить историю</button>
        {older && <button type="button" className="secondary-button" disabled={pending} onClick={() => void action(() => history(events.at(-1)?.id))}>Более ранние события</button>}
      </div>
    </section>
  </>
}
