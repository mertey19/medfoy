import { useState } from 'react'
import { BookOpen, ChevronDown, ChevronUp, FileText, ListTree } from 'lucide-react'
import type { Note, ReaderTarget, TopicRange } from '@/lib/types'
import styles from './TopicRanges.module.css'

type DocumentRanges = { note: Note; ranges: TopicRange[] }
type OpenReader = (target: ReaderTarget) => void
const labels = {
  term: 'Kavram eşleşmesi',
  mention: 'Kısa değinme',
  related: 'Benzer bağlam',
  continuation: 'Olası devam',
}

function RangeRow({ note, ranges, open }: { note: Note; ranges: TopicRange[]; open: OpenReader }) {
  const [expanded, setExpanded] = useState(false)
  const go = (page: number) => open({ id: note.id, hash: note.hash, page })
  const canExpand = ranges.some((range) => range.evidence.length > 1)
  return (
    <div className={styles.document}>
      <div className={styles.name}>
        <FileText />
        <strong title={note.name}>{note.name}</strong>
        {canExpand && (
          <button
            aria-expanded={expanded}
            aria-label={note.name + ' sayfalarını ' + (expanded ? 'gizle' : 'göster')}
            onClick={() => setExpanded(!expanded)}
          >
            Sayfalar {expanded ? <ChevronUp /> : <ChevronDown />}
          </button>
        )}
      </div>
      <div className={styles.ranges}>
        {ranges.map(({ start, evidence }) => {
          const end = start + evidence.length - 1
          const span = start === end ? String(start) : start + '–' + end
          const inferred = evidence.includes('continuation')
            ? 'Olası devam'
            : evidence.includes('related')
              ? 'Benzer bağlam'
              : undefined
          return (
            <button
              key={start}
              className={inferred ? styles.inferred : undefined}
              aria-label={note.name + ', s. ' + span + ' aralığını aç'}
              onClick={() => go(start)}
            >
              <BookOpen /> s. {span}
              {inferred && <span>{inferred}</span>}
            </button>
          )
        })}
      </div>
      {expanded && (
        <div className={styles.pages}>
          {ranges.map((range) => (
            <div key={range.start}>
              {range.evidence.map((kind, i) => (
                <button
                  key={i}
                  onClick={() => go(range.start + i)}
                  className={
                    kind === 'continuation' || kind === 'related' ? styles.inferred : undefined
                  }
                >
                  s. {range.start + i} <span>{labels[kind]}</span>
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

export function TopicRanges({
  documents,
  open,
}: {
  documents: DocumentRanges[]
  open: OpenReader
}) {
  const [all, setAll] = useState(false)
  const lessons: DocumentRanges[] = []
  const mentions: DocumentRanges[] = []
  for (const { note, ranges } of documents) {
    const main = ranges.filter((r) => r.evidence.some((k) => k !== 'mention'))
    const brief = ranges.filter((r) => r.evidence.every((k) => k === 'mention'))
    if (main.length) lessons.push({ note, ranges: main })
    if (brief.length) mentions.push({ note, ranges: brief })
  }
  const hasInferred = lessons.some((d) =>
    d.ranges.some((r) => r.evidence.some((k) => k === 'related' || k === 'continuation')),
  )
  function row({ note, ranges }: DocumentRanges) {
    return <RangeRow key={note.id} note={note} ranges={ranges} open={open} />
  }
  return (
    <section aria-label="Konu aralıkları" className={styles.panel}>
      <div className={styles.heading}>
        <ListTree />
        <h2>Konu aralıkları</h2>
        <small>{documents.length} belge</small>
      </div>
      {hasInferred && (
        <p>
          Kesik çizgili aralıklarda bağlamdan tahmin edilen sayfalar var. Ayrıntılar için Sayfalar’ı
          aç.
        </p>
      )}
      {lessons.slice(0, all ? lessons.length : 3).map(row)}
      {lessons.length > 3 && (
        <button className={styles.toggle} aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? 'Daha az göster' : lessons.length - 3 + ' belge daha göster'}
          {all ? <ChevronUp /> : <ChevronDown />}
        </button>
      )}
      {mentions.length > 0 && (
        <details open={!lessons.length}>
          <summary>Kısa değinmeler · {mentions.length} belge</summary>
          {mentions.map(row)}
        </details>
      )}
    </section>
  )
}
