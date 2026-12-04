import { interfaceLanguage, useInterfaceLanguage } from '../interface-language'
import { locateForAirQuality } from '../../../shared/air-quality-location'
import { useEffect, useState } from 'react'
import { Flame, Footprints, ShieldCheck, Star, Trophy } from 'lucide-react'
import ProgressRing from './ProgressRing'

export type Api = <T>(path: string, method?: string, data?: object, signal?: AbortSignal) => Promise<T>
type Steps = { day: string; steps: number; goal: number; goal_reached: boolean }
type Count = { total_steps: number; days_recorded: number; days_goal_reached: number }
type Activity = {
    today: string; daily_goal: number; time_zone: string; current_streak: number; longest_streak: number
    week: Count; month: Count; history: Steps[]
}
type Air = { us_aqi: number; pm2_5: number; pm10: number; time: string; category: string; stale: boolean }
export type Appearance = 'light' | 'contrast'
type Preferences = { language: 'ru' | 'kk' | 'en'; theme?: Appearance; battery: boolean; connection: boolean; activity: boolean; measurement_alerts: boolean; sos: boolean }
type Account = { name: string; preferences: Preferences; has_password: boolean; google_linked: boolean }
type Contact = { id: number; name: string; email: string }
type Sos = { bracelet_id: number; event_id: string; received_at: string; latitude: number | null; longitude: number | null; deliveries: string[] }

const airLabels: Record<string, string> = {
    good: 'Хорошее', moderate: 'Умеренное', sensitive: 'Риск для чувствительных групп',
    unhealthy: 'Нездоровое', very_unhealthy: 'Очень нездоровое', hazardous: 'Опасное',
}
const preferenceLabels = {
    battery: 'Низкий заряд', connection: 'Потеря подключения', activity: 'Достижение цели',
    measurement_alerts: 'Правила показателей', sos: 'SOS',
} as const
const deliveryLabels: Record<string, string> = {
    queued: 'В очереди', sending: 'Отправляется', submitted: 'Принято почтовым сервисом',
    failed: 'Ошибка отправки', unknown: 'Сервис не подтвердил отправку',
    not_configured: 'Канал не настроен', contact_removed: 'Контакт удалён',
}

const formatDate = (time: string) => new Date(time).toLocaleString()
const fail = (reason: unknown) => reason instanceof Error ? reason.message : 'Не удалось выполнить запрос.'

export function ActivityPanel({ api }: { api: Api }) {
    const ui = useInterfaceLanguage()
    const [activity, setActivity] = useState<Activity>()
    const [goal, setGoal] = useState('10000')
    const [zone, setZone] = useState('UTC')
    const [error, setError] = useState('')
    const [busy, setBusy] = useState(true)
    const [period, setPeriod] = useState(7)
    useEffect(() => {
        let active = true
        void api<Activity>('/activity').then((value) => {
            if (!active) return
            setActivity(value); setGoal(String(value.daily_goal)); setZone(value.time_zone)
        }).catch((reason: unknown) => { if (active) setError(fail(reason)) })
            .finally(() => { if (active) setBusy(false) })
        return () => { active = false }
    }, [api])

    async function save() {
        setBusy(true); setError('')
        try {
            await api('/activity/settings', 'PUT', { daily_goal: Number(goal), time_zone: zone })
            setActivity(await api<Activity>('/activity'))
        } catch (reason) { setError(fail(reason)) } finally { setBusy(false) }
    }
    const today = activity?.history.find((entry) => entry.day === activity.today)
    const dayEnd = activity ? new Date(activity.today + 'T12:00:00Z') : null
    const calendar = dayEnd ? Array.from({ length: 30 }, (_, index) => {
        const day = new Date(dayEnd)
        day.setUTCDate(dayEnd.getUTCDate() - 29 + index)
        const key = day.toISOString().slice(0, 10)
        return { key, entry: activity?.history.find((record) => record.day === key) }
    }) : []
    const points = calendar.slice(-period)
    const maximum = Math.max(1, ...points.map(({ entry }) => entry?.steps ?? 0))
    const progress = Math.min(100, 100 * (today?.steps ?? 0) / (activity?.daily_goal ?? 10000))

    return (
        <section className="wellness-card">
            <ProgressRing progress={progress} label="Цель по шагам">
                <Footprints size={22} aria-hidden="true" /><strong>{today?.steps.toLocaleString() ?? '—'}</strong><span>{ui.t("шагов сегодня")}</span>
            </ProgressRing>
            <p>Дневная цель · {activity?.daily_goal.toLocaleString() ?? '10 000'} шагов</p>
            <p>История синхронизируется с поддерживаемого шагомера. В браузере счётчика нет.</p>
            {activity && (
                <>
                    <div className="sh-status-grid">
                        <div><Flame size={20} color="#FFAB58" aria-hidden="true" /><small>{ui.t("Серия")}</small><strong>{activity.current_streak} дн.</strong></div>
                        <div><Trophy size={20} color="#FFD16D" aria-hidden="true" /><small>{ui.t("Рекорд")}</small><strong>{activity.longest_streak} дн.</strong></div>
                        <div><Star size={20} color="#BB83FF" aria-hidden="true" /><small>{ui.t("Достижения за 30 дней")}</small><strong>{calendar.filter(({ entry }) => entry?.goal_reached).length}</strong></div>
                    </div>
                    <p>7 дней · {activity.week.total_steps.toLocaleString()} шагов. 30 дней · {activity.month.total_steps.toLocaleString()} шагов.</p>
                    <h3>{ui.t("График активности")}</h3>
                    <div className="wellness-tabs">{([[1, 'День'], [7, 'Неделя'], [30, 'Месяц']] as const).map(([days, label]) =>
                        <button key={days} type="button" className="secondary-button" aria-pressed={days === period} onClick={() => setPeriod(days)}>{ui.t(label)}</button>)}</div>
                    {points.some(({ entry }) => entry) ? <div className="sh-activity-bars" key={period}>
                        {points.map(({ key, entry }) => <span key={key} title={key + ' · ' + (entry?.steps ?? 'нет данных')}
                            data-empty={!entry} style={{ height: 4 + (entry?.steps ?? 0) / maximum * 76 }} />)}
                    </div> : <p>{ui.t("Шагов за этот период пока нет.")}</p>}
                    <h3>{ui.t("История шагов")}</h3>
                    {points.filter(({ entry }) => entry).reverse().map(({ key, entry }) => <p key={key}>{key} · {entry?.steps.toLocaleString()} шагов</p>)}
                    <h3>{ui.t("Календарь активности")}</h3>
                    <div className="activity-calendar" aria-label="Активность за последние 30 дней">
                        {calendar.map(({ key, entry }) => (
                            <span key={key} className={entry?.goal_reached ? 'reached' : ''}
                                title={key + ' · ' + (entry ? entry.steps + ' шагов' : 'нет данных')}>{key.slice(-2)}</span>
                        ))}
                    </div>
                    <form onSubmit={(event) => { event.preventDefault(); void save() }}>
                        <label>{ui.t("Цель на день")}<input type="number" min={1} max={100000} value={goal} onChange={(event) => setGoal(event.target.value)} required /></label>
                        <label>{ui.t("Часовой пояс")}<input value={zone} onChange={(event) => setZone(event.target.value)} required /></label>
                        <button type="button" className="secondary-button" onClick={() => setZone(Intl.DateTimeFormat().resolvedOptions().timeZone)}>{ui.t("Использовать часовой пояс устройства")}</button>
                        <button type="submit" className="secondary-button" disabled={busy}>{ui.t("Сохранить")}</button>
                    </form>
                </>
            )}
            {busy && <p role="status">{ui.t("Загрузка…")}</p>}
            {error && <p role="alert" className="error-message">{ui.t(error)}</p>}
        </section>
    )
}

export function AirPanel({ api }: { api: Api }) {
    const ui = useInterfaceLanguage()
    const [air, setAir] = useState<Air>()
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    async function load() {
        setBusy(true); setError('')
        try {
            const coords = await locateForAirQuality()
            setAir(await api('/air-quality', 'POST', {
                latitude: Math.round(coords.latitude * 10) / 10, longitude: Math.round(coords.longitude * 10) / 10,
            }))
        } catch (reason) { setError(fail(reason)) } finally { setBusy(false) }
    }
    return (
        <section className="wellness-card">
            <h2 className="sh-icon-heading"><ShieldCheck size={22} aria-hidden="true" />{ui.t("Качество воздуха")}</h2>
            {air ? (
                <>
                    <p><strong>US AQI {air.us_aqi} · {airLabels[air.category] ?? air.category}</strong></p>
                    <p>PM2.5 {air.pm2_5} мкг/м³ · PM10 {air.pm10} мкг/м³</p>
                    <p>{air.stale || error ? 'Последняя доступная оценка · ' : 'Обновлено · '}{formatDate(air.time)}</p>
                    {air.us_aqi > 100 && <p>Перед интенсивной нагрузкой на улице проверь рекомендации местной службы качества воздуха.</p>}
                </>
            ) : <p>{ui.t('Нет данных')}</p>}
            <p>Оценка наружного воздуха для приблизительного местоположения. Источник — <a href="https://open-meteo.com/en/docs/air-quality-api" target="_blank" rel="noreferrer">Open-Meteo / CAMS</a>.</p>
            <button type="button" className="secondary-button" disabled={busy} onClick={() => void load()}>
                {busy ? ui.loading : error ? ui.retry : air ? ui.t('Обновить') : ui.t('Разрешить геолокацию и обновить')}
            </button>
            {error && <p role="alert" className="error-message">{ui.t(error)}</p>}
        </section>
    )
}

export default function WellnessPanel({ api, onName, onTheme, onLogout }: {
    api: Api; onName: (name: string) => void; onTheme: (theme: Appearance) => void; onLogout: () => void
}) {
    const ui = useInterfaceLanguage()
    const [section, setSection] = useState<'settings' | 'sos'>('settings')
    const [account, setAccount] = useState<Account>()
    const [contacts, setContacts] = useState<Contact[]>([])
    const [events, setEvents] = useState<Sos[]>([])
    const [contactName, setContactName] = useState('')
    const [contactEmail, setContactEmail] = useState('')
    const [currentPassword, setCurrentPassword] = useState('')
    const [newPassword, setNewPassword] = useState('')
    const [notice, setNotice] = useState('')
    const [error, setError] = useState('')
    const [busy, setBusy] = useState(false)

    useEffect(() => {
        let active = true
        void api<Account>('/settings').then((value) => { if (active) setAccount(value) })
            .catch((reason: unknown) => { if (active) setError(fail(reason)) })
        return () => { active = false }
    }, [api])

    async function action(work: () => Promise<void>) {
        if (busy) return
        setBusy(true); setError(''); setNotice('')
        try { await work() } catch (reason) { setError(fail(reason)) } finally { setBusy(false) }
    }

    async function loadSos() {
        const [savedContacts, history] = await Promise.all([api<Contact[]>('/sos/contacts'), api<Sos[]>('/sos/events')])
        setContacts(savedContacts); setEvents(history)
    }

    const tabs = [['settings', ui.settings], ['sos', 'Экстренные контакты']] as const
    return (
        <>
            <nav className="wellness-tabs" aria-label="Разделы SmartHealth">
                {tabs.map(([id, text]) => (
                    <button key={id} type="button" className="secondary-button" aria-pressed={section === id}
                        onClick={() => { setSection(id); if (id === 'sos') void action(loadSos) }}>{text}</button>
                ))}
            </nav>
            {section === 'settings' && account && (
                <section className="wellness-card">
                    <h2>{ui.settings}</h2>
                    <p>{account.google_linked ? 'Аккаунт Google привязан.' : 'Аккаунт Google ещё не привязан.'}</p>
                    <form onSubmit={(event) => { event.preventDefault(); void action(async () => {
                        const updated = await api<Account>('/settings', 'PUT', { name: account.name, preferences: account.preferences })
                        setAccount(updated); onName(updated.name); onTheme(updated.preferences.theme ?? 'light'); interfaceLanguage.set(updated.preferences.language); setNotice('Настройки сохранены.')
                    }) }}>
                        <label>Имя <input value={account.name} maxLength={100} required onChange={(event) => setAccount({ ...account, name: event.target.value })} /></label>
                        <label>{ui.t('Язык интерфейса и ответов AI')}
                            <select value={account.preferences.language} onChange={(event) => setAccount({ ...account, preferences: {
                                ...account.preferences, language: event.target.value as Preferences['language'],
                            } })}><option value="ru">Русский</option><option value="kk">Қазақша</option><option value="en">English</option></select>
                        </label>
                        <label>{ui.t("Тема оформления")}<select value={account.preferences.theme ?? 'light'} onChange={(event) => setAccount({ ...account, preferences: {
                                ...account.preferences, theme: event.target.value as Appearance,
                            } })}><option value="light">{ui.t("Тёмная")}</option><option value="contrast">{ui.t("Повышенный контраст")}</option></select>
                        </label>
                        <fieldset>
                            <legend>Push-уведомления</legend>
                            {Object.entries(preferenceLabels).map(([key, label]) => {
                                const preference = key as keyof typeof preferenceLabels
                                return <label key={key}><input type="checkbox" checked={account.preferences[preference]}
                                    onChange={(event) => setAccount({ ...account, preferences: { ...account.preferences, [preference]: event.target.checked } })} /> {label}</label>
                            })}
                        </fieldset>
                        <button type="submit" disabled={busy} className="secondary-button">{ui.save}</button>
                    </form>
                    {account.has_password && (
                        <form onSubmit={(event) => { event.preventDefault(); void action(async () => {
                            await api('/settings/password', 'POST', { current_password: currentPassword, new_password: newPassword })
                            setCurrentPassword(''); setNewPassword(''); onLogout()
                        }) }}>
                            <label>{ui.t("Текущий пароль")}<input type="password" autoComplete="current-password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} required /></label>
                            <label>{ui.t("Новый пароль")}<input type="password" autoComplete="new-password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} minLength={8} maxLength={128} required /></label>
                            <button type="submit" disabled={busy} className="secondary-button">{ui.t("Сменить пароль")}</button>
                        </form>
                    )}
                </section>
            )}
            {section === 'sos' && (
                <section className="wellness-card">
                    <h2>{ui.t("Экстренные контакты")}</h2>
                    <p>Событие SOS приходит при нажатии физической кнопки браслета. Доставка зависит от связи и настройки канала.</p>
                    <form onSubmit={(event) => { event.preventDefault(); void action(async () => {
                        await api('/sos/contacts', 'POST', { name: contactName, email: contactEmail })
                        setContactName(''); setContactEmail(''); await loadSos()
                    }) }}>
                        <label>Имя контакта <input value={contactName} maxLength={100} required onChange={(event) => setContactName(event.target.value)} /></label>
                        <label>Email контакта <input type="email" value={contactEmail} required onChange={(event) => setContactEmail(event.target.value)} /></label>
                        <button type="submit" className="secondary-button" disabled={busy}>Добавить контакт</button>
                    </form>
                    {contacts.map((contact) => (
                        <p key={contact.id}>{contact.name} · {contact.email} <button type="button" className="secondary-button" disabled={busy}
                            onClick={() => void action(async () => { await api('/sos/contacts/' + contact.id, 'DELETE'); await loadSos() })}>{ui.t("Удалить")}</button></p>
                    ))}
                    <h3>История SOS</h3>
                    <button type="button" disabled={busy} className="secondary-button" onClick={() => void action(loadSos)}>{ui.t("Обновить")}</button>
                    {!events.length && <p>Событий пока нет.</p>}
                    {events.map((item) => (
                        <p key={item.bracelet_id + item.event_id}>{formatDate(item.received_at)} · {item.deliveries.length
                            ? item.deliveries.map((status) => deliveryLabels[status] ?? status).join(', ') : 'Экстренные контакты не настроены.'}</p>
                    ))}
                </section>
            )}
            {notice && <p role="status">{notice}</p>}
            {error && <p role="alert" className="error-message">{ui.t(error)}</p>}
        </>
    )
}
