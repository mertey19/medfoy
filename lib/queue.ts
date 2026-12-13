import { db } from './storage'
import { command, type Command, type Profile } from './sharing'
export class Rejection extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}
export async function call<T>(c: Command): Promise<T> {
  const r = await fetch('/api/class', {
    method: 'POST',
    body: JSON.stringify(command.parse(c)),
    headers: { 'Content-Type': 'application/json' },
    cache: 'no-store',
    credentials: 'same-origin',
    signal: AbortSignal.timeout(12000),
  })
  const data = await r.json()
  if (!r.ok) throw new Rejection(r.status, data.error)
  return data as T
}
export async function flush() {
  if (!navigator.onLine || !(await db.outbox.count())) return
  await navigator.locks.request('medfoy:queue', async () => {
    const current = await call<Profile | null>({ action: 'session' })
    if (!current) return
    for (const pending of await db.outbox.where('user').equals(current.id).toArray()) {
      if (pending.error) continue
      const c = command.safeParse(JSON.parse(pending.body))
      if (
        !c.success ||
        c.data.action !== 'send' ||
        c.data.owner !== current.id ||
        c.data.team !== pending.team ||
        !current.teams.some((t) => t.id === pending.team)
      ) {
        await db.outbox.update(pending.id, { error: 'Yetki veya kayıt değişti.' })
        continue
      }
      if (!(await db.outbox.get(pending.id))) continue
      try {
        await call(c.data)
        await db.outbox.delete(pending.id)
      } catch (e) {
        if (e instanceof Rejection && e.status < 500 && e.status !== 429)
          await db.outbox.update(pending.id, { error: e.message })
        else throw e
      }
    }
  })
}
