import { pageSearch } from '../lib/page-search'
import type { SearchInput } from '../lib/types'
self.onmessage = async ({ data }: MessageEvent<SearchInput>) => {
  try {
    self.postMessage({ hits: await pageSearch(data) })
  } catch {
    self.postMessage({ error: 'Dizin okunamadı.' })
  }
}
