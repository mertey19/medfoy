import { useEffect, useRef, useState } from 'react'
import { invalidateTextIndex } from '@/lib/database'
import {
  BookOpen,
  ChevronDown,
  FileText,
  FileImage,
  Folder,
  MoreHorizontal,
  Pause,
  Play,
  RefreshCw,
  Trash2,
  Tag,
  FileUp,
  Save,
} from 'lucide-react'
import { maxBodyBytes, maxPdfBytes } from '@/lib/scan-limits'
import { db, forget } from '@/lib/storage'
import { enqueue, pause } from '@/lib/ingest'
import {
  type Note,
  type Place,
  type Block,
  type Scan,
  size,
  regionNames,
  errorText,
} from '@/lib/types'
import { normalize } from '@/lib/terms'
import { Modal } from './Common'
import { Paper } from './Paper'
import { locationOf } from '@/lib/geometry'

export function folders(place: Place) {
  return [place.term, place.board, place.course].filter(Boolean)
}
export function scopes(notes: Note[]) {
  const groups = new Map<string, { name: string; ids: string[] }>()
  for (const note of notes) {
    const parts = folders(note)
    if (!parts.length) parts.push('Sınıflandırılmamış')
    for (let i = 0; i < parts.length; i++) {
      const path = parts.slice(0, i + 1),
        key = JSON.stringify(path)
      const group = groups.get(key) ?? { name: path.join(' / '), ids: [] }
      group.ids.push(note.id)
      groups.set(key, group)
    }
  }
  return groups
}
export function Tree({
  notes,
  scope,
  choose,
  manage,
  open,
}: {
  notes: Note[]
  scope: string
  choose: (s: string) => void
  manage: (n: Note) => void
  open: (n: Note) => void
}) {
  const [collapsedFolders, setCollapsedFolders] = useState<string[]>([])
  const groups = scopes(notes)
  return (
    <div className="tree">
      {Array.from(groups.entries()).map(([key, group]) => {
        const path = JSON.parse(key) as string[]
        const collapsed = collapsedFolders.includes(key)
        if (collapsedFolders.some((h) => h !== key && key.startsWith(h.slice(0, -1) + ',')))
          return null
        return (
          <div key={key} style={{ paddingLeft: (path.length - 1) * 9 }}>
            <div className={'row treeFolder ' + (scope === key ? 'selected' : '')}>
              <button
                className="icon"
                aria-label={collapsed ? 'Genişlet' : 'Daralt'}
                onClick={() =>
                  setCollapsedFolders(
                    collapsed
                      ? collapsedFolders.filter((h) => h !== key)
                      : [...collapsedFolders, key],
                  )
                }
              >
                <ChevronDown style={{ transform: collapsed ? 'rotate(-90deg)' : '' }} />
              </button>
              <button className="grow" onClick={() => choose(key)} title={group.name}>
                <Folder />
                <span className="ellipsis">{path.at(-1)}</span>
              </button>
            </div>
            {!collapsed &&
              notes
                .filter(
                  (note) =>
                    group.ids.includes(note.id) &&
                    Math.max(1, folders(note).length) === path.length,
                )
                .map((note) => (
                  <div key={note.id} className="row treeNote">
                    <button title={note.name} className="grow" onClick={() => open(note)}>
                      <FileText />
                      <span className="ellipsis">{note.name}</span>
                    </button>
                    <button
                      className="icon"
                      aria-label={note.name + ' işlemleri'}
                      onClick={() => manage(note)}
                    >
                      <MoreHorizontal />
                    </button>
                  </div>
                ))}
          </div>
        )
      })}
    </div>
  )
}
export function PlaceFields({
  value,
  onChange,
  notes,
}: {
  value: Place
  onChange: (p: Place) => void
  notes: Note[]
}) {
  return (
    <div className="fields">
      {(['term', 'board', 'course'] as const).map((field, i) => (
        <label key={field}>
          {['Dönem', 'Kurul veya staj', 'Ders'][i]}
          <input
            maxLength={65}
            list={field}
            value={value[field]}
            onChange={(e) => onChange({ ...value, [field]: e.target.value })}
            placeholder="İsteğe bağlı"
          />
          <datalist id={field}>
            {Array.from(new Set(notes.map((n) => n[field]))).map((v) => (
              <option value={v} key={v} />
            ))}
          </datalist>
        </label>
      ))}
    </div>
  )
}
export function Progress({ note }: { note: Note }) {
  return (
    <small className="progress">
      {note.store === 'missing'
        ? 'Orijinali seç'
        : note.total
          ? note.ready + '/' + note.total + ' sayfa hazır'
          : note.state === 'error'
            ? 'Açılamadı'
            : 'Belge okunuyor…'}
      {note.state === 'paused'
        ? ' · Duraklatıldı'
        : note.state === 'error' && note.total
          ? ' · Hata'
          : ''}
    </small>
  )
}
function isTransferring(note: Note) {
  return (
    note.transfer === 'preparing' ||
    note.transfer === 'upload' ||
    note.transfer === 'background' ||
    note.transfer === 'accepted'
  )
}
function Delivery({ note }: { note: Note }) {
  if (note.store === 'missing' || note.kind !== 'pdf') return null
  if (note.transfer === 'preparing')
    return (
      <>
        {' '}
        ·{' '}
        {note.total
          ? (note.prepared ?? 0) + '/' + note.total + ' sayfa aktarıma hazır'
          : 'Sıra bekliyor'}
      </>
    )
  if (note.transfer === 'upload' || note.transfer === 'background')
    return note.prepared ? (
      <>
        {' '}
        · {note.prepared}/{note.total} sayfa aktarıldı
      </>
    ) : (
      <> · {note.transfer === 'background' ? 'Arka planda yükleniyor' : 'Buluta aktarılıyor'}</>
    )
  if (note.transfer === 'accepted') return <> · Bulutta taranıyor</>
  if (note.transfer === 'quota')
    return (
      <> · Kota sınırı · {note.state === 'ready' ? 'Cihazda tamamlandı' : 'Cihazda devam ediyor'}</>
    )
  if (note.transfer === 'large') return <> · {maxPdfBytes / 1_000_000} MB üzeri, cihazda</>
  if (note.transfer === 'local') return <> · Cihazda tarama</>
  if (note.transfer === 'ocr') return <> · Görseller bulutta tarandı, PDF’nin tamamı cihazda</>
  if (note.transfer === 'unavailable') return <> · Bulut işlemi tamamlanamadı · Cihazda</>
  if (note.transfer === 'syncing' && note.state === 'indexing') return <> · Cihazda tamamlanıyor</>
  if (note.transfer === 'partial') return <> · Eksik sayfalar cihazda tamamlandı</>
  if (note.transfer === 'mixed')
    return note.size > maxBodyBytes ? (
      <> · Eksik sayfalar cihazda tamamlandı</>
    ) : (
      <> · Metin bulutta, görseller cihazda tarandı</>
    )
  if (note.transfer === 'visual') return <> · Görseller cihazda tarandı</>
  if (note.transfer === 'synced') return <> · Bulutta tarandı, PDF cihazda</>
  if (note.total > 0 && note.ready === note.total && note.state === 'ready')
    return <> · PDF’nin tamamı cihazda</>
  return null
}
export function NoteList({
  notes,
  manage,
  open,
}: {
  notes: Note[]
  manage: (n: Note) => void
  open: (n: Note) => void
}) {
  return (
    <div className="noteList">
      {notes.map((note) => (
        <div className="row file" key={note.id}>
          <button className="grow" onClick={() => open(note)}>
            <span className="fileIcon">{note.kind === 'pdf' ? <FileText /> : <FileImage />}</span>
            <span className="grow left">
              <strong className="ellipsis">{note.name}</strong>
              <small>
                {size(note.size)}
                {!isTransferring(note) && (
                  <>
                    {' '}
                    · <Progress note={note} />
                  </>
                )}
                <Delivery note={note} />
              </small>
              {note.total > note.ready && note.store !== 'missing' && (
                <progress
                  className="fileMeter"
                  aria-label={
                    note.transfer === 'preparing'
                      ? 'Aktarıma hazır sayfalar'
                      : isTransferring(note)
                        ? 'Bulut işlemi'
                        : 'Hazır sayfalar'
                  }
                  value={
                    note.transfer === 'preparing'
                      ? (note.prepared ?? 0)
                      : isTransferring(note)
                        ? undefined
                        : note.ready
                  }
                  max={note.total}
                />
              )}
            </span>
          </button>
          {note.state === 'indexing' && (
            <button className="icon" title="Duraklat" onClick={() => pause(note.id)}>
              <Pause />
            </button>
          )}
          {note.state === 'error' && !note.total && note.store !== 'missing' && (
            <button
              className="icon"
              title="Cihazda tekrar dene"
              aria-label={note.name + ' dosyasını cihazda tekrar aç'}
              onClick={() => enqueue(note)}
            >
              <RefreshCw />
            </button>
          )}
          {note.state === 'paused' && note.store !== 'missing' && (
            <button className="icon" title="Devam et" onClick={() => enqueue(note)}>
              <Play />
            </button>
          )}
          <button className="icon" aria-label={'Düzenle ' + note.name} onClick={() => manage(note)}>
            <MoreHorizontal />
          </button>
        </div>
      ))}
    </div>
  )
}
function ScanPrint({ note }: { note: Note }) {
  const job = useRef<AbortController | null>(null)
  const [page, setPage] = useState(0)
  const [status, setStatus] = useState('')
  useEffect(() => () => job.current?.abort(), [])
  async function start() {
    if (job.current) return
    const controller = new AbortController()
    job.current = controller
    setStatus('')
    setPage(1)
    try {
      const { refreshPrint } = await import('@/lib/refresh-print')
      const added = await refreshPrint(note, controller.signal, setPage)
      setStatus(added ? added + ' satır eklendi. Aramayı tekrarla.' : 'Yeni satır bulunamadı.')
    } catch (e) {
      setStatus(
        controller.signal.aborted ? 'Tarama durdu. Eklenen satırlar korundu.' : errorText(e),
      )
    } finally {
      job.current = null
      setPage(0)
    }
  }
  return (
    <>
      <div className="row wrap">
        <button className="outline" onClick={page ? () => job.current?.abort() : start}>
          {page ? <Pause /> : <RefreshCw />}
          {page ? 'Taramayı durdur' : 'Küçük yazıları tara'}
        </button>
        {page > 0 && (
          <small>
            {page}/{note.total} sayfa
          </small>
        )}
      </div>
      <small role="status">
        {status ||
          (page
            ? 'Bu pencereyi açık tut. Kapatırsan tarama durur.'
            : 'Görsellerdeki küçük metinleri cihazda yeniden okur. Düzeltmelerin korunur.')}
      </small>
    </>
  )
}
function openingError(message: string) {
  if (/withResolvers|getOrInsert|Promise\.try|is not a function/i.test(message))
    return 'Tarayıcının PDF okuyucusu başlatılamadı. Sayfayı yenileyip cihazda tekrar dene. Sorun sürerse tarayıcıyı güncelle.'
  if (/password/i.test(message)) return 'PDF parola korumalı. Parolasız bir kopyasını seç.'
  if (/Invalid PDF|Missing PDF|corrupt|empty PDF/i.test(message))
    return 'PDF eksik veya bozuk görünüyor. Dosyayı tekrar indirip açmayı dene.'
  if (/worker|chunkload|fetch|importing a module/i.test(message))
    return 'PDF okuyucusu yüklenemedi. Bağlantını kontrol et ve sayfayı yenile.'
  return message
}
export function Manage({
  note,
  notes,
  close,
  replace,
  removed,
  open,
  moved,
}: {
  note: Note
  notes: Note[]
  close: () => void
  replace: () => void
  removed: () => void
  open: () => void
  moved: () => void
}) {
  const [noteName, setNoteName] = useState(note.name)
  const [place, setPlace] = useState<Place>({
    term: note.term,
    board: note.board,
    course: note.course,
  })
  const [confirmDeletion, setConfirmDeletion] = useState(false)
  const [error, setError] = useState('')
  return (
    <Modal title="Belgeyi düzenle" close={close}>
      <label>
        Dosya adı
        <input maxLength={200} value={noteName} onChange={(e) => setNoteName(e.target.value)} />
      </label>
      <PlaceFields value={place} onChange={setPlace} notes={notes} />
      <div className="row between">
        <Progress note={note} />
        <small>
          {size(note.size)} · SHA-256 {note.hash.slice(0, 10)}
        </small>
      </div>
      {note.store === 'missing' && (
        <p>Aynı içeriğe sahip orijinali seçerek bağlantıları geri yükle.</p>
      )}
      {note.error && (
        <div role="alert">
          <p>{openingError(note.error)}</p>
          {note.error !== openingError(note.error) && (
            <details>
              <summary>Hata ayrıntısı</summary>
              <small style={{ overflowWrap: 'anywhere' }}>{note.error}</small>
            </details>
          )}
        </div>
      )}
      {Object.entries(note.failures).map(([page, message]) => (
        <div className="row between" key={page}>
          s. {page} · {message}
          <button onClick={() => enqueue(note, +page)}>
            <RefreshCw />
            Tekrar dene
          </button>
        </div>
      ))}
      <div className="row wrap">
        {note.store !== 'missing' && note.total > 0 && (
          <button className="outline" onClick={open}>
            <BookOpen />
            Aç
          </button>
        )}
        {note.store !== 'missing' && note.state !== 'ready' && (
          <button
            className="outline"
            onClick={() => (note.state === 'indexing' ? pause(note.id) : enqueue(note))}
          >
            {note.state === 'indexing'
              ? 'Duraklat'
              : note.state === 'error' && !note.total
                ? 'Cihazda tekrar dene'
                : 'İşlemeyi sürdür'}
          </button>
        )}
        <button className="outline" onClick={replace}>
          <FileUp />
          {note.store === 'missing' ? 'Orijinali seç' : 'Yeni sürüm ekle'}
        </button>
      </div>
      {note.store !== 'missing' && (
        <small>Yeni sürüm ayrı bir belge olur. Önceki kaynak bağlantıları korunur.</small>
      )}
      {note.store !== 'missing' && note.kind === 'pdf' && note.state === 'ready' && (
        <ScanPrint note={note} />
      )}
      {error && <p role="alert">{error}</p>}
      {confirmDeletion ? (
        <>
          <p>
            Orijinal belge ve dizini bu tarayıcıdan silinecek. Kayıtlı bağlantılar kullanılamayacak.
          </p>
          <div className="actions">
            <button onClick={() => setConfirmDeletion(false)}>Vazgeç</button>
            <button
              className="danger"
              onClick={async () => {
                try {
                  await pause(note.id)
                  await forget(note)
                  removed()
                } catch (e) {
                  setError(errorText(e))
                }
              }}
            >
              Kalıcı olarak sil
            </button>
          </div>
        </>
      ) : (
        <div className="actions">
          <button className="danger" onClick={() => setConfirmDeletion(true)}>
            <Trash2 />
            Sil
          </button>
          <div className="grow" />
          <button
            className="primary"
            disabled={!noteName.trim()}
            onClick={async () => {
              await db.notes.update(note.id, { name: noteName.trim(), ...place })
              if (
                place.term !== note.term ||
                place.board !== note.board ||
                place.course !== note.course
              )
                moved()
              close()
            }}
          >
            <Save />
            Kaydet ve taşı
          </button>
        </div>
      )}
    </Modal>
  )
}
export function Regions({
  note,
  scan,
  initial,
  close,
  changed,
}: {
  note: Note
  scan: Scan
  initial?: string
  close: () => void
  changed: (b: Block) => void
}) {
  const [selectedRegionId, setSelectedRegionId] = useState(initial ?? scan.blocks[0].evidenceId)
  const selectedBlock = scan.blocks.find((t) => t.evidenceId === selectedRegionId) ?? scan.blocks[0]
  return (
    <Modal title={'Bölgeler · s. ' + scan.pageNumber} close={close}>
      <select
        aria-label="Bölge"
        value={selectedRegionId}
        onChange={(e) => setSelectedRegionId(e.target.value)}
      >
        {scan.blocks.map((region, i) => (
          <option value={region.evidenceId} key={region.evidenceId}>
            {i + 1}. {regionNames[region.regionType]} · {locationOf(region.rects)} ·{' '}
            {region.text.slice(0, 45)}
          </option>
        ))}
      </select>
      <Paper note={note} block={selectedBlock} pageNumber={selectedBlock.pageNumber} cropToBlock />
      <form
        key={selectedRegionId}
        onSubmit={async (e) => {
          e.preventDefault()
          const data = new FormData(e.currentTarget)
          const text = String(data.get('text') ?? selectedBlock.text).trim()
          const tags = String(data.get('tags') ?? '')
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
          const updated = {
            ...selectedBlock,
            text,
            tags,
            normalized: normalize(text),
            corrected: text !== selectedBlock.original,
          }
          const blocks = scan.blocks.map((t) =>
            t === selectedBlock
              ? updated
              : t.related.includes(selectedBlock.evidenceId) && selectedBlock.text
                ? { ...t, context: t.context.replace(selectedBlock.text, text) }
                : t,
          )
          await db.transaction('rw', db.pages, db.notes, db.vectors, db.questions, async () => {
            await db.pages.put({ ...scan, blocks })
            if (text !== selectedBlock.text)
              await db.questions.toCollection().modify((question) => {
                for (const option of question.options)
                  for (const link of option.links)
                    if (
                      link.source.region === selectedBlock.evidenceId &&
                      link.source.hash === note.hash
                    ) {
                      link.review = link.review === 'rejected' ? 'rejected' : 'candidate'
                      link.quote = text
                      link.effect = 'unknown'
                      link.old = undefined
                      link.replacement = undefined
                      link.word = ''
                      link.updated = Date.now()
                    }
              })
            await invalidateTextIndex(scan)
            await db.vectors.delete('vision:' + selectedBlock.evidenceId)
          })
          changed(updated)
        }}
      >
        {selectedBlock.confidence !== null ? (
          <label>
            OCR metnini düzelt · %{selectedBlock.confidence}
            <textarea name="text" required defaultValue={selectedBlock.text} maxLength={1800} />
          </label>
        ) : (
          <p>{selectedBlock.text || selectedBlock.context}</p>
        )}
        <label>
          Konu etiketleri
          <input
            name="tags"
            maxLength={350}
            defaultValue={selectedBlock.tags.join(', ')}
            placeholder="Virgülle ayır"
          />
        </label>
        <div className="actions">
          <button className="primary">
            <Tag />
            Kaydet ve dizini güncelle
          </button>
        </div>
      </form>
    </Modal>
  )
}
