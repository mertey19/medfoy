import type { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { createHash, randomUUID, randomBytes } from 'node:crypto'
import type { Command } from './sharing'
const digest = (s: string) => createHash('sha256').update(s).digest('hex')
let local: DatabaseSync | undefined
function database() {
  if (local) return local
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite') as typeof import('node:sqlite')
  const file = resolve(
    process.env.MEDFOY_CLASS_DB ||
      (process.env.NODE_ENV === 'development'
        ? 'tmp/class-dev.sqlite'
        : '.medfoy-local/class.sqlite'),
  )
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
  const db = new DatabaseSync(file)
  db.exec('PRAGMA busy_timeout=3000; PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL;')
  if (!db.prepare('PRAGMA user_version').get()?.user_version)
    db.exec(`
 BEGIN IMMEDIATE;
 CREATE TABLE IF NOT EXISTS accounts(id TEXT PRIMARY KEY, name TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, person TEXT NOT NULL REFERENCES accounts(id), expires INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS teams(id TEXT PRIMARY KEY, name TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS members(team TEXT REFERENCES teams(id), person TEXT REFERENCES accounts(id), role TEXT CHECK(role IN ('owner','member','removed')), PRIMARY KEY(team,person));
 CREATE TABLE IF NOT EXISTS invitations(token TEXT PRIMARY KEY, team TEXT REFERENCES teams(id), expires INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS contributions(id TEXT PRIMARY KEY,team TEXT NOT NULL REFERENCES teams(id),owner TEXT NOT NULL REFERENCES accounts(id),kind TEXT NOT NULL,message TEXT NOT NULL,version TEXT NOT NULL,page INTEGER NOT NULL,boxes TEXT NOT NULL,rev INTEGER NOT NULL,at INTEGER NOT NULL,deleted INTEGER DEFAULT 0);
 CREATE INDEX IF NOT EXISTS by_team ON contributions(team,at DESC);
 CREATE TABLE IF NOT EXISTS reports(id TEXT REFERENCES contributions(id),person TEXT REFERENCES accounts(id), PRIMARY KEY(id,person));
 PRAGMA user_version=1;
 COMMIT;`)
  if (db.prepare('PRAGMA user_version').get()?.user_version === 1)
    db.exec(`
 BEGIN IMMEDIATE;
 CREATE TABLE IF NOT EXISTS recovery(token TEXT PRIMARY KEY,person TEXT UNIQUE REFERENCES accounts(id));
 PRAGMA user_version=2;
 COMMIT;`)
  local = db
  return db
}
export class ClassError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}
function denied(): never {
  throw new ClassError(403, 'Bu sınıf için yetkin yok.')
}
const conflict = () => new ClassError(409, 'Kayıt değişti. Yenile ve kendi metnini yeniden incele.')
export const age = 30 * 24 * 60 * 60
export function classroom(c: Command, cookie: string): { data: unknown; cookie?: string } {
  const db = database(),
    now = Date.now()
  const one = (sql: string, ...args: (string | number)[]) => db.prepare(sql).get(...args)
  const many = (sql: string, ...args: (string | number)[]) => db.prepare(sql).all(...args)
  const run = (sql: string, ...args: (string | number)[]) => db.prepare(sql).run(...args)
  const current = one(
    'SELECT a.id,a.name FROM sessions s JOIN accounts a ON a.id=s.person WHERE s.token=? AND s.expires>?',
    digest(cookie),
    now,
  )
  const me = String(current?.id ?? '')
  if (c.action === 'register') {
    if (me) throw new ClassError(409, 'Zaten bir oturum açık.')
    const token = randomBytes(32).toString('hex'),
      id = randomUUID()
    run('DELETE FROM sessions WHERE expires<=?', now)
    run('INSERT INTO accounts VALUES (?,?)', id, c.name)
    run('INSERT INTO sessions VALUES (?,?,?)', digest(token), id, now + age * 1000)
    return { data: { id, name: c.name, teams: [] }, cookie: token }
  }
  if (c.action === 'session') {
    return {
      data: current
        ? {
            ...current,
            teams: many(
              "SELECT t.id,t.name,m.role FROM members m JOIN teams t ON t.id=m.team WHERE m.person=? AND m.role!='removed'",
              me,
            ),
          }
        : null,
    }
  }
  if (c.action === 'recover') {
    if (current) throw new ClassError(409, 'Önce mevcut oturumu kapat.')
    const account = one('SELECT person FROM recovery WHERE token=?', digest(c.token))
    if (!account) throw new ClassError(403, 'Kurtarma kodu geçersiz veya kullanılmış.')
    const person = String(account.person),
      token = randomBytes(32).toString('hex')
    run('DELETE FROM recovery WHERE person=?', person)
    run('DELETE FROM sessions WHERE person=?', person)
    run('INSERT INTO sessions VALUES (?,?,?)', digest(token), person, now + age * 1000)
    return { data: { id: person }, cookie: token }
  }
  if (!current) throw new ClassError(401, 'Sınıf oturumunu aç.')
  if (c.action === 'recovery') {
    const token = randomBytes(32).toString('hex')
    run('INSERT OR REPLACE INTO recovery VALUES (?,?)', digest(token), me)
    return { data: { token } }
  }
  if (c.action === 'leave') {
    run('DELETE FROM sessions WHERE token=?', digest(cookie))
    return { data: true, cookie: '' }
  }
  if (c.action === 'create') {
    const id = randomUUID()
    run('INSERT INTO teams VALUES (?,?)', id, c.name)
    run("INSERT INTO members VALUES (?,?,'owner')", id, me)
    return { data: { id } }
  }
  if (c.action === 'join') {
    const token = digest(c.token)
    const invite = one('SELECT team FROM invitations WHERE token=? AND expires>?', token, now)
    if (!invite) throw new ClassError(403, 'Davet geçersiz, kullanılmış veya süresi dolmuş.')
    const team = String(invite.team)
    if (one('SELECT role FROM members WHERE team=? AND person=?', team, me)) denied()
    run("INSERT INTO members VALUES (?,?,'member')", team, me)
    run('DELETE FROM invitations WHERE token=?', token)
    return { data: { id: team } }
  }
  const team = c.team,
    role = one(
      "SELECT role FROM members WHERE team=? AND person=? AND role!='removed'",
      team,
      me,
    )?.role
  if (!role) denied()
  if (c.action === 'invite') {
    if (role !== 'owner') denied()
    const token = randomBytes(16).toString('hex')
    run('DELETE FROM invitations WHERE expires<=?', now)
    run('INSERT INTO invitations VALUES (?,?,?)', digest(token), team, now + 86400000)
    return { data: { token } }
  }
  if (c.action === 'remove') {
    if (role !== 'owner' || c.member === me) denied()
    run(
      "UPDATE members SET role='removed' WHERE team=? AND person=? AND role='member'",
      team,
      c.member,
    )
    run('DELETE FROM invitations WHERE team=?', team)
    return { data: true }
  }
  if (c.action === 'list') {
    const members = many(
      "SELECT a.id,a.name,m.role FROM members m JOIN accounts a ON a.id=m.person WHERE m.team=? AND m.role!='removed'",
      team,
    )
    const items = many(
      'SELECT c.id,c.team,c.owner,c.kind,c.message,c.version,c.page,c.boxes,c.rev,c.at,a.name AS author FROM contributions c JOIN accounts a ON a.id=c.owner WHERE c.team=? AND c.deleted=0 ORDER BY c.at DESC',
      team,
    ).map((t) => ({
      ...t,
      boxes: JSON.parse(String(t.boxes)),
      reports:
        role === 'owner' ? one('SELECT count(*) AS n FROM reports WHERE id=?', String(t.id))?.n : 0,
    }))
    return { data: { members, items } }
  }
  const prev = one('SELECT owner,rev,deleted FROM contributions WHERE id=? AND team=?', c.id, team)
  if (c.action === 'send') {
    if (c.owner !== me) denied()
    if (prev) {
      if (prev.owner !== me) denied()
      return { data: { id: c.id } }
    }
    run(
      'INSERT INTO contributions(id,team,owner,kind,message,version,page,boxes,rev,at) VALUES (?,?,?,?,?,?,?,?,1,?)',
      c.id,
      team,
      me,
      c.kind,
      c.message,
      c.version,
      c.page,
      JSON.stringify(c.boxes),
      now,
    )
  } else {
    if (!prev || prev.deleted) throw conflict()
    if (c.action === 'report') {
      run('INSERT OR IGNORE INTO reports VALUES (?,?)', c.id, me)
      return { data: true }
    }
    if (prev.owner !== me && !(c.action === 'delete' && role === 'owner')) denied()
    if (prev.rev !== c.rev) throw conflict()
    if (c.action === 'edit')
      run('UPDATE contributions SET message=?,rev=rev+1,at=? WHERE id=?', c.message, now, c.id)
    else
      run(
        "UPDATE contributions SET message='',boxes='[]',version='',page=0,deleted=1,rev=rev+1 WHERE id=?",
        c.id,
      )
  }
  return { data: { id: c.id } }
}
export function transaction(c: Command, cookie: string) {
  const db = database()
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = classroom(c, cookie)
    db.exec('COMMIT')
    return result
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
}
