import { useEffect, useRef, useState } from 'react'
import { loadGoogleIdentity } from '../googleIdentity'

export const GOOGLE_CLIENT_ID: string | undefined = import.meta.env.VITE_GOOGLE_WEB_CLIENT_ID

type Props = {
    apiUrl: string
    token?: string
    password?: string
    onToken?: (jwt: string) => Promise<void>
    onLinked?: () => void
}

export default function GoogleButton({ apiUrl, token, password, onToken, onLinked }: Props) {
    const button = useRef<HTMLDivElement>(null)
    const callbacks = useRef({ password, onToken, onLinked })
    const [attempt, setAttempt] = useState(0)
    const [error, setError] = useState('')
    const [complete, setComplete] = useState(false)

    useEffect(() => {
        callbacks.current = { password, onToken, onLinked }
    }, [password, onToken, onLinked])

    useEffect(() => {
        const clientId = GOOGLE_CLIENT_ID
        if (!clientId || complete || !button.current) return
        const element = button.current
        const controller = new AbortController()
        const headers: Record<string, string> = { 'Content-Type': 'application/json' }
        if (token) headers.Authorization = 'Bearer ' + token
        const endpoint = apiUrl + '/auth/google' + (token ? '/link' : '')
        const fail = (reason: unknown) => {
            if (!controller.signal.aborted) {
                setError(reason instanceof Error ? reason.message : 'Ошибка входа через Google.')
            }
        }
        const read = async (response: Response) => {
            const body = await response.json().catch(() => null)
            if (!response.ok) {
                throw new Error(typeof body?.detail === 'string' ? body.detail : 'Google временно недоступен.')
            }
            return body
        }

        void (async () => {
            try {
                const response = await fetch(endpoint + '/challenge', {
                    method: 'POST', headers, signal: controller.signal,
                })
                const { nonce } = await read(response)
                const google = await loadGoogleIdentity()
                if (controller.signal.aborted || typeof nonce !== 'string') return
                google.initialize({
                    client_id: clientId,
                    nonce,
                    callback: ({ credential }) => {
                        if (controller.signal.aborted) return
                        element.replaceChildren()
                        void (async () => {
                            const current = callbacks.current
                            const body = await read(await fetch(endpoint, {
                                method: 'POST', headers, signal: controller.signal,
                                body: JSON.stringify({ id_token: credential, nonce, password: token ? current.password : undefined }),
                            }))
                            if (controller.signal.aborted) return
                            if (token) {
                                setComplete(true)
                                current.onLinked?.()
                            } else if (typeof body?.access_token === 'string') {
                                await current.onToken?.(body.access_token)
                            } else {
                                throw new Error('Сервер не вернул JWT SmartHealth.')
                            }
                        })().catch(fail)
                    },
                })
                google.renderButton(element, { type: 'standard', theme: 'outline', size: 'large', text: 'continue_with' })
            } catch (reason) {
                fail(reason)
            }
        })()
        const refresh = window.setTimeout(() => setAttempt((value) => value + 1), 4 * 60 * 1000)
        return () => {
            controller.abort()
            window.clearTimeout(refresh)
            element.replaceChildren()
        }
    }, [apiUrl, token, attempt, complete])

    return (
        <div className="google-auth">
            <div ref={button} />
            {complete && <p role="status">Google привязан.</p>}
            {error && (
                <div role="alert">
                    <p>{error}</p>
                    <button type="button" className="secondary-button" onClick={() => {
                        setError('')
                        setAttempt((value) => value + 1)
                    }}>
                        Повторить
                    </button>
                </div>
            )}
        </div>
    )
}
