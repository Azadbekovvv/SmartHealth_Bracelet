import { useInterfaceLanguage } from '../interface-language'
import { useState } from 'react'
import type { FormEvent } from 'react'
import PasswordInput from './PasswordInput'

export default function PasswordRecovery({ apiUrl, initialEmail, onBack }: {
    apiUrl: string
    initialEmail: string
    onBack: (email: string, changed: boolean) => void
}) {
    const ui = useInterfaceLanguage()
    const [email, setEmail] = useState(initialEmail)
    const [code, setCode] = useState('')
    const [password, setPassword] = useState('')
    const [confirmation, setConfirmation] = useState('')
    const [phase, setPhase] = useState<'request' | 'reset'>('request')
    const [busy, setBusy] = useState(false)
    const [feedback, setFeedback] = useState('')
    const [error, setError] = useState('')

    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        if (busy) return
        setError('')
        if (phase === 'reset' && password !== confirmation) {
            setError('Пароли не совпадают.')
            return
        }
        setBusy(true)
        try {
            const requesting = phase === 'request'
            const response = await fetch(apiUrl + (requesting ? '/auth/forgot-password' : '/auth/reset-password'), {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(requesting ? { email: email.trim() } : {
                    email: email.trim(), code, new_password: password,
                }),
            })
            const body = await response.json().catch(() => null)
            if (!response.ok) {
                throw new Error(typeof body?.detail === 'string' ? body.detail : 'Проверь введённые данные.')
            }
            if (requesting) {
                setFeedback('Если аккаунт поддерживает восстановление, код отправлен. Введи его в течение 10 минут.')
                setPhase('reset')
            } else {
                onBack(email, true)
            }
        } catch (reason) {
            setError(reason instanceof TypeError ? 'Нет соединения с сервером.' : reason instanceof Error ? reason.message : 'Не удалось восстановить пароль.')
        } finally {
            setBusy(false)
        }
    }

    return (
        <>
            <h2>{ui.recover}</h2>
            <form onSubmit={submit}>
                <label htmlFor="recovery-email">Email</label>
                <input id="recovery-email" type="email" inputMode="email" autoComplete="email" value={email}
                    onChange={(event) => setEmail(event.target.value)} disabled={busy || phase === 'reset'} required />
                {phase === 'reset' && (
                    <>
                        <label htmlFor="recovery-code">{ui.t("Шестизначный код")}</label>
                        <input id="recovery-code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}"
                            value={code} maxLength={6} onChange={(event) => setCode(event.target.value)} disabled={busy} required />
                        <label htmlFor="recovery-password">{ui.t("Новый пароль")}</label>
                        <PasswordInput id="recovery-password" autoComplete="new-password" minLength={8} maxLength={128}
                            value={password} onChange={(event) => setPassword(event.target.value)} disabled={busy} required />
                        <label htmlFor="recovery-confirmation">Повтори пароль</label>
                        <PasswordInput id="recovery-confirmation" autoComplete="new-password" minLength={8} maxLength={128}
                            value={confirmation} onChange={(event) => setConfirmation(event.target.value)} disabled={busy} required />
                    </>
                )}
                {feedback && <p className="auth-success-message" role="status">{feedback}</p>}
                {error && <p className="error-message" role="alert">{ui.t(error)}</p>}
                <button type="submit" className="primary-button" disabled={busy}>
                    {busy ? 'Отправляем…' : phase === 'request' ? 'Отправить код' : 'Сменить пароль'}
                </button>
            </form>
            <div className="auth-switch">
                {phase === 'reset' && <button type="button" className="secondary-button" disabled={busy} onClick={() => {
                    setPhase('request')
                    setCode('')
                    setError('')
                    setFeedback('')
                }}>{ui.t("Запросить новый код")}</button>}
                <button type="button" className="secondary-button" disabled={busy} onClick={() => onBack(email, false)}>{ui.t("Ко входу")}</button>
            </div>
        </>
    )
}
