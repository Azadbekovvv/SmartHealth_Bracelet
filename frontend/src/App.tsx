import { useInterfaceLanguage } from './interface-language'
import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Activity, Check, Eye, EyeOff, LockKeyhole, Mail, ShieldCheck } from 'lucide-react'
import braceletArt from "./assets/bracelet-render.png";
import './App.css'
import BraceletsPage from './pages/BraceletsPage'
import GoogleButton, { GOOGLE_CLIENT_ID } from './pages/GoogleButton'
import PasswordRecovery from './pages/PasswordRecovery'

const API_URL = (
  import.meta.env.VITE_API_BASE_URL ||
  (import.meta.env.DEV
    ? 'http://127.0.0.1:8085'
    : window.location.origin)
).replace(/\/$/, '')

type User = {
  id: number
  name: string
  email: string
}

function App() {
  const ui = useInterfaceLanguage()
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [user, setUser] = useState<User | null>(null)
  const [accessToken, setAccessToken] = useState('')
  const [recovering, setRecovering] = useState(false)
  const [linkPassword, setLinkPassword] = useState('')
  const [confirmationRequested, setConfirmationRequested] = useState(false)
  const [signupCode, setSignupCode] = useState('')
  const logout = useCallback(() => {
    setUser(null)
    setAccessToken('')
    setPassword('')
    setConfirmPassword('')
    setShowPassword(false)
    setError('')
    setSuccess('')
    setLinkPassword('')
    setMode('login')
  }, [])
  useEffect(() => {
    if (!accessToken) return
    try {
      const encoded = accessToken.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')
      const payload = JSON.parse(window.atob(encoded))
      if (typeof payload.exp !== 'number') return
      const timeout = window.setTimeout(() => {
        logout()
        setError('Сессия истекла. Войди снова.')
      }, Math.max(0, payload.exp * 1000 - Date.now()))
      return () => window.clearTimeout(timeout)
    } catch {
      return
    }
  }, [accessToken, logout])

  const isRegister = mode === 'register'

  function switchMode() {
    setMode((current) => (current === 'login' ? 'register' : 'login'))
    setPassword('')
    setConfirmPassword('')
    setShowPassword(false)
    setError('')
    setSuccess('')
    setConfirmationRequested(false)
    setSignupCode('')
  }

  async function applySession(token: string) {
    const profileResponse = await fetch(`${API_URL}/auth/me`, {
      headers: { Authorization: `Bearer ${token}` },
    })
    if (!profileResponse.ok) throw new Error('Не удалось получить профиль пользователя.')
    setUser(await profileResponse.json())
    setAccessToken(token)
    setPassword('')
    setConfirmPassword('')
    setShowPassword(false)
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    if (loading) return

    setError('')
    setSuccess('')

    if (isRegister) {
      if (!name.trim()) {
        setError('Введи имя.')
        return
      }

      if (password.length < 8) {
        setError('Пароль должен содержать минимум 8 символов.')
        return
      }

      if (password !== confirmPassword) {
        setError('Пароли не совпадают.')
        return
      }
    }

    setLoading(true)

    try {
      if (isRegister) {
        const endpoint = confirmationRequested ? '/auth/register/confirm' : '/auth/register'
        const response = await fetch(API_URL + endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(confirmationRequested
            ? { email: email.trim(), password, code: signupCode }
            : { name: name.trim(), email: email.trim(), password }),
        })

        if (!response.ok) {
          if (response.status === 422) {
            throw new Error(
              'Проверь имя, формат email и требования к паролю.',
            )
          }

          const body = await response.json().catch(() => null)

          throw new Error(
            typeof body?.detail === 'string'
              ? body.detail
              : `Ошибка регистрации. Код: ${response.status}`,
          )
        }

        if (!confirmationRequested && response.status === 202) {
          setConfirmationRequested(true)
          setSuccess('Если регистрация доступна, придёт код. Введи его в течение 10 минут.')
          return
        }
        setMode('login')
        setConfirmationRequested(false)
        setSignupCode('')
        setPassword('')
        setConfirmPassword('')
        setShowPassword(false)
        setSuccess('Аккаунт создан! Введи пароль, чтобы войти.')
        return
      }

      const response = await fetch(`${API_URL}/auth/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email: email.trim(),
          password,
        }),
      })

      if (!response.ok) {
        if (response.status === 401 || response.status === 400) {
          throw new Error('Неверный email или пароль.')
        }

        if (response.status === 422) {
          throw new Error('Проверь формат email и заполнение пароля.')
        }

        throw new Error(`Ошибка входа. Код: ${response.status}`)
      }

      const tokenData = await response.json()

      if (
        typeof tokenData.access_token !== 'string' ||
        !tokenData.access_token
      ) {
        throw new Error('Сервер не вернул токен доступа.')
      }

      await applySession(tokenData.access_token)
    } catch (err) {
      setError(
        err instanceof TypeError
          ? 'Нет соединения с API. Проверь запуск backend, адрес и настройку CORS.'
          : err instanceof Error
            ? err.message
            : 'Не удалось выполнить запрос.',
      )
    } finally {
      setLoading(false)
    }
  }

  if (user && accessToken) {
    return (
      <BraceletsPage
        token={accessToken}
        userName={user.name}
        onName={(name) => setUser((current) => current ? { ...current, name } : null)}
        accountPanel={GOOGLE_CLIENT_ID && (
          <details className="account-panel" onToggle={(event) => {
            if (!event.currentTarget.open) setLinkPassword('')
          }}>
            <summary>Привязать аккаунт Google</summary>
            <label htmlFor="link-password">Текущий пароль SmartHealth</label>
            <input id="link-password" type="password" autoComplete="current-password"
              value={linkPassword} onChange={(event) => setLinkPassword(event.target.value)} maxLength={128} />
            {linkPassword && (
              <GoogleButton apiUrl={API_URL} token={accessToken} password={linkPassword} />
            )}
          </details>
        )}
        onLogout={logout}
      />
    )
  }

  return (
    <main className="auth-page">
      <section className="brand-panel">
        <a className="brand" href="/">
          <span className="brand-icon">
            <Activity size={25} />
          </span>
          SmartHealth<span className="brand-dot">.</span>
        </a>

        <div className="brand-content">
          <span className="eyebrow">
            УМНЫЙ БРАСЛЕТ · ЛИЧНЫЙ КАБИНЕТ
          </span>

          <h1>
            Ближе,
            <br />
            даже на расстоянии.
          </h1>

          <p className="brand-description">
            Показатели браслета, местоположение и важные уведомления —
            в одном приложении.
          </p>

          <div className="feature-list">
            <span><Check size={16} aria-hidden="true" />Пульс и активность</span>
            <span><Check size={16} aria-hidden="true" />Безопасная зона</span>
            <span><Check size={16} aria-hidden="true" />История и уведомления</span>
          </div>
          <img className="brand-device" src={braceletArt} alt="" />
        </div>

        <p className="brand-footer">
          Технологии, которые помогают заботиться.
        </p>
      </section>

      <section className="form-panel">
        <div className="login-card">
          <span className="form-label">ЛИЧНЫЙ КАБИНЕТ</span>

          {recovering ? (
            <PasswordRecovery apiUrl={API_URL} initialEmail={email} onBack={(address, changed) => {
              setEmail(address)
              setRecovering(false)
              setError('')
              setSuccess(changed ? 'Пароль изменён. Войди с новым паролем.' : '')
            }} />
          ) : (
          <>
          <h2>
            {isRegister ? ui.signUp : ui.welcome}
          </h2>

          <p className="form-description">
            {isRegister
              ? 'Зарегистрируйся, чтобы управлять своими браслетами.'
              : 'Войди, чтобы открыть данные своих браслетов.'}
          </p>

          <form onSubmit={handleSubmit}>
            {isRegister && (
              <>
                <label htmlFor="name">Имя</label>
                <input
                  id="name"
                  type="text"
                  placeholder="Как тебя зовут?"
                  autoComplete="name"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  disabled={loading || confirmationRequested}
                  required
                />
              </>
            )}

            <label htmlFor="email">Email</label>
            <div className="auth-input-icon auth-email">
            <Mail size={17} aria-hidden="true" />
            <input
              id="email"
              type="email"
              placeholder="name@example.com"
              autoComplete="username"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              disabled={loading || confirmationRequested}
              required
            />
            </div>

            <label htmlFor="password">{ui.password}</label>
            <div className="password-field auth-input-icon">
              <LockKeyhole size={17} aria-hidden="true" />
              <input
                id="password"
                type={showPassword ? 'text' : 'password'}
                placeholder={
                  isRegister ? 'Минимум 8 символов' : 'Введи свой пароль'
                }
                autoComplete={
                  isRegister ? 'new-password' : 'current-password'
                }
                minLength={isRegister ? 8 : undefined}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                disabled={loading}
                required
              />

              <button
                className="password-toggle"
                type="button"
                aria-label={
                  showPassword ? ui.hidePassword : ui.showPassword
                }
                aria-pressed={showPassword}
                onClick={() => setShowPassword((current) => !current)}
                disabled={loading}
              >
                {showPassword ? <EyeOff size={20} /> : <Eye size={20} />}
              </button>
            </div>

            {isRegister && (
              <>
                <label htmlFor="confirm-password">
                  Повтори пароль
                </label>
                <input
                  id="confirm-password"
                  type={showPassword ? 'text' : 'password'}
                  placeholder={ui.t("Введи пароль ещё раз")}
                  autoComplete="new-password"
                  minLength={8}
                  value={confirmPassword}
                  onChange={(event) =>
                    setConfirmPassword(event.target.value)
                  }
                  disabled={loading}
                  required
                />
              </>
            )}

            {isRegister && confirmationRequested && (
              <>
                <label htmlFor="signup-code">{ui.t("Код из письма")}</label>
                <input id="signup-code" inputMode="numeric" autoComplete="one-time-code"
                  pattern="[0-9]{6}" maxLength={6} required value={signupCode}
                  onChange={(event) => setSignupCode(event.target.value)} disabled={loading} />
                <button className="secondary-button" type="button" disabled={loading} onClick={() => {
                  setConfirmationRequested(false)
                  setSignupCode('')
                  setSuccess('')
                  setError('')
                }}>{ui.t("Запросить новый код")}</button>
              </>
            )}

            {error && (
              <div className="error-message" role="alert">
                {error}
              </div>
            )}

            {success && (
              <div className="auth-success-message" role="status">
                {success}
              </div>
            )}

            <button
              className="primary-button"
              type="submit"
              disabled={loading}
            >
              {loading
                ? 'Отправляем…'
                : isRegister
                  ? confirmationRequested ? 'Подтвердить email' : 'Получить код регистрации'
                  : ui.signIn}
            </button>
          </form>

          {!isRegister && (
            <button className="secondary-button" type="button" disabled={loading} onClick={() => {
              setPassword('')
              setRecovering(true)
            }}>{ui.forgot}</button>
          )}
          {GOOGLE_CLIENT_ID && <GoogleButton apiUrl={API_URL} onToken={applySession} />}

          <div className="auth-switch">
            <span>
              {ui.t(isRegister ? 'Уже есть аккаунт?' : 'Нет аккаунта?')}
            </span>

            <button
              className="secondary-button"
              type="button"
              onClick={switchMode}
              disabled={loading}
            >
              {isRegister ? ui.signIn : ui.t('Зарегистрироваться')}
            </button>
          </div>

          <div className="privacy-note">
            <ShieldCheck size={19} />
            <span>
              {isRegister
                ? 'Используй пароль минимум из 8 символов.'
                : 'Войди с email и паролем своего аккаунта.'}
            </span>
          </div>
          </>
          )}
        </div>
      </section>
    </main>
  )
}

export default App
