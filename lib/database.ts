import Dexie, { type Table } from 'dexie'
import type { Question, Attempt, Plan, Station, Recording, Version, Pin } from './study'
import { type Note, type Scan, type Study } from './types'
export const db = new Dexie('medfoy-1') as Dexie & {
  questions: Table<Question, string>
  attempts: Table<Attempt, string>
  stations: Table<Station, string>
  recordings: Table<Recording, string>
  plans: Table<Plan, string>
  versions: Table<Version, string>
  pins: Table<Pin, string>
  jobs: Table<{ id: string; value: unknown }, string>
  outbox: Table<{ id: string; user: string; team: string; body: string; error?: string }, string>
  notes: Table<Note, string>
  pages: Table<Scan, string>
  parts: Table<{ hash: string; seq: number; data: Blob }, [string, number]>
  history: Table<Study, string>
  saved: Table<Study, string>
  prefs: Table<{ key: string; value: string }, string>
  vectors: Table<{ id: string; documentId: string; value: Float32Array }, string>
}
db.version(1).stores({
  notes: 'id,&hash,created',
  pages: 'key,documentId',
  parts: '[hash+seq],hash',
  history: 'id,created',
  saved: 'id,created',
  prefs: 'key',
  vectors: 'id,documentId',
})
db.version(2).stores({
  questions: 'id,created,kind',
  attempts: 'id,created,question,station',
  stations: 'id,created',
  recordings: 'id,&hash,doc,created',
  plans: 'id',
  versions: 'id,older,newer',
  pins: 'id',
  jobs: 'id',
  outbox: 'id,user,team',
})
