import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '@/lib/storage'
import { normalize, near } from '@/lib/terms'
import { type Attempt, type Station, uid, pageRef } from '@/lib/study'
import { selfCheck } from '@/lib/attempts'
import { pageKey, all, type Note, type Box } from '@/lib/types'
import { readText } from '@/lib/ocr'
import { paint } from '@/lib/pdf'
import { Confidence } from './Questions'
import {
  Citation,
  Heading,
  type Screen,
  useDesk,
  selectDoc,
  Surface,
  DocSelect,
  PageSelect,
  coords,
  problem,
} from './Desk'
type Mask = Station['labels'][number]
const mask = (box: Box, answer = ''): Mask => ({
  id: uid(),
  box,
  answer,
  aliases: [],
  verified: false,
})
function Zoom({ zoom, onZoom }: { zoom: number; onZoom: (value: number) => void }) {
  return (
    <div className="row">
      <button
        className="outline"
        aria-label="Uzaklaştır"
        disabled={zoom <= 1}
        onClick={() => onZoom(zoom - 0.5)}
      >
        −
      </button>
      <small>%{zoom * 100}</small>
      <button
        className="outline"
        aria-label="Yakınlaştır"
        disabled={zoom >= 3}
        onClick={() => onZoom(zoom + 0.5)}
      >
        +
      </button>
    </div>
  )
}
export function Practice({ screen }: { screen: Screen }) {
  const { notes, openTool } = useDesk()
  const [stationId, setStationId] = useState(screen.id)
  const [isEditing, setIsEditing] = useState(!!screen.source && !screen.id)
  const stations = useLiveQuery(() => db.stations.orderBy('created').reverse().toArray()) ?? []
  const selectedStation = stations.find((t) => t.id === stationId),
    selectedNote = notes.find(
      (t) =>
        t.id === selectedStation?.source.doc &&
        t.hash === selectedStation.source.hash &&
        t.store !== 'missing',
    )
  if (selectedStation && selectedNote && !isEditing)
    return (
      <Round
        key={selectedStation.round}
        station={selectedStation}
        note={selectedNote}
        edit={() => setIsEditing(true)}
        list={() => setStationId(undefined)}
      />
    )
  return (
    <>
      <Heading title="Sanal pratik sınav">
        <button
          className="outline"
          onClick={() => {
            setStationId(undefined)
            setIsEditing(!isEditing)
          }}
        >
          {isEditing ? 'İstasyonlarım' : 'İstasyon oluştur'}
        </button>
      </Heading>
      {isEditing ? (
        <Builder
          key={selectedStation?.id}
          initial={selectedStation}
          screen={screen}
          done={(v) => {
            setStationId(v)
            setIsEditing(false)
          }}
        />
      ) : (
        <>
          {selectedStation && !selectedNote && <Citation source={selectedStation.source} />}
          {!stations.length && (
            <p>Bir slayttaki adları kapatıp kendini sına. Önce cevapları kaynaktan doğrula.</p>
          )}
          {stations.map((v) => (
            <button key={v.id} className="vList" onClick={() => setStationId(v.id)}>
              <span>
                {v.title}
                <small>
                  {v.done ? 'Tamamlandı' : 'Tura dön'} · {v.index}/{v.labels.length} · s.{' '}
                  {v.source.page}
                </small>
              </span>
              →
            </button>
          ))}
          <button className="outline" onClick={() => openTool({ name: 'review' })}>
            Karıştırma haritası
          </button>
        </>
      )}
    </>
  )
}
function Builder({
  initial,
  screen,
  done,
}: {
  initial?: Station
  screen: Screen
  done: (noteId: string) => void
}) {
  const { notes, notify } = useDesk()
  const [noteId, setNoteId] = useState(initial?.source.doc ?? selectDoc(notes, screen)?.id)
  const sourceNote = notes.find((n) => n.id === noteId)
  const [pageNumber, setPageNumber] = useState(initial?.source.page ?? screen.source?.page ?? 1)
  const [labels, setLabels] = useState<Mask[]>(initial?.labels ?? [])
  const [zoom, setZoom] = useState(1)
  const [movingLabelId, setMovingLabelId] = useState('')
  const [title, setTitle] = useState(initial?.title ?? '')
  const [mode, setMode] = useState<Station['mode']>(initial?.mode ?? 'type')
  const [timeLimitSeconds, setTimeLimitSeconds] = useState(initial?.seconds ?? 0)
  const [isDetecting, setIsDetecting] = useState(false)
  function updateLabel(index: number, patch: Partial<Mask>) {
    setLabels(
      labels.map((mask, maskIndex) =>
        maskIndex === index ? { ...mask, verified: false, ...patch } : mask,
      ),
    )
  }
  async function detectLabels(note: Note) {
    setIsDetecting(true)
    try {
      const scan = await db.pages.get(pageKey(note.id, pageNumber))
      let spans =
        scan?.blocks
          .filter(
            (b) =>
              b.text &&
              b.rects.length === 1 &&
              !['title', 'picture', 'row', 'table', 'page'].includes(b.regionType),
          )
          .map((b) => ({ text: b.text, r: b.rects[0], confidence: b.confidence ?? 100 })) ?? []
      if (!spans.length) {
        const canvas = await paint(note, pageNumber, 1700, all, 0)
        try {
          spans = (await readText(canvas)).spans.map((t) => ({
            ...t,
            confidence: t.confidence ?? 0,
          }))
        } finally {
          canvas.width = 0
        }
      }
      const proposals: Mask[] = []
      for (const span of spans) {
        const text = span.text.trim()
        if (
          text.length < 2 ||
          text.length > 60 ||
          text.split(/\s+/).length > 6 ||
          !/[\p{L}]{2}/u.test(text) ||
          /[.!?]$/.test(text) ||
          span.r.y > 0.91 ||
          span.r.y < 0.1
        )
          continue
        const prefix = text.match(/^(?:[A-Z0-9][.:)]?|[→←↑↓]+)\s+/)?.[0] ?? ''
        const shift = (span.r.width * prefix.length) / text.length
        const bounds = { ...span.r, x: span.r.x + shift, width: span.r.width - shift }
        if (
          [...labels, ...proposals].some(
            (label) =>
              Math.abs(label.box.x - bounds.x) < 0.01 && Math.abs(label.box.y - bounds.y) < 0.01,
          )
        )
          continue
        proposals.push(mask(bounds, span.confidence >= 80 ? text.slice(prefix.length) : ''))
      }
      if (!proposals.length) notify('Yeni etiket bulunamadı. Kaynak üzerinde bir dikdörtgen çiz.')
      setLabels([...labels, ...proposals])
    } catch (e) {
      notify(problem(e))
    } finally {
      setIsDetecting(false)
    }
  }
  async function saveStation(note: Note) {
    const station: Station = {
      id: initial?.id ?? uid(),
      created: Date.now(),
      title: title.trim() || note.name + ' · ' + pageNumber,
      source: pageRef(note, pageNumber),
      mode,
      seconds: timeLimitSeconds,
      labels: labels.map((l) => ({
        ...l,
        answer: l.answer.trim(),
        aliases: l.aliases.map((a) => a.trim()).filter(Boolean),
      })),
      index: 0,
      round: uid(),
      start: Date.now(),
      done: false,
      opened: [],
      attempts: [],
    }
    await db.stations.put(station)
    done(station.id)
  }
  return (
    <section className="vPanel stack">
      <div className="row wrap">
        <DocSelect
          notes={notes}
          id={noteId ?? ''}
          change={(v) => {
            setNoteId(v.id)
            setPageNumber(1)
            setLabels([])
          }}
        />
        {sourceNote && (
          <PageSelect
            note={sourceNote}
            pageNumber={pageNumber}
            onChange={(num) => {
              setPageNumber(num)
              setLabels([])
            }}
          />
        )}
      </div>
      {sourceNote && (
        <>
          <div className="row between wrap">
            <button
              className="outline"
              disabled={isDetecting}
              onClick={() => detectLabels(sourceNote)}
            >
              {isDetecting ? 'Okunuyor…' : 'Etiketleri bul'}
            </button>
            <Zoom zoom={zoom} onZoom={setZoom} />
          </div>
          <small>
            {movingLabelId
              ? 'Seçtiğin maskenin yeni alanını çiz.'
              : 'Etiketin etrafına çiz. Numarayı, harfi ve oku dışarıda bırak. Her yanıtı özgün sayfadan onayla.'}
          </small>
          <Surface
            note={sourceNote}
            pageNumber={pageNumber}
            zoom={zoom}
            onBox={(box) => {
              if (movingLabelId) {
                updateLabel(
                  labels.findIndex((label) => label.id === movingLabelId),
                  { box },
                )
                setMovingLabelId('')
              } else setLabels([...labels, mask(box)])
            }}
          >
            {labels.map((label, i) => (
              <span key={label.id} style={coords(label.box)} className="selection">
                <b>{i + 1}</b>
              </span>
            ))}
          </Surface>
          {labels.map((label, i) => (
            <div key={label.id} className="linked">
              <div className="row wrap">
                <label>
                  Etiket {i + 1}
                  <input
                    value={label.answer}
                    placeholder="Kaynaktan gir"
                    onChange={(e) => updateLabel(i, { answer: e.target.value })}
                  />
                </label>
                <label>
                  Alternatifler {i + 1}
                  <input
                    value={label.aliases.join(',')}
                    placeholder="Virgülle ayır"
                    onChange={(e) => updateLabel(i, { aliases: e.target.value.split(',') })}
                  />
                </label>
              </div>
              <div className="row wrap">
                <label className="row grow">
                  <input
                    type="checkbox"
                    disabled={!label.answer.trim()}
                    checked={label.verified}
                    onChange={(e) => updateLabel(i, { verified: e.target.checked })}
                  />
                  Kaynaktan onayladım
                </label>
                <button
                  aria-pressed={movingLabelId === label.id}
                  onClick={() => setMovingLabelId(movingLabelId === label.id ? '' : label.id)}
                >
                  Yeniden çiz
                </button>
                <button
                  onClick={() => {
                    setMovingLabelId('')
                    setLabels(labels.filter((t) => t !== label))
                  }}
                >
                  Kaldır
                </button>
              </div>
            </div>
          ))}
          <div className="vGrid">
            <label>
              İstasyon adı
              <input value={title} onChange={(e) => setTitle(e.target.value)} />
            </label>
            <label>
              Yanıt biçimi
              <select value={mode} onChange={(e) => setMode(e.target.value as Station['mode'])}>
                <option value="type">Yazılı</option>
                <option value="point">Bölgeyi seç</option>
              </select>
            </label>
            <label>
              Tur süresi · sn (0 serbest)
              <input
                type="number"
                min={0}
                max={7200}
                value={timeLimitSeconds || ''}
                onChange={(e) =>
                  setTimeLimitSeconds(Math.min(7200, Math.max(0, Math.floor(+e.target.value))))
                }
              />
            </label>
          </div>
          <button
            className="primary"
            disabled={
              !labels.length ||
              labels.some((label) => !label.answer.trim() || !label.verified) ||
              isDetecting
            }
            onClick={() => saveStation(sourceNote)}
          >
            Turu başlat
          </button>
        </>
      )}
    </section>
  )
}
function Round({
  station,
  note,
  edit,
  list,
}: {
  station: Station
  note: Note
  edit: () => void
  list: () => void
}) {
  const { openTool } = useDesk()
  const [zoom, setZoom] = useState(1)
  const [typedAnswer, setTypedAnswer] = useState('')
  const [confidence, setConfidence] = useState<Attempt['confidence'] | ''>('')
  const [selectedPoint, setSelectedPoint] = useState<{ x: number; y: number }>()
  const [now, setNow] = useState(Date.now)
  const answers =
    useLiveQuery(() => db.attempts.bulkGet(station.attempts), [station.attempts]) ?? []
  const target = station.labels[station.index],
    isTextMode = station.mode === 'type',
    remainingSeconds = Math.max(0, Math.ceil((station.start + station.seconds * 1000 - now) / 1000))
  useEffect(() => {
    if (station.done) return
    sessionStorage.setItem('medfoy-round', station.id)
    const timer = station.seconds ? setInterval(() => setNow(Date.now()), 500) : undefined
    return () => {
      sessionStorage.removeItem('medfoy-round')
      clearInterval(timer)
    }
  }, [station.id, station.seconds, station.done])
  useEffect(() => {
    if (station.seconds && !station.done && !remainingSeconds)
      void db.stations.update(station.id, { done: true })
  }, [station.seconds, station.done, remainingSeconds, station.id])
  async function submit() {
    if (
      !confidence ||
      !target ||
      station.done ||
      (station.seconds && Date.now() >= station.start + station.seconds * 1000)
    )
      return
    const targetBox = target.box,
      accepted = [target.answer, ...target.aliases].map(normalize),
      actual = normalize(typedAnswer)
    const isCorrect = isTextMode
      ? accepted.includes(actual)
        ? true
        : accepted.some((a) => near(a, actual) > 0.65)
          ? null
          : false
      : !!selectedPoint &&
        selectedPoint.x >= targetBox.x &&
        selectedPoint.x <= targetBox.x + targetBox.width &&
        selectedPoint.y >= targetBox.y &&
        selectedPoint.y <= targetBox.y + targetBox.height
    await db.transaction('rw', db.stations, db.attempts, async () => {
      const fresh = await db.stations.get(station.id)
      if (!fresh || fresh.round !== station.round || fresh.index !== station.index || fresh.done)
        return
      const attempt = selfCheck(
        pageRef(note, station.source.page, [targetBox]),
        isTextMode
          ? typedAnswer
          : 'Seçilen alan ' +
              Math.round(selectedPoint!.x * 100) +
              ' / ' +
              Math.round(selectedPoint!.y * 100),
        target.answer,
        isCorrect,
        confidence,
        answers.at(-1)?.created ?? station.start,
        uid(),
        station.id,
      )
      if (!isTextMode && selectedPoint) {
        const other = station.labels.find(
          (l) =>
            selectedPoint.x >= l.box.x &&
            selectedPoint.x <= l.box.x + l.box.width &&
            selectedPoint.y >= l.box.y &&
            selectedPoint.y <= l.box.y + l.box.height,
        )
        if (other) {
          attempt.chosen = other.answer
          attempt.source = pageRef(note, station.source.page, [other.box])
        }
      }
      await db.attempts.add(attempt)
      await db.stations.update(station.id, {
        attempts: [...station.attempts, attempt.id],
        index: station.index + 1,
        done: station.index + 1 === station.labels.length,
      })
    })
    setSelectedPoint(undefined)
    setTypedAnswer('')
    setConfidence('')
  }
  return (
    <>
      <Heading title={station.done ? 'Tur özeti' : 'Pratik sınav'}>
        <button className="outline" onClick={list}>
          İstasyonlarım
        </button>
      </Heading>
      <section className="vPanel stack">
        <div className="row between wrap">
          <strong>
            {station.done ? station.index : station.index + 1} / {station.labels.length} ·{' '}
            {station.seconds ? remainingSeconds + ' sn' : 'Serbest tur'}
          </strong>
          <Zoom zoom={zoom} onZoom={setZoom} />
        </div>
        {!station.done && target && (
          <h3>
            {isTextMode
              ? 'Vurgulanan ' + (station.index + 1) + '. kapalı etiketi yaz.'
              : target.answer + ' için kapalı bölgeye dokun.'}
          </h3>
        )}
        <Surface
          note={note}
          pageNumber={station.source.page}
          zoom={zoom}
          label="Numaralı maskelerle pratik sayfası"
          onPoint={!isTextMode && !station.done ? (x, y) => setSelectedPoint({ x, y }) : undefined}
        >
          {station.labels.map((l, i) =>
            station.opened.includes(l.id) || station.done ? null : (
              <span
                key={l.id}
                style={coords(l.box)}
                className={'mask ' + (isTextMode && i === station.index ? 'target' : '')}
              >
                {i + 1}
              </span>
            ),
          )}
          {selectedPoint && (
            <span
              className="mask"
              style={{
                top: selectedPoint.y * 100 + '%',
                left: selectedPoint.x * 100 + '%',
                width: 13,
                height: 13,
                background: '#ffcb72',
                borderRadius: '50%',
              }}
            />
          )}
        </Surface>
        {!station.done ? (
          <>
            {isTextMode && (
              <label>
                Yanıt
                <input
                  autoComplete="off"
                  value={typedAnswer}
                  onChange={(e) => setTypedAnswer(e.target.value)}
                />
              </label>
            )}
            {!isTextMode && (
              <div className="switches" aria-label="Numarayla bölge seç">
                {station.labels.map((l, i) => (
                  <button
                    key={l.id}
                    aria-pressed={
                      !!selectedPoint &&
                      selectedPoint.x >= l.box.x &&
                      selectedPoint.x <= l.box.x + l.box.width &&
                      selectedPoint.y >= l.box.y &&
                      selectedPoint.y <= l.box.y + l.box.height
                    }
                    onClick={() =>
                      setSelectedPoint({
                        x: l.box.x + l.box.width / 2,
                        y: l.box.y + l.box.height / 2,
                      })
                    }
                  >
                    {i + 1}. alan
                  </button>
                ))}
              </div>
            )}
            <Confidence value={confidence} change={setConfidence} />
            <button
              className="primary"
              disabled={!confidence || !(isTextMode ? typedAnswer.trim() : selectedPoint)}
              onClick={submit}
            >
              Yanıtı gönder
            </button>
            {station.labels.slice(0, station.index).map((l, i) =>
              station.opened.includes(l.id) ? (
                <p key={l.id}>
                  {i + 1} · {l.answer}
                </p>
              ) : (
                <button
                  key={l.id}
                  onClick={() =>
                    db.stations.update(station.id, { opened: [...station.opened, l.id] })
                  }
                >
                  {i + 1}. etiketi aç
                </button>
              ),
            )}
          </>
        ) : (
          <>
            {station.labels.map((l, i) => {
              const attempt = answers[i]
              return (
                <p key={l.id}>
                  {i + 1} · {l.answer} ·{' '}
                  {attempt
                    ? attempt.chosen +
                      ' / ' +
                      (attempt.correct === null ? 'İncele' : attempt.correct ? 'Doğru' : 'Yanlış')
                    : 'Yanıtsız'}
                </p>
              )
            })}
            <Citation source={station.source} compact />
            <div className="row wrap">
              <button className="primary" onClick={() => openTool({ name: 'review' })}>
                Tekrarı aç
              </button>
              <button onClick={edit}>Düzenle ve yeniden çöz</button>
              <button
                className="danger"
                onClick={() => {
                  if (confirm('İstasyonu silmek istiyor musun? Denemeler kalır.'))
                    void db.stations.delete(station.id)
                }}
              >
                İstasyonu sil
              </button>
            </div>
          </>
        )}
      </section>
    </>
  )
}
