
import { interfaceLanguage, useLanguageCode } from '../interface-language'
import { useEffect, useRef, useState } from 'react'
import { Sparkles } from 'lucide-react'
import { localDictation, supportsLocalDictation } from '../../../shared/on-device-speech'
import { getInterfaceText } from '../../../shared/interface-language'
import type { Api } from './WellnessPanel'
import { delivered, messageBlocks } from '../../../shared/assistant-presentation'
import type { Message } from '../../../shared/assistant-presentation'

type Language = 'ru' | 'kk' | 'en'
type Chat = { id: number; title: string }
type Capabilities = {
  private_text: boolean
  cloud_text: boolean
  gemini_demo: boolean
}

const strings = {
  ru: {
    hello: 'Персональный AI-ассистент',
    send: 'Отправить',
    ask: 'Напиши вопрос',
    reference: 'AI-модель недоступна',
    retry: 'Повторить отправку',
    pending: 'Готовим ответ…',
  },
  kk: {
    hello: 'Жеке AI көмекшісі',
    send: 'Жіберу',
    ask: 'Сұрағыңды жаз',
    reference: 'AI моделі қолжетімсіз',
    retry: 'Қайта жіберу',
    pending: 'Жауап дайындалуда…',
  },
  en: {
    hello: 'Personal AI assistant',
    send: 'Send',
    ask: 'Write a question',
    reference: 'AI model is unavailable',
    retry: 'Retry message',
    pending: 'Preparing a reply…',
  },
}

const failure = (reason: unknown) =>
  reason instanceof Error
    ? reason.message
    : 'Не удалось выполнить запрос.'

export default function AssistantPage({ api }: { api: Api }) {
  const savedLanguage = useLanguageCode()
  const [choice, setChoice] = useState<{
    base: Language
    language: Language
  }>()

  const language =
    choice?.base === savedLanguage
      ? choice.language
      : savedLanguage

  const [savingLanguage, setSavingLanguage] = useState(false)
  const [languageError, setLanguageError] = useState(false)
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
  const [sendFailed, setSendFailed] = useState(false)

  const [consent, setConsent] = useState(false)
  const [cloudConsent, setCloudConsent] = useState(false)

  const [demo, setDemo] = useState('')
  const [demoBusy, setDemoBusy] = useState(false)
  const [retry, setRetry] = useState(0)
  const [listening, setListening] = useState(false)

  const request = useRef<AbortController>(null)
  const microphone = useRef<AbortController>(null)
  const conversation = useRef<HTMLDivElement>(null)

  const path = thread
    ? '/assistant/chats/' + thread + '/messages'
    : '/assistant/messages'

  const text = strings[language]
  const { t } = getInterfaceText(language)

  async function chooseLanguage(next: Language) {
    if (savingLanguage || next === savedLanguage) {
      if (next === savedLanguage && !savingLanguage) {
        setChoice(undefined)
        setLanguageError(false)
      }
      return
    }

    setChoice({ base: savedLanguage, language: next })
    setSavingLanguage(true)
    setLanguageError(false)

    try {
      const { language } = await api<{ language: Language }>(
        '/settings/language',
        'PATCH',
        { language: next }
      )
      interfaceLanguage.set(language)
    } catch {
      setLanguageError(true)
    } finally {
      setSavingLanguage(false)
    }
  }

  useEffect(() => {
    let active = true

    void api<Chat[]>('/assistant/chats')
      .then((rows) => {
        if (active) setThreads(rows)
      })
      .catch((reason: unknown) => {
        if (active) setError(failure(reason))
      })

    void api<Capabilities>('/assistant/capabilities')
      .then((result) => {
        if (active) setCapabilities(result)
      })
      .catch(() => {})

    return () => {
      active = false
      request.current?.abort()
      microphone.current?.abort()
    }
  }, [api])

  useEffect(() => {
    let active = true

    void api<Message[]>(path)
      .then((rows) => {
        if (active) setHistory(rows)
      })
      .catch((reason: unknown) => {
        if (active) setError(failure(reason))
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
    }
  }, [api, path, retry])

  useEffect(() => {
    const log = conversation.current
    if (log) log.scrollTop = log.scrollHeight
  }, [history, sending])

  function select(id: number) {
    if (thread === id) return

    request.current?.abort()

    setThread(id)
    setHistory([])
    setLoading(true)
    setDraft('')
    setTitle('')
    setMode('')
    setError('')
    setSendFailed(false)
    setConfirm(false)
  }

  async function edit(rename: boolean) {
    if (!title.trim() || editing) return

    setEditing(true)
    setError('')

    try {
      const item = await api<Chat>(
        rename
          ? '/assistant/chats/' + thread
          : '/assistant/chats',
        rename ? 'PATCH' : 'POST',
        { title }
      )

      setThreads((current) =>
        rename
          ? current.map((row) =>
              row.id === item.id ? item : row
            )
          : [item, ...current]
      )

      if (!rename) select(item.id)
      setTitle('')
    } catch (reason) {
      setError(failure(reason))
    } finally {
      setEditing(false)
    }
  }

  async function remove() {
    if (!confirm) {
      setConfirm(true)
      return
    }

    setEditing(true)

    try {
      await api('/assistant/chats/' + thread, 'DELETE')

      setThreads((current) =>
        current.filter((chat) => chat.id !== thread)
      )

      select(0)
    } catch (reason) {
      setError(failure(reason))
    } finally {
      setEditing(false)
    }
  }

  async function send() {
    const question = draft.trim()

    if (!question || request.current || loading) return

    const controller = new AbortController()
    request.current = controller

    setSending(true)
    setError('')
    setSendFailed(false)

    let chatId = thread

    const anchor = thread
      ? history.at(-1)?.id ?? null
      : null

    try {
      const available = await api<Capabilities>(
        '/assistant/capabilities',
        'GET',
        undefined,
        controller.signal
      )

      if (controller.signal.aborted) return

      setCapabilities(available)

      if (!available.private_text && !available.cloud_text) {
        setError(text.reference)
        setSendFailed(true)
        return
      }

      if (available.cloud_text && !cloudConsent) {
        setError(
          'Разрешите отправку вопроса и истории чата в Google Gemini.'
        )
        setSendFailed(true)
        return
      }

      if (!chatId) {
        const created = await api<Chat>(
          '/assistant/chats',
          'POST',
          { title: question.slice(0, 70) },
          controller.signal
        )

        if (controller.signal.aborted) return

        chatId = created.id

        setThreads((current) => [created, ...current])
      }

      const result = await api<{
        messages: Message[]
        mode: string
      }>(
        '/assistant/chats/' + chatId + '/messages',
        'POST',
        {
          text: question,
          language,
          generate: true,
          cloud_consent:
            available.cloud_text && cloudConsent,
          after_id: anchor,
        },
        controller.signal
      )

      if (controller.signal.aborted) return

      if (thread !== chatId) {
        setThread(chatId)
        setHistory([])
      }

      setHistory((rows) => [
        ...rows.filter(
          (row) =>
            !result.messages.some(
              (item) => item.id === row.id
            )
        ),
        ...result.messages,
      ])

      setDraft((current) =>
        current === draft ? '' : current
      )

      setMode(result.mode)
    } catch (reason) {
      if (controller.signal.aborted) return

      if (chatId) {
        const rows = await api<Message[]>(
          '/assistant/chats/' + chatId + '/messages',
          'GET',
          undefined,
          controller.signal
        ).catch(() => undefined)

        if (controller.signal.aborted) return

        if (thread !== chatId) {
          setThread(chatId)
          setHistory([])
        }

        if (rows) {
          setHistory(rows)

          if (delivered(rows, anchor, question)) {
            setDraft((current) =>
              current === draft ? '' : current
            )
            return
          }
        }
      }

      setError(failure(reason))
      setSendFailed(true)
    } finally {
      request.current = null
      setSending(false)
    }
  }

  async function startDemo(topic: string) {
    setDemo('')
    setDemoBusy(true)
    setError('')

    try {
      const result = await api<{ text: string }>(
        '/assistant/gemini-demo',
        'POST',
        {
          topic,
          language,
          consent: true,
        }
      )

      setDemo(result.text)
    } catch (reason) {
      setError(failure(reason))
    } finally {
      setDemoBusy(false)
    }
  }

  async function dictate() {
    if (microphone.current) {
      microphone.current.abort()
      microphone.current = null
      setListening(false)
      return
    }

    const controller = new AbortController()

    microphone.current = controller
    setListening(true)
    setError('')

    const end = () => {
      if (microphone.current !== controller) return

      microphone.current = null
      setListening(false)
    }

    try {
      await localDictation(
        language,
        {
          onText: (content) =>
            setDraft((prefix) =>
              (
                prefix
                  ? prefix + ' ' + content
                  : content
              ).slice(0, 600)
            ),
          onError: () =>
            setError(
              'Не удалось распознать речь локально. Проверь доступ к микрофону.'
            ),
          onEnd: end,
        },
        controller.signal
      )
    } catch (reason) {
      if (!controller.signal.aborted) {
        setError(failure(reason))
      }

      end()
    }
  }

  return (
    <>
      <h1>SmartHealth AI</h1>

      <section className="wellness-card sh-ai">
        <div className="sh-orb" aria-hidden="true">
          <Sparkles size={40} />
        </div>

        <h2>{text.hello}</h2>

        <div className="wellness-tabs">
          {(
            [
              ['ru', 'Русский'],
              ['kk', 'Қазақша'],
              ['en', 'English'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className="secondary-button"
              disabled={savingLanguage}
              aria-pressed={id === language}
              onClick={() => void chooseLanguage(id)}
            >
              {label}
            </button>
          ))}
        </div>

        {languageError && (
          <p role="status">
            {t(
              'Язык применён в чате. Сохранить настройку не удалось.'
            )}
          </p>
        )}

        <p role="status">
          {mode === 'cloud_text' ||
          (capabilities?.cloud_text && !mode)
            ? 'Google Gemini AI'
            : mode === 'local_text' ||
                (capabilities?.private_text && !mode)
              ? t(
                  'Текстовая модель на сервере SmartHealth'
                )
              : mode === 'local_model'
                ? t(
                    'Тему выбрала локальная модель. Ответ из справочника.'
                  )
                : text.reference}
        </p>
      </section>

      <section className="wellness-card">
        <h2>{t('Мои чаты')}</h2>

        <label>
          {t('Открыть чат')}

          <select
            value={thread}
            disabled={editing}
            onChange={(event) =>
              select(Number(event.target.value))
            }
          >
            <option value={0}>
              {t('Прежняя история')}
            </option>

            {threads.map((item) => (
              <option key={item.id} value={item.id}>
                {item.title}
              </option>
            ))}
          </select>
        </label>

        <label>
          {t('Название чата')}

          <input
            value={title}
            maxLength={100}
            onChange={(event) =>
              setTitle(event.target.value)
            }
          />
        </label>

        <div className="wellness-tabs">
          <button
            type="button"
            className="secondary-button"
            disabled={!title.trim() || editing}
            onClick={() => void edit(false)}
          >
            {t('Новый чат')}
          </button>

          {thread > 0 && (
            <>
              <button
                type="button"
                className="secondary-button"
                disabled={!title.trim() || editing}
                onClick={() => void edit(true)}
              >
                {t('Переименовать')}
              </button>

              <button
                type="button"
                className="secondary-button"
                disabled={editing || sending}
                onClick={() => void remove()}
              >
                {t(
                  confirm
                    ? 'Подтвердить удаление'
                    : 'Удалить чат'
                )}
              </button>

              {confirm && (
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => setConfirm(false)}
                >
                  {t('Отмена')}
                </button>
              )}
            </>
          )}
        </div>
      </section>

      <section className="wellness-card">
        {error && (
          <div className="error-message" role="alert">
            {t(error)}{' '}

            <button
              type="button"
              className="secondary-button"
              onClick={
                sendFailed
                  ? () => void send()
                  : () => {
                      setError('')
                      setLoading(true)
                      setRetry(retry + 1)
                    }
              }
            >
              {sendFailed
                ? text.retry
                : t('Обновить историю')}
            </button>
          </div>
        )}

        {loading && (
          <p role="status">
            {t('Загружаем историю…')}
          </p>
        )}

        <div
          className="assistant-history"
          ref={conversation}
          role="log"
        >
          {history.map((item) => (
            <article
              key={item.id}
              data-role={item.role}
            >
              <strong>
                {item.role === 'user'
                  ? t('Ты')
                  : 'SmartHealth'}
              </strong>

              {messageBlocks(item.text).map(
                (block, index) =>
                  block.code ? (
                    <pre key={index}>
                      <code>{block.text}</code>
                    </pre>
                  ) : (
                    <div
                      className="sh-ai-paragraph"
                      key={index}
                    >
                      {block.text}
                    </div>
                  )
              )}
            </article>
          ))}
        </div>

        {sending && (
          <p
            className="sh-ai-wait"
            role="status"
          >
            <Sparkles
              size={17}
              aria-hidden="true"
            />

            {text.pending}
          </p>
        )}

        {capabilities?.cloud_text && (
          <div className="wellness-card">
            <h3>Gemini AI</h3>

            <p>
              Если включить эту опцию, Google
              получит ваш вопрос и до шести
              последних сообщений чата.
              Не отправляйте конфиденциальную
              информацию.
            </p>

            <label className="sh-check">
              <input
                type="checkbox"
                checked={cloudConsent}
                onChange={(event) =>
                  setCloudConsent(
                    event.target.checked
                  )
                }
              />

              Разрешить отправку сообщений
              в Google Gemini
            </label>
          </div>
        )}

        <form
          onSubmit={(event) => {
            event.preventDefault()
            void send()
          }}
        >
          <label>
            {text.ask}

            <textarea
              required
              value={draft}
              onChange={(event) =>
                setDraft(event.target.value)
              }
              maxLength={600}
            />
          </label>

          <div className="wellness-tabs">
            <button
              className="primary-button"
              disabled={
                loading ||
                sending ||
                !draft.trim()
              }
            >
              {sending
                ? text.pending
                : text.send}
            </button>

            {supportsLocalDictation() && (
              <button
                type="button"
                className="secondary-button"
                aria-pressed={listening}
                onClick={() => void dictate()}
              >
                {t(
                  listening
                    ? 'Остановить диктовку'
                    : 'Продиктовать вопрос'
                )}
              </button>
            )}

            {sending && (
              <button
                type="button"
                className="secondary-button"
                onClick={() =>
                  request.current?.abort()
                }
              >
                {t('Остановить')}
              </button>
            )}
          </div>
        </form>
      </section>

      {capabilities?.gemini_demo && (
        <section className="wellness-card">
          <h2>
            {t('Тест Gemini Live')}
          </h2>

          <p>
            {t(
              'Google получит только выбранный пример и язык. Здесь доступна транскрипция ответа.'
            )}
          </p>

          <label className="sh-check">
            <input
              type="checkbox"
              disabled={demoBusy}
              checked={consent}
              onChange={(event) => {
                setConsent(event.target.checked)
                setDemo('')
              }}
            />

            {t('Разрешить отправку примера')}
          </label>

          {consent && (
            <div className="wellness-tabs">
              {(
                [
                  ['study', 'Учёба'],
                  ['focus', 'Фокус'],
                  ['code', 'Программирование'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  className="secondary-button"
                  disabled={demoBusy}
                  onClick={() =>
                    void startDemo(id)
                  }
                >
                  {t(label)}
                </button>
              ))}
            </div>
          )}

          {demoBusy && (
            <p role="status">
              {t('Gemini готовит ответ…')}
            </p>
          )}

          {demo && <p>{demo}</p>}
        </section>
      )}
    </>
  )
}
