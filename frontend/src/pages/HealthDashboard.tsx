import { useEffect, useState } from 'react'
import type { CSSProperties } from 'react'
import { ArrowRight, Droplet, HeartPulse } from 'lucide-react'
import braceletArt from '../../../mobile/assets/images/bracelet-render.png'
import type { Api } from './WellnessPanel'

export type Device = { id: number; name: string; serial_number: string; last_seen_at: string | null; detached_at?: string | null }
export type Metric = 'heart_rate' | 'spo2'
type Period = 'day' | 'week' | 'month' | 'year'
type Sample = { value: number; time: string }
type Summary = {
  minimum: number | null; maximum: number | null; average: number | null; count: number
  time_zone: string; points: Sample[]; measurements: Sample[]
}
type Reading = { heart_rate: number | null; spo2: number | null; battery_level: number | null; measured_at: string }
const metrics = { heart_rate: { name: 'Пульс', unit: 'уд/мин', Icon: HeartPulse }, spo2: { name: 'Кислород', unit: '%', Icon: Droplet } } as const
const periods = { day: 'День', week: 'Неделя', month: 'Месяц', year: 'Год' } as const

function Chart({ summary, metric, period }: { summary: Summary; metric: Metric; period: Period }) {
  const [selected, setSelected] = useState<string>()
  const point = summary.points.find((item) => item.time === selected)
  const { unit } = metrics[metric]
  const min = summary.minimum ?? 0
  const max = summary.maximum ?? min
  if (!summary.points.length) return <p>Измерений за этот период пока нет.</p>
  const levels = summary.points.map(({ value }) => 112 - 12 - (max === min ? 0.65 : (value - min) / (max - min)) * 92)
  return <>
    <p>Средние значения · {unit} · {summary.time_zone}</p>
    <div className="sh-chart" data-metric={metric}>
      <div className="sh-chart-scale"><span>{max}</span><span>{min}</span></div>
      <div className="sh-chart-points" aria-label="Выбрать точку графика">
        <div className="sh-chart-plot" style={{ '--samples': summary.points.length } as CSSProperties}>
        <svg className="sh-chart-line" viewBox={`0 0 ${summary.points.length * 48} 112`} preserveAspectRatio="none" aria-hidden="true">
          <polyline points={levels.map((level, index) => `${index * 48 + 24},${level}`).join(' ')} />
        </svg>
        {summary.points.map((item, index) => {
          const label = period === 'day' ? item.time.slice(11, 16) : item.time.slice(5, 10)
          return <button type="button" key={item.time} aria-pressed={item.time === selected} aria-label={`${label} · ${item.value} ${unit}`} onClick={() => setSelected(item.time)}>
            <span style={{ top: levels[index] - 4 }} />
            <small>{label}</small>
          </button>
        })}
        </div>
      </div>
    </div>
    {point && <output>{point.time.replace('T', ' ').slice(0, 16)} · {point.value} {unit}</output>}
  </>
}

export function HealthDashboard({ api, device, openDevice, openHealth }: {
  api: Api; device?: Device; openDevice: () => void; openHealth: (metric: Metric) => void
}) {
  const [details, setDetails] = useState<{ id: number; latest?: Reading; trend?: Summary; error?: string }>()
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), 30000)
    return () => window.clearInterval(interval)
  }, [])
  useEffect(() => {
    if (!device) return
    let active = true
    void Promise.allSettled([
      api<Reading>(`/bracelets/${device.id}/measurements/latest`),
      api<Summary>(`/bracelets/${device.id}/health-summary`),
    ]).then(([latest, trend]) => {
      if (!active) return
      setDetails({ id: device.id, latest: latest.status === 'fulfilled' ? latest.value : undefined,
        trend: trend.status === 'fulfilled' ? trend.value : undefined,
        error: trend.status === 'rejected' ? 'Не удалось загрузить динамику.' : undefined })
    })
    return () => { active = false }
  }, [api, device])
  const data = details?.id === device?.id ? details : undefined
  const age = data?.latest ? now - Date.parse(data.latest.measured_at) : NaN
  const current = age >= 0 && age < 60 * 60 * 1000 ? data?.latest : undefined
  return <>
    <button type="button" className="sh-bracelet" onClick={openDevice}>
      <span><strong>{device?.name ?? 'SmartHealth Bracelet'}</strong><small>{device
        ? `Заряд ${data?.latest?.battery_level != null ? data.latest.battery_level + '%' : '—'} · ${device.last_seen_at
          ? 'Связь ' + new Date(device.last_seen_at).toLocaleString('ru-RU') : 'Ожидает синхронизации'}`
        : 'Подключить браслет'}</small></span>
      <img src={braceletArt} className="sh-bracelet-art" alt="" />
    </button>
    <div className="sh-metrics">
      {(['heart_rate', 'spo2'] as const).map((metric) => {
        const { name, unit, Icon } = metrics[metric]
        return <button type="button" className={`sh-metric ${metric}`} key={metric} disabled={!device} onClick={() => openHealth(metric)}>
          <Icon size={22} aria-hidden="true" /><span>{name}</span><strong>{current?.[metric] ?? '—'}</strong><small>{unit}</small>
        </button>
      })}
    </div>
    {data?.latest && !current && <p className="sh-summary">Последние показания доступны в истории здоровья.</p>}
    <section className="wellness-card">
      <h2>Динамика пульса</h2>
      {data?.trend ? <Chart summary={data.trend} metric="heart_rate" period="day" /> : <p>{device
        ? data?.error ?? 'Загружаем измерения…' : 'Подключи браслет для получения измерений.'}</p>}
      {device && <button type="button" className="secondary-button" onClick={() => openHealth('heart_rate')}>Подробная статистика <ArrowRight size={18} /></button>}
    </section>
  </>
}

export function HealthHistory({ api, device, initial }: { api: Api; device?: Device; initial: Metric }) {
  const [metric, setMetric] = useState<Metric>(initial)
  const [period, setPeriod] = useState<Period>('day')
  const [offset, setOffset] = useState(0)
  const [summary, setSummary] = useState<Summary>()
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    if (!device) return
    let active = true
    void api<Summary>(`/bracelets/${device.id}/health-summary?metric=${metric}&period=${period}&offset=${offset}`).then((value) => {
      if (active) setSummary(value)
    }).catch((reason: unknown) => { if (active) setError(reason instanceof Error ? reason.message : 'Не удалось загрузить данные.') })
    return () => { active = false }
  }, [api, device, metric, period, offset, retry])
  function reset() { setSummary(undefined); setError('') }
  return <>
    <h1>История здоровья</h1>
    <section className="wellness-card">
      {!device && <p>Для просмотра истории выбери браслет.</p>}
      <div className="wellness-tabs">{(['heart_rate', 'spo2'] as const).map((id) => <button type="button" key={id} className="secondary-button"
        aria-pressed={metric === id} onClick={() => { if (metric !== id) { reset(); setOffset(0); setMetric(id) } }}>{metrics[id].name}</button>)}</div>
      <div className="wellness-tabs">{(Object.entries(periods) as [Period, string][]).map(([id, label]) => <button type="button" key={id} className="secondary-button"
        aria-pressed={period === id} onClick={() => { if (period !== id) { reset(); setOffset(0); setPeriod(id) } }}>{label}</button>)}</div>
      {error && <><p role="alert">{error}</p><button type="button" className="secondary-button" onClick={() => { reset(); setRetry(retry + 1) }}>Повторить</button></>}
      {device && !summary && !error && <p role="status">Загружаем историю…</p>}
      {summary && <>
        <Chart key={metric + period} summary={summary} metric={metric} period={period} />
        {summary.count > 0 && <p>Мин. {summary.minimum} · Макс. {summary.maximum} · Среднее {summary.average} {metrics[metric].unit}</p>}
        <h2>Измерения · {summary.count}</h2>
        {summary.measurements.map((item, index) => <p key={item.time + index}>{new Date(item.time).toLocaleString('ru-RU', { timeZone: summary.time_zone })} · {item.value} {metrics[metric].unit}</p>)}
        <div className="wellness-tabs">
          {offset > 0 && <button type="button" className="secondary-button" onClick={() => { reset(); setOffset(offset - 50) }}>Предыдущие 50</button>}
          {offset + 50 < summary.count && <button type="button" className="secondary-button" onClick={() => { reset(); setOffset(offset + 50) }}>Следующие 50</button>}
        </div>
      </>}
    </section>
  </>
}
