import { db } from './storage'
import { rank } from './rank'
import { topicIndex } from './topic-ranges'
import type { Hit, Scan, SearchInput } from './types'
export async function pageSearch(data: SearchInput, yieldUI = false) {
  const keys = await db.pages
    .where('documentId')
    .anyOf(data.notes.filter((n) => !n.exam).map((n) => n.id))
    .primaryKeys()
  let hits: Hit[] = []
  const topics = topicIndex(data)
  const batch = yieldUI ? 40 : 200
  for (let i = 0; i < keys.length; i += batch) {
    const pages = (await db.pages.bulkGet(keys.slice(i, i + batch))).filter((p): p is Scan => !!p)
    topics?.add(pages)
    hits = hits
      .concat(rank(pages, data))
      .sort((a, b) => b.score - a.score)
      .slice(0, 12)
    if (yieldUI) await new Promise((r) => setTimeout(r, 0))
  }
  return { hits, topics: topics?.results() ?? [] }
}
