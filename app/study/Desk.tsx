import {
  useEffect,
  useRef,
  useState,
  createContext,
  useContext,
  type ReactNode,
  type PointerEvent,
} from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  ArrowLeft,
  BookOpen,
  ListChecks,
  ClipboardList,
  Files,
  Images,
  ChartColumn,
  Layers3,
  ScanEye,
  AlarmClock,
  NotebookTabs,
  Mic,
  GitCompare,
  Users,
} from 'lucide-react'
import { all, pageKey, type Note, type Block, type Box, type ReaderTarget } from '@/lib/types'
import { type Source, type Question, hasSource, pageRef } from '@/lib/study'
import { db } from '@/lib/storage'
import { clamp, locationOf } from '@/lib/geometry'
import { Paper } from '../Paper'

export const tools = {
  quiz: {
    title: 'Sınav oluştur',
    Icon: ClipboardList,
    description: 'Slayttan çoktan seçmeli sorular',
  },
  question: {
    title: 'Şık Otopsisi',
    Icon: ListChecks,
    description: 'Her şıkkı notlarla karşılaştır',
  },
  archive: { title: 'Çıkmış sorular', Icon: Files, description: 'Geçmiş sınavlardan soru aç' },
  map: { title: 'Sınav haritası', Icon: ChartColumn, description: 'Hangi sayfadan soru çıkmış?' },
  vision: { title: 'Görsel hafıza', Icon: Images, description: 'Bir şekli tarif et veya yükle' },
  practice: {
    title: 'Pratik sınav',
    Icon: ScanEye,
    description: 'Etiketleri kapatıp kendini sına',
  },
  review: {
    title: 'Karıştırma haritası',
    Icon: Layers3,
    description: 'Karıştırdığın kavramları gör',
  },
  plan: { title: 'Final planı', Icon: AlarmClock, description: 'Kalan zamanı derslere ayır' },
  class: { title: 'Sınıf', Icon: Users, description: 'Sayfada bir yer işaretle' },
  audio: { title: 'Ders kaydı', Icon: Mic, description: 'Slaytın anlatıldığı anı dinle' },
  diff: { title: 'Sürüm farkı', Icon: GitCompare, description: 'İki PDF’de neler değişmiş?' },
  cards: {
    title: 'Kaynak kartları',
    Icon: NotebookTabs,
    description: 'Seçtiğin kesitleri gözden geçir',
  },
}

export type Screen = {
  name: keyof typeof tools
  source?: Source
  id?: string
  raw?: string
  question?: Question
  query?: string
  draft?: string
  start?: number
  capture?: File
}

export const CurrentTool = createContext<Screen['name']>('question')

export type DeskState = {
  notes: Note[]
  documents: Note[]
  scope: Note[]
  openReader: (target: ReaderTarget) => void
  openTool: (screen: Screen) => void
  closeTool: () => void
  notify: (message: string) => void
  isOnline: boolean
}
export const Desk = createContext<DeskState | null>(null)
export const useDesk = () => useContext(Desk)!
export function Heading({ children, title }: { children?: ReactNode; title: string }) {
  const { closeTool } = useDesk()
  const name = useContext(CurrentTool)
  const { Icon } = tools[name]
  return (
    <div className="vHeading">
      <button className="back" onClick={closeTool}>
        <ArrowLeft />
        Geri
      </button>
      <div className="row between wrap">
        <h1 data-tool={name}>
          <span className="toolIcon">
            <Icon />
          </span>
          {title}
        </h1>
        {children}
      </div>
    </div>
  )
}
export function blockFor(source: Source, note: Note, block?: Block): Block | undefined {
  if (!source.boxes?.length) return block
  return {
    evidenceId: source.region ?? 'area-' + JSON.stringify(source.boxes),
    documentId: note.id,
    versionHash: note.hash,
    pageNumber: source.page,
    regionType: 'picture',
    parentRegionId: null,
    original: '',
    text: '',
    normalized: '',
    confidence: null,
    width: 1,
    height: 1,
    rotation: 0,
    indexVersion: 1,
    related: [],
    tags: [],
    context: '',
    ...block,
    rects: source.boxes,
  }
}
export function useSource(source: Source) {
  const { documents, openReader, notify } = useDesk()
  const sourceNote = documents.find((n) => n.hash === source.hash && n.id === source.doc)

  const block = useLiveQuery(async () => {
    const scan = await db.pages.get(pageKey(source.doc, source.page))
    const matchedBlock = scan?.blocks.find(
      (t) => t.evidenceId === source.region && t.versionHash === source.hash,
    )
    const anchor = matchedBlock ?? scan?.blocks[0]
    if (!sourceNote) return undefined
    const sourceBlock = blockFor(source, sourceNote, matchedBlock)
    if (sourceBlock && anchor) return { ...sourceBlock, width: anchor.width, height: anchor.height }
    return sourceBlock
  }, [sourceNote?.id, source.hash, source.page, source.region, JSON.stringify(source.boxes)])
  return {
    note: sourceNote,
    block,
    show: () => {
      if (!sourceNote || !hasSource(source, documents)) {
        notify('Bu kaynak sürümü eksik. Aynı dosyayı yeniden ekle.')
        return
      }
      openReader({
        id: sourceNote.id,
        hash: sourceNote.hash,
        page: source.page,
        block: block ?? blockFor(source, sourceNote),
      })
    },
  }
}
export function Citation({
  source,
  compact = false,
  label,
}: {
  source: Source
  compact?: boolean
  label?: string
}) {
  const { note, block, show } = useSource(source)
  const { openTool } = useDesk()
  if (!note || note.store === 'missing')
    return (
      <button className="muted" onClick={() => openTool({ name: 'cards', source })}>
        Eski kaynak yok · Yeniden eşleştir
      </button>
    )
  return (
    <button className={'citation ' + (compact ? 'compact' : '')} onClick={show} title="Kaynağı aç">
      {!compact && ((!source.region && !source.boxes?.length) || block) && (
        <Paper
          note={note}
          block={block}
          pageNumber={source.page}
          cropToBlock={!!block?.rects.length}
        />
      )}
      <span>
        <BookOpen />
        {label ?? note.name} · s. {source.page} · {source.hash.slice(0, 8)}
        {source.boxes?.length ? ' · ' + locationOf(source.boxes) : ''}
      </span>
    </button>
  )
}
export function coords(box: Box) {
  return {
    left: box.x * 100 + '%',
    top: box.y * 100 + '%',
    width: box.width * 100 + '%',
    height: box.height * 100 + '%',
  }
}
export function Surface({
  note,
  pageNumber,
  onBox,
  children,
  zoom = 1,
  onPoint,
  label = 'Belgeden alan seç',
}: {
  note: Note
  pageNumber: number
  onBox?: (r: Box) => void
  children?: ReactNode
  zoom?: number
  onPoint?: (x: number, y: number) => void
  label?: string
}) {
  const dragOrigin = useRef<{ x: number; y: number } | null>(null)
  const [selection, setSelection] = useState<Box>()
  function pointerPosition(e: PointerEvent<HTMLDivElement>) {
    const bounds = e.currentTarget.getBoundingClientRect()
    return {
      x: clamp((e.clientX - bounds.left) / bounds.width),
      y: clamp((e.clientY - bounds.top) / bounds.height),
    }
  }
  function selectionBox(e: PointerEvent<HTMLDivElement>) {
    const point = pointerPosition(e),
      origin = dragOrigin.current ?? point
    return {
      x: Math.min(point.x, origin.x),
      y: Math.min(point.y, origin.y),
      width: Math.abs(point.x - origin.x),
      height: Math.abs(point.y - origin.y),
    }
  }
  return (
    <div className="surfaceScroll">
      <div
        aria-label={label}
        className="surface"
        data-select={!!(onPoint || onBox)}
        style={{ width: 100 * zoom + '%' }}
        onPointerDown={(e) => {
          if (!onBox && !onPoint) return
          e.currentTarget.setPointerCapture(e.pointerId)
          dragOrigin.current = pointerPosition(e)
        }}
        onPointerMove={(e) => {
          if (dragOrigin.current && onBox) setSelection(selectionBox(e))
        }}
        onPointerUp={(e) => {
          if (!dragOrigin.current) return
          const box = selectionBox(e),
            point = pointerPosition(e)
          dragOrigin.current = null
          setSelection(undefined)
          if (onPoint) onPoint(point.x, point.y)
          if (onBox && box.width > 0.008 && box.height > 0.008) onBox(box)
        }}
        onPointerCancel={() => {
          dragOrigin.current = null
          setSelection(undefined)
        }}
      >
        <Paper note={note} pageNumber={pageNumber} />
        {children}
        {selection && <span className="selection" style={coords(selection)} />}
      </div>
    </div>
  )
}
export function DocSelect({
  notes,
  id,
  change,
  label = 'Ders notu',
}: {
  notes: Note[]
  id: string
  change: (n: Note) => void
  label?: string
}) {
  return (
    <label>
      {label}
      <select
        value={id}
        onChange={(e) => {
          const n = notes.find((t) => t.id === e.target.value)
          if (n) change(n)
        }}
      >
        {!notes.some((n) => n.id === id) && <option value="">Belge seç</option>}
        {notes.map((n) => (
          <option value={n.id} disabled={!n.total || n.store === 'missing'} key={n.id}>
            {n.name} · {n.hash.slice(0, 8)}
          </option>
        ))}
      </select>
    </label>
  )
}
export function PageSelect({
  note,
  pageNumber,
  onChange,
}: {
  note: Note
  pageNumber: number
  onChange: (v: number) => void
}) {
  return (
    <label>
      Sayfa
      <input
        type="number"
        min={1}
        max={note.total}
        value={pageNumber}
        onChange={(e) => onChange(Math.max(1, Math.min(note.total, +e.target.value || 1)))}
      />
    </label>
  )
}
export function Thumb({ note, pageNumber }: { note: Note; pageNumber: number }) {
  const container = useRef<HTMLDivElement>(null)
  const [isVisible, setIsVisible] = useState(false)
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => setIsVisible(entries[0].isIntersecting),
      {
        rootMargin: '75px',
      },
    )
    observer.observe(container.current!)
    return () => observer.disconnect()
  }, [])
  return (
    <div className="thumb" ref={container}>
      {isVisible && <Paper note={note} pageNumber={pageNumber} preview />}
    </div>
  )
}
export function selectDoc(documents: Note[], screen: Screen) {
  return (
    documents.find((n) => n.id === screen.source?.doc && n.hash === screen.source.hash) ??
    documents.find((n) => n.total && n.store !== 'missing')
  )
}
export function sourceOf(note: Note, pageNumber: number, rect = all) {
  return pageRef(note, pageNumber, [rect])
}
export function problem(e: unknown) {
  return e instanceof Error ? e.message : 'İşlem tamamlanamadı.'
}
