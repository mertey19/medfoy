import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '@/lib/storage'
import { pageKey, type Note } from '@/lib/types'
import { uid, pageRef, type Version, type Change, type Source } from '@/lib/study'
import { pairPages, signatures, focused } from '@/lib/diff'
import { check } from '@/lib/questions'
import { Citation, Heading, type Screen, useDesk, DocSelect, PageSelect, problem } from './Desk'
import { useWork } from './Work'

function delta(text: string, other: string, before: boolean) {
  const words = other.split(/\s+/)
  return text
    .split(/\s+/)
    .map((w, i) =>
      w === words[i] ? w + ' ' : before ? <del key={i}>{w} </del> : <ins key={i}>{w} </ins>,
    )
}
function ChangeView({
  version,
  change,
  older,
  newer,
  remap,
}: {
  version: Version
  change: Change
  older: Note
  newer: Note
  remap: (a: number, b: number) => void
}) {
  const { notify, openTool } = useDesk()
  const [targetPage, setTargetPage] = useState(change.next ?? 1)
  const [showMovePreview, setShowMovePreview] = useState(false)
  const oldScan = useLiveQuery(
    () => db.pages.get(pageKey(older.id, change.old ?? 0)),
    [older.id, change.old],
  )
  const newScan = useLiveQuery(
    () => db.pages.get(pageKey(newer.id, change.next ?? 0)),
    [newer.id, change.next],
  )
  const affected = useLiveQuery(async () => {
    const matchesOldPage = (s?: Source) => s?.hash === older.hash && s.page === change.old
    return {
      attempts: (await db.attempts.toArray()).filter(
        (x) => matchesOldPage(x.source) || matchesOldPage(x.other),
      ),
      questions: (await db.questions.toArray()).filter((q) =>
        q.options.some((o) =>
          o.links.some((l) => matchesOldPage(l.source) && l.review !== 'rejected'),
        ),
      ),
      pins: (await db.pins.toArray()).filter((t) => matchesOldPage(t.source)),
      stations: (await db.stations.toArray()).filter((s) => matchesOldPage(s.source)),
      recordings: (await db.recordings.toArray()).flatMap((t) =>
        t.segments.filter((s) => matchesOldPage(s.source)).map((s) => ({ t, s })),
      ),
      studies: [...(await db.history.toArray()), ...(await db.saved.toArray())].filter(
        (x) => x.version === older.hash && x.page === change.old,
      ),
    }
  }, [older.id, older.hash, change.old])
  const affectedCount = affected ? Object.values(affected).reduce((s, t) => s + t.length, 0) : 0
  const before = focused(oldScan?.blocks ?? [], newScan?.blocks ?? [], change) ?? change.before
  const after = focused(newScan?.blocks ?? [], oldScan?.blocks ?? [], change) ?? change.after
  const oldText = oldScan?.blocks.find((t) => t.evidenceId === before?.region)?.text ?? '',
    newText = newScan?.blocks.find((t) => t.evidenceId === after?.region)?.text ?? ''
  async function confirmMove() {
    if (!after || !affected || !newScan) return
    const source = after
    try {
      await db.transaction(
        'rw',
        [db.versions, db.pins, db.questions, db.stations, db.recordings],
        async () => {
          const current = await db.versions.get(version.id)
          if (!current || current.changes.some((x) => x.old === change.old && x.approved)) return
          const copy = (s: Source) => pageRef(newer, source.page, s.boxes)
          for (const t of affected.pins)
            await db.pins.add({
              ...t,
              id: uid(),
              source: copy(t.source),
              from: t.id,
              created: Date.now(),
            })
          for (const t of affected.stations)
            await db.stations.add({
              ...t,
              id: uid(),
              source: copy(t.source),
              labels: t.labels.map((l) => ({ ...l, verified: false })),
              done: true,
              start: 0,
              round: uid(),
              opened: [],
              attempts: [],
              index: 0,
              title: t.title + ' · Yeniden doğrula',
            })
          for (const q of affected.questions) {
            await db.questions.update(q.id, (fresh) => {
              for (const o of fresh.options) {
                const links = o.links.filter(
                  (l) =>
                    l.review !== 'rejected' &&
                    l.source.hash === older.hash &&
                    l.source.page === change.old,
                )
                for (const l of links) {
                  const block =
                    newScan!.blocks.find((t) => t.text && t.text === l.quote) ??
                    newScan!.blocks.find((t) => t.evidenceId === source.region)
                  if (block && !o.links.some((t) => t.source.region === block.evidenceId))
                    o.links.push({ ...check(o.text, block), effect: 'unknown', author: 'student' })
                }
              }
            })
          }
          for (const { s, t } of affected.recordings)
            if (s.source)
              await db.recordings.update(t.id, (fresh) => {
                if (
                  !fresh.segments.some((e) => e.start === s.start && e.source?.hash === source.hash)
                )
                  fresh.segments.push({
                    ...s,
                    id: uid(),
                    source: copy(s.source!),
                    manual: true,
                    weak: false,
                  })
              })
          const text = 'Önceki sürüm · ' + older.name + ' · s. ' + change.old
          await db.pins.add({ id: uid(), created: Date.now(), text, source, from: version.id })
          await db.versions.update(version.id, {
            changes: current.changes.map((x) =>
              x.old === change.old ? { ...x, approved: true } : x,
            ),
          })
        },
      )
      setShowMovePreview(false)
      notify('Yeni sürüm bağlantısı kaydedildi. Eski kayıtlar korundu.')
    } catch (e) {
      notify(problem(e))
    }
  }
  return (
    <article className="vPanel stack">
      <div className="row between wrap">
        <h2>
          {change.old ?? '—'} → {change.next ?? '—'}
        </h2>
        <span className="pill">{change.changes.join(' · ') || 'Aynı'}</span>
      </div>
      {change.confidence < 0.78 && <strong>Sayfa eşleşmesini kontrol et</strong>}
      <div className="pair">
        <div>
          {before && <Citation source={before} />}
          <p>{delta(oldText, newText, true)}</p>
        </div>
        <div>
          {after && <Citation source={after} />}
          <p>{delta(newText, oldText, false)}</p>
        </div>
      </div>
      {change.old && (
        <details>
          <summary>Sayfa eşleşmesini düzelt</summary>
          <div className="row wrap">
            <PageSelect note={newer} pageNumber={targetPage} onChange={setTargetPage} />
            <button onClick={() => remap(change.old!, targetPage)}>Bu sayfayla eşleştir</button>
          </div>
        </details>
      )}
      {!!affectedCount && affected && (
        <details open>
          <summary>Etkilenen kayıtlar · {affectedCount}</summary>
          <div className="stack">
            {affected.attempts.map((t) => (
              <div key={t.id}>
                Yanıt · {t.chosen}
                {t.source && <Citation compact source={t.source} />}
              </div>
            ))}
            {affected.studies.map((t) => (
              <div key={t.id}>
                Geçmiş · {t.query}
                <Citation
                  compact
                  source={{ doc: older.id, hash: older.hash, page: t.page!, region: t.source }}
                />
              </div>
            ))}
            {affected.pins.map((t) => (
              <Citation compact key={t.id} label={t.text} source={t.source} />
            ))}
            {affected.questions.map((q) => (
              <button
                className="vList"
                key={q.id}
                onClick={() => openTool({ name: 'question', id: q.id })}
              >
                {q.stem}
              </button>
            ))}
            {affected.stations.map((t) => (
              <button key={t.id} onClick={() => openTool({ name: 'practice', id: t.id })}>
                {t.title}
              </button>
            ))}
            {affected.recordings.map(({ s, t }) => (
              <button
                key={s.id}
                onClick={() =>
                  openTool({ name: 'audio', id: t.id, source: s.source, start: s.start })
                }
              >
                Ders kaydı · {s.start} sn
              </button>
            ))}
          </div>
        </details>
      )}
      {change.old &&
        after &&
        (change.approved ? (
          <Citation source={after} label="Onaylı bağlantıyı aç" compact />
        ) : (
          <>
            <button className="outline" onClick={() => setShowMovePreview(!showMovePreview)}>
              Taşımayı önizle
            </button>
            {showMovePreview && (
              <div className="stack">
                <p>
                  Yeni sürümde s. {after.page} için bir kaynak kartı açılacak. Kartlar, ses
                  bağlantıları ve istasyon maskeleri aynı koordinatlarla kopyalanır. Maskeleri
                  yeniden doğrula. Bulunan soru kesitleri aday olur. Yanıtlar ve geçmiş eski sürümde
                  kalır. Sınıfa hiçbir şey gönderilmez.
                </p>
                <Citation source={after} />
                <button className="primary" onClick={confirmMove}>
                  Yeni bağlantıyı onayla
                </button>
              </div>
            )}
          </>
        ))}
    </article>
  )
}
export function Difference({ screen }: { screen: Screen }) {
  const { notes } = useDesk()
  const selected = notes.find((t) => t.id === screen.source?.doc)
  const [olderId, setOlderId] = useState(
    selected?.previous ?? selected?.id ?? notes[0]?.previous ?? notes[1]?.id ?? notes[0]?.id,
  )
  const [newerId, setNewerId] = useState(
    selected?.previous ? selected.id : notes.find((n) => n.id !== olderId)?.id,
  )
  const [changesOnly, setChangesOnly] = useState(true)
  const [changeIndex, setChangeIndex] = useState(0)
  const [changeType, setChangeType] = useState('')
  const older = notes.find((n) => n.id === olderId),
    newer = notes.find((n) => n.id === newerId)
  const comparison = useLiveQuery(
    () =>
      db.versions
        .where('older')
        .equals(olderId ?? '')
        .filter((t) => t.newer === newerId)
        .first(),
    [olderId, newerId],
  )
  const pagePairs = comparison?.changes ?? [],
    changes = pagePairs.filter((c) => c.changes.length),
    changeTypes = [...new Set(changes.flatMap((c) => c.changes))]
  const filteredChanges = (changesOnly ? changes : pagePairs).filter(
    (c) => !changeType || c.changes.includes(changeType),
  )
  const { run, busy, panel } = useWork()
  function compare(manual?: [number, number]) {
    if (!older || !newer || older.id === newer.id) return
    void run(async ({ signal, step }) => {
      const total = older.total + newer.total
      const oldSignatures = await signatures(older, signal, (x) => step(x, total, 'Sayfa'))
      const newSignatures = await signatures(newer, signal, (x) =>
        step(x + older.total, total, 'Sayfa'),
      )
      const manualPairs = new Map<number, number>()
      for (const c of pagePairs) if (c.old && c.next && c.approved) manualPairs.set(c.old, c.next)
      if (manual) {
        for (const [oldPage, newPage] of manualPairs)
          if (newPage === manual[1]) manualPairs.delete(oldPage)
        manualPairs.set(...manual)
      }
      const pairs = pairPages(older, newer, oldSignatures, newSignatures, manualPairs)
      signal.throwIfAborted()
      await db.versions.put({
        id: comparison?.id ?? uid(),
        older: older.id,
        newer: newer.id,
        created: Date.now(),
        changes: pairs.map((c) => ({
          ...c,
          approved: !!pagePairs.find((t) => t.approved && t.old === c.old && t.next === c.next),
        })),
      })
      setChangeIndex(0)
      setChangeType('')
    })
  }
  return (
    <>
      <Heading title="Slayt güncellemeleri" />
      <section className="vPanel stack">
        <p>İki sürümü seç. Karşılaştırma cihazında çalışır. Eski dosya ve kayıtlara dokunulmaz.</p>
        <div className="pair">
          <DocSelect
            notes={notes}
            id={olderId ?? ''}
            label="Önceki sürüm"
            change={(t) => {
              setOlderId(t.id)
              setChangeIndex(0)
              setChangeType('')
            }}
          />
          <DocSelect
            notes={notes}
            id={newerId ?? ''}
            label="Yeni sürüm"
            change={(t) => {
              setNewerId(t.id)
              setChangeIndex(0)
              setChangeType('')
            }}
          />
        </div>
        {(!older || !newer || olderId === newerId) && <small>Önce iki ayrı belge ekle.</small>}
        <button
          className="primary"
          disabled={busy || !older || !newer || olderId === newerId}
          onClick={() => compare()}
        >
          Sürümleri karşılaştır
        </button>
        {panel}
      </section>
      {comparison && older && newer && (
        <>
          <div className="row between wrap">
            <h2 data-testid="diffCount">{changes.length} değişen sayfa</h2>
            <label className="row">
              <input
                type="checkbox"
                checked={changesOnly}
                onChange={(e) => {
                  setChangesOnly(e.target.checked)
                  setChangeIndex(0)
                  setChangeType('')
                }}
              />
              Yalnız değişiklikleri çalış
            </label>
          </div>
          <div className="switches">
            {changeTypes.map((t) => (
              <button
                key={t}
                aria-pressed={t === changeType}
                onClick={() => {
                  setChangeType(t === changeType ? '' : t)
                  setChangeIndex(0)
                }}
              >
                {t} · {changes.filter((c) => c.changes.includes(t)).length}
              </button>
            ))}
          </div>
          {filteredChanges.length > 0 && (
            <div className="row between">
              <button disabled={changeIndex <= 0} onClick={() => setChangeIndex(changeIndex - 1)}>
                Önceki
              </button>
              <small>
                {changeIndex + 1} / {filteredChanges.length}
              </small>
              <button
                disabled={changeIndex + 1 >= filteredChanges.length}
                onClick={() => setChangeIndex(changeIndex + 1)}
              >
                Sonraki
              </button>
            </div>
          )}
          {filteredChanges[changeIndex] && (
            <ChangeView
              key={
                comparison.id +
                '-' +
                filteredChanges[changeIndex].old +
                '-' +
                filteredChanges[changeIndex].next
              }
              change={filteredChanges[changeIndex]}
              older={older}
              newer={newer}
              version={comparison}
              remap={(x, y) => compare([x, y])}
            />
          )}
        </>
      )}
    </>
  )
}
