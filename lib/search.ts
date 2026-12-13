import { pageSearch } from './page-search'
import type { Hit, SearchInput } from './types'
export function search(input: SearchInput): Promise<Hit[]> {
  return new Promise((resolve, reject) => {
    const searchWorker = new Worker('/runtime/search.js', { type: 'module' })
    searchWorker.onmessage = ({ data }) => {
      searchWorker.terminate()
      if (data.error) reject(Error(data.error))
      else resolve(data.hits)
    }
    searchWorker.onerror = () => {
      searchWorker.terminate()
      pageSearch(input, true).then(resolve, reject)
    }
    searchWorker.postMessage(input)
  })
}
