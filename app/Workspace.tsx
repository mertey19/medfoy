import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import {
  BookOpen,
  Bookmark,
  CloudUpload,
  History,
  LibraryBig,
  NotebookPen,
  ShieldCheck,
  Upload,
  UsersRound,
} from 'lucide-react'
import { classroomEnabled } from '@/lib/features'
import { FolderArt } from './Common'

// Match the drawer and the mobile reader breakpoints used by the shell.
function watchSize(update: () => void) {
  window.addEventListener('resize', update)
  return () => window.removeEventListener('resize', update)
}

function windowSize() {
  if (window.innerWidth <= 760) return 'phone'
  if (window.innerWidth <= 960) return 'tablet'
  if (window.innerWidth <= 1220) return 'laptop'
  return 'desktop'
}

export function useWorkspaceLayout(reading: boolean) {
  const viewport = useSyncExternalStore(watchSize, windowSize, () => 'desktop')
  const usesDrawer =
    viewport === 'phone' || viewport === 'tablet' || (reading && viewport === 'laptop')
  const readerAsSheet = viewport === 'phone' && reading
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false)
  const [isDrawerOpen, setIsDrawerOpen] = useState(false)
  const drawerVisible = usesDrawer && isDrawerOpen
  const menuButton = useRef<HTMLButtonElement>(null)
  const closeButton = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!drawerVisible) return
    const trigger = menuButton.current
    closeButton.current?.focus({ preventScroll: true })
    return () => trigger?.focus({ preventScroll: true })
  }, [drawerVisible])
  return {
    phone: viewport === 'phone',
    sheet: readerAsSheet,
    panel: drawerVisible,
    menuButton,
    closeButton,
    expanded: usesDrawer ? drawerVisible : !isSidebarCollapsed,
    flipped: usesDrawer ? drawerVisible : isSidebarCollapsed,
    toggleMenu: () =>
      usesDrawer ? setIsDrawerOpen(!drawerVisible) : setIsSidebarCollapsed(!isSidebarCollapsed),
    closeMenu: () => setIsDrawerOpen(false),
  }
}

export type View = 'work' | 'history' | 'saved' | 'notes'
const links = [
  ['work', NotebookPen, 'Soru çöz'],
  ['notes', LibraryBig, 'Kütüphane'],
  ['saved', Bookmark, 'Tekrar'],
  ['class', UsersRound, 'Sınıf'],
] as const

export function Navigation({
  current,
  visit,
  notes,
  saved,
  mobile = false,
}: {
  current: View | 'class'
  visit: (v: View | 'class') => void
  notes: number
  saved: number
  mobile?: boolean
}) {
  return (
    <nav className={mobile ? 'dock' : 'menu'} aria-label="Ana menü">
      {links.map(([destination, Icon, title]) => {
        if (destination === 'class' && !classroomEnabled) return null
        const count = destination === 'notes' ? notes : destination === 'saved' ? saved : 0
        return (
          <button
            key={destination}
            aria-label={destination === 'saved' ? 'Tekrar · Yanlışlarım' : title}
            aria-current={current === destination ? 'page' : undefined}
            onClick={() => visit(destination)}
          >
            <Icon />
            {title}
            {!mobile && count > 0 && <span>{count}</span>}
          </button>
        )
      })}
    </nav>
  )
}

export function StartLibrary({
  attach,
  background,
  demo,
  settings,
  busy,
}: {
  attach: () => void
  background?: () => void
  demo: () => void
  settings: () => void
  busy: boolean
}) {
  const sample = (
    <button className="sample" disabled={busy} onClick={demo}>
      <BookOpen />
      Örnek kütüphaneyi dene
    </button>
  )
  return (
    <>
      <section className="onboarding">
        <FolderArt />
        <div className="startCopy">
          <h2>Kütüphaneni oluştur</h2>
          <p>
            Notlarını <span>buraya sürükle veya </span>cihazından seç.
          </p>
          <small>
            PDF, PNG, JPEG <span>· Birden fazla dosya seçebilirsin</span>
          </small>
        </div>
        <div className="startActions">
          <button className="primary" disabled={busy} onClick={attach}>
            <Upload />
            Ders notu ekle
          </button>
          {background ? (
            <button className="outline" disabled={busy} onClick={background}>
              <CloudUpload />
              Bulutta tara
            </button>
          ) : (
            sample
          )}
        </div>
      </section>
      <div className="privacy">
        <ShieldCheck />
        <span>
          {background ? (
            <span className="localHint">“Ders notu ekle” seçeneği cihazında çalışır. </span>
          ) : (
            'Notların bu tarayıcıda saklanır. '
          )}
          <button onClick={settings}>Yedekleme ayarları</button>
          {background && <> · {sample}</>}
        </span>
      </div>
    </>
  )
}

export function NoRecords({ saved, start }: { saved: boolean; start: () => void }) {
  const Icon = saved ? Bookmark : History
  return (
    <section className="noRecords">
      <Icon />
      <h2>{saved ? 'Henüz kaydedilmiş şık yok' : 'Arama geçmişin boş'}</h2>
      <p>
        {saved
          ? 'Bir şıkkı tekrar çalışmak için arama sonucunda “Yanlışlarıma ekle”ye dokun.'
          : 'Daha önce aradığın şıklar ve ilgili sayfalar burada görünür.'}
      </p>
      <button className="outline" onClick={start}>
        <NotebookPen />
        Soru çözmeye başla
      </button>
    </section>
  )
}
