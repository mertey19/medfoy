import { useEffect, useEffectEvent, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '@/lib/storage'
import { all } from '@/lib/types'
import { uid, pageRef, hasSource, type Question } from '@/lib/study'
import {
  type Profile,
  type Feed,
  type Contribution,
  type Command,
  forms,
  groupVersion,
} from '@/lib/sharing'
import { call, flush, Rejection } from '@/lib/queue'
import { type Screen, Heading, DocSelect, PageSelect, Citation, selectDoc, useDesk } from './Desk'

const reference = (q: Question) => [q.year, q.exam.trim(), q.num.trim()].join(' · ')
const cache = 'class:profile'
export function Classroom({ screen }: { screen: Screen }) {
  const { notes, isOnline, notify, openTool } = useDesk()
  const questions = useLiveQuery(() => db.questions.where('kind').equals('archive').toArray()) ?? []
  const [recoveryCode, setRecoveryCode] = useState('')
  const [user, setUser] = useState<Profile | null>()
  const [teamId, setTeamId] = useState('')
  const [feed, setFeed] = useState<Feed>()
  const [displayName, setDisplayName] = useState('')
  const [teamName, setTeamName] = useState('')
  const [joinCode, setJoinCode] = useState('')
  const [inviteCode, setInviteCode] = useState('')
  const [error, setError] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [message, setMessage] = useState(
    screen.question ? reference(screen.question) : (screen.draft ?? ''),
  )
  const [contributionType, setContributionType] = useState<Contribution['kind']>(
    screen.question ? 'Soru bağlantısı' : screen.draft ? 'Kart' : 'İşaret',
  )
  const [contributionPreview, setContributionPreview] =
    useState<Extract<Command, { action: 'send' }>>()
  const [noteId, setNoteId] = useState(selectDoc(notes, screen)?.id)
  const [pageNumber, setPageNumber] = useState(screen.source?.page ?? 1)
  const selectedNote = notes.find((t) => t.id === noteId)
  const selectedTeam = user?.teams.find((t) => t.id === teamId)
  const [hashByVersion, setHashByVersion] = useState<Record<string, string>>({})
  const pendingMessages =
    useLiveQuery(
      () =>
        db.outbox
          .where('user')
          .equals(user?.id ?? '')
          .toArray(),
      [user?.id],
    ) ?? []
  const source =
    selectedNote &&
    screen.source?.doc === selectedNote.id &&
    screen.source.hash === selectedNote.hash &&
    screen.source.page === pageNumber
      ? screen.source
      : selectedNote
        ? pageRef(selectedNote, pageNumber, [all])
        : undefined
  const noteHashes = notes.map((t) => t.hash).join(',')
  useEffect(() => {
    let alive = true
    if (teamId)
      void Promise.all(
        noteHashes
          .split(',')
          .filter(Boolean)
          .map(async (hash) => [await groupVersion(teamId, hash), hash]),
      ).then((v) => {
        if (alive) setHashByVersion(Object.fromEntries(v))
      })
    return () => {
      alive = false
    }
  }, [noteHashes, teamId])
  async function refreshTeam(team?: string) {
    setError('')
    if (!navigator.onLine) {
      const saved = (await db.jobs.get(cache))?.value as Profile | undefined
      setUser(saved ?? null)
      setTeamId(team || teamId || saved?.teams[0]?.id || '')
      setFeed(undefined)
      return
    }
    const profile = await call<Profile | null>({ action: 'session' })
    setUser(profile)
    if (profile) await db.jobs.put({ id: cache, value: profile })
    else await db.jobs.delete(cache)
    const target = profile?.teams.find((t) => t.id === (team || teamId)) ?? profile?.teams[0]
    setTeamId(target?.id ?? '')
    if (target) setFeed(await call<Feed>({ action: 'list', team: target.id }))
    else setFeed(undefined)
  }
  async function runAction(job: () => Promise<void>) {
    setIsSubmitting(true)
    setError('')
    try {
      await job()
    } catch (e) {
      if (e instanceof Rejection) {
        if ([401, 403].includes(e.status)) setFeed(undefined)
        setError(e.message)
      } else setError('Sınıfa ulaşılamadı. Özel kütüphanede çalışmaya devam edebilirsin.')
    } finally {
      setIsSubmitting(false)
    }
  }
  const reload = useEffectEvent(() =>
    runAction(async () => {
      await flush()
      await refreshTeam()
    }),
  )
  useEffect(() => {
    const timer = setTimeout(() => void reload(), 0)
    const onlineAgain = () => void reload()
    window.addEventListener('medfoy:sent', onlineAgain)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('medfoy:sent', onlineAgain)
    }
  }, [isOnline])
  async function sendCommand(command: Command) {
    await runAction(async () => {
      const result = await call<{ id?: string; token?: string }>(command)
      if (command.action === 'recovery') {
        setRecoveryCode(result.token!)
        return
      }
      if (
        command.action === 'leave' ||
        command.action === 'recover' ||
        command.action === 'register'
      ) {
        setRecoveryCode('')
        setInviteCode('')
        setContributionPreview(undefined)
        if (command.action === 'leave') setMessage('')
        setFeed(undefined)
        setJoinCode('')
      }
      if (command.action === 'invite') {
        setInviteCode(result.token!)
        return
      }
      if (command.action === 'report') notify('Bildirim yöneticiye iletildi.')
      if (command.action === 'join' || command.action === 'create') {
        setJoinCode('')
        setTeamName('')
        setInviteCode('')
        setContributionPreview(undefined)
      }
      await refreshTeam(
        command.action === 'create' || command.action === 'join' ? result.id : undefined,
      )
    })
  }
  async function prepareContribution() {
    if (!source || !user || !hasSource(source, notes)) return
    const version = await groupVersion(teamId, source.hash)
    setContributionPreview({
      action: 'send',
      team: teamId,
      owner: user.id,
      id: uid(),
      kind: contributionType,
      message: message.trim(),
      version,
      page: source.page,
      boxes: source.boxes?.slice(0, 32) ?? [all],
    })
  }
  async function submitContribution() {
    if (
      !contributionPreview ||
      !user ||
      !selectedTeam ||
      contributionPreview.team !== teamId ||
      contributionPreview.owner !== user.id
    )
      return
    await runAction(async () => {
      await db.outbox.add({
        id: contributionPreview.id,
        user: user.id,
        team: teamId,
        body: JSON.stringify(contributionPreview),
      })
      setContributionPreview(undefined)
      setMessage('')
      if (navigator.onLine) {
        await flush()
        await refreshTeam()
      }
    })
  }
  return (
    <>
      <Heading title="Ortak fakülte kütüphanesi">
        <button
          className="outline"
          disabled={isSubmitting}
          onClick={() =>
            runAction(async () => {
              await flush()
              await refreshTeam()
            })
          }
        >
          Sınıfı yenile
        </button>
      </Heading>
      <p>
        Özel notlar ayrı kalır. Sadece önizleyip onayladığın katkılar sınıf sunucusunda tutulur.
        Öğrenci yorumları ders kaynağı sayılmaz.
      </p>
      {error && <p role="alert">{error}</p>}
      {user === null && (
        <section className="vPanel stack">
          <label>
            Görünen ad
            <input
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              maxLength={60}
            />
          </label>
          <small>
            Bu tarayıcıya özel 30 günlük sınıf oturumu açılır. Gerçek adını kullanman gerekmez.
          </small>
          <button
            className="primary"
            disabled={isSubmitting || !isOnline || displayName.trim().length < 2}
            onClick={() => sendCommand({ action: 'register', name: displayName })}
          >
            Sınıf oturumu aç
          </button>
          <details>
            <summary>Hesabımı geri getir</summary>
            <p>Tek kullanımlık kod önceki oturumları sonlandırır.</p>
            <label>
              Kurtarma kodum
              <input
                type="password"
                value={recoveryCode}
                autoComplete="off"
                onChange={(e) => setRecoveryCode(e.target.value.trim())}
              />
            </label>
            <button
              disabled={!isOnline || isSubmitting || !/^[a-f0-9]{64}$/.test(recoveryCode)}
              onClick={() => sendCommand({ action: 'recover', token: recoveryCode })}
            >
              Hesabı aç
            </button>
          </details>
        </section>
      )}
      {user && (
        <>
          <div className="vPanel stack">
            <div className="row between">
              <strong>{user.name}</strong>
              <button
                disabled={!isOnline || isSubmitting}
                onClick={() => {
                  if (
                    confirm(
                      'Kurtarma kodun olmadan üyeliklerine geri dönemezsin. Oturum kapatılsın mı?',
                    )
                  )
                    void sendCommand({ action: 'leave' })
                }}
              >
                Oturumu kapat
              </button>
            </div>
            <details>
              <summary>Hesap kurtarma</summary>
              <small>
                Oturum 30 gün sürer. Kapanmadan önce tek kullanımlık kurtarma kodunu güvenli bir
                yere kaydet. Bu kod hesabının anahtarıdır. Yeni kod eskisini geçersiz kılar.
              </small>
              <button
                disabled={!isOnline || isSubmitting}
                onClick={() => sendCommand({ action: 'recovery' })}
              >
                Kurtarma kodu oluştur
              </button>
              {recoveryCode && (
                <label>
                  Gizli kod
                  <input value={recoveryCode} readOnly onFocus={(e) => e.target.select()} />
                </label>
              )}
            </details>
            <div className="row wrap">
              <label>
                Sınıflarım
                <select
                  disabled={isSubmitting}
                  value={teamId}
                  onChange={(e) => {
                    const v = e.target.value
                    setTeamId(v)
                    setFeed(undefined)
                    setContributionPreview(undefined)
                    setInviteCode('')
                    void runAction(() => refreshTeam(v))
                  }}
                >
                  {user.teams.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} · {t.role === 'owner' ? 'Yönetici' : 'Üye'}
                    </option>
                  ))}
                </select>
              </label>
              {selectedTeam?.role === 'owner' && (
                <button
                  className="outline"
                  disabled={!isOnline || isSubmitting}
                  onClick={() => sendCommand({ action: 'invite', team: teamId })}
                >
                  Davet oluştur
                </button>
              )}
            </div>
            {inviteCode && (
              <label>
                Tek kullanımlık davet · 24 saat
                <input readOnly value={inviteCode} onFocus={(e) => e.target.select()} />
              </label>
            )}
            <details open={!user.teams.length}>
              <summary>Sınıf oluştur veya davetle katıl</summary>
              <div className="row wrap">
                <label>
                  Yeni sınıf adı
                  <input
                    value={teamName}
                    onChange={(e) => setTeamName(e.target.value)}
                    maxLength={60}
                  />
                </label>
                <button
                  disabled={!isOnline || isSubmitting || teamName.trim().length < 2}
                  onClick={() => sendCommand({ action: 'create', name: teamName })}
                >
                  Sınıf kur
                </button>
              </div>
              <div className="row wrap">
                <label>
                  Davet kodu
                  <input value={joinCode} onChange={(e) => setJoinCode(e.target.value.trim())} />
                </label>
                <button
                  disabled={!isOnline || isSubmitting || !/^[a-f0-9]{32}$/.test(joinCode)}
                  onClick={() => sendCommand({ action: 'join', token: joinCode })}
                >
                  Katıl
                </button>
              </div>
            </details>
            {feed && (
              <details>
                <summary>Üyeler · {feed.members.length}</summary>
                {feed.members.map((m) => (
                  <div className="row between" key={m.id}>
                    <span>
                      {m.name} · {m.role === 'owner' ? 'Yönetici' : 'Üye'}
                    </span>
                    {selectedTeam?.role === 'owner' && m.id !== user.id && (
                      <button
                        className="danger"
                        onClick={() => {
                          if (confirm('Bu üyenin erişimi kaldırılsın mı?'))
                            void sendCommand({ action: 'remove', team: teamId, member: m.id })
                        }}
                      >
                        Üyeliği kaldır
                      </button>
                    )}
                  </div>
                ))}
              </details>
            )}
          </div>
          {pendingMessages.map((t) => (
            <div className="vPanel stack" key={t.id}>
              <small>
                {t.error || 'Gönderim bekliyor'} · {user.teams.find((s) => s.id === t.team)?.name}
              </small>
              <p>{JSON.parse(t.body).message}</p>
              <button onClick={() => db.outbox.delete(t.id)}>Gönderimi iptal et</button>
            </div>
          ))}
          {selectedTeam && (
            <section className="vPanel stack">
              <h2>{selectedTeam.name}</h2>
              {!notes.length ? (
                <p>Kendi kopyanı kütüphaneye ekleyerek katkı yapabilirsin.</p>
              ) : !contributionPreview ? (
                <>
                  <div className="vGrid">
                    <DocSelect
                      notes={notes}
                      id={noteId ?? ''}
                      change={(v) => {
                        setNoteId(v.id)
                        setPageNumber(1)
                      }}
                    />
                    {selectedNote && (
                      <PageSelect
                        note={selectedNote}
                        pageNumber={pageNumber}
                        onChange={setPageNumber}
                      />
                    )}
                    <label>
                      Katkı türü
                      <select
                        value={contributionType}
                        onChange={(e) => {
                          setContributionType(e.target.value as Contribution['kind'])
                          setMessage('')
                        }}
                      >
                        {forms.map((k) => (
                          <option key={k}>{k}</option>
                        ))}
                      </select>
                    </label>
                  </div>
                  {contributionType === 'Soru bağlantısı' && (
                    <label>
                      Arşivden seç
                      <select
                        value={questions.some((q) => reference(q) === message) ? message : ''}
                        onChange={(e) => setMessage(e.target.value)}
                      >
                        <option value="">Bağlantı seç</option>
                        {[...new Set(questions.map(reference))].map((ref) => (
                          <option key={ref}>{ref}</option>
                        ))}
                      </select>
                    </label>
                  )}
                  <label>
                    {contributionType === 'Soru bağlantısı'
                      ? 'Yıl, sınav kimliği ve soru numarası'
                      : 'Kendi açıklaman'}
                    <textarea
                      maxLength={1500}
                      value={message}
                      onChange={(e) => setMessage(e.target.value)}
                      placeholder="Kendi cümleni yaz. Özel bilgi veya belge dökümü ekleme."
                    />
                  </label>
                  <button
                    className="outline"
                    disabled={!message.trim() || !source || !hasSource(source, notes)}
                    onClick={prepareContribution}
                  >
                    Paylaşımı önizle
                  </button>
                </>
              ) : (
                <>
                  <strong>
                    Sunucuda saklanacak · {selectedTeam.name} · {user.name}
                  </strong>
                  <p>
                    {contributionPreview.kind} · {contributionPreview.message}
                  </p>
                  <small>
                    Gruba özel sürüm kodu {contributionPreview.version.slice(0, 12)}… · Sayfa{' '}
                    {contributionPreview.page} · {contributionPreview.boxes.length} konum. Alttaki
                    belge önizlemesi cihazda kalır.
                  </small>
                  {source && <Citation source={{ ...source, boxes: contributionPreview.boxes }} />}
                  <div className="row wrap">
                    <button
                      className="primary"
                      disabled={isSubmitting}
                      onClick={submitContribution}
                    >
                      {isOnline ? 'Sınıfta paylaş' : 'Bağlanınca gönder'}
                    </button>
                    <button onClick={() => setContributionPreview(undefined)}>Vazgeç</button>
                  </div>
                </>
              )}
            </section>
          )}
          {feed?.items
            .filter((t) => t.team === teamId)
            .map((t) => {
              const note = notes.find(
                (n) =>
                  n.hash === hashByVersion[t.version] && n.store !== 'missing' && n.total >= t.page,
              )
              const local =
                t.kind === 'Soru bağlantısı'
                  ? questions.find((q) => reference(q) === t.message)
                  : undefined
              return (
                <article key={t.id} className="vPanel stack contribution">
                  <small>
                    {t.author} · {t.kind} · Öğrenci katkısı{' '}
                    {t.reports > 0 && ' · ' + t.reports + ' bildirim'}
                  </small>
                  <p>{t.message}</p>
                  {t.kind === 'Soru bağlantısı' &&
                    (local ? (
                      <button onClick={() => openTool({ name: 'question', id: local.id })}>
                        Kendi arşivimde aç
                      </button>
                    ) : (
                      <small>Bu yıl, sınav kimliği ve soru numarası arşivinde bulunamadı.</small>
                    ))}
                  {note ? (
                    <Citation
                      compact
                      source={pageRef(note, t.page, t.boxes)}
                      label="Yerel işareti aç"
                    />
                  ) : (
                    <small>Kendi kopyanı eşleştir · Aynı sürümü kütüphaneye ekle.</small>
                  )}
                  <div className="row wrap">
                    {t.owner === user.id ? (
                      <button
                        onClick={() => {
                          const message = prompt('Sunucudaki katkını güncelle', t.message)?.trim()
                          if (
                            message &&
                            message.length <= 1500 &&
                            confirm('Yeni metin sınıfta saklansın mı? ' + message)
                          )
                            void sendCommand({
                              action: 'edit',
                              team: teamId,
                              id: t.id,
                              rev: t.rev,
                              message,
                            })
                        }}
                      >
                        Düzenle
                      </button>
                    ) : (
                      <button
                        onClick={() => sendCommand({ action: 'report', team: teamId, id: t.id })}
                      >
                        Bildir
                      </button>
                    )}
                    {(t.owner === user.id || selectedTeam?.role === 'owner') && (
                      <button
                        className="danger"
                        onClick={() => {
                          if (confirm('Paylaşım sınıftan silinsin mi?'))
                            void sendCommand({
                              action: 'delete',
                              team: teamId,
                              id: t.id,
                              rev: t.rev,
                            })
                        }}
                      >
                        Katkıyı sil
                      </button>
                    )}
                  </div>
                </article>
              )
            })}
        </>
      )}
    </>
  )
}
