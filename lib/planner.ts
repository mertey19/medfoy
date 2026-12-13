import {
  type Plan,
  type Source,
  type Question,
  type Station,
  type Attempt,
  type Pin,
  eventId,
  pageRef,
} from './study'
import type { Note, Study } from './types'
export type Topic = {
  id: string
  source: Source
  title: string
  course: string
  question?: string
  station?: string
  rank: number
  why: string[]
  mins: number
}
export const topicKey = (s: Source) => s.doc + '.' + s.page
export function topics(
  notes: Note[],
  questions: Question[],
  attempts: Attempt[],
  stations: Station[],
  saved: Study[],
  pins: Pin[],
  minutes: number,
  now: number,
) {
  const freq = new Map<string, Map<string, string>>(),
    groups = new Map<string, Attempt[]>()
  for (const q of questions)
    if (q.kind === 'archive')
      for (const o of q.options)
        for (const l of o.links)
          if (l.review === 'approved') {
            const k = topicKey(l.source)
            if (!freq.has(k)) freq.set(k, new Map())
            freq.get(k)!.set(eventId(q), q.id)
          }
  for (const a of attempts) {
    const keys = new Set([a.source, a.other].flatMap((s) => (s ? [topicKey(s)] : [])))
    for (const k of keys) {
      if (!groups.has(k)) groups.set(k, [])
      groups.get(k)!.push(a)
    }
  }
  const drills = new Map(
    stations.filter((t) => t.labels.every((l) => l.verified)).map((s) => [topicKey(s.source), s]),
  )
  const flagged = new Map(saved.map((s) => [s.documentId + '.' + s.page, s]))
  const cards = new Map(pins.map((s) => [topicKey(s.source), s]))
  const result: Topic[] = []
  for (const [index, n] of notes.entries())
    if (n.store !== 'missing' && !n.exam) {
      for (let page = 1; page <= n.total; page++) {
        if (n.failures[page] || (n.ready < n.total && page > n.ready)) continue
        const ref = pageRef(n, page),
          id = topicKey(ref),
          course = n.course || n.name
        const events = freq.get(id),
          prior = groups.get(id) ?? [],
          last = prior[0],
          drill = drills.get(id),
          pin = cards.get(id),
          flag = flagged.get(id)
        const count = events?.size ?? 0,
          errors = prior.filter((x) => x.correct === false).length
        const mins = drill?.seconds ? Math.max(1, Math.ceil(drill.seconds / 60)) : minutes
        const why: string[] = []
        let rank = 0
        if (count) {
          rank += Math.log2(1 + count) * 3
          why.push(count + ' geçmiş sınav sorusu')
        }
        if (errors) {
          rank += Math.min(5, errors * 2)
          why.push(errors + ' yanlış')
        }
        if (last) {
          const days = Math.max(0, Math.floor((now - last.created) / 86400000))
          rank +=
            Math.min(3, days / 4) +
            (last.correct === false
              ? 4
              : last.correct === null
                ? 1
                : last.confidence === 'Biliyordum'
                  ? -2
                  : 2)
          why.push(days + ' gün önce tekrar edildi')
        } else {
          rank += 2
          why.push('Henüz deneme yok')
        }
        if (drill) {
          rank += drill.done ? 1 : 3
          why.push('Pratik istasyonu')
        }
        if (flag) {
          rank += 3
          why.push('Yanlışlarım')
        }
        if (pin) {
          rank += 2
          why.push('Kaynak kartı')
        }
        const source =
          pin?.source ??
          (last?.source?.doc === n.id && last.source.page === page
            ? last.source
            : flag
              ? { ...ref, region: flag.source }
              : ref)
        const title = (drill?.title ?? pin?.text.slice(0, 56) ?? n.name) + ' · s. ' + page
        result.push({
          id,
          source,
          title,
          mins,
          rank: rank / Math.sqrt(mins) - page * 0.000001 - index * 0.000000001,
          why,
          course,
          station: drill?.id,
          question: events?.values().next().value,
        })
      }
    }
  return result
}
export function schedule(p: Plan, tasks: Topic[], now: number) {
  if (
    ![p.budget, p.minutes, p.breaks].every(Number.isInteger) ||
    p.budget <= 0 ||
    p.minutes <= 0 ||
    p.breaks < 0 ||
    p.breaks >= p.budget ||
    !Number.isFinite(p.deadline)
  )
    throw Error('Dakika değerlerini ve mola bütçesini kontrol et.')
  const spent = p.log.reduce((n, b) => n + b.mins, 0)
  const elapsed = Math.max(0, Math.floor((now - p.start) / 60000))
  const used = Math.max(spent, elapsed)
  const remaining = Math.max(
    0,
    Math.min(p.budget - used, Math.floor((p.deadline - p.start) / 60000) - used),
  )
  const rest = Math.min(
    remaining,
    Math.max(
      0,
      p.breaks - p.log.filter((t) => t.id.startsWith('rest-')).reduce((a, b) => a + b.mins, 0),
    ),
  )
  let available = remaining - rest
  const done = new Set(p.log.map((t) => t.id))
  const pendingTasks = tasks.filter(
    (task) => !done.has(task.id) && !p.exclude.includes(task.course),
  )
  const pins = new Set(p.pins)
  const queue = pendingTasks.sort(
    (a, b) =>
      Number(p.active === b.id) - Number(p.active === a.id) ||
      Number(pins.has(b.id)) - Number(pins.has(a.id)) ||
      b.rank - a.rank ||
      a.id.localeCompare(b.id),
  )
  const kept: Topic[] = [],
    missed: Topic[] = []
  for (const t of queue) {
    if (t.mins > available) missed.push(t)
    else {
      kept.push(t)
      available -= t.mins
    }
  }
  const conflict = p.pins.filter((k) => !done.has(k) && !kept.some((t) => t.id === k))
  const work = remaining - rest - available
  const timeline: { id: string; title: string; start: number; mins: number; task?: Topic }[] = []
  let offset = used,
    planned = 0,
    balance = rest
  const add = (id: string, title: string, mins: number, task?: Topic) => {
    timeline.push({ id, title, start: p.start + offset * 60000, mins, task })
    offset += mins
  }
  const count = Math.ceil(rest / 10)
  for (const t of kept) {
    add(t.id, t.title, t.mins, t)
    planned += t.mins
    while (balance > 0 && planned >= (work * (1 + (rest - balance) / 10)) / (count + 1)) {
      const duration = Math.min(10, balance)
      add('rest-' + (p.breaks - balance), 'Mola', duration)
      balance -= duration
    }
  }
  return {
    timeline,
    conflict,
    work,
    rest: rest - balance,
    spent,
    remaining,
    missed,
    end: p.start + offset * 60000,
  }
}
