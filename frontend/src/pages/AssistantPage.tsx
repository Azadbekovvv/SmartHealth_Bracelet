import { useEffect, useRef, useState } from 'react'
import { Sparkles } from 'lucide-react'
import { localDictation, supportsLocalDictation } from '../../../shared/on-device-speech'
import type { Api } from './WellnessPanel'

type Language = 'ru' | 'kk' | 'en'
type Message = { id: number; role: 'user' | 'assistant'; text: string }
type Chat = { id: number; title: string }
type Capabilities = { private_text: boolean; gemini_demo: boolean }
const strings = {
  ru: { hello: 'Привет! Что хочешь узнать?', send: 'Отправить', ask: 'Напиши вопрос', prompts: ['Что означает SpO₂?', 'Что такое AQI?'], reference: 'Справочный режим' },
  kk: { hello: 'Сәлем! Не білгің келеді?', send: 'Жіберу', ask: 'Сұрағыңды жаз', prompts: ['SpO₂ нені білдіреді?', 'AQI деген не?'], reference: 'Анықтамалық режим' },
  en: { hello: 'Hi! What would you like to know?', send: 'Send', ask: 'Write a question', prompts: ['What does SpO₂ mean?', 'What is AQI?'], reference: 'Reference mode' },
}
const failure = (reason: unknown) => reason instanceof Error ? reason.message : 'Не удалось выполнить запрос.'

export default function AssistantPage({ api }: { api: Api }) {
  const [language, setLanguage] = useState<Language>('ru')
  const [threads, setThreads] = useState<Chat[]>([])
  const [thread, setThread] = useState(0)
  const [capabilities, setCapabilities] = useState<Capabilities>()
  const [history, setHistory] = useState<Message[]>([])
  const [title, setTitle] = useState('')
  const [draft, setDraft] = useState('')
  const [loading, setLoading] = useState(true)
  const [sending, setSending] = useState(false)
  const [editing, setEditing] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [mode, setMode] = useState('')
  const [error, setError] = useState('')
  const [consent, setConsent] = useState(false)
  const [demo, setDemo] = useState('')
  const [demoBusy, setDemoBusy] = useState(false)
  const [retry, setRetry] = useState(0)
  const [listening, setListening] = useState(false)
  const request = useRef<AbortController>(null)
  const microphone = useRef<AbortController>(null)
  const localeChanged = useRef(false)
  const path = thread ? '/assistant/chats/' + thread + '/messages' : '/assistant/messages'
  const text = strings[language]
  useEffect(() => {
    let active = true
    void api<Chat[]>('/assistant/chats').then((rows) => { if (active) setThreads(rows) }).catch((reason: unknown) => { if (active) setError(failure(reason)) })
    void api<Capabilities>('/assistant/capabilities').then((result) => { if (active) setCapabilities(result) }).catch(() => {})
    void api<{ preferences: { language: Language } }>('/settings').then(({ preferences }) => {
      if (active && !localeChanged.current && Object.hasOwn(strings, preferences.language)) setLanguage(preferences.language)
    }).catch(() => {})
    return () => { active = false; request.current?.abort(); microphone.current?.abort() }
  }, [api])
  useEffect(() => {
    let active = true
    void api<Message[]>(path).then((rows) => { if (active) setHistory(rows) })
      .catch((reason: unknown) => { if (active) setError(failure(reason)) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [api, path, retry])

  function select(id: number) {
    if (thread === id) return
    request.current?.abort()
    setThread(id); setHistory([]); setLoading(true); setDraft(''); setTitle(''); setMode(''); setError(''); setConfirm(false)
  }
  async function edit(rename: boolean) {
    if (!title.trim() || editing) return
    setEditing(true); setError('')
    try {
      const item = await api<Chat>(rename ? '/assistant/chats/' + thread : '/assistant/chats', rename ? 'PATCH' : 'POST', { title })
      setThreads((current) => rename ? current.map((row) => row.id === item.id ? item : row) : [item, ...current])
      if (!rename) select(item.id)
      setTitle('')
    } catch (reason) { setError(failure(reason)) } finally { setEditing(false) }
  }
  async function remove() {
    if (!confirm) { setConfirm(true); return }
    setEditing(true)
    try { await api('/assistant/chats/' + thread, 'DELETE'); setThreads((current) => current.filter((chat) => chat.id !== thread)); select(0) }
    catch (reason) { setError(failure(reason)) } finally { setEditing(false) }
  }
  async function send() {
    if (!draft.trim() || request.current || loading) return
    const controller = new AbortController()
    request.current = controller
    setSending(true); setError('')
    try {
      const result = await api<{ messages: Message[]; mode: string }>(path, 'POST', { text: draft.trim(), language }, controller.signal)
      if (controller.signal.aborted) return
      setHistory((rows) => [...rows, ...result.messages]); setDraft((current) => current === draft ? '' : current); setMode(result.mode)
    } catch (reason) { if (!controller.signal.aborted) setError(failure(reason)) }
    finally { request.current = null; setSending(false) }
  }
  async function startDemo(topic: string) {
    setDemo(''); setDemoBusy(true); setError('')
    try { setDemo((await api<{ text: string }>('/assistant/gemini-demo', 'POST', { topic, language, consent: true })).text) }
    catch (reason) { setError(failure(reason)) } finally { setDemoBusy(false) }
  }
  async function dictate() {
    if (microphone.current) { microphone.current.abort(); microphone.current = null; setListening(false); return }
    const controller = new AbortController()
    microphone.current = controller
    setListening(true); setError('')
    const end = () => {
      if (microphone.current !== controller) return
      microphone.current = null; setListening(false)
    }
    try {
      await localDictation(language, {
        onText: (content) => setDraft((prefix) => (prefix ? prefix + ' ' + content : content).slice(0, 600)),
        onError: () => setError('Не удалось распознать речь локально. Проверь доступ к микрофону.'),
        onEnd: end,
      }, controller.signal)
    } catch (reason) { if (!controller.signal.aborted) setError(failure(reason)); end() }
  }
  return <>
    <h1>AI Assistant</h1>
    <section className="wellness-card sh-ai">
      <div className="sh-orb" aria-hidden="true"><Sparkles size={40} /></div>
      <h2>{text.hello}</h2>
      <div className="wellness-tabs">
        {([['ru', 'Русский'], ['kk', 'Қазақша'], ['en', 'English']] as const).map(([id, label]) => <button key={id} type="button" className="secondary-button"
          aria-pressed={id === language} onClick={() => { localeChanged.current = true; setLanguage(id) }}>{label}</button>)}
      </div>
      <p role="status">{mode === 'local_text' || (thread > 0 && capabilities?.private_text && !mode) ? 'Текстовая модель на сервере SmartHealth'
        : mode === 'local_model' ? 'Тему выбрала локальная модель. Ответ из справочника.' : text.reference}</p>
      <div className="wellness-tabs">{text.prompts.map((prompt) => <button key={prompt} type="button" className="secondary-button" onClick={() => setDraft(prompt)}>{prompt}</button>)}</div>
    </section>
    <section className="wellness-card">
      <h2>Мои чаты</h2>
      <label>Открыть чат<select value={thread} disabled={editing} onChange={(event) => select(Number(event.target.value))}>
        <option value={0}>Прежняя история</option>
        {threads.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
      </select></label>
      <label>Название чата<input value={title} maxLength={100} onChange={(event) => setTitle(event.target.value)} /></label>
      <div className="wellness-tabs">
        <button type="button" className="secondary-button" disabled={!title.trim() || editing} onClick={() => void edit(false)}>Новый чат</button>
        {thread > 0 && <>
          <button type="button" className="secondary-button" disabled={!title.trim() || editing} onClick={() => void edit(true)}>Переименовать</button>
          <button type="button" className="secondary-button" disabled={editing || sending} onClick={() => void remove()}>{confirm ? 'Подтвердить удаление' : 'Удалить чат'}</button>
          {confirm && <button type="button" className="secondary-button" onClick={() => setConfirm(false)}>Отмена</button>}
        </>}
      </div>
    </section>
    <section className="wellness-card">
      {error && <p className="error-message" role="alert">{error} <button type="button" className="secondary-button"
        onClick={() => { setError(''); setLoading(true); setRetry(retry + 1) }}>Обновить историю</button></p>}
      {loading && <p role="status">Загружаем историю…</p>}
      <div className="assistant-history" role="log">{history.map((item) => <p key={item.id} data-role={item.role}><strong>{item.role === 'user' ? 'Ты' : 'SmartHealth'}</strong><br />{item.text}</p>)}</div>
      {sending && <p className="sh-ai-wait" role="status"><Sparkles size={17} aria-hidden="true" />Готовим ответ…</p>}
      <form onSubmit={(event) => { event.preventDefault(); void send() }}>
        <label>{text.ask}<textarea required value={draft} onChange={(event) => setDraft(event.target.value)} maxLength={600} /></label>
        <div className="wellness-tabs">
          <button className="primary-button" disabled={loading || sending || !draft.trim()}>{sending ? 'Готовим ответ…' : text.send}</button>
          {supportsLocalDictation() && <button type="button" className="secondary-button" aria-pressed={listening}
            onClick={() => void dictate()}>{listening ? 'Остановить диктовку' : 'Продиктовать вопрос'}</button>}
          {sending && <button type="button" className="secondary-button" onClick={() => request.current?.abort()}>Остановить</button>}
        </div>
      </form>
    </section>
    {capabilities?.gemini_demo && <section className="wellness-card">
      <h2>Тест Gemini Live</h2>
      <p>Google получит только выбранный пример и язык. Здесь доступна транскрипция ответа.</p>
      <label className="sh-check"><input type="checkbox" disabled={demoBusy} checked={consent} onChange={(event) => { setConsent(event.target.checked); setDemo('') }} /> Разрешить отправку примера</label>
      {consent && <div className="wellness-tabs">
        {([['study', 'Учёба'], ['focus', 'Фокус'], ['code', 'Программирование']] as const).map(([id, label]) => <button key={id} type="button"
          className="secondary-button" disabled={demoBusy} onClick={() => void startDemo(id)}>{label}</button>)}
      </div>}
      {demoBusy && <p role="status">Gemini готовит ответ…</p>}
      {demo && <p>{demo}</p>}
    </section>}
  </>
}
