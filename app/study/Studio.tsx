import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowUpRight, ChevronLeft, ChevronRight } from 'lucide-react'
import { type Source } from '@/lib/study'
import { type Screen, useDesk, tools, icons, CurrentTool } from './Desk'
import { Archive, Autopsy } from './Questions'
import { Vision } from './Vision'
import { Practice } from './Practice'
import { Difference } from './Difference'
import { Cards } from './Cards'
import { Review } from './Review'
import { Planner } from './Planner'
import { Audio } from './Audio'
import { Classroom } from './Classroom'
import { ExamMap } from './ExamMap'
const menus: Record<string, Screen['name'][]> = {
  work: ['question', 'archive', 'vision'],
  notes: ['archive', 'map', 'vision', 'audio', 'diff', 'cards'],
  saved: ['review', 'practice', 'plan', 'cards'],
  reader: ['map', 'practice', 'vision', 'cards', 'audio', 'diff', 'class'],
  exam: ['archive'],
}
const descriptions: Record<keyof typeof tools, string> = {
  question: 'Tüm şıkları karşılaştır',
  archive: 'Sınav arşivini incele',
  vision: 'Benzer görselleri bul',
  map: 'Soru dağılımını gör',
  review: 'Hatalarını karşılaştır',
  practice: 'Görsel üzerinden çalış',
  plan: 'Kalan süreyi planla',
  cards: 'Kesitlerden kart hazırla',
  audio: 'Sesi slaytla eşleştir',
  diff: 'Değişen sayfaları bul',
  class: 'İşaretlerini paylaş',
}

function ReaderTools({ children }: { children: ReactNode }) {
  const toolList = useRef<HTMLDivElement>(null)
  const [scrollEdges, setScrollEdges] = useState({ start: true, end: false })
  useEffect(() => {
    const container = toolList.current!
    function updateScrollEdges() {
      const start = container.scrollLeft < 2
      const end = container.scrollWidth - container.clientWidth - container.scrollLeft < 2
      setScrollEdges((prev) => (prev.start === start && prev.end === end ? prev : { start, end }))
    }
    const observer = new ResizeObserver(updateScrollEdges)
    observer.observe(container)
    container.addEventListener('scroll', updateScrollEdges)
    return () => {
      observer.disconnect()
      container.removeEventListener('scroll', updateScrollEdges)
    }
  }, [])
  function scrollTools(direction: number) {
    const container = toolList.current!
    container.scrollBy({ left: direction * (container.clientWidth + 6) })
  }
  return (
    <div className="readerTools" role="group" aria-label="Sayfa araçları">
      <button
        className="icon"
        aria-label="Önceki araçlar"
        disabled={scrollEdges.start}
        onClick={() => scrollTools(-1)}
      >
        <ChevronLeft />
      </button>
      <div className="shortcuts view-reader" ref={toolList}>
        {children}
      </div>
      <button
        className="icon"
        aria-label="Sonraki araçlar"
        disabled={scrollEdges.end}
        onClick={() => scrollTools(1)}
      >
        <ChevronRight />
      </button>
    </div>
  )
}

export function Shortcuts({ view, source }: { view: string; source?: Source }) {
  const { openTool } = useDesk()
  if (!menus[view]) return null
  const reader = view === 'reader' || view === 'exam'
  const buttons = menus[view].map((name) => {
    const Icon = icons[name]
    return (
      <button
        key={name}
        onClick={() => openTool({ name, source })}
        aria-label={tools[name]}
        data-tool={name}
      >
        {reader ? (
          <>
            <Icon />
            {tools[name]}
          </>
        ) : (
          <>
            <span className="toolIcon">
              <Icon />
            </span>
            <span className="toolText">
              <strong>{tools[name]}</strong>
              <small>{descriptions[name]}</small>
            </span>
            <ArrowUpRight className="toolArrow" />
          </>
        )}
      </button>
    )
  })
  if (view === 'reader') return <ReaderTools>{buttons}</ReaderTools>
  return <div className={'shortcuts view-' + view + (reader ? '' : ' toolsGrid')}>{buttons}</div>
}
export function Studio({ screen }: { screen: Screen }) {
  return (
    <CurrentTool.Provider value={screen.name}>
      <ToolScreen screen={screen} />
    </CurrentTool.Provider>
  )
}

function ToolScreen({ screen }: { screen: Screen }) {
  switch (screen.name) {
    case 'archive':
      return <Archive screen={screen} />
    case 'question':
      return <Autopsy screen={screen} />
    case 'vision':
      return <Vision screen={screen} />
    case 'practice':
      return <Practice screen={screen} />
    case 'diff':
      return <Difference screen={screen} />
    case 'cards':
      return <Cards screen={screen} />
    case 'review':
      return <Review />
    case 'plan':
      return <Planner screen={screen} />
    case 'audio':
      return <Audio screen={screen} />
    case 'class':
      return <Classroom screen={screen} />
    case 'map':
      return <ExamMap screen={screen} />
  }
}
