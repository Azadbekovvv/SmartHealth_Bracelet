type GoogleIdentity = {
    initialize(options: { client_id: string; nonce: string; callback: (value: { credential: string }) => void }): void
    renderButton(element: HTMLElement, options: { type: 'standard'; theme: 'outline'; size: 'large'; text: 'continue_with' }): void
}

export function loadGoogleIdentity(): Promise<GoogleIdentity> {
    const win = window as Window & { google?: { accounts: { id: GoogleIdentity } } }
    if (win.google) return Promise.resolve(win.google.accounts.id)
    const source = 'https://accounts.google.com/gsi/client'
    return new Promise((resolve, reject) => {
        let script = document.querySelector<HTMLScriptElement>('script[src="' + source + '"]')
        const load = () => win.google ? resolve(win.google.accounts.id) : reject(new Error('Google недоступен.'))
        const fail = () => {
            script?.remove()
            reject(new Error('Не удалось загрузить вход через Google.'))
        }
        if (!script) {
            script = document.createElement('script')
            script.src = source
            script.async = true
            script.addEventListener('load', load, { once: true })
            script.addEventListener('error', fail, { once: true })
            document.head.appendChild(script)
        } else {
            script.addEventListener('load', load, { once: true })
            script.addEventListener('error', fail, { once: true })
        }
    })
}
