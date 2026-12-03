import { useState } from 'react'
import type { ComponentProps } from 'react'
import { Eye, EyeOff, LockKeyhole } from 'lucide-react'

export default function PasswordInput({ disabled, ...props }: Omit<ComponentProps<'input'>, 'type'>) {
  const [visible, setVisible] = useState(false)
  return <div className="password-field auth-input-icon">
    <LockKeyhole size={17} aria-hidden="true" />
    <input {...props} type={visible ? 'text' : 'password'} disabled={disabled} />
    <button className="password-toggle" type="button" aria-label={visible ? 'Скрыть пароль' : 'Показать пароль'}
      aria-pressed={visible} disabled={disabled} onClick={() => setVisible((value) => !value)}>
      {visible ? <EyeOff size={19} /> : <Eye size={19} />}
    </button>
  </div>
}
