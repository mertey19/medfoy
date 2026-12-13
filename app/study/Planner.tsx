import { useState, useEffect } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '@/lib/storage'
import { schedule, topics, topicKey, type Topic } from '@/lib/planner'
import { uid, type Plan } from '@/lib/study'
import { Heading, Citation, type Screen, useDesk } from './Desk'
import { useHistory } from './Review'
const time = (v: number) =>
  new Date(v).toLocaleTimeString('tr', { hour: '2-digit', minute: '2-digit' })
const local = (v: number) =>
  new Date(v - new Date(v).getTimezoneOffset() * 60000).toISOString().slice(0, 16)
export function Planner({ screen }: { screen: Screen }) {
  const plans = useLiveQuery(async () =>
    (await db.plans.toArray()).sort((a, b) => b.start - a.start),
  )
  if (!plans) return <Heading title="Final planı" />
  const item = plans[0] ?? null
  return (
    <>
      <Board key={item?.id} initial={item} screen={screen} />
      {plans.length > 1 && (
        <details className="vPanel">
          <summary>Önceki planlar · {plans.length - 1}</summary>
          {plans.slice(1).map((old) => (
            <article key={old.id} className="linked">
              <strong>
                {new Date(old.start).toLocaleString('tr')} · {old.budget} dk
              </strong>
              <small>
                Gerçekleşen {old.log.reduce((a, b) => a + b.mins, 0)} dk · {old.breaks} dk mola
                ayrılmıştı
              </small>
              {old.log.map((row) => (
                <p key={row.id}>
                  {row.title} · {row.mins} dk ·{' '}
                  {row.state === 'skip' ? 'Atlandı' : row.state === 'late' ? 'Gecikti' : 'Bitti'}
                </p>
              ))}
            </article>
          ))}
        </details>
      )}
    </>
  )
}
function Board({ initial, screen }: { initial: Plan | null; screen: Screen }) {
  const { notes, openTool, notify } = useDesk()
  const { questions, attempts, saved } = useHistory()
  const stations = useLiveQuery(() => db.stations.toArray()) ?? []
  const cards = useLiveQuery(() => db.pins.toArray()) ?? []
  const [now, setNow] = useState(() => new Date().getTime())
  const [studyPlan, setStudyPlan] = useState<Plan>(() => {
    const plan = initial ?? {
      id: uid(),
      budget: 360,
      breaks: 30,
      minutes: 10,
      deadline: Math.floor(now / 60000) * 60000 + 361 * 60000,
      exclude: [],
      pins: [],
      start: now,
      active: '',
      log: [],
    }
    return screen.source
      ? { ...plan, pins: [...new Set([...plan.pins, topicKey(screen.source)])] }
      : plan
  })
  const [showSchedule, setShowSchedule] = useState(!!initial && !screen.source)
  const [topicFilter, setTopicFilter] = useState('')
  const [actualMinutes, setActualMinutes] = useState('')
  const [displayLimit, setDisplayLimit] = useState(12)
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date().valueOf()), 15000)
    return () => clearInterval(timer)
  }, [])
  const studyTopics = topics(
    notes,
    questions,
    attempts,
    stations,
    saved,
    cards,
    Math.max(1, studyPlan.minutes),
    now,
  )
  const courses = [...new Set(studyTopics.map((t) => t.course))]
  const isValidPlan =
    [studyPlan.minutes, studyPlan.budget, studyPlan.breaks].every(Number.isSafeInteger) &&
    studyPlan.minutes > 0 &&
    studyPlan.budget > 0 &&
    studyPlan.budget <= 10080 &&
    studyPlan.breaks >= 0 &&
    studyPlan.breaks < studyPlan.budget &&
    studyPlan.deadline > studyPlan.start
  const scheduleResult = isValidPlan ? schedule(studyPlan, studyTopics, now) : null
  const toggleTopic = (key: 'pins' | 'exclude', id: string) =>
    setStudyPlan({
      ...studyPlan,
      [key]: studyPlan[key].includes(id)
        ? studyPlan[key].filter((t) => t !== id)
        : [...studyPlan[key], id],
    })
  async function savePlan(next: Plan) {
    await db.plans.put(next)
    setStudyPlan(next)
    setShowSchedule(true)
    setNow(new Date().valueOf())
  }
  function logProgress(id: string, title: string, length: number, state: 'done' | 'skip' | 'late') {
    const mins =
      actualMinutes !== ''
        ? Number(actualMinutes)
        : state === 'skip'
          ? 0
          : studyPlan.since
            ? Math.max(1, Math.ceil((new Date().getTime() - studyPlan.since) / 60000))
            : length
    if (
      !Number.isInteger(mins) ||
      mins < 0 ||
      mins > 10080 ||
      (state === 'late' && mins <= length)
    ) {
      notify('Gerçek toplam dakikayı gir. Gecikme için blok süresini aşmalı.')
      return
    }
    if (studyPlan.log.some((t) => t.id === id)) return
    setActualMinutes('')
    void savePlan({
      ...studyPlan,
      active: '',
      since: undefined,
      log: [...studyPlan.log, { id, title, mins, state, at: new Date().getTime() }],
    })
  }
  async function startTopic(topic: Topic) {
    await savePlan({
      ...studyPlan,
      active: topic.id,
      since: studyPlan.since ?? new Date().getTime(),
    })
    if (topic.station) openTool({ name: 'practice', id: topic.station })
    else if (topic.question) openTool({ name: 'question', id: topic.question })
    else openTool({ name: 'cards', source: topic.source })
  }
  const matchingTopics = studyTopics.filter(
    (t) =>
      !topicFilter || t.title.toLocaleLowerCase('tr').includes(topicFilter.toLocaleLowerCase('tr')),
  )
  const activeTopic = studyTopics.find((t) => t.id === studyPlan.active)
  return (
    <>
      <Heading title="Final kurtarma planı">
        {showSchedule && (
          <button className="outline" onClick={() => setShowSchedule(false)}>
            Planı düzenle
          </button>
        )}
      </Heading>
      {!showSchedule && (
        <section className="vPanel stack">
          <div className="vGrid">
            <label>
              Sınav zamanı
              <input
                type="datetime-local"
                value={local(studyPlan.deadline)}
                onChange={(e) => {
                  if (e.target.value)
                    setStudyPlan({ ...studyPlan, deadline: new Date(e.target.value).getTime() })
                }}
              />
            </label>
            {(['budget', 'breaks', 'minutes'] as const).map((key, i) => (
              <label key={key}>
                {['Toplam dakika', 'Mola dakikası', 'Sayfa başına dakika'][i]}
                <input
                  type="number"
                  min={i === 1 ? 0 : 1}
                  value={studyPlan[key]}
                  onChange={(e) => setStudyPlan({ ...studyPlan, [key]: +e.target.value })}
                />
              </label>
            ))}
          </div>
          <small>
            {studyTopics.length} sayfa · {courses.length} ders · Geçmişi olmayan dersler de plana
            girer.
          </small>
          <details>
            <summary>Hariç tutulan dersler · {studyPlan.exclude.length}</summary>
            {courses.map((t) => (
              <label key={t} className="row">
                <input
                  type="checkbox"
                  checked={studyPlan.exclude.includes(t)}
                  onChange={() => toggleTopic('exclude', t)}
                />
                {t}
              </label>
            ))}
          </details>
          <details>
            <summary>Konu sabitle · {studyPlan.pins.length}</summary>
            <input
              placeholder="Ad veya sayfa ara"
              value={topicFilter}
              onChange={(e) => {
                setTopicFilter(e.target.value)
                setDisplayLimit(12)
              }}
            />
            {matchingTopics.slice(0, displayLimit).map((t) => (
              <label key={t.id} className="row">
                <input
                  type="checkbox"
                  checked={studyPlan.pins.includes(t.id)}
                  onChange={() => toggleTopic('pins', t.id)}
                />
                {t.title}
              </label>
            ))}
            {matchingTopics.length > displayLimit && (
              <button onClick={() => setDisplayLimit(displayLimit + 20)}>Daha fazla</button>
            )}
          </details>
          {!isValidPlan && (
            <p role="alert">
              Sınav başlangıçtan sonra olmalı. Pozitif tam dakika gir. En çok 7 gün
              planlayabilirsin. Mola toplam süreden kısa olmalı.
            </p>
          )}
          <button
            className="primary"
            disabled={!studyTopics.length || !isValidPlan}
            onClick={() =>
              savePlan({ ...studyPlan, start: initial ? studyPlan.start : new Date().getTime() })
            }
          >
            Planı hesapla
          </button>
          {!studyTopics.length && <p>Önce aramaya hazır bir ders notu ekle.</p>}
          {initial && (
            <button
              onClick={() =>
                savePlan({
                  ...studyPlan,
                  id: uid(),
                  start: new Date().getTime(),
                  deadline: new Date().getTime() + studyPlan.budget * 60000,
                  active: '',
                  since: undefined,
                  log: [],
                })
              }
              disabled={!isValidPlan}
            >
              Bu planı arşivle ve yeni süre başlat
            </button>
          )}
        </section>
      )}
      {scheduleResult && showSchedule && (
        <>
          <section className="vPanel stack">
            <div className="row between wrap">
              <strong data-testid="budget">
                {scheduleResult.work} dk çalışma · {scheduleResult.rest} dk mola
              </strong>
              <span className="pill">Sınav {time(studyPlan.deadline)}</span>
            </div>
            <small>
              Gerçekleşen {scheduleResult.spent} dk · Kalan {scheduleResult.remaining} dk · Plan
              bitişi {time(scheduleResult.end)}
            </small>
            {!!scheduleResult.conflict.length && (
              <p role="alert">
                Çakışma · {scheduleResult.conflict.length} sabit konu sığmadı veya kapsam dışında.{' '}
                {scheduleResult.conflict
                  .map((k) => studyTopics.find((t) => t.id === k)?.title ?? 'Eksik kaynak')
                  .join(', ')}
              </p>
            )}
            {scheduleResult.remaining === 0 && <p>Süre doldu. Geçmişin korundu.</p>}
            {!!studyPlan.log.length && (
              <details>
                <summary>Çalışma geçmişi · {studyPlan.log.length}</summary>
                {studyPlan.log.map((t) => (
                  <p key={t.id}>
                    {t.title} · {t.mins} dk ·{' '}
                    {t.state === 'done' ? 'Bitti' : t.state === 'skip' ? 'Atlandı' : 'Gecikti'}
                  </p>
                ))}
              </details>
            )}
          </section>
          {activeTopic && scheduleResult.timeline[0]?.id !== activeTopic.id && (
            <button
              className="outline"
              onClick={() =>
                logProgress(activeTopic.id, activeTopic.title, activeTopic.mins, 'done')
              }
            >
              Açık bloğu bitir · {activeTopic.title}
            </button>
          )}
          {scheduleResult.timeline
            .slice(0, displayLimit)
            .map(({ title, task, id, start, mins }, i) => (
              <article key={id} className="vPanel stack">
                <div className="row between wrap">
                  <h3>
                    {time(start)} · {title}
                  </h3>
                  <span className="pill">{mins} dk</span>
                </div>
                {task && (
                  <>
                    <Citation compact source={task.source} />
                    <details>
                      <summary>Neden bu konu?</summary>
                      <p>
                        {studyPlan.pins.includes(id) && 'Sabitlendi · '}
                        {task.why.join(' · ')}
                      </p>
                    </details>
                  </>
                )}
                {i === 0 && (
                  <>
                    <div className="row wrap">
                      {task && (
                        <button className="primary" onClick={() => startTopic(task)}>
                          {task.station
                            ? 'İstasyonu aç'
                            : task.question
                              ? 'Soruyu aç'
                              : 'Çalışmaya başla'}
                        </button>
                      )}
                      <label>
                        Gerçek dakika
                        <input
                          type="number"
                          min="0"
                          placeholder={String(mins)}
                          value={actualMinutes}
                          onChange={(e) => setActualMinutes(e.target.value)}
                        />
                      </label>
                    </div>
                    <div className="row wrap">
                      <button
                        className="outline"
                        onClick={() => logProgress(id, title, mins, 'done')}
                      >
                        Bitir
                      </button>
                      <button onClick={() => logProgress(id, title, mins, 'skip')}>Atla</button>
                      <button onClick={() => logProgress(id, title, mins, 'late')}>Geciktim</button>
                    </div>
                  </>
                )}
              </article>
            ))}
          {scheduleResult.timeline.length > displayLimit && (
            <button onClick={() => setDisplayLimit(displayLimit + 20)}>Sonraki bloklar</button>
          )}
          <details className="vPanel">
            <summary>Zamana sığmayanlar · {scheduleResult.missed.length}</summary>
            {scheduleResult.missed.slice(0, displayLimit).map((t) => (
              <div key={t.id}>
                <Citation source={t.source} compact label={t.title} />
              </div>
            ))}
            {scheduleResult.missed.length > displayLimit && (
              <button onClick={() => setDisplayLimit(displayLimit + 20)}>Daha fazla</button>
            )}
          </details>
        </>
      )}
    </>
  )
}
