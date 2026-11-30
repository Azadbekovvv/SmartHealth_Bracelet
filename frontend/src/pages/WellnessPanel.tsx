import { useEffect, useState } from 'react'

type Api = <T>(path: string, method?: string, data?: object) => Promise<T>
type Steps = { day: string; steps: number; goal: number; goal_reached: boolean }
type Count = { total_steps: number; days_recorded: number; days_goal_reached: number }
type Activity = {
    today: string; daily_goal: number; time_zone: string; current_streak: number; longest_streak: number
    week: Count; month: Count; history: Steps[]
}
type Air = { us_aqi: number; pm2_5: number; pm10: number; time: string; category: string; stale: boolean }
type Chat = { id: number; role: 'user' | 'assistant'; text: string }
type Preferences = { language: 'ru' | 'kk' | 'en'; battery: boolean; connection: boolean; activity: boolean; measurement_alerts: boolean; sos: boolean }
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

function ActivityPanel({ api }: { api: Api }) {
    const [activity, setActivity] = useState<Activity>()
    const [goal, setGoal] = useState('10000')
    const [zone, setZone] = useState('UTC')
    const [error, setError] = useState('')
    const [busy, setBusy] = useState(true)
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

    return (
        <section className="wellness-card">
            <h2>Активность</h2>
            <p>{today ? today.steps.toLocaleString() + ' шагов сегодня' : 'Данные шагомера ещё не синхронизированы.'}</p>
            <p>История синхронизируется с поддерживаемого шагомера. В браузере счётчика нет.</p>
            {activity && (
                <>
                    <p>{activity.current_streak > 0 ? '🔥 ' : ''}Серия {activity.current_streak} дн. · Рекорд {activity.longest_streak} дн.</p>
                    <p>7 дней · {activity.week.total_steps.toLocaleString()} шагов. 30 дней · {activity.month.total_steps.toLocaleString()} шагов.</p>
                    <div className="activity-calendar" aria-label="Активность за последние 30 дней">
                        {calendar.map(({ key, entry }) => (
                            <span key={key} className={entry?.goal_reached ? 'reached' : ''}
                                title={key + ' · ' + (entry ? entry.steps + ' шагов' : 'нет данных')}>{key.slice(-2)}</span>
                        ))}
                    </div>
                    <form onSubmit={(event) => { event.preventDefault(); void save() }}>
                        <label>Цель на день <input type="number" min={1} max={100000} value={goal} onChange={(event) => setGoal(event.target.value)} required /></label>
                        <label>Часовой пояс <input value={zone} onChange={(event) => setZone(event.target.value)} required /></label>
                        <button type="button" className="secondary-button" onClick={() => setZone(Intl.DateTimeFormat().resolvedOptions().timeZone)}>Использовать часовой пояс устройства</button>
                        <button type="submit" className="secondary-button" disabled={busy}>Сохранить</button>
                    </form>
                </>
            )}
            {busy && <p role="status">Загрузка…</p>}
            {error && <p role="alert" className="error-message">{error}</p>}
        </section>
    )
}

function AirPanel({ api }: { api: Api }) {
    const [air, setAir] = useState<Air>()
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    async function load() {
        setBusy(true); setError('')
        try {
            if (!navigator.geolocation) throw new Error('Геолокация недоступна в этом браузере.')
            const coords = await new Promise<GeolocationCoordinates>((resolve, reject) => {
                navigator.geolocation.getCurrentPosition(
                    (result) => resolve(result.coords),
                    () => reject(new Error('Разреши доступ к геолокации или повтори позже.')),
                    { maximumAge: 300000, timeout: 8000 },
                )
            })
            setAir(await api('/air-quality', 'POST', {
                latitude: Math.round(coords.latitude * 10) / 10, longitude: Math.round(coords.longitude * 10) / 10,
            }))
        } catch (reason) { setError(fail(reason)) } finally { setBusy(false) }
    }
    return (
        <section className="wellness-card">
            <h2>Качество воздуха</h2>
            {air && (
                <>
                    <p><strong>US AQI {air.us_aqi} · {airLabels[air.category]}</strong></p>
                    <p>PM2.5 {air.pm2_5} мкг/м³ · PM10 {air.pm10} мкг/м³</p>
                    <p>{air.stale || error ? 'Последняя доступная оценка · ' : 'Обновлено · '}{formatDate(air.time)}</p>
                    {air.us_aqi > 100 && <p>Перед интенсивной нагрузкой на улице проверь рекомендации местной службы качества воздуха.</p>}
                </>
            )}
            <p>Оценка наружного воздуха для приблизительного местоположения. Источник — <a href="https://open-meteo.com/en/docs/air-quality-api" target="_blank" rel="noreferrer">Open-Meteo / CAMS</a>.</p>
            <button type="button" className="secondary-button" disabled={busy} onClick={() => void load()}>
                {busy ? 'Загрузка…' : 'Разрешить геолокацию и обновить'}
            </button>
            {error && <p role="alert" className="error-message">{error}</p>}
        </section>
    )
}

function AssistantPanel({ api, language }: { api: Api; language: Preferences['language'] }) {
    const [history, setHistory] = useState<Chat[]>([])
    const [draft, setDraft] = useState('')
    const [busy, setBusy] = useState(true)
    const [mode, setMode] = useState('')
    const [error, setError] = useState('')
    useEffect(() => {
        let active = true
        void api<Chat[]>('/assistant/messages').then((value) => { if (active) setHistory(value) })
            .catch((reason: unknown) => { if (active) setError(fail(reason)) })
            .finally(() => { if (active) setBusy(false) })
        return () => { active = false }
    }, [api])
    async function send() {
        if (!draft.trim() || busy) return
        setBusy(true); setError('')
        try {
            const result = await api<{ messages: Chat[]; mode: string }>('/assistant/messages', 'POST', { text: draft.trim(), language })
            setHistory((current) => [...current, ...result.messages])
            setDraft('')
            setMode(result.mode === 'local_model' ? 'Локальная модель' : 'Справочный режим')
        } catch (reason) { setError(fail(reason)) } finally { setBusy(false) }
    }
    return (
        <section className="wellness-card">
            <h2>AI Assistant</h2>
            <p>Спроси о пульсе, SpO₂, шагах или AQI. Чат сохраняется в аккаунте. Используй общие вопросы без медицинских сведений.</p>
            {mode && <p role="status">{mode}</p>}
            <div className="assistant-history" role="log">
                {history.map((message) => (
                    <p key={message.id}><strong>{message.role === 'user' ? 'Ты' : 'SmartHealth'}</strong><br />{message.text}</p>
                ))}
            </div>
            <form onSubmit={(event) => { event.preventDefault(); void send() }}>
                <label>Сообщение <textarea value={draft} maxLength={600} onChange={(event) => setDraft(event.target.value)} required /></label>
                <button type="submit" className="secondary-button" disabled={busy}>{busy ? 'Загрузка…' : 'Отправить'}</button>
            </form>
            {error && <p role="alert" className="error-message">{error}</p>}
        </section>
    )
}

export default function WellnessPanel({ api, onName, onLogout }: { api: Api; onName: (name: string) => void; onLogout: () => void }) {
    const [section, setSection] = useState<'activity' | 'air' | 'assistant' | 'settings' | 'sos'>('activity')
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

    const tabs = [['activity', 'Шаги'], ['air', 'Воздух'], ['assistant', 'AI Assistant'], ['settings', 'Настройки'], ['sos', 'Экстренные контакты']] as const
    return (
        <>
            <nav className="wellness-tabs" aria-label="Разделы SmartHealth">
                {tabs.map(([id, text]) => (
                    <button key={id} type="button" className="secondary-button" aria-pressed={section === id}
                        onClick={() => { setSection(id); if (id === 'sos') void action(loadSos) }}>{text}</button>
                ))}
            </nav>
            {section === 'activity' && <ActivityPanel api={api} />}
            {section === 'air' && <AirPanel api={api} />}
            {section === 'assistant' && <AssistantPanel api={api} language={account?.preferences.language ?? 'ru'} />}
            {section === 'settings' && account && (
                <section className="wellness-card">
                    <h2>Настройки аккаунта</h2>
                    <p>{account.google_linked ? 'Аккаунт Google привязан.' : 'Аккаунт Google ещё не привязан.'}</p>
                    <form onSubmit={(event) => { event.preventDefault(); void action(async () => {
                        const updated = await api<Account>('/settings', 'PUT', { name: account.name, preferences: account.preferences })
                        setAccount(updated); onName(updated.name); setNotice('Настройки сохранены.')
                    }) }}>
                        <label>Имя <input value={account.name} maxLength={100} required onChange={(event) => setAccount({ ...account, name: event.target.value })} /></label>
                        <label>Язык ответов ассистента
                            <select value={account.preferences.language} onChange={(event) => setAccount({ ...account, preferences: {
                                ...account.preferences, language: event.target.value as Preferences['language'],
                            } })}><option value="ru">Русский</option><option value="kk">Қазақша</option><option value="en">English</option></select>
                        </label>
                        <fieldset>
                            <legend>Push-уведомления</legend>
                            {Object.entries(preferenceLabels).map(([key, label]) => {
                                const preference = key as keyof typeof preferenceLabels
                                return <label key={key}><input type="checkbox" checked={account.preferences[preference]}
                                    onChange={(event) => setAccount({ ...account, preferences: { ...account.preferences, [preference]: event.target.checked } })} /> {label}</label>
                            })}
                        </fieldset>
                        <button type="submit" disabled={busy} className="secondary-button">Сохранить</button>
                    </form>
                    {account.has_password && (
                        <form onSubmit={(event) => { event.preventDefault(); void action(async () => {
                            await api('/settings/password', 'POST', { current_password: currentPassword, new_password: newPassword })
                            setCurrentPassword(''); setNewPassword(''); onLogout()
                        }) }}>
                            <label>Текущий пароль <input type="password" autoComplete="current-password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} required /></label>
                            <label>Новый пароль <input type="password" autoComplete="new-password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} minLength={8} maxLength={128} required /></label>
                            <button type="submit" disabled={busy} className="secondary-button">Сменить пароль</button>
                        </form>
                    )}
                </section>
            )}
            {section === 'sos' && (
                <section className="wellness-card">
                    <h2>Экстренные контакты</h2>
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
                            onClick={() => void action(async () => { await api('/sos/contacts/' + contact.id, 'DELETE'); await loadSos() })}>Удалить</button></p>
                    ))}
                    <h3>История SOS</h3>
                    <button type="button" disabled={busy} className="secondary-button" onClick={() => void action(loadSos)}>Обновить</button>
                    {!events.length && <p>Событий пока нет.</p>}
                    {events.map((item) => (
                        <p key={item.bracelet_id + item.event_id}>{formatDate(item.received_at)} · {item.deliveries.length
                            ? item.deliveries.map((status) => deliveryLabels[status] ?? status).join(', ') : 'Экстренные контакты не настроены.'}</p>
                    ))}
                </section>
            )}
            {notice && <p role="status">{notice}</p>}
            {error && <p role="alert" className="error-message">{error}</p>}
        </>
    )
}
