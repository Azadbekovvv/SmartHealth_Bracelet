import { useEffect, useRef, useState } from 'react'
import { avatarFileTypes, cropAvatar } from '../../../shared/avatar-preview'
import { useInterfaceLanguage } from '../interface-language'

export default function AvatarPreview({ initials }: { initials: string }) {
  const ui = useInterfaceLanguage()
  const [preview, setPreview] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const active = useRef(false)
  const gallery = useRef<HTMLInputElement>(null)
  const camera = useRef<HTMLInputElement>(null)

  useEffect(() => { active.current = true; return () => { active.current = false } }, [])
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview) }, [preview])

  async function select(input: HTMLInputElement) {
    const file = input.files?.[0]
    input.value = ''
    if (!file) return
    setBusy(true); setError('')
    try {
      const image = await cropAvatar(file)
      if (active.current) setPreview(URL.createObjectURL(image))
    } catch (reason) {
      if (active.current) setError(reason instanceof Error && !(reason instanceof DOMException) ? reason.message : 'Не удалось обработать фотографию.')
    } finally {
      if (active.current) setBusy(false)
    }
  }

  return <>
    {preview ? <img className="sh-avatar" src={preview} alt={ui.t('Предпросмотр фотографии')} />
      : <span className="sh-avatar" aria-hidden="true">{initials}</span>}
    <div className="wellness-tabs">
      <input type="file" ref={gallery} accept={avatarFileTypes} style={{ display: 'none' }} onChange={(event) => void select(event.currentTarget)} />
      <input type="file" ref={camera} accept={avatarFileTypes} capture="user" style={{ display: 'none' }} onChange={(event) => void select(event.currentTarget)} />
      <button type="button" className="secondary-button" disabled={busy} onClick={() => gallery.current?.click()}>
        {ui.t(preview ? 'Заменить фотографию' : 'Выбрать фотографию')}
      </button>
      {!!navigator.maxTouchPoints && <button type="button" className="secondary-button" disabled={busy} onClick={() => camera.current?.click()}>{ui.t('Камера')}</button>}
      {preview && <button type="button" className="secondary-button" disabled={busy} onClick={() => { setPreview(undefined); setError('') }}>{ui.t('Убрать фотографию')}</button>}
    </div>
    {preview && <p className="sh-summary">{ui.t('Локальный предпросмотр. Фото с сервера не синхронизируется.')}</p>}
    {error && <p role="alert" className="error-message">{ui.t(error)}</p>}
  </>
}
