'use client'
import { useLiveQuery } from 'dexie-react-hooks'
import { useState, useRef, useEffect, useCallback, useEffectEvent } from 'react'
import {
  ArrowRight,
  HardDrive,
  LockKeyhole,
  CornerDownLeft,
  Bookmark,
  Check,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  CloudOff,
  CloudUpload,
  ClipboardList,
  FileSearch,
  FileText,
  FolderOpen,
  History,
  ImagePlus,
  LoaderCircle,
  MessageSquareText,
  PanelLeftOpen,
  PanelLeftClose,
  Plus,
  ScanLine,
  Search,
  Settings2,
  Tag,
  Trash2,
  X,
  Layers,
} from 'lucide-react'
import { db } from '@/lib/storage'
import { classroomEnabled, claudeEnabled, supportsScan } from '@/lib/features'
import { addNote, resume } from '@/lib/ingest'
import { search } from '@/lib/search'
import { modelScores } from '@/lib/models'
import { SearchModel, useModelIndex } from './Models'
import { TopicRanges } from './TopicRanges'
import {
  blank,
  type Note,
  type Hit,
  type TopicResult,
  type ReaderTarget,
  type Scan,
  type Study,
  type Block,
  type Place,
  pageKey,
  regionNames,
  errorText,
  size,
} from '@/lib/types'
import { locationOf } from '@/lib/geometry'
import { Paper } from './Paper'
import { flush } from '@/lib/queue'
import { Desk, tools, type Screen } from './study/Desk'
import { Studio, Shortcuts } from './study/Studio'
import { Crop } from './Crop'
import { Explain } from './Explain'
import { Settings } from './Settings'
import { Reader } from './Reader'
import { Manage, NoteList, Tree, Regions, scopes, folders } from './Library'
import { Logo, Modal, ThemeSwitch } from './Common'
import { Guide } from './Guide'
import { Navigation, NoRecords, StartLibrary, useWorkspaceLayout, type View } from './Workspace'

const hasSearchTerms = (text: string) => /[\p{L}\d]/u.test(text)
// These numeric IDs also appear in saved searches and older .mfy backups.
const searchTabs = [
  {
    mode: 'option',
    storedId: 0,
    label: claudeEnabled ? 'Şıkkı açıkla' : 'Şıkkı ara',
    placeholder: 'Şıkkı yaz veya yapıştır…',
    description: 'Şıkkı yaz ya da soru görselinden seç. Geçtiği satırı notlarında aç.',
    Icon: ScanLine,
  },
  {
    mode: 'find',
    storedId: 1,
    label: 'Notlarımda bul',
    placeholder: 'Bir terim veya konu yaz…',
    description: 'Konu yazıp sayfa aralıklarını bul veya bir şeklin yerini tarif et.',
    Icon: Search,
  },
  {
    mode: 'ask',
    storedId: 2,
    label: 'Notlarıma sor',
    placeholder: 'Sorunu yaz…',
    description: claudeEnabled
      ? 'Önce ilgili sayfaları bul. İstersen seçtiğin bölümleri Claude’a sor.'
      : 'Sorunu yaz, ilgili bölümleri kendi ders notlarında bul.',
    Icon: MessageSquareText,
  },
] as const

type SearchTab = (typeof searchTabs)[number]

function savedTab(storedId: number): SearchTab {
  return searchTabs.find((tab) => tab.storedId === storedId) ?? searchTabs[0]
}

const viewTitles: Record<View, string> = {
  work: 'Çalışma alanı',
  notes: 'Tüm notlarım',
  history: 'Geçmiş',
  saved: 'Tekrar',
}

function readerTargetFor(block: Block): ReaderTarget {
  return {
    id: block.documentId,
    hash: block.versionHash,
    page: block.pageNumber,
    block,
  }
}

export default function Home() {
  const libraryRecords = useLiveQuery(() => db.notes.orderBy('created').reverse().toArray())
  const searchHistory =
    useLiveQuery(() => db.history.orderBy('created').reverse().limit(100).toArray()) ?? []
  const audioBytes =
    useLiveQuery(async () =>
      (await db.recordings.toArray()).reduce(
        (total, recording) => total + (recording.store === 'missing' ? 0 : recording.size),
        0,
      ),
    ) ?? 0
  const savedStudies = useLiveQuery(() => db.saved.orderBy('created').reverse().toArray()) ?? []
  const documents = libraryRecords ?? [],
    notes = documents.filter((note) => !note.exam),
    searchScopes = scopes(notes)
  const modelIndex = useModelIndex(notes)
  const [activeTab, setActiveTab] = useState<SearchTab>(searchTabs[0])
  const searchMode = activeTab.mode
  const [query, setQuery] = useState('')
  const [questionStem, setQuestionStem] = useState('')
  const [hintOnly, setHintOnly] = useState(false)
  const [showQuestionStem, setShowQuestionStem] = useState(false)
  const [hits, setHits] = useState<Hit[]>([])
  const [topics, setTopics] = useState<TopicResult[]>([])
  const [isSearching, setIsSearching] = useState(false)
  const [hasSearched, setHasSearched] = useState(false)
  const [selectedHitIndex, setSelectedHitIndex] = useState(0)
  const [sourceRevealed, setSourceRevealed] = useState(false)
  const [scopeKey, setScopeKey] = useState('')
  const [customNoteIds, setCustomNoteIds] = useState<string[]>([])
  const [view, setView] = useState<View>('work')
  const [isDraggingFiles, setIsDraggingFiles] = useState(false)
  const [dialog, setDialog] = useState<'help' | 'settings' | 'scope' | 'group' | 'scan' | null>(
    null,
  )
  const [readerTarget, setReaderTarget] = useState<ReaderTarget>()
  const [reviewItem, setReviewItem] = useState<Study>()
  const [reviewAnswer, setReviewAnswer] = useState('')
  const [questionImage, setQuestionImage] = useState<File>()
  const [managedNoteId, setManagedNoteId] = useState('')
  const [regionEditor, setRegionEditor] = useState<{ scan: Scan; initial?: string }>()
  const [notice, setNotice] = useState('')
  const [pendingImports, setPendingImports] = useState(0)
  const [loadingSamples, setLoadingSamples] = useState(false)
  const isImporting = pendingImports > 0 || loadingSamples
  const [hasPersistentStorage, setHasPersistentStorage] = useState<boolean>()
  const [isOnline, setIsOnline] = useState(true)
  const [priorEvidenceIds, setPriorEvidenceIds] = useState<string[]>([])
  const searchInput = useRef<HTMLTextAreaElement>(null)
  const noteFileInput = useRef<HTMLInputElement>(null)
  const remoteFiles = useRef<HTMLInputElement>(null)
  const questionImageInput = useRef<HTMLInputElement>(null)
  const mainContent = useRef<HTMLElement>(null)
  const noteToReplace = useRef<Note | undefined>(undefined)
  const searchRequestId = useRef(0)
  const searchStartedAt = useRef(0)
  const scopedNotes =
    scopeKey === 'custom'
      ? notes.filter((note) => customNoteIds.includes(note.id))
      : scopeKey
        ? notes.filter((note) => searchScopes.get(scopeKey)?.ids.includes(note.id))
        : notes
  const managedNote = notes.find((note) => note.id === managedNoteId)
  const readerNote = documents.find(
    (note) => note.id === readerTarget?.id && note.hash === readerTarget.hash,
  )
  const { phone, panel, sheet, menuButton, closeButton, expanded, flipped, toggleMenu, closeMenu } =
    useWorkspaceLayout(!!readerNote)
  const selectedHit = hits[selectedHitIndex]
  const selectedBlock = selectedHit?.block,
    sourceNote = notes.find(
      (note) => note.id === selectedBlock?.documentId && note.hash === selectedBlock.versionHash,
    )
  const regionNote = documents.find((note) => note.id === regionEditor?.scan.documentId)
  const scopeLabel =
    scopeKey === 'custom'
      ? scopedNotes.length + ' belge'
      : (searchScopes.get(scopeKey)?.name ?? 'Tüm kütüphane')
  const isLibraryEmpty = libraryRecords && notes.length === 0
  const indexingCount = notes.filter((note) => note.state === 'indexing').length
  const scanAvailable = libraryRecords !== undefined && supportsScan()
  const uploading = notes.some((n) => n.state === 'indexing' && n.transfer === 'upload')
  const backgroundUpload = notes.some((n) => n.state === 'indexing' && n.transfer === 'background')
  const preparing = notes.some((n) => n.state === 'indexing' && n.transfer === 'preparing')
  const accepted = notes.filter((n) => n.state === 'indexing' && n.transfer === 'accepted').length
  const hasIncompleteNotes = scopedNotes.some((note) => !note.total || note.ready < note.total)
  const viewTitle = viewTitles[view]
  const records = view === 'saved' ? savedStudies : searchHistory
  const isSaved =
    !!selectedBlock &&
    savedStudies.some(
      (record) => record.source === selectedBlock.evidenceId && record.query === query.trim(),
    )
  useEffect(() => {
    const recoverImports = () => {
      if (document.visibilityState === 'visible') void resume()
    }
    void resume()
    document.addEventListener('visibilitychange', recoverImports)
    window.addEventListener('pageshow', recoverImports)
    const syncConnectionStatus = () => {
      setIsOnline(navigator.onLine)
      if (classroomEnabled && navigator.onLine)
        void db.outbox
          .count()
          .then(async (count) => {
            if (count) {
              await flush()
              window.dispatchEvent(new Event('medfoy:sent'))
            }
          })
          .catch(() => setNotice('Sınıf gönderimi kuyrukta. Bağlantını kontrol et.'))
    }
    syncConnectionStatus()
    window.addEventListener('online', syncConnectionStatus)
    window.addEventListener('offline', syncConnectionStatus)
    navigator.storage
      ?.persisted?.()
      .then(setHasPersistentStorage)
      .catch(() => {})
    db.prefs.get('scope').then(async (pref) => {
      if (pref && scopes(await db.notes.toArray()).has(pref.value)) setScopeKey(pref.value)
    })
    const workers = navigator.serviceWorker
    let controlled = !!workers?.controller
    const onUpdate = () => {
      if (controlled) setNotice('Yeni sürüm hazır. Çalışmanı kaydedince sayfayı yenileyebilirsin.')
      controlled = true
    }
    const installShell = () => {
      workers
        .register('/sw.js', { updateViaCache: 'none' })
        .catch(() => setNotice('Çevrimdışı bileşenler yüklenemedi.'))
    }
    let reconnect: ReturnType<typeof setTimeout> | undefined
    const retryShell = () => {
      clearTimeout(reconnect)
      // An interrupted first install can still be transitioning to redundant.
      reconnect = setTimeout(() => {
        if (!workers.controller && navigator.onLine) installShell()
      }, 1000)
    }
    if (process.env.NODE_ENV === 'production' && workers) {
      workers.addEventListener('controllerchange', onUpdate)
      window.addEventListener('online', retryShell)
      if (navigator.onLine) installShell()
    }
    return () => {
      clearTimeout(reconnect)
      window.removeEventListener('online', retryShell)
      workers?.removeEventListener('controllerchange', onUpdate)
      document.removeEventListener('visibilitychange', recoverImports)
      window.removeEventListener('pageshow', recoverImports)
      window.removeEventListener('online', syncConnectionStatus)
      window.removeEventListener('offline', syncConnectionStatus)
    }
  }, [])
  useEffect(() => {
    if (!notice) return
    const dismissTimer = setTimeout(() => setNotice(''), 6500)
    return () => clearTimeout(dismissTimer)
  }, [notice])
  function resetSearch({ keepEvidence = false } = {}) {
    setSourceRevealed(false)
    searchRequestId.current++
    setIsSearching(false)
    setHits([])
    setTopics([])
    setHasSearched(false)
    setSelectedHitIndex(0)
    setReaderTarget(undefined)
    if (!keepEvidence) setPriorEvidenceIds([])
    setReviewItem(undefined)
  }
  const [toolStack, setToolStack] = useState<
    { screen: Screen; offset: number; reader?: ReaderTarget }[]
  >([])
  const activeTool = toolStack.at(-1)?.screen
  useEffect(() => {
    const stationId = sessionStorage.getItem('medfoy-round')
    if (stationId)
      void db.stations.get(stationId).then((station) => {
        if (station && !station.done)
          setToolStack([{ screen: { name: 'practice', id: stationId }, offset: 0 }])
        else sessionStorage.removeItem('medfoy-round')
      })
  }, [])
  function openTool(screen: Screen) {
    if (screen.name === 'class' && !classroomEnabled) return
    const offset = mainContent.current?.scrollTop ?? 0
    const previousReader =
      readerTarget && screen.source?.doc === readerTarget.id
        ? {
            ...readerTarget,
            page: screen.source.page,
            block: readerTarget.page === screen.source.page ? readerTarget.block : undefined,
          }
        : readerTarget
    setToolStack((prev) => [...prev, { screen, offset, reader: previousReader }])
    setReaderTarget(undefined)
    closeMenu()
    requestAnimationFrame(() => mainContent.current?.scrollTo(0, 0))
  }
  function closeTool() {
    const previousTool = toolStack.at(-1)
    setReaderTarget(previousTool?.reader)
    setToolStack((list) => list.slice(0, -1))
    requestAnimationFrame(() => mainContent.current?.scrollTo(0, previousTool?.offset ?? 0))
  }
  function navigateTo(destination: View) {
    setToolStack([])
    setView(destination)
    closeMenu()
    mainContent.current?.scrollTo(0, 0)
    if (destination !== 'work') setReaderTarget(undefined)
    else requestAnimationFrame(() => searchInput.current?.focus({ preventScroll: true }))
  }
  function selectScope(nextScope: string) {
    setScopeKey(nextScope)
    setDialog(null)
    resetSearch()
    navigateTo('work')
    void db.prefs.put({ key: 'scope', value: nextScope === 'custom' ? '' : nextScope })
  }
  function pickNotes() {
    noteToReplace.current = undefined
    noteFileInput.current?.click()
  }
  function openQuestionImage(file: File) {
    if (!['image/png', 'image/jpeg'].includes(file.type)) {
      setNotice('Soru için PNG veya JPEG seç.')
      return
    }
    setQuestionImage(file)
    setActiveTab(searchTabs[0])
    navigateTo('work')
  }
  const pasteQuestionImage = useEffectEvent((file: File) => openQuestionImage(file))
  const focusWorkspace = useEffectEvent(() => {
    if (window.innerWidth <= 760) setReaderTarget(undefined)
    navigateTo('work')
  })
  const dismissOverlays = useEffectEvent(() => {
    if (!panel) setReaderTarget(undefined)
    closeMenu()
    setIsDraggingFiles(false)
  })
  useEffect(() => {
    const handlePaste = (e: ClipboardEvent) => {
      const file = e.clipboardData?.files[0]
      if (file && !document.querySelector('dialog[open]')) {
        e.preventDefault()
        pasteQuestionImage(file)
      }
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (document.querySelector('dialog[open]')) return
      if (e.key === 'Escape') dismissOverlays()
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        focusWorkspace()
      }
    }
    document.addEventListener('paste', handlePaste)
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('paste', handlePaste)
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [])
  async function importFiles(files: File[], isSampleLibrary = false, background = false) {
    if (!files.length) return
    const previousVersion = background ? undefined : noteToReplace.current
    noteToReplace.current = undefined
    if (previousVersion && files.length > 1) {
      setNotice('Sürüm için tek dosya seç.')
      return
    }
    const errors: string[] = []
    const scopeNote = scopedNotes[0]
    let place: Place = blank
    if (scopeNote && scopeKey && scopeKey !== 'custom') {
      const path = searchScopes.get(scopeKey)?.name.split(' / ') ?? []
      place = {
        term: path.includes(scopeNote.term) ? scopeNote.term : '',
        board: path.includes(scopeNote.board) ? scopeNote.board : '',
        course: path.includes(scopeNote.course) ? scopeNote.course : '',
      }
    }
    if (previousVersion)
      place = {
        term: previousVersion.term,
        board: previousVersion.board,
        course: previousVersion.course,
      }
    if (isSampleLibrary) place = { term: 'Örnek kütüphane', board: 'Sentetik notlar', course: '' }
    setManagedNoteId('')
    closeMenu()
    setPendingImports((count) => count + files.length)
    if (navigator.storage?.persist)
      void navigator.storage
        .persist()
        .then(setHasPersistentStorage)
        .catch(() => {})
    const remaining = files.values()
    async function saveFiles() {
      for (const file of remaining) {
        try {
          const addedNote = await addNote(file, place, { replace: previousVersion, background })
          if (scopeKey === 'custom') setCustomNoteIds((old) => [...old, addedNote.id])
        } catch (e) {
          errors.push(file.name + ' · ' + errorText(e))
        } finally {
          setPendingImports((count) => count - 1)
        }
      }
    }
    // A large file can be hashed while the next file is saved, with at most two writers.
    await Promise.all([saveFiles(), saveFiles()])
    if (isSampleLibrary) {
      selectScope('')
      setQuery('Merkez halka petrol yeşilidir')
      setQuestionStem('Atlas kesiti için hangisi doğrudur?')
      setShowQuestionStem(true)
    }
    if (view !== 'work') navigateTo('notes')
    if (errors.length) setNotice(errors.join(' / '))
  }
  async function loadSampleLibrary() {
    try {
      setLoadingSamples(true)
      const sampleFiles = await Promise.all(
        ['Atlas', 'Atolye'].map(async (sampleName) => {
          const response = await fetch('/runtime/' + sampleName + '.data')
          if (!response.ok || response.status === 204) throw Error('Örnekler açılamadı.')
          return new File([await response.blob()], sampleName + '.pdf', { type: 'application/pdf' })
        }),
      )
      setLoadingSamples(false)
      await importFiles(sampleFiles, true)
    } catch (e) {
      setLoadingSamples(false)
      setNotice(errorText(e))
    }
  }
  async function openRegionEditor(note: Note, pageNumber: number, initial?: string) {
    const scan = await db.pages.get(pageKey(note.id, pageNumber))
    if (!scan) {
      setNotice('Bu sayfa henüz işlenmedi.')
      return
    }
    setRegionEditor({ scan, initial })
  }
  function openNote(note: Note) {
    if (note.store === 'missing' || !note.total) {
      setManagedNoteId(note.id)
      return
    }
    closeMenu()
    setManagedNoteId('')
    setReaderTarget({ id: note.id, hash: note.hash, page: 1 })
  }
  function createStudyRecord(hit?: Hit, created = new Date().getTime()): Study {
    const block = hit?.block
    return {
      id: crypto.randomUUID(),
      query: query.trim(),
      stem: searchMode === 'option' ? questionStem : '',
      mode: activeTab.storedId,
      created,
      candidate: hit?.candidate,
      semantic: hit?.match?.kind === 'semantic' || undefined,
      scope: scopeKey,
      source: block?.evidenceId,
      version: block?.versionHash,
      page: block?.pageNumber,
      documentId: block?.documentId,
    }
  }
  async function runSearch() {
    if (!query.trim()) {
      searchInput.current?.focus()
      return
    }
    if (!hasSearchTerms(query)) {
      setNotice('Ayırt edici bir terim veya sayı ekle.')
      return
    }
    if (!scopedNotes.length) {
      setNotice(
        notes.length
          ? 'Arama yapacağın ders notlarını seç.'
          : 'Arama için ders notu ekle veya örnek kütüphaneyi dene.',
      )
      return
    }
    setSourceRevealed(false)
    performance.clearMarks('medfoy:cut')
    performance.clearMarks('medfoy:search')
    searchStartedAt.current = performance.mark('medfoy:search').startTime
    const requestId = ++searchRequestId.current
    setHits([])
    setTopics([])
    setReaderTarget(undefined)
    setSelectedHitIndex(0)
    setIsSearching(true)
    setHasSearched(false)
    try {
      const searchOptions = {
        notes: scopedNotes,
        query,
        stem: searchMode === 'option' ? questionStem : '',
        prior: searchMode === 'ask' ? priorEvidenceIds : [],
        preferLesson: searchMode === 'ask',
      }
      const [text, vision] = await Promise.allSettled([
        modelScores('text', scopedNotes, query),
        modelScores('vision', scopedNotes, query),
      ])
      if (searchRequestId.current !== requestId) return
      if (text.status === 'rejected' || vision.status === 'rejected')
        setNotice(
          'Yerel model yanıt vermedi. Mevcut dizinle arandı. Ayarlardan dizini güncelleyebilirsin.',
        )
      // Rank once so the highlighted source, history and saved item always agree.
      const { hits: results, topics: ranges } = await search({
        ...searchOptions,
        similarities: text.status === 'fulfilled' ? text.value : undefined,
        boosts: vision.status === 'fulfilled' ? vision.value : undefined,
      })
      if (searchRequestId.current !== requestId) return
      setHits(results)
      setTopics(ranges ?? [])
      setHasSearched(true)
      await db.history.put(createStudyRecord(results[0]))
    } catch (e) {
      if (searchRequestId.current === requestId) setNotice(errorText(e))
    } finally {
      if (searchRequestId.current === requestId) setIsSearching(false)
    }
  }
  const recordFirstPaint = useCallback(() => {
    if (searchStartedAt.current) {
      performance.mark('medfoy:cut')
      searchStartedAt.current = 0
    }
  }, [])
  async function restoreStudy(record: Study, isReview = false) {
    const note = notes.find((n) => n.id === record.documentId && n.hash === record.version)
    function showSearch() {
      resetSearch()
      setQuery(record.query)
      setActiveTab(savedTab(record.mode))
      setQuestionStem(record.stem)
      setShowQuestionStem(!!record.stem)
      setScopeKey(searchScopes.has(record.scope) ? record.scope : '')
      navigateTo('work')
    }
    if (!isReview) showSearch()
    const requestId = searchRequestId.current
    if (!note || !record.page || !record.source) {
      if (record.source) setNotice('Bu kaynağın özgün sürümü kütüphanede yok.')
      return
    }
    const savedPage = await db.pages.get(pageKey(note.id, record.page))
    const savedBlock = savedPage?.blocks.find(
      (block) => block.evidenceId === record.source && block.versionHash === record.version,
    )
    if (requestId !== searchRequestId.current) return
    if (!savedBlock) {
      setNotice('Kaydedilen kaynak bulunamadı.')
      return
    }
    let restored: Hit = { block: savedBlock, score: 0, candidate: !!record.candidate }
    if (savedPage) {
      const { questionPage, restoreSemantic } = await import('@/lib/semantic-search')
      if (requestId !== searchRequestId.current) return
      if (record.semantic)
        restored = restoreSemantic(savedPage.blocks, savedBlock.evidenceId) ?? restored
      else if (record.candidate) {
        const { rank } = await import('@/lib/rank')
        if (requestId !== searchRequestId.current) return
        const [match] = rank([savedPage], { notes: [note], query: record.query, stem: record.stem })
        if (match?.block.evidenceId === savedBlock.evidenceId)
          restored = { ...match, candidate: true }
      }
      restored.question = questionPage(savedPage.blocks)
    }
    if (isReview) {
      await db.saved.update(record.id, { answer: reviewAnswer })
      if (requestId !== searchRequestId.current) return
      showSearch()
    }
    setHits([restored])
    setSelectedHitIndex(0)
    setHasSearched(true)
  }
  const hideSource = hintOnly && searchMode === 'option' && !sourceRevealed
  const notesById = new Map(scopedNotes.map((note) => [note.id, note]))
  const topicNotes = topics.flatMap((result) => {
    const note = notesById.get(result.documentId)
    return note &&
      note.hash === result.hash &&
      note.textRevision === result.revision &&
      note.store !== 'missing'
      ? [{ note, ranges: result.ranges }]
      : []
  })
  const questionIndex = hits.findIndex((hit) => hit.question)
  const lessonIndex = hits.findIndex((hit) => !hit.question && !!hit.block.text)
  function selectSource(index: number) {
    setSelectedHitIndex(index)
    if (readerNote) setReaderTarget(readerTargetFor(hits[index].block))
    mainContent.current?.scrollTo(0, 0)
  }
  const navigation = {
    current: activeTool?.name === 'class' ? ('class' as const) : view,
    visit: (destination: View | 'class') => {
      if (destination !== 'class') navigateTo(destination)
      else if (activeTool?.name === 'class') closeMenu()
      else openTool({ name: 'class' })
    },
    notes: notes.length,
    saved: savedStudies.length,
  }
  const compactLayout = hasSearched || !!readerNote
  const studyTools = (
    <section className="toolSection">
      <div className="row between wrap quizEntry">
        <h2>Çalışma araçları</h2>
        <button onClick={() => openTool({ name: 'quiz', id: scopedNotes[0]?.id })}>
          <ClipboardList /> Sınav oluştur
        </button>
      </div>
      <Shortcuts view="work" />
    </section>
  )
  const librarySetup = (
    <StartLibrary
      attach={pickNotes}
      demo={loadSampleLibrary}
      busy={isImporting}
      settings={() => setDialog('settings')}
      background={scanAvailable ? () => setDialog('scan') : undefined}
    />
  )
  const importStatus = (isImporting || indexingCount > 0) && (
    <div className="row status importStatus" role="status">
      <LoaderCircle className="spin" aria-hidden="true" />
      <div className="grow">
        <strong>
          {loadingSamples
            ? 'Örnek notlar açılıyor…'
            : uploading
              ? 'Buluta aktarılıyor'
              : preparing
                ? 'Sayfalar arka plan taramasına hazırlanıyor'
                : pendingImports
                  ? pendingImports + ' dosya bu cihaza kaydediliyor'
                  : backgroundUpload
                    ? 'Arka planda yükleniyor'
                    : accepted
                      ? accepted +
                        ' PDF bulutta taranıyor' +
                        (indexingCount > accepted
                          ? ' · ' + (indexingCount - accepted) + ' belge cihazda'
                          : '')
                      : indexingCount + ' belge cihazda taranıyor'}
        </strong>
        <small>
          {preparing
            ? 'Hazırlık sürerken ekranı ve bu sekmeyi açık tut.'
            : uploading
              ? 'Arka plana devredilene veya aktarım bitene kadar ekranı açık tut.'
              : isImporting
                ? 'Kayıt bitene kadar bu sekmeyi açık tut.'
                : backgroundUpload
                  ? 'Ekranı kilitleyebilirsin. Tarayıcı aktarımı keserse geri döndüğünde tarama cihazında tamamlanır.'
                  : accepted === indexingCount
                    ? 'Aktarım tamamlandı. Ekranı kilitleyebilirsin. Sonucu almak için 6 saat içinde geri dön.'
                    : accepted
                      ? 'Buluttaki tarama sekme kapalıyken de sürer. Cihazdaki tarama geri döndüğünde devam eder.'
                      : 'Chrome’dan çıkınca tarama durabilir. Geri döndüğünde kaldığın yerden sürer.'}
        </small>
      </div>
    </div>
  )
  return (
    <Desk.Provider
      value={{
        documents,
        notes,
        scope: scopedNotes,
        openReader: setReaderTarget,
        openTool,
        closeTool,
        notify: setNotice,
        isOnline,
      }}
    >
      <div
        className={'shell' + (flipped ? ' flip' : '') + (readerNote ? ' reading' : '')}
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes('Files')) {
            e.preventDefault()
            setIsDraggingFiles(true)
          }
        }}
        onDragLeave={(e) => {
          if (!e.relatedTarget) setIsDraggingFiles(false)
        }}
        onDrop={(e) => {
          e.preventDefault()
          setIsDraggingFiles(false)
          noteToReplace.current = undefined
          void importFiles(Array.from(e.dataTransfer.files))
        }}
      >
        <input
          id="files"
          hidden
          type="file"
          multiple
          accept=".pdf,.png,.jpg,.jpeg"
          ref={noteFileInput}
          onChange={(e) => {
            void importFiles(Array.from(e.target.files ?? []))
            e.target.value = ''
          }}
        />
        <input
          hidden
          aria-label="Soru fotoğrafı"
          type="file"
          accept="image/png,image/jpeg"
          ref={questionImageInput}
          onChange={(e) => {
            if (e.target.files?.[0]) openQuestionImage(e.target.files[0])
            e.target.value = ''
          }}
        />
        {panel && (
          <button className="scrim" aria-label="Kütüphaneyi kapat" onClick={() => closeMenu()} />
        )}
        <aside className="sidebar" id="library-panel" aria-label="Kütüphane ve gezinme">
          <div className="brandline">
            <Logo />
            <button
              ref={closeButton}
              className="icon mobile"
              aria-label="Menüyü kapat"
              onClick={() => closeMenu()}
            >
              <X />
            </button>
          </div>
          <div className="sideContent">
            <button className="primary add" disabled={isImporting} onClick={pickNotes}>
              <Plus />
              Ders notu ekle
            </button>
            {scanAvailable && (
              <button
                type="button"
                className="cloudAction"
                disabled={isImporting}
                onClick={() => {
                  closeMenu()
                  setDialog('scan')
                }}
              >
                <CloudUpload />
                Arka planda PDF tara
              </button>
            )}
            <Navigation {...navigation} />
            <div className="row between sideTitle">
              Notlarım
              <button className="icon" aria-label="Kütüphaneye ekle" onClick={pickNotes}>
                <Plus />
              </button>
            </div>
            {isLibraryEmpty ? (
              <div className="emptyTree">
                <FolderOpen />
                Henüz belge yok
              </div>
            ) : (
              <Tree
                notes={notes}
                choose={selectScope}
                scope={scopeKey}
                manage={(note) => setManagedNoteId(note.id)}
                open={openNote}
              />
            )}
            <div className="pulse" aria-hidden="true">
              <svg viewBox="0 0 280 74" fill="none" preserveAspectRatio="none">
                <path d="M0 45H49c7 0 8-9 15-9s7 9 14 9h17l5 8 7-15 7 7 12-39 10 60 11-36 7 15h13q4 0 10-8t12 0q5 8 12 8h79" />
                <circle cx="213" cy="45" r="3" />
              </svg>
            </div>
          </div>
          <div className="sideFoot">
            <div className="row storage">
              <HardDrive />
              <div>
                <strong>Bu cihazda</strong>
                <small>
                  {size(
                    audioBytes +
                      documents.reduce(
                        (total, note) => total + (note.store === 'missing' ? 0 : note.size),
                        0,
                      ),
                  )}{' '}
                  ·{' '}
                  {hasPersistentStorage
                    ? 'Kalıcı izin verildi'
                    : hasPersistentStorage === false
                      ? 'Standart depolama'
                      : 'Yerel depolama'}
                </small>
              </div>
            </div>
            <button onClick={() => setDialog('settings')}>
              <Settings2 />
              Ayarlar ve yedekleme
            </button>
          </div>
        </aside>
        <div className="body" inert={panel || sheet}>
          <header className="row">
            <button
              className="icon"
              aria-label="Kütüphane menüsü"
              title={expanded ? 'Kütüphaneyi gizle' : 'Kütüphaneyi göster'}
              aria-expanded={expanded}
              aria-controls="library-panel"
              ref={menuButton}
              onClick={toggleMenu}
            >
              {expanded ? <PanelLeftClose /> : <PanelLeftOpen />}
            </button>
            <span className="divider" />
            {view === 'work' && !activeTool && <Logo />}
            <strong className="crumb">
              {activeTool ? tools[activeTool.name].title : viewTitle}
            </strong>
            <div className="grow" />
            <span className="device" title={isOnline ? 'Arama bu cihazda yapılır' : 'Çevrimdışı'}>
              {isOnline ? <i /> : <CloudOff />}
              {isOnline ? 'Cihazda arama' : 'Çevrimdışı'}
            </span>
            <span className="divider utilities" />
            <button
              className="icon"
              title="Geçmiş"
              aria-label="Geçmiş"
              onClick={() => navigateTo('history')}
            >
              <History />
            </button>
            <ThemeSwitch />
            <button
              className="icon"
              title="Kullanım kılavuzu"
              aria-label="Yardım"
              aria-haspopup="dialog"
              onClick={() => setDialog('help')}
            >
              <CircleHelp />
            </button>
          </header>
          <main ref={mainContent}>
            {toolStack.map(({ screen }, i) => (
              <div key={i} hidden={i !== toolStack.length - 1} className="content v2">
                <Studio screen={screen} />
              </div>
            ))}
            <div
              hidden={!!activeTool}
              className={
                'content' +
                (view === 'work'
                  ? compactLayout
                    ? ' workspace compact'
                    : ' workspace'
                  : ' collection')
              }
            >
              {view === 'work' ? (
                <>
                  <div className="workTitle">
                    <div>
                      <h1>
                        Ders notlarında <span>ara</span>
                      </h1>
                      <p>{activeTab.description}</p>
                    </div>
                    <div className="deskArt" aria-hidden="true" />
                  </div>
                  <section className="composer" aria-label="Kaynak arama">
                    <div className="composerHead">
                      <div className="tabs" role="group" aria-label="Arama türü">
                        {searchTabs.map((tab) => (
                          <button
                            key={tab.mode}
                            aria-pressed={searchMode === tab.mode}
                            onClick={() => {
                              if (searchMode === tab.mode) return
                              resetSearch()
                              setActiveTab(tab)
                              setQuery('')
                              setQuestionStem('')
                              setShowQuestionStem(false)
                              searchInput.current?.focus()
                            }}
                          >
                            <tab.Icon />
                            {tab.label}
                          </button>
                        ))}
                      </div>
                      <button
                        className="scope"
                        onClick={() => setDialog('scope')}
                        title={scopeLabel}
                        aria-haspopup="dialog"
                      >
                        <Layers />
                        <span className="ellipsis">{scopeLabel}</span>
                        <ChevronDown />
                      </button>
                    </div>
                    <div className="writeArea">
                      {searchMode === 'option' && showQuestionStem && (
                        <div className="row stem">
                          <textarea
                            rows={1}
                            aria-label="Soru kökü"
                            value={questionStem}
                            placeholder="Soru kökü (isteğe bağlı)"
                            onChange={(e) => {
                              setQuestionStem(e.target.value)
                              resetSearch()
                            }}
                            maxLength={1200}
                          />
                          <button
                            className="icon"
                            aria-label="Kökü kaldır"
                            onClick={() => {
                              setShowQuestionStem(false)
                              setQuestionStem('')
                              resetSearch()
                            }}
                          >
                            <X />
                          </button>
                        </div>
                      )}
                      {searchMode === 'ask' && priorEvidenceIds.length > 0 && (
                        <button
                          className="chip"
                          onClick={() => {
                            resetSearch()
                          }}
                        >
                          Önceki kanıtı kullan <X />
                        </button>
                      )}
                      <textarea
                        ref={searchInput}
                        aria-label="Arama"
                        rows={2}
                        className="question"
                        autoFocus
                        aria-keyshortcuts="Control+k Meta+k"
                        maxLength={1800}
                        value={query}
                        placeholder={activeTab.placeholder}
                        onChange={(e) => {
                          setQuery(e.target.value)
                          if (hasSearched || isSearching) {
                            resetSearch({ keepEvidence: true })
                          }
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                            e.preventDefault()
                            void runSearch()
                          }
                        }}
                      />
                      <div className="row composeFoot">
                        {searchMode === 'option' ? (
                          <>
                            <button
                              aria-label="Görsel ekle"
                              title="Soru görseli ekle veya Ctrl + V ile yapıştır"
                              onClick={() => questionImageInput.current?.click()}
                            >
                              <ImagePlus />
                              <span>Görsel ekle</span>
                            </button>
                            {!showQuestionStem && (
                              <button onClick={() => setShowQuestionStem(true)}>
                                <Plus />
                                Soru kökü
                              </button>
                            )}
                            <label className="hint">
                              <input
                                type="checkbox"
                                checked={hintOnly}
                                onChange={(e) => {
                                  setHintOnly(e.target.checked)
                                  setSourceRevealed(false)
                                  setReaderTarget(undefined)
                                }}
                              />
                              <span className="lever" aria-hidden="true" />
                              Yalnız ipucu
                            </label>
                          </>
                        ) : (
                          <small>
                            {searchMode === 'find'
                              ? 'Örneğin “sağ üstteki iki görsel”'
                              : claudeEnabled
                                ? 'Hangi bölümlerin gönderileceğini sen seçersin.'
                                : 'İlk aramadan sonra aynı kaynakla devam edebilirsin.'}
                          </small>
                        )}
                        <div className="grow" />
                        <button
                          className="primary search"
                          onClick={runSearch}
                          disabled={isSearching || !query.trim()}
                        >
                          {isSearching ? <LoaderCircle className="spin" /> : <Search />}Kaynağı bul
                        </button>
                      </div>
                    </div>
                  </section>
                  <div className="row composeHelp">
                    <LockKeyhole />
                    {notes.length ? 'Bu cihazda' : 'Arama bu cihazda yapılır.'}
                    {!!notes.length && <SearchModel index={modelIndex} />}
                    <div className="grow" />
                    <span className="shortcut">
                      <kbd>Ctrl</kbd>
                      <kbd>K</kbd> Odaklan
                    </span>
                    <span className="shortcut">
                      <kbd>
                        <CornerDownLeft />
                      </kbd>{' '}
                      Ara
                    </span>
                  </div>
                  {importStatus}
                  {!hasSearched && !phone && studyTools}
                  {isLibraryEmpty && !isImporting && librarySetup}
                  {!hasSearched && phone && studyTools}
                  {hasIncompleteNotes && hasSearched && (
                    <p className="status">
                      Arama yalnızca hazır sayfaları kapsıyor. Diğer sayfalar için biraz sonra
                      tekrar ara.
                    </p>
                  )}
                  {hasSearched && topicNotes.length > 0 && !hideSource && (
                    <TopicRanges documents={topicNotes} open={setReaderTarget} />
                  )}
                  {hasSearched && !selectedBlock && topicNotes.length > 0 && hideSource && (
                    <button className="outline" onClick={() => setSourceRevealed(true)}>
                      Konu aralıklarını göster
                    </button>
                  )}
                  {hasSearched && !selectedBlock && topicNotes.length === 0 && (
                    <div className="message">
                      <FileSearch />
                      <h2>Eşleşme bulunamadı</h2>
                      <p>Daha kısa bir ifade yaz veya aramaya başka notlar ekle.</p>
                    </div>
                  )}
                  {!hasSearched && !isLibraryEmpty && !isSearching && notes.length > 0 && (
                    <>
                      <div className="row between listTitle">
                        <h2>{scopeKey ? 'Seçili belgeler' : 'Son eklenenler'}</h2>
                        <button onClick={() => navigateTo('notes')}>
                          Tümünü gör
                          <ChevronRight />
                        </button>
                      </div>
                      <NoteList
                        notes={scopedNotes.slice(0, 6)}
                        open={openNote}
                        manage={(note) => setManagedNoteId(note.id)}
                      />
                    </>
                  )}
                  {selectedBlock && sourceNote && (
                    <section className="results">
                      <div className="row between listTitle">
                        <h2>
                          {hits[selectedHitIndex].candidate ? 'Aday kaynak' : 'Kaynak kesiti'}
                        </h2>
                        <button
                          onClick={async () => {
                            await db.saved.add(createStudyRecord(selectedHit))
                            setNotice('Yanlışlarım listesine eklendi.')
                          }}
                          disabled={isSaved}
                        >
                          <Bookmark />
                          {isSaved ? 'Kaydedildi' : 'Yanlışlarıma ekle'}
                        </button>
                      </div>
                      {!hideSource && questionIndex >= 0 && lessonIndex >= 0 && (
                        <div className="sourceChoices" role="group" aria-label="Kaynak türü">
                          {[questionIndex, lessonIndex].map((index) => {
                            const question = !!hits[index].question
                            const active = question === !!selectedHit.question
                            const target = active ? selectedHitIndex : index
                            const block = hits[target].block
                            return (
                              <button
                                key={index}
                                aria-pressed={active}
                                title={notes.find((note) => note.id === block.documentId)?.name}
                                onClick={() => selectSource(target)}
                              >
                                {question ? 'Soru sayfası' : 'Konu anlatımı'}
                                <span>s. {block.pageNumber}</span>
                              </button>
                            )
                          })}
                        </div>
                      )}
                      <article className="result">
                        <div className="row evidence">
                          <FileText />
                          <div className="grow">
                            <strong className="ellipsis">{sourceNote.name}</strong>
                            <small>
                              {sourceNote.kind === 'pdf'
                                ? 'PDF s. ' + selectedBlock.pageNumber + '/' + sourceNote.total
                                : 'Görsel'}{' '}
                              · {locationOf(selectedBlock.rects)} ·{' '}
                              {regionNames[selectedBlock.regionType]}
                            </small>
                          </div>
                          <button
                            className="icon"
                            title="Etiketle veya OCR metnini düzelt"
                            onClick={() =>
                              openRegionEditor(
                                sourceNote,
                                selectedBlock.pageNumber,
                                selectedBlock.evidenceId,
                              )
                            }
                          >
                            <Tag />
                          </button>
                        </div>
                        {hideSource ? (
                          <div className="message">
                            <p>Bu satırda ne yazıyordu? Hatırlamaya çalış, sonra kesiti aç.</p>
                            <button className="outline" onClick={() => setSourceRevealed(true)}>
                              Kaynak kesitini göster
                            </button>
                          </div>
                        ) : (
                          <>
                            {selectedHit.question && (
                              <p className="questionNotice">
                                Bu sayfada soru ve şıklar var. Şıkkın burada geçmesi doğruluğunu
                                göstermez.
                              </p>
                            )}
                            {selectedHit.match && (
                              <p className="matchNote">
                                <strong>
                                  {selectedHit.match.kind === 'semantic'
                                    ? 'Anlamca benzer'
                                    : selectedHit.match.kind === 'partial'
                                      ? 'Kısmi eşleşme'
                                      : selectedHit.match.kind === 'lines'
                                        ? 'Ardışık satırlar'
                                        : 'Benzer yazım'}
                                </strong>
                                {selectedHit.match.words.length > 0 && (
                                  <span>{selectedHit.match.words.join(' · ')}</span>
                                )}
                                {selectedHit.match.kind === 'partial' && (
                                  <small>
                                    İfadenin tamamı bu kesitte geçmiyor. Bağlamı sayfada kontrol et.
                                  </small>
                                )}
                                {selectedHit.match.kind === 'semantic' && (
                                  <small>
                                    İfade farklı olabilir. Bu kesitin sorunu karşılayıp
                                    karşılamadığını sayfada kontrol et.
                                  </small>
                                )}
                              </p>
                            )}
                            {selectedBlock.context && (
                              <p className="context">{selectedBlock.context}</p>
                            )}
                            {sourceNote.store === 'missing' ? (
                              <button
                                className="outline"
                                onClick={() => setManagedNoteId(sourceNote.id)}
                              >
                                Orijinali yeniden seç
                              </button>
                            ) : (
                              <button
                                aria-label="Kesiti aç"
                                className="cutButton"
                                onClick={() => setReaderTarget(readerTargetFor(selectedBlock))}
                              >
                                <Paper
                                  key={selectedBlock.evidenceId}
                                  pageNumber={selectedBlock.pageNumber}
                                  block={selectedBlock}
                                  note={sourceNote}
                                  cropToBlock
                                  onPaint={recordFirstPaint}
                                />
                              </button>
                            )}
                            {selectedBlock.confidence !== null && (
                              <button
                                onClick={() =>
                                  openRegionEditor(
                                    sourceNote,
                                    selectedBlock.pageNumber,
                                    selectedBlock.evidenceId,
                                  )
                                }
                              >
                                {selectedBlock.corrected
                                  ? 'OCR düzeltildi'
                                  : selectedBlock.confidence < 70
                                    ? 'Okunan metni kontrol et'
                                    : 'OCR metnini incele'}
                              </button>
                            )}
                            {selectedBlock.corrected && <p>{selectedBlock.text}</p>}
                          </>
                        )}
                        <div className="row between resultFoot">
                          <button
                            onClick={() => {
                              const rest = hits.filter((_, i) => i !== selectedHitIndex)
                              setHits(rest)
                              setSelectedHitIndex(0)
                              setReaderTarget(undefined)
                              setPriorEvidenceIds([])
                            }}
                          >
                            <X />
                            Bu kaynak değil
                          </button>
                          {!hideSource && (
                            <button
                              className="outline"
                              disabled={sourceNote.store === 'missing'}
                              onClick={() => setReaderTarget(readerTargetFor(selectedBlock))}
                            >
                              Sayfada göster
                              <ArrowRight />
                            </button>
                          )}
                        </div>
                      </article>
                      {claudeEnabled && searchMode !== 'find' && (
                        <Explain
                          key={selectedBlock.evidenceId + ':' + hintOnly + ':' + selectedBlock.text}
                          hits={hits}
                          index={selectedHitIndex}
                          notes={scopedNotes}
                          mode={searchMode}
                          question={query}
                          stem={searchMode === 'option' ? questionStem : ''}
                          hint={searchMode === 'option' && hintOnly}
                          select={(i) => {
                            setSelectedHitIndex(i)
                            setReaderTarget(readerTargetFor(hits[i].block))
                          }}
                        />
                      )}
                      {searchMode === 'ask' && (
                        <button
                          className="outline follow"
                          onClick={() => {
                            resetSearch()
                            setPriorEvidenceIds([selectedBlock.evidenceId])
                            setQuery('')
                            searchInput.current?.focus()
                          }}
                        >
                          Takip sorusu sor
                          <ArrowRight />
                        </button>
                      )}
                      {!hideSource && hits.length > 1 && (
                        <>
                          <h3 className="listTitle">Diğer eşleşmeler</h3>
                          {hits.map(
                            ({ block: alternative }, i) =>
                              i !== selectedHitIndex && (
                                <button
                                  key={alternative.evidenceId}
                                  className="alternative"
                                  onClick={() => selectSource(i)}
                                >
                                  <FileText />
                                  <span className="grow">
                                    <strong className="ellipsis">
                                      {alternative.text || alternative.context || 'Görsel'}
                                    </strong>
                                    <small>
                                      {
                                        notes.find((note) => note.id === alternative.documentId)
                                          ?.name
                                      }{' '}
                                      · s. {alternative.pageNumber} ·{' '}
                                      {locationOf(alternative.rects)}
                                      {hits[i].question
                                        ? ' · Soru sayfası'
                                        : hits[i].match?.kind === 'semantic'
                                          ? ' · Anlamca benzer'
                                          : ''}
                                    </small>
                                  </span>
                                  <ChevronRight />
                                </button>
                              ),
                          )}
                        </>
                      )}
                    </section>
                  )}
                  {hasSearched && studyTools}
                </>
              ) : (
                <>
                  <div className="row heading between">
                    <h1>{viewTitle}</h1>
                    {view === 'notes' && (
                      <button className="primary" onClick={pickNotes}>
                        <Plus />
                        Ekle
                      </button>
                    )}
                  </div>
                  <Shortcuts view={view} />
                  {view === 'notes' ? (
                    <>
                      {importStatus}
                      {isLibraryEmpty ? (
                        !isImporting && librarySetup
                      ) : (
                        <>
                          <div className="row between listTitle">
                            <h2>Belgeler</h2>
                            {scanAvailable && (
                              <button onClick={() => setDialog('scan')} disabled={isImporting}>
                                <CloudUpload /> Bulutta tara
                              </button>
                            )}
                            <small>{notes.length} belge</small>
                          </div>
                          <NoteList
                            notes={notes}
                            open={openNote}
                            manage={(note) => setManagedNoteId(note.id)}
                          />
                        </>
                      )}
                    </>
                  ) : (
                    <>
                      {view === 'saved' && <h2 className="listTitle">Yanlışlarım</h2>}
                      {!records.length && (
                        <NoRecords saved={view === 'saved'} start={() => navigateTo('work')} />
                      )}
                      {records.map((record) => (
                        <div className="row file record" key={record.id}>
                          <button
                            className="grow left"
                            onClick={() => {
                              if (view === 'saved') {
                                setReviewItem(record)
                                setReviewAnswer('')
                              } else void restoreStudy(record)
                            }}
                          >
                            <span className="fileIcon">
                              {view === 'history' ? <History /> : <Bookmark />}
                            </span>
                            <span className="grow">
                              <strong className="ellipsis">{record.query}</strong>
                              <small>
                                {savedTab(record.mode).label} ·{' '}
                                {new Date(record.created).toLocaleString('tr')}
                              </small>
                            </span>
                          </button>
                          <button
                            className="icon"
                            aria-label="Kaydı sil"
                            onClick={() =>
                              (view === 'saved' ? db.saved : db.history).delete(record.id)
                            }
                          >
                            <Trash2 />
                          </button>
                        </div>
                      ))}
                    </>
                  )}
                </>
              )}
            </div>
            <footer className="designCredit" lang="en">
              <span>
                Designed by <strong>Mert Erdoğan Yıldırım</strong>
              </span>
              <span>Hacettepe University</span>
            </footer>
          </main>
          {!readerNote && !panel && <Navigation mobile {...navigation} />}
        </div>
        {readerTarget && readerNote && (
          <Reader
            key={readerTarget.id + readerTarget.page + readerTarget.block?.evidenceId}
            target={readerTarget}
            sheet={sheet}
            covered={panel}
            note={readerNote}
            close={() => setReaderTarget(undefined)}
            edit={(note, pageNumber) => openRegionEditor(note, pageNumber)}
          />
        )}
        {isDraggingFiles && (
          <div className="drop">
            <FolderOpen />
            Kütüphaneye eklemek için bırak
          </div>
        )}
        {notice && (
          <div role="status" className="toast">
            {notice}
            <button aria-label="Bildirimi kapat" onClick={() => setNotice('')}>
              <X />
            </button>
          </div>
        )}
        {questionImage && (
          <Crop
            file={questionImage}
            whole={(raw, weak, capture) => {
              setQuestionImage(undefined)
              openTool({ name: 'question', capture, raw, draft: weak ? 'weak' : 'scan' })
            }}
            close={() => setQuestionImage(undefined)}
            accept={(text, stem) => {
              resetSearch()
              setQuery(text)
              if (stem) {
                setQuestionStem(stem)
                setShowQuestionStem(true)
              }
              setQuestionImage(undefined)
              searchInput.current?.focus()
            }}
          />
        )}
        {managedNote && (
          <Manage
            note={managedNote}
            notes={notes}
            close={() => setManagedNoteId('')}
            open={() => openNote(managedNote)}
            moved={() => selectScope('')}
            replace={() => {
              noteToReplace.current = managedNote
              noteFileInput.current?.click()
            }}
            removed={() => {
              setManagedNoteId('')
              selectScope('')
            }}
          />
        )}
        {regionEditor && regionNote && (
          <Regions
            note={regionNote}
            {...regionEditor}
            close={() => setRegionEditor(undefined)}
            changed={(updatedBlock) => {
              setRegionEditor(undefined)
              setHits((old) =>
                old.map((hit) =>
                  hit.block.evidenceId === updatedBlock.evidenceId
                    ? { ...hit, block: updatedBlock }
                    : hit,
                ),
              )
              setNotice('Dizin güncellendi.')
            }}
          />
        )}
        {reviewItem && (
          <Modal title="Önce sen yanıtla" close={() => setReviewItem(undefined)}>
            <p>{reviewItem.stem}</p>
            <h3>{reviewItem.query}</h3>
            <textarea
              aria-label="Yanıtım"
              value={reviewAnswer}
              onChange={(e) => setReviewAnswer(e.target.value)}
              placeholder="Hatırladıklarını yaz…"
            />
            <div className="actions">
              <button
                className="primary"
                disabled={!reviewAnswer.trim()}
                onClick={() => restoreStudy(reviewItem, true)}
              >
                Kaynağı aç
              </button>
            </div>
          </Modal>
        )}
        {dialog === 'scope' && (
          <Modal title="Arama kapsamı" close={() => setDialog(null)}>
            <div className="choices">
              {[
                ['', 'Tüm kütüphane'],
                ...Array.from(searchScopes.entries()).map(([key, group]) => [key, group.name]),
              ].map(([key, title]) => (
                <button key={key} onClick={() => selectScope(key)}>
                  {title}
                  {scopeKey === key && <Check />}
                </button>
              ))}
              {notes.length > 0 && (
                <button onClick={() => setDialog('group')}>
                  Belge grubu seç
                  <ChevronRight />
                </button>
              )}
            </div>
          </Modal>
        )}
        {dialog === 'group' && (
          <Modal title="Belge grubu" close={() => setDialog(null)}>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                const ids = new FormData(e.currentTarget).getAll('ids').map(String)
                if (ids.length) {
                  setCustomNoteIds(ids)
                  selectScope('custom')
                } else setNotice('En az bir belge seç.')
              }}
            >
              {notes.map((note) => (
                <label className="row" key={note.id}>
                  <input
                    type="checkbox"
                    name="ids"
                    defaultChecked={customNoteIds.includes(note.id)}
                    value={note.id}
                  />
                  {note.name} · {folders(note).join(' / ')}
                </label>
              ))}
              <div className="actions">
                <button className="primary">Uygula</button>
              </div>
            </form>
          </Modal>
        )}
        {dialog === 'help' && (
          <Guide close={() => setDialog(null)}>
            <p>
              Bir ders notu ekledikten sonra şıkkı arama kutusuna yapıştır. Soru bir görseldeyse
              şıkkın etrafına bir kutu çiz. Aramadan önce okunan metni kontrol et.
            </p>
            <p>
              Sayfayı hatırlıyor ama terimi çıkaramıyorsan “Notlarımda bul” sekmesinde “sağ üstteki
              iki görsel” gibi bir tarif dene. Şıkkı değerlendirirken “Sayfada göster” ile önceki ve
              sonraki satırları da oku.
            </p>
            <p>
              Aramaya dönmek için Ctrl + K (Mac’te ⌘ + K), aramak için Enter tuşuna bas. Shift +
              Enter ile yeni satır açabilir, Esc ile okuyucuyu kapatabilirsin.
            </p>
            <p>Notların bu tarayıcıda tutulur. Gerçek hasta verisi veya kişisel bilgi ekleme.</p>
            {!isLibraryEmpty && (
              <button
                className="outline"
                onClick={() => {
                  setDialog(null)
                  void loadSampleLibrary()
                }}
              >
                Örnek kütüphaneyi dene
              </button>
            )}
          </Guide>
        )}
        {scanAvailable && (
          <input
            id="background-pdfs"
            ref={remoteFiles}
            type="file"
            multiple
            hidden
            accept=".pdf,application/pdf"
            onChange={(e) => {
              const files = Array.from(e.currentTarget.files ?? [])
              e.currentTarget.value = ''
              if (!files.length) return
              setDialog(null)
              void importFiles(files, false, true)
            }}
          />
        )}
        {dialog === 'scan' && scanAvailable && (
          <Modal title="Arka planda PDF tara" close={() => setDialog(null)}>
            <p>
              <strong>200 MB’a kadar PDF seçebilirsin.</strong> Hazırlık sırasında ekranı açık tut.
              “Arka planda yükleniyor” yazınca ekranı kilitleyebilirsin. Destekleyen tarayıcılarda
              aktarım sekme kapansa da sürebilir. Bu yazı çıkmazsa aktarımın bitmesini bekle. Sonucu
              almak için 6 saat içinde geri dön.
            </p>
            <p>
              32 MB üzerindeki PDF’lerde ve 24 sayfayı aşan görselli belgelerde yalnızca taranacak
              sayfaların sıkıştırılmış görüntüleri Supabase’e gönderilir. Diğer PDF’lerin bir
              kopyası metin taraması için gönderilir. Orijinal cihazında kalır.
            </p>
            <small>
              En fazla 100 görsel sayfa ve toplam 32 MB aktarım desteklenir. Sınırı aşan, ücretsiz
              kotaya sığmayan veya yarım kalan işler cihazında tamamlanır. Hasta bilgisi, kişisel
              veri veya gizli belge gönderme.
            </small>
            <div className="row wrap">
              <button className="primary" onClick={() => remoteFiles.current?.click()}>
                <CloudUpload />
                PDF seç ve gönder
              </button>
              <button
                className="outline"
                onClick={() => {
                  setDialog(null)
                  pickNotes()
                }}
              >
                <HardDrive />
                Yalnızca cihazda tara
              </button>
            </div>
          </Modal>
        )}
        {dialog === 'settings' && (
          <Settings
            index={modelIndex}
            close={() => setDialog(null)}
            hasPersistentStorage={hasPersistentStorage}
            onPersistenceChange={setHasPersistentStorage}
            restored={() => {
              resetSearch()
              setScopeKey('')
              navigateTo('work')
            }}
          />
        )}
      </div>
    </Desk.Provider>
  )
}
