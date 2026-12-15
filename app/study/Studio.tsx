import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowUpRight, ChevronLeft, ChevronRight } from 'lucide-react'
import { type Source } from '@/lib/study'
import { classroomEnabled } from '@/lib/features'
import { type Screen, useDesk, tools, CurrentTool } from './Desk'
import { Archive, Autopsy } from './Questions'
import { Vision } from './Vision'
import { Practice } from './Practice'
import { Quiz } from './Quiz'
import { Difference } from './Difference'
import { Cards } from './Cards'
import { Review } from './Review'
import { Planner } from './Planner'
import { Audio } from './Audio'
import { Classroom } from './Classroom'
import { ExamMap } from './ExamMap'
import type { View } from '../Workspace'

type Menu = View | 'reader' | 'exam'
const menus: Record<Menu, Screen['name'][]> = {
  history: [],
  work: ['question', 'archive', 'vision'],
  notes: ['archive', 'map', 'vision', 'audio', 'diff', 'cards'],
  saved: ['quiz', 'practice', 'review', 'plan', 'cards'],
  reader: ['map', 'practice', 'quiz', 'vision', 'cards', 'audio', 'diff', 'class'],
  exam: ['archive'],
}

const screens = {
  quiz: Quiz,
  question: Autopsy,
  archive: Archive,
  vision: Vision,
  map: ExamMap,
  practice: Practice,
  review: Review,
  plan: Planner,
  cards: Cards,
  audio: Audio,
  diff: Difference,
  class: Classroom,
} satisfies Record<Screen['name'], React.ComponentType<{ screen: Screen }>>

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

export function Shortcuts({ view, source }: { view: Menu; source?: Source }) {
  const { openTool } = useDesk()
  if (!menus[view].length) return null
  const reader = view === 'reader' || view === 'exam'
  const buttons = menus[view].map((name) => {
    if (name === 'class' && !classroomEnabled) return null
    const { title, Icon, description } = tools[name]
    return (
      <button
        key={name}
        onClick={() => openTool({ name, source })}
        aria-label={title}
        data-tool={name}
      >
        {reader ? (
          <>
            <Icon />
            {title}
          </>
        ) : (
          <>
            <span className="toolIcon">
              <Icon />
            </span>
            <span className="toolText">
              <strong>{title}</strong>
              <small>{description}</small>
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
  const Tool = screens[screen.name]
  return (
    <CurrentTool.Provider value={screen.name}>
      <Tool screen={screen} />
    </CurrentTool.Provider>
  )
}
