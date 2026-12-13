import { z } from 'zod'
import { rect } from './study'
const id = z.uuid(),
  name = z.string().trim().min(2).max(60),
  team = { team: id },
  row = { ...team, id },
  rev = z.int().positive(),
  message = z.string().trim().min(1).max(1500)
export const forms = ['İşaret', 'Açıklama', 'Soru bağlantısı', 'Düzeltme', 'Kart'] as const
const mark = z.strictObject({
  action: z.literal('send'),
  ...row,
  owner: id,
  kind: z.enum(forms),
  message,
  version: z.string().regex(/^[a-f0-9]{64}$/),
  page: z.int().min(1).max(500000),
  boxes: z.array(rect).min(1).max(32),
})
export const command = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('session') }),
  z.strictObject({ action: z.literal('register'), name }),
  z.strictObject({ action: z.literal('leave') }),
  z.strictObject({ action: z.literal('recovery') }),
  z.strictObject({ action: z.literal('recover'), token: z.string().regex(/^[a-f0-9]{64}$/) }),
  z.strictObject({ action: z.literal('create'), name }),
  z.strictObject({ action: z.literal('invite'), ...team }),
  z.strictObject({ action: z.literal('join'), token: z.string().regex(/^[a-f0-9]{32}$/) }),
  z.strictObject({ action: z.literal('remove'), ...team, member: id }),
  z.strictObject({ action: z.literal('list'), ...team }),
  mark,
  z.strictObject({ action: z.literal('edit'), ...row, rev, message }),
  z.strictObject({ action: z.literal('delete'), ...row, rev }),
  z.strictObject({ action: z.literal('report'), ...row }),
])
export type Command = z.infer<typeof command>
export type Contribution = Omit<z.infer<typeof mark>, 'action'> & {
  rev: number
  author: string
  at: number
  reports: number
}
export type Team = { name: string; id: string; role: 'owner' | 'member' }
export type Profile = { id: string; name: string; teams: Team[] }
export type Feed = { members: { id: string; name: string; role: string }[]; items: Contribution[] }
export async function groupVersion(team: string, hash: string) {
  const value = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode('medfoy/v2/' + team + '/' + hash),
  )
  return [...new Uint8Array(value)].map((v) => v.toString(16).padStart(2, '0')).join('')
}
