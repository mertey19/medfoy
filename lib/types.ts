export type Box = { x: number; y: number; width: number; height: number }
export const all: Box = { x: 0, y: 0, width: 1, height: 1 }
export type Place = { term: string; board: string; course: string }
export const blank: Place = { term: '', board: '', course: '' }
export type Note = Place & {
  exam?: boolean
  textRevision?: number
  previous?: string
  id: string
  hash: string
  name: string
  size: number
  kind: 'pdf' | 'png' | 'jpeg'
  total: number
  ready: number
  created: number
  store: 'opfs' | 'chunks' | 'missing'
  state: 'indexing' | 'paused' | 'ready' | 'error'
  failures: Record<number, string>
  prepared?: number
  transfer?:
    | 'preparing'
    | 'local'
    | 'ocr'
    | 'upload'
    | 'background'
    | 'accepted'
    | 'synced'
    | 'large'
    | 'quota'
    | 'unavailable'
    | 'mixed'
    | 'partial'
    | 'visual'
    | 'syncing'
  error?: string
}
export const regionNames = {
  title: 'başlık',
  paragraph: 'metin',
  row: 'tablo satırı',
  table: 'tablo',
  picture: 'görsel',
  caption: 'açıklama',
  label: 'etiket',
  page: 'sayfa',
}
export type Kind = keyof typeof regionNames
export type Block = {
  evidenceId: string
  documentId: string
  versionHash: string
  pageNumber: number
  regionType: Kind
  parentRegionId: string | null
  original: string
  text: string
  normalized: string
  confidence: number | null
  rects: Box[]
  width: number
  height: number
  rotation: number
  indexVersion: number
  related: string[]
  tags: string[]
  context: string
  corrected?: boolean
}
export type Scan = { key: string; documentId: string; pageNumber: number; blocks: Block[] }
export type Hit = {
  block: Block
  score: number
  candidate: boolean
  match?: { kind: 'partial' | 'close' | 'lines' | 'semantic' | 'code'; words: string[] }
  question?: boolean
}
export type ReaderTarget = { id: string; hash: string; page: number; block?: Block }
export type TopicEvidence = 'term' | 'related' | 'continuation' | 'mention'
export type TopicRange = {
  start: number
  evidence: TopicEvidence[]
}
export type TopicResult = {
  documentId: string
  hash: string
  revision?: number
  ranges: TopicRange[]
}
export type SearchResults = { hits: Hit[]; topics: TopicResult[] }
export type Study = {
  id: string
  query: string
  stem: string
  mode: number
  created: number
  scope: string
  source?: string
  version?: string
  page?: number
  documentId?: string
  candidate?: boolean
  semantic?: boolean
  answer?: string
}
export type SearchInput = {
  query: string
  stem: string
  notes: Note[]
  prior?: string[]
  boosts?: Record<string, number>
  similarities?: Record<string, number>
  preferLesson?: boolean
}
export const pageKey = (doc: string, page: number) => doc + '.' + page
export function size(n: number) {
  return n >= 1e9
    ? (n / 1e9).toFixed(2) + ' GB'
    : n >= 1e6
      ? (n / 1e6).toFixed(1) + ' MB'
      : Math.ceil(n / 1000) + ' KB'
}
export const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))
