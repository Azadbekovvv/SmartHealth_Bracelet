import { interfaceLanguage, useInterfaceLanguage } from '../interface-language';
import { lazy, Suspense, useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { Activity, Bell, CalendarDays, ChevronRight, Footprints, HeartPulse, House, MapPin, Sparkles, UserRound, Watch, LogOut } from 'lucide-react'
import braceletArt from '../assets/bracelet-render.png'
import NotificationsPanel from './NotificationsPanel'
import AlertRulesPanel from './AlertRulesPanel'
import WellnessPanel, { ActivityPanel, AirPanel } from './WellnessPanel'
import type { Appearance } from './WellnessPanel'
import AssistantPage from './AssistantPage'
import AvatarPreview from './AvatarPreview'
import PlannerPanel from './PlannerPanel'
import { HealthDashboard, HealthHistory } from './HealthDashboard'
import type { Device, Metric } from './HealthDashboard'
import { createBrowserTracker } from '../../../shared/browser-geofencing'
import '../SmartHealth.css'

const MeasurementsPanel = lazy(() => import('./MeasurementsPanel'))
const LocationPanel = lazy(() => import('./LocationPanel'))
const SafeZonesPage = lazy(() => import('./SafeZonesPage'))

type View = 'home' | 'activity' | 'planner' | 'ai' | 'profile' | 'bracelet' | 'health' | 'notifications' | 'safe-zones'
const mainNav = [
    ['home', 'home', House], ['activity', 'activity', Footprints], ['planner', 'planner', CalendarDays],
    ['ai', 'AI', Sparkles], ['profile', 'profile', UserRound],
] as const

type Props = {
    token: string
    userName: string
    accountPanel?: ReactNode
    onName: (name: string) => void
    onLogout: () => void
}

const API_URL = (
    import.meta.env.VITE_API_BASE_URL ||
    (import.meta.env.DEV
        ? 'http://127.0.0.1:8085'
        : window.location.origin)
).replace(/\/$/, '')

export default function BraceletsPage({
    token,
    userName,
    accountPanel,
    onName,
    onLogout,
}: Props) {
    const [bracelets, setBracelets] = useState<Device[]>([])
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState('')
    const [reload, setReload] = useState(0)

    const [name, setName] = useState('')
    const [creating, setCreating] = useState(false)
    const [createError, setCreateError] = useState('')
    const [createdKey, setCreatedKey] = useState('')
    const [selectedBraceletId, setSelectedBraceletId] =
        useState<number | null>(null)
    const [view, setView] = useState<View>('home')
    const [visitedPlanner, setVisitedPlanner] = useState(false)
    const [unread, setUnread] = useState<number>()
    const [allowTestDevice, setAllowTestDevice] = useState(false)
    const [detachId, setDetachId] = useState<number>()
    const [detaching, setDetaching] = useState(false)
    const [metric, setMetric] = useState<Metric>('heart_rate')
    const [historyId, setHistoryId] = useState<number>()
    const [activity, setActivity] = useState<{ current_streak: number; longest_streak: number; month: { days_goal_reached: number } }>()
    const [hour, setHour] = useState(() => new Date().getHours())
    const ui = useInterfaceLanguage()
    const [theme, setTheme] = useState<Appearance>('light')

    const wellnessApi = useCallback(async <T,>(path: string, method = 'GET', data?: object, signal?: AbortSignal): Promise<T> => {
        const response = await fetch(API_URL + path, {
            method,
            headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
            body: data ? JSON.stringify(data) : undefined,
            signal,
        })
        if (response.status === 401) {
            onLogout()
            throw new Error('Сессия истекла. Войди снова.')
        }
        if (response.status === 204) return undefined as T
        const body = await response.json().catch(() => null)
        if (!response.ok) throw Object.assign(new Error(typeof body?.detail === 'string' ? body.detail : 'Не удалось выполнить запрос.'), { status: response.status })
        return body as T
    }, [token, onLogout])
    const zoneTracker = useMemo(() => createBrowserTracker(wellnessApi), [wellnessApi])
    const tracking = useSyncExternalStore(zoneTracker.subscribe, zoneTracker.getSnapshot)
    useEffect(() => () => zoneTracker.stop(), [zoneTracker])

    useEffect(() => {
        let active = true
        void wellnessApi<{ preferences: { theme?: Appearance; language?: string } }>('/settings')
            .then(({ preferences }) => { if (active) { setTheme(preferences.theme ?? 'light'); interfaceLanguage.set(preferences.language) } }).catch(() => {})
        return () => { active = false }
    }, [wellnessApi])

    useEffect(() => {
        if (view !== 'home') return
        let active = true
        void wellnessApi<{ count: number }>('/notifications/unread-count?exclude_spo2=true')
            .then(({ count }) => { if (active) setUnread(count) }).catch(() => {})
        return () => { active = false }
    }, [wellnessApi, view])

    useEffect(() => {
        let active = true
        if (view === 'bracelet') void wellnessApi<{ test_creation: boolean }>('/bracelets/capabilities')
            .then(({ test_creation }) => { if (active) setAllowTestDevice(test_creation) }).catch(() => {})
        if (view === 'profile') void wellnessApi<typeof activity>('/activity')
            .then((result) => { if (active) setActivity(result) }).catch(() => {})
        return () => { active = false }
    }, [wellnessApi, view])

    useEffect(() => {
        const controller = new AbortController()

        async function loadBracelets() {
            setLoading(true)
            setError('')

            try {
                const response = await fetch(`${API_URL}/bracelets`, {
                    headers: {
                        Authorization: `Bearer ${token}`,
                    },
                    signal: controller.signal,
                })

                if (response.status === 401) {
                    onLogout()
                    return
                }

                if (!response.ok) {
                    throw new Error(
                        `Не удалось загрузить браслеты: ${response.status}`,
                    )
                }

                const data: Device[] = await response.json()

                if (!Array.isArray(data)) {
                    throw new Error('Сервер вернул неожиданный формат данных.')
                }

                if (!controller.signal.aborted) {
                    setBracelets(data)
                }
            } catch (err) {
                if (controller.signal.aborted) return

                setError(
                    err instanceof TypeError
                        ? 'Нет соединения с сервером.'
                        : err instanceof Error
                            ? err.message
                            : 'Ошибка загрузки.',
                )
            } finally {
                if (!controller.signal.aborted) {
                    setLoading(false)
                }
            }
        }

        void loadBracelets()

        return () => controller.abort()
    }, [token, reload, onLogout])

    async function handleCreate(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()

        if (creating) return

        const cleanName = name.trim()

        if (!cleanName) {
            setCreateError('Введи название браслета.')
            return
        }

        setCreating(true)
        setCreateError('')
        setCreatedKey('')

        try {
            const response = await fetch(`${API_URL}/bracelets`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${token}`,
                },
                body: JSON.stringify({
                    name: cleanName,
                }),
            })

            if (!response.ok) {
                if (response.status === 401) {
                    throw new Error('Сеанс истёк. Войди снова.')
                }

                if (response.status === 422) {
                    throw new Error('Название не соответствует требованиям API.')
                }

                throw new Error(
                    `Не удалось создать браслет: ${response.status}`,
                )
            }

            const bracelet = await response.json()

            if (typeof bracelet.device_key === 'string') {
                setCreatedKey(bracelet.device_key)
            }

            setName('')
            setReload((value) => value + 1)
        } catch (err) {
            setCreateError(
                err instanceof TypeError
                    ? 'Нет соединения с сервером. Обнови список перед повторной отправкой: браслет мог сохраниться.'
                    : err instanceof Error
                        ? err.message
                        : 'Ошибка создания браслета.',
            )
        } finally {
            setCreating(false)
        }
    }

    function show(section: View) {
        setView(section)
        if (section === 'home') setHour(new Date().getHours())
        if (section === 'planner') setVisitedPlanner(true)
        window.scrollTo(0, 0)
    }
    function showHistory(nextMetric: Metric, id?: number) {
        setMetric(nextMetric); setHistoryId(id); show('health')
    }
    async function detach(id: number) {
        if (detaching) return
        if (detachId !== id) { setDetachId(id); return }
        setDetaching(true); setCreateError('')
        try { await wellnessApi('/bracelets/' + id + '/detach', 'POST'); setDetachId(undefined); setReload(reload + 1) }
        catch (reason) { setCreateError(reason instanceof Error ? reason.message : 'Не удалось отвязать устройство.') }
        finally { setDetaching(false) }
    }
    const activeDevice = bracelets.find((device) => !device.detached_at)
    const greeting = hour < 6 ? 'Доброй ночи' : hour < 12 ? 'Доброе утро' : hour < 18 ? 'Добрый день' : 'Добрый вечер'

    return (
        <div className="dashboard sh-app" data-theme={theme} data-view={view}>
            <nav className="sh-nav" aria-label={ui.t('Основная навигация')}>
                {mainNav.map(([id, label, Icon]) => <button key={id} type="button" aria-current={view === id ? 'page' : undefined}
                    onClick={() => show(id)}><Icon size={22} aria-hidden="true" /><span>{label === "AI" ? label : ui[label]}</span></button>)}
            </nav>
            <header className="dashboard-header">
                <div className="dashboard-brand">
                    <Activity size={25} />
                    <strong>SmartHealth</strong>
                </div>

                <button
                    className="secondary-button sh-bell"
                    type="button"
                    onClick={() => show('notifications')}
                    aria-label={unread ? `${ui.notifications}, ${ui.unread} ${unread}` : ui.notifications}
                >
                    <Bell size={22} aria-hidden="true" />
                    {!!unread && unread}
                </button>
            </header>

            <main className="dashboard-content">
                {!!tracking.exits.length && <div className="wellness-card" role="alert">
                    {tracking.exits.map((event) => <p key={event.id}>Выход из безопасной зоны «{event.zone_name}»</p>)}
                    <button className="secondary-button" type="button" onClick={zoneTracker.dismiss}>Закрыть</button>
                </div>}
                {view === 'home' && <>
                    <h1>{ui.t(greeting)}, {userName}!</h1>
                    {loading ? <p role="status">{ui.t("Загружаем аккаунт…")}</p> : error ? <p role="alert" className="error-message">{ui.t(error)}</p>
                        : <HealthDashboard api={wellnessApi} device={activeDevice} openDevice={() => show('bracelet')} openHealth={(value) => showHistory(value)} />}
                    <AirPanel api={wellnessApi} />
                </>}
                {view === 'activity' && <><h1>{ui.activity}</h1><ActivityPanel api={wellnessApi} /></>}
                {visitedPlanner && <div hidden={view !== 'planner'} className="sh-section"><PlannerPanel api={wellnessApi} /></div>}
                {view === 'ai' && <AssistantPage api={wellnessApi} />}
                {view === 'profile' && <>
                    <h1>{ui.profile}</h1>
                    <section className="wellness-card">
                        <AvatarPreview initials={userName.trim().slice(0, 1).toUpperCase()} />
                        <h2>{userName}</h2>
                        {activity && <p>Серия {activity.current_streak} дн. · Рекорд {activity.longest_streak} дн. · Целей за месяц {activity.month.days_goal_reached}</p>}
                        <div className="sh-profile-links">
                            {([
                                ['Мой браслет', Watch, () => show('bracelet')],
                                ['История здоровья', HeartPulse, () => showHistory('heart_rate')],
                                ['Активность и достижения', Footprints, () => show('activity')],
                                ['Уведомления', Bell, () => show('notifications')],
                                ['Безопасные зоны', MapPin, () => show('safe-zones')],
                            ] as const).map(([label, Icon, action]) => <button key={label} className="secondary-button" type="button" onClick={action}>
                                <Icon size={18} aria-hidden="true" />{ui.t(label)}<ChevronRight size={17} aria-hidden="true" />
                            </button>)}
                        </div>
                        <details><summary>Помощь и о приложении</summary><p>SmartHealth 2.0. Для BLE и биометрии используй мобильное приложение.</p></details>
                        {accountPanel}
                    </section>
                    <WellnessPanel api={wellnessApi} onName={onName} onTheme={setTheme} onLogout={onLogout} />
                    <button className="secondary-button" type="button" onClick={onLogout}><LogOut size={18} />{ui.t("Выйти")}</button>
                </>}
                {view === 'health' && <HealthHistory api={wellnessApi} initial={metric}
                    device={historyId ? bracelets.find((device) => device.id === historyId) : activeDevice ?? bracelets[0]} />}
                {view === 'notifications' && <NotificationsPanel token={token} />}
                {view === 'safe-zones' && <Suspense fallback={<p role="status">Загружаем безопасные зоны…</p>}>
                    <SafeZonesPage api={wellnessApi} tracker={zoneTracker} onBack={() => show('profile')} />
                </Suspense>}
                {view === 'bracelet' && <>
                <div className="section-heading">
                    <h1>{ui.t("Мой браслет")}</h1>

                    <button
                        className="secondary-button"
                        type="button"
                        onClick={() => setReload((value) => value + 1)}
                        disabled={loading}
                    >
                        {loading ? 'Загрузка…' : 'Обновить'}
                    </button>
                </div>
                <div className="sh-device-hero"><img src={braceletArt} className="sh-bracelet-art" alt="" /></div>

                {allowTestDevice && <form
                    className="create-bracelet-form"
                    onSubmit={handleCreate}
                >
                    <label htmlFor="bracelet-name">
                        Название тестовой записи
                    </label>

                    <input
                        id="bracelet-name"
                        placeholder="Например, браслет ребёнка"
                        value={name}
                        onChange={(event) => setName(event.target.value)}
                        maxLength={100}
                        disabled={creating}
                        required
                    />

                    <button
                        className="primary-button"
                        type="submit"
                        disabled={creating || !name.trim()}
                    >
                        {creating ? 'Создаём…' : 'Создать тестовую запись'}
                    </button>

                    {createError && (
                        <div className="error-message" role="alert">
                            {createError}
                        </div>
                    )}
                </form>}

                {createdKey && (
                    <section
                        className="device-key-box"
                        aria-label="Ключ нового браслета"
                    >
                        <strong>Браслет создан</strong>

                        <p>
                            Сохрани ключ устройства в безопасном месте.
                            Он нужен для передачи показаний от браслета.
                            Не отправляй его в чат или GitHub.
                        </p>

                        <code>{createdKey}</code>

                        <button
                            className="secondary-button"
                            type="button"
                            onClick={() => setCreatedKey('')}
                        >
                            Я сохранил ключ — скрыть
                        </button>
                    </section>
                )}

                {loading && (
                    <p role="status">Загружаем устройства…</p>
                )}

                {error && (
                    <div className="error-message" role="alert">
                        {error}
                    </div>
                )}

                {!loading && !error && bracelets.length === 0 && (
                    <div className="bracelet-card">
                        <Watch size={30} />
                        <h3>{ui.t("Браслетов пока нет")}</h3>
                        <p>У этого аккаунта ещё нет привязанных устройств.</p>
                        <p>Bluetooth и синхронизация доступны в нативном приложении с зарегистрированным устройством SmartHealth.</p>
                    </div>
                )}

                {!loading && !error && (
                    <div className="bracelets-grid">
                        {bracelets.map((bracelet) => (
                            <article
                                className="bracelet-card"
                                key={bracelet.id}
                            >
                                <span className="success-icon">
                                    <Watch size={27} />
                                </span>

                                <h2>{bracelet.name}</h2>
                                <p>{bracelet.detached_at ? 'Устройство отвязано. История доступна.' : 'Bluetooth доступен в мобильном приложении.'}</p>

                                <p>
                                    Серийный номер: {bracelet.serial_number}
                                </p>

                                <p>ID устройства: {bracelet.id}</p>

                                <button
                                    className="secondary-button"
                                    type="button"
                                    aria-expanded={selectedBraceletId === bracelet.id}
                                    onClick={() => {
                                        setSelectedBraceletId((current) =>
                                            current === bracelet.id ? null : bracelet.id,
                                        )
                                    }}
                                >
                                    {selectedBraceletId === bracelet.id
                                        ? 'Скрыть показатели'
                                        : 'Показатели'}
                                </button>

                                {selectedBraceletId === bracelet.id && (
                                    <Suspense fallback={<p role="status">Загружаем данные браслета…</p>}>
                                        <MeasurementsPanel
                                            braceletId={bracelet.id}
                                            token={token}
                                        />

                                        <LocationPanel
                                            braceletId={bracelet.id}
                                            token={token}
                                        />
                                        <AlertRulesPanel
                                            braceletId={bracelet.id}
                                            token={token}
                                        />
                                    </Suspense>
                                )}

                                <button className="secondary-button" type="button" onClick={() => showHistory('heart_rate', bracelet.id)}>{ui.t("История здоровья")}</button>
                                {!bracelet.detached_at && <div className="wellness-tabs">
                                    <button className="secondary-button" type="button" disabled={detaching} onClick={() => void detach(bracelet.id)}>
                                        {detachId === bracelet.id ? 'Подтвердить отвязку' : 'Отвязать устройство'}
                                    </button>
                                    {detachId === bracelet.id && <button className="secondary-button" type="button" onClick={() => setDetachId(undefined)}>{ui.t("Отмена")}</button>}
                                </div>}

                                <div className="last-seen">
                                    Последняя связь:
                                    <br />

                                    {bracelet.last_seen_at
                                        ? new Date(
                                            bracelet.last_seen_at,
                                        ).toLocaleString('ru-RU')
                                        : 'Данных пока нет'}
                                </div>
                            </article>
                        ))}
                    </div>
                )}
                {!allowTestDevice && createError && <p role="alert" className="error-message">{createError}</p>}
                </>}
            </main>
        </div>
    )
}
