import { useEffect, useRef, type ReactNode } from 'react'
import { Moon, Sun, X } from 'lucide-react'
export function Modal({
  title,
  close,
  className,
  actions,
  children,
}: {
  title: string
  close: () => void
  className?: string
  actions?: ReactNode
  children: ReactNode
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = dialogRef.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      ref={dialogRef}
      className={className}
      onCancel={close}
      onClick={(e) => {
        if (e.target === dialogRef.current) close()
      }}
      aria-label={title}
    >
      <div className="dialogbody">
        <div className="row between">
          <h2>{title}</h2>
          {actions}
          <button className="icon" aria-label="Kapat" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}

export function Logo() {
  return (
    <div className="brand">
      <span className="brandMark" aria-hidden="true" />
      <span>MedFöy</span>
    </div>
  )
}

export function ThemeSwitch() {
  function toggleTheme() {
    const root = document.documentElement
    const theme = root.dataset.theme === 'night' ? 'day' : 'night'
    root.dataset.theme = theme
    try {
      localStorage.setItem('medfoy-theme', theme)
    } catch {
      // Private windows can prevent persistence. The current page still switches.
    }
  }
  return (
    <button className="icon themeSwitch" onClick={toggleTheme}>
      <span className="nightAction" title="Koyu tema">
        <Moon />
        <span className="srOnly">Koyu tema</span>
      </span>
      <span className="dayAction" title="Açık tema">
        <Sun />
        <span className="srOnly">Açık tema</span>
      </span>
    </button>
  )
}

export function FolderArt() {
  return (
    <svg className="art" viewBox="0 0 134 104" fill="none" aria-hidden>
      <defs>
        <linearGradient id="folder-ink" x1="0" y1="0" x2=".7" y2="1">
          <stop stopColor="#b7edda" />
          <stop offset="1" stopColor="#59bea5" />
        </linearGradient>
      </defs>
      <ellipse cx="67" cy="92" rx="53" ry="5" fill="#067b6b" opacity=".1" />
      <g transform="rotate(-5 66 58)" strokeLinejoin="round">
        <path
          d="M19 82 14 30q-.8-6 5-6h24q3 0 6 3l5 5h47q6 0 6 6v45z"
          fill="#248376"
          stroke="#126859"
          strokeWidth="1.8"
        />
        <g transform="rotate(-8 56 50)">
          <rect
            x="35"
            y="19"
            width="52"
            height="55"
            rx="4"
            fill="#f4f7ec"
            stroke="#3e8d80"
            strokeWidth="1.5"
          />
        </g>
        <g transform="rotate(13 71 49)">
          <path
            d="M45 18q0-4 4-4h42l11 11v42H45z"
            fill="#fffefa"
            stroke="#3e8d80"
            strokeWidth="1.5"
          />
          <path d="M91 14v11h11" stroke="#3e8d80" fill="#d4ece3" strokeWidth="1.4" />
          <path
            d="M54 24h19m-19 7h33M54 38h25"
            stroke="#92b8ae"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
        </g>
        <path
          d="M20 51q1-5 6-5h37q4 0 7-3l4-3q2-2 5-2h34q5 0 4 6l-8 40q-1 6-7 6H24q-9 0-7-9z"
          fill="url(#folder-ink)"
          stroke="#197767"
          strokeWidth="1.8"
        />
        <path d="M24 61l.6-6q.3-4 4-4h25" stroke="#ddfff1" strokeWidth="2" strokeLinecap="round" />
        <path d="M66 60v16m-8-8h16" stroke="#f2fff7" strokeWidth="5" strokeLinecap="round" />
      </g>
      <g stroke="#45a88e" strokeWidth="2" strokeLinecap="round">
        <path d="M12 9v10m-5-5h10m100-5v7m-3.5-3.5h7M124 65v10m-5-5h10" />
      </g>
      <circle cx="5" cy="48" r="2" fill="#70bdae" />
      <circle cx="102" cy="5" r="2.4" fill="#8bcebd" />
    </svg>
  )
}
