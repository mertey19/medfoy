import { useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, digest, discard, original, store } from '@/lib/storage'
import { uid, type Recording, type Segment, pageRef, refOf } from '@/lib/study'
import { pageKey, type Note, size } from '@/lib/types'
import { captions, audioDuration, transcribe, prepareSpeech, slideIndex, align } from '@/lib/speech'
import {
  Heading,
  type Screen,
  selectDoc,
  useDesk,
  DocSelect,
  PageSelect,
  Citation,
  problem,
} from './Desk'
import { useWork } from './Work'
export function Audio({ screen }: { screen: Screen }) {
  const { notes, notify } = useDesk()
  const [noteId, setNoteId] = useState(screen.source?.doc ?? selectDoc(notes, screen)?.id)
  const selectedNote = notes.find((note) => note.id === noteId)
  const [recordingId, setRecordingId] = useState(screen.id)
  const [hasConsent, setHasConsent] = useState(false)
  const [language, setLanguage] = useState('turkish')
  const [isImporting, setIsImporting] = useState(false)
  const allRecordings =
    useLiveQuery(() => db.recordings.orderBy('created').reverse().toArray()) ?? []
  const recordings = allRecordings.filter(
    (recording) =>
      recording.doc === noteId ||
      recording.segments.some((segment) => segment.source?.doc === noteId),
  )
  const activeRecording = recordings.find((t) => t.id === recordingId) ?? recordings[0]
  async function importRecording(file: File) {
    if (!hasConsent || !selectedNote) return
    setIsImporting(true)
    try {
      const hash = await digest(file),
        same = await db.recordings.where('hash').equals(hash).first()
      if (same && same.store !== 'missing') throw Error('Bu kayıt zaten ekli.')
      if (same && same.doc !== selectedNote.id) throw Error('Önce bağlı ders notunu seç.')
      if (await db.notes.where('hash').equals(hash).count()) throw Error('Ses dosyası seç.')
      const duration = await audioDuration(file)
      const source = await store(file, hash)
      const item: Recording = same
        ? { ...same, store: source }
        : {
            id: uid(),
            created: Date.now(),
            doc: selectedNote.id,
            hash,
            duration,
            size: file.size,
            store: source,
            name: file.name,
            mime: file.type,
            method: 'voice',
            cursor: 0,
            segments: [],
            lang: language,
          }
      try {
        await db.recordings.put(item)
      } catch (e) {
        await discard(item)
        throw e
      }
      setRecordingId(item.id)
      setHasConsent(false)
    } catch (e) {
      notify(problem(e))
    } finally {
      setIsImporting(false)
    }
  }
  return (
    <>
      <Heading title="Ders kaydı" />
      <section className="vPanel stack">
        <p>Yalnızca izinli kaydı ekle. Ses ve konuşma dökümü bu tarayıcıda kalır.</p>
        <div className="row wrap">
          <DocSelect
            notes={notes}
            id={noteId ?? ''}
            change={(v) => {
              setNoteId(v.id)
              setRecordingId(undefined)
            }}
          />
          <label>
            Konuşma dili
            <select value={language} onChange={(e) => setLanguage(e.target.value)}>
              <option value="turkish">Türkçe</option>
              <option value="english">İngilizce</option>
            </select>
          </label>
        </div>
        <label className="row">
          <input
            type="checkbox"
            checked={hasConsent}
            onChange={(e) => setHasConsent(e.target.checked)}
          />
          Kaydı kullanma iznim var
        </label>
        <input
          type="file"
          disabled={!hasConsent || isImporting || !selectedNote}
          aria-label="İzinli ses dosyası"
          accept="audio/*"
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) void importRecording(f)
            e.target.value = ''
          }}
        />
        {isImporting && <small>Ses cihazda doğrulanıyor…</small>}
        {recordings.length > 0 && (
          <label>
            Kayıt
            <select value={activeRecording?.id} onChange={(e) => setRecordingId(e.target.value)}>
              {recordings.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} · {size(r.size)}
                </option>
              ))}
            </select>
          </label>
        )}
      </section>
      {selectedNote && activeRecording && (
        <Player
          key={activeRecording.id + selectedNote.id}
          note={selectedNote}
          recording={activeRecording}
          start={screen.start}
          initial={screen.source?.doc === selectedNote.id ? screen.source.page : 0}
        />
      )}
    </>
  )
}
function Player({
  recording,
  note,
  start,
  initial,
}: {
  recording: Recording
  note: Note
  start?: number
  initial: number
}) {
  const audioElement = useRef<HTMLAudioElement>(null)
  const { notify } = useDesk()
  const [pageFilter, setPageFilter] = useState(initial)
  const [playbackSeconds, setPlaybackSeconds] = useState(start ?? 0)
  const [error, setError] = useState('')
  const whisperPreference = useLiveQuery(() => db.prefs.get('whisper'))
  const { run, busy, panel } = useWork()
  const isOriginalNote = recording.doc === note.id
  useEffect(() => {
    if (recording.store === 'missing') return
    const player = audioElement.current!
    let url = '',
      alive = true
    original({ hash: recording.hash, store: recording.store, size: recording.size })
      .then((blob) => {
        if (!alive) return
        url = URL.createObjectURL(blob.slice(0, blob.size, recording.mime))
        player.src = url
        if (start) player.currentTime = start
      })
      .catch((e) => setError(problem(e)))
    return () => {
      alive = false
      player.pause()
      player.removeAttribute('src')
      player.load()
      if (url) URL.revokeObjectURL(url)
    }
  }, [recording.hash, recording.store, start, recording.id, recording.size, recording.mime])
  function seek(seconds: number) {
    const player = audioElement.current!
    player.pause()
    player.currentTime = seconds
    setPlaybackSeconds(seconds)
  }
  async function removeRecording() {
    if (!confirm('Ses kaydı ile tüm zaman bağlantıları silinsin mi?')) return
    try {
      await db.recordings.delete(recording.id)
      await discard(recording)
    } catch (e) {
      notify(problem(e))
    }
  }
  async function importCaptions(file: File) {
    if (
      recording.segments.length &&
      !confirm('Mevcut döküm, düzenlemeler ve bağlantılar bu altyazıyla değişsin mi?')
    )
      return
    try {
      if (file.size > 5e6) throw Error('Altyazı dosyası 5 MB sınırını aşıyor.')
      const parts = captions(await file.text())
      if (parts.some((s) => s.end > recording.duration + 0.1))
        throw Error('Altyazı kayıttan uzun. Doğru dosyayı seç.')
      const segments = align(parts, await slideIndex(note), recording.duration)
      await db.recordings.update(recording.id, {
        method: 'subtitles',
        segments,
        cursor: recording.duration,
      })
    } catch (e) {
      notify(problem(e))
    }
  }
  const segments = recording.segments.filter((s) =>
    s.source ? s.source.doc === note.id : isOriginalNote,
  )
  const visibleSegments = segments.filter((s) => pageFilter === 0 || s.source?.page === pageFilter)
  const current = segments.find((s) => s.start <= playbackSeconds && playbackSeconds < s.end)
  if (recording.store === 'missing')
    return <p>Orijinal kayıt eksik. İzin kutusunu işaretleyip aynı ses dosyasını seç.</p>
  return (
    <>
      <section className="vPanel stack">
        <div className="row between wrap">
          <strong>{recording.name}</strong>
          <button disabled={busy} className="danger" onClick={removeRecording}>
            Kaydı sil
          </button>
        </div>
        {error && <p role="alert">{error}</p>}
        <audio
          controls
          preload="metadata"
          ref={audioElement}
          onTimeUpdate={(e) => setPlaybackSeconds(e.currentTarget.currentTime)}
        />
        {current?.source && (
          <Citation compact label="Bu saniyedeki slayt" source={current.source} />
        )}
        {isOriginalNote && (
          <>
            <small>
              Whisper tiny · {recording.lang === 'turkish' ? 'Türkçe' : 'İngilizce'} · yaklaşık 45
              MB model ve yerel WebAssembly. İlk hazırlık internet ve boş disk alanı gerektirir.
              Uzun kayıtlar için 16 bit PCM WAV kullan. Otomatik dökümü dinleyerek kontrol et.
            </small>
            {!whisperPreference ? (
              <button
                className="outline"
                disabled={busy || !recording.store}
                onClick={() => run(({ signal, step }) => prepareSpeech(signal, step))}
              >
                Konuşma modelini indir
              </button>
            ) : (
              recording.cursor < recording.duration && (
                <button
                  disabled={busy}
                  className="primary"
                  onClick={() =>
                    run(({ signal, step }) => transcribe(recording, note, signal, step))
                  }
                >
                  {recording.cursor ? 'Çözümlemeyi sürdür' : 'Sesi cihazda çöz'}
                </button>
              )
            )}
            {panel}
            <label>
              VTT veya SRT içe aktar
              <input
                type="file"
                accept=".srt,.vtt"
                disabled={busy}
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  if (f) void importCaptions(f)
                  e.target.value = ''
                }}
              />
            </label>
          </>
        )}
        <div className="row between wrap">
          <strong data-testid="speechState">
            {recording.method === 'voice' ? 'Yerel konuşma tanıma' : 'Altyazı'} ·{' '}
            {recording.cursor.toFixed(1)} / {recording.duration.toFixed(1)} sn
          </strong>
          <label className="row">
            <input
              type="checkbox"
              checked={!!pageFilter}
              onChange={(e) => setPageFilter(e.target.checked ? initial || 1 : 0)}
            />
            Sayfaya göre süz
          </label>
          {pageFilter > 0 && (
            <PageSelect note={note} pageNumber={pageFilter} onChange={setPageFilter} />
          )}
        </div>
        {!visibleSegments.length && <p>Buraya bağlı zaman aralığı yok.</p>}
      </section>
      {visibleSegments.map((s) => (
        <FragmentRow key={s.id} recording={recording} note={note} segment={s} seek={seek} />
      ))}
    </>
  )
}
function FragmentRow({
  recording,
  note,
  segment,
  seek,
}: {
  recording: Recording
  note: Note
  segment: Segment
  seek: (x: number) => void
}) {
  const { notify } = useDesk()
  const [isEditing, setIsEditing] = useState(false)
  const [draft, setDraft] = useState(segment)
  const [pageNumber, setPageNumber] = useState(segment.source?.page ?? 1)
  const scan = useLiveQuery(
    () => (isEditing ? db.pages.get(pageKey(note.id, pageNumber)) : undefined),
    [note.id, pageNumber, isEditing],
  )
  const [regionId, setRegionId] = useState(segment.source?.region ?? '')
  async function saveSegment(next: Segment) {
    if (
      !next.text.trim() ||
      next.start < 0 ||
      next.start >= next.end ||
      next.end > recording.duration + 0.1
    ) {
      notify('Metni ve zaman aralığını kontrol et.')
      return
    }
    await db.recordings.update(recording.id, (v) => {
      v.segments = v.segments
        .map((k) => (k.id === segment.id ? next : k))
        .sort((a, b) => a.start - b.start)
    })
    setIsEditing(false)
    setDraft(next)
  }
  return (
    <article className="vPanel stack segment">
      <div className="row between wrap">
        <button className="outline" onClick={() => seek(segment.start)}>
          {segment.start.toFixed(2)} – {segment.end.toFixed(2)} sn
        </button>
        <span className="pill">
          {segment.manual
            ? 'Öğrenci düzeltmesi'
            : segment.weak
              ? 'Aday · Zayıf eşleşme'
              : 'Otomatik eşleşme'}
        </span>
        <button
          aria-pressed={segment.important}
          onClick={() => saveSegment({ ...segment, important: !segment.important })}
        >
          Önemli
        </button>
      </div>
      {isEditing ? (
        <>
          <label>
            Döküm
            <textarea
              value={draft.text}
              onChange={(e) => setDraft({ ...draft, text: e.target.value })}
            />
          </label>
          <div className="row wrap">
            {(['start', 'end'] as const).map((k) => (
              <label key={k}>
                {k === 'start' ? 'Başlangıç' : 'Bitiş'}
                <input
                  type="number"
                  step={0.01}
                  value={draft[k]}
                  onChange={(e) => setDraft({ ...draft, [k]: +e.target.value })}
                />
              </label>
            ))}
            <PageSelect
              note={note}
              pageNumber={pageNumber}
              onChange={(v) => {
                setPageNumber(v)
                setRegionId('')
              }}
            />
          </div>
          <label>
            Belge bölgesi
            <select value={regionId} onChange={(e) => setRegionId(e.target.value)}>
              <option value="">Tam sayfa</option>
              {scan?.blocks.map((b) => (
                <option key={b.evidenceId} value={b.evidenceId}>
                  {b.text || b.regionType}
                </option>
              ))}
            </select>
          </label>
          <button
            className="primary"
            onClick={() => {
              const selectedRegion = scan?.blocks.find((k) => k.evidenceId === regionId)
              void saveSegment({
                ...draft,
                manual: true,
                weak: false,
                source: selectedRegion ? refOf(selectedRegion) : pageRef(note, pageNumber),
              })
            }}
          >
            Aralığı kaydet
          </button>
        </>
      ) : (
        <>
          <p>{segment.text}</p>
          <div className="row between wrap">
            {segment.source ? (
              <Citation source={segment.source} compact />
            ) : (
              <small>Slayt bulunamadı.</small>
            )}
            <button onClick={() => setIsEditing(true)}>Bağlantıyı düzelt</button>
          </div>
        </>
      )}
    </article>
  )
}
