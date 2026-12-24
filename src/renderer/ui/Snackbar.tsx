import React from 'react'
import { Icon, type IconName } from './Icon'

interface Props {
  message: string
  tone?: 'info' | 'success' | 'error'
  actionLabel?: string
  onAction?: () => void
  onClose?: () => void
}

const ICONS: Record<'info' | 'success' | 'error', IconName> = {
  info: 'info',
  success: 'check_circle',
  error: 'error'
}

/** A Material snackbar: inverse-surface pill at the bottom, announced to assistive tech. */
export function Snackbar({ message, tone = 'info', actionLabel, onAction, onClose }: Props): React.ReactElement {
  return (
    <div className={`snackbar ${tone}`} role={tone === 'error' ? 'alert' : 'status'} aria-live="polite">
      <Icon name={ICONS[tone]} size={20} />
      <span className="snackbar-message">{message}</span>
      {actionLabel !== undefined && onAction !== undefined && (
        <button className="snackbar-action" onClick={onAction}>
          {actionLabel}
        </button>
      )}
      {onClose !== undefined && (
        <button className="snackbar-close" onClick={onClose} aria-label="Dismiss">
          <Icon name="close" size={18} />
        </button>
      )}
    </div>
  )
}
