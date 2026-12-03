import type { CSSProperties, ReactNode } from 'react'

export default function ProgressRing({ progress, label, children }: {
  progress: number; label: string; children: ReactNode
}) {
  return <div className="sh-ring" role="progressbar" aria-label={label} aria-valuenow={Math.round(progress)}
    style={{ '--ring-value': `${progress}%` } as CSSProperties}>
    <div>{children}</div>
  </div>
}
