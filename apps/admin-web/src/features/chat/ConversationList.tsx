import { useMemo, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useI18n } from '@/core/i18n/I18nProvider'
import { useSession } from '@/core/auth/SessionProvider'
import { listTime } from '@/features/admin/copy'
import { Badge } from '@/shared/components/Badge'
import { EmptyState } from '@/shared/components/States'
import { FilterChips } from '@/shared/components/FilterChips'
import { Icon } from '@/shared/components/Icon'
import { Menu } from '@/shared/components/Menu'
import { SearchField } from '@/shared/components/SearchField'
import { conversationMatches, useParentHits } from './conversationSearch'
import { SUPERVISION_SEAT } from './SeatParts'
import { labelOwnerFor, useSupervisorTabs } from './supervisorTabs'
import { chatApi, chatKeys, type ChatConversation, type ChatLabel, type PersonHit, type SearchKind } from './chatApi'
import { Highlighted, SEARCH_ACROSS_MIN, searchable, snippetAround, useDebounced } from './search'
import { SearchKindChips, todayLocal } from './SearchKindChips'
import { Avatar } from '@/shared/components/Avatar'
import { chatCopyFor } from './copy'
import { useTypingByConversation, type Typer } from './useTyping'
import { liveCopyFor, typingLine } from './liveCopy'
import { LabelChip, LabelsDialog, RowLabelChips } from './LabelsDialog'
import { draftPreview, listDraftOf, type MessageDraft } from './draftsApi'
import { draftWords } from './DraftStrip'
import { ConversationAvatar, conversationName, isGroup, isMuted, isObserved, previewParts, toneOfKind } from './chatView'
import { useConversationPreferences } from './useChatActions'
import { waitTone, waitedFor, type QueueSection } from './queue'
import { ArchiveView } from './ArchiveView'
import { TrialBadge, isTrialGroup } from '@/shared/components/TrialBadge'

export type View = 'all' | 'unread' | 'favorites' | 'groups' | 'joined' | 'archived' | 'archive' | 'waiting' | 'held'

/**
 * The conversation list. What is in it is exactly what the server returned
 * for this viewer; the filters and the order below are views of that list.
 * Archived chats leave the main views and gather under Archived, pinned ones
 * lead, and both are this viewer's preferences only.
 */
export function ConversationList({
  conversations,
  selectedId,
  onSelect,
  onOpenMessage,
  onOpenPerson,
  actions,
  initialView = 'all',
  draftsByChat,
}: {
  /** PD-95: the drafts the server shows this viewer, by chat: the row says "Draft:" and its first words. */
  draftsByChat?: ReadonlyMap<string, readonly MessageDraft[]>
  conversations: ChatConversation[]
  selectedId: string | null
  onSelect: (id: string) => void
  /** A message search hit: open its chat at that message. */
  onOpenMessage?: (conversationId: string, messageId: string) => void
  /** A person found by name: open the 1:1 with them (the page starts it when none exists yet). */
  onOpenPerson?: (person: PersonHit) => void | Promise<void>
  /** The header's buttons (New chat / New family group). */
  actions?: ReactNode
  /** PD-44: the view to open on (the Dashboard's tile opens Waiting for a reply). */
  initialView?: View
  /** A chat was deleted for good from the archive (the page leaves it if it is the open one). */
}) {
  const { locale, number } = useI18n()
  const copy = chatCopyFor(locale)
  const { staff } = useSession()
  const typingIn = useTypingByConversation(staff?.id)
  const [search, setSearch] = useState('')
  // Message filters for the search across chats: a type and/or one day.
  const [kind, setKind] = useState<SearchKind | undefined>()
  const [day, setDay] = useState('')
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [view, setView] = useState<View>(initialView)
  const [labelId, setLabelId] = useState<string | null>(null)
  const [labelling, setLabelling] = useState<string | null>(null)

  // The viewer's labels in use, from the list itself: a label on no chat has
  // nothing to filter. Labels are private, so these are only ever one's own.
  const staffIsStaff = !!staff && ['admin', 'coverage', 'manager', 'super_admin'].includes(staff.role)
  const tabsQuery = useSupervisorTabs(staffIsStaff)
  // By name, so the row never reshuffles when the list moves.
  const supTabs = useMemo(() => (Array.isArray(tabsQuery.data) ? [...tabsQuery.data] : []).sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id)), [tabsQuery.data])
  const [supTab, setSupTab] = useState('all')
  const activeSup = supTab !== 'all' && supTabs.some((t) => t.id === supTab) ? supTab : 'all'
  // Under a supervisor's tab: HER labels (shared with her cover). Under "All": the viewer's own.
  const labelsOf = (l: ChatLabel) => (activeSup === 'all' ? !l.ownerId || l.ownerId === staff?.id : l.ownerId === activeSup)
  const usedLabels = useMemo(() => {
    const byId = new Map<string, ChatLabel>()
    for (const c of conversations) for (const l of c.labels ?? []) if (labelsOf(l)) byId.set(l.id, l)
    return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversations, activeSup, staff?.id])
  const activeLabel = labelId && usedLabels.some((l) => l.id === labelId) ? labelId : null

  const supUnread = useMemo(() => {
    const m = new Map<string, number>()
    for (const c of conversations) if (c.supervisor && !c.viewerState?.archived) m.set(c.supervisor.id, (m.get(c.supervisor.id) ?? 0) + unreadWeight(c) + ((c.shieldHeld ?? 0) > 0 ? 1 : 0))
    return m
  }, [conversations])
  // PD-80: a supervisor whose chats hold an undecided held message turns fully red.
  const supHeld = useMemo(() => {
    const set = new Set<string>()
    for (const c of conversations) if (c.supervisor && !c.viewerState?.archived && (c.shieldHeld ?? 0) > 0) set.add(c.supervisor.id)
    return set
  }, [conversations])

  const parentHits = useParentHits(search)
  const named = useMemo(() => {
    const needle = search.trim()
    return conversations.filter(
      (c) =>
        (activeSup === 'all' || c.supervisor?.id === activeSup) &&
        (!activeLabel || (c.labels ?? []).some((l) => l.id === activeLabel)) &&
        conversationMatches(c, needle, conversationName(c, staff?.id, copy), parentHits),
    )
  }, [conversations, search, staff?.id, copy, activeLabel, activeSup, parentHits])

  // The same box also searches message text across every chat in the list
  // (owner decision 2026-10-20); the server answers only from what this
  // viewer may read.
  const term = useDebounced(search.trim())
  const filtered = !!kind || !!day
  const textSearch = !!onOpenMessage && (filtered || searchable(term, SEARCH_ACROSS_MIN))
  const found = useQuery({
    queryKey: chatKeys.searchAll(term, kind, day),
    queryFn: () => chatApi.searchAll(term, { kind, day: day || undefined }),
    enabled: textSearch,
    staleTime: 30_000,
  })
  const hits = textSearch ? found.data?.hits ?? [] : []
  // The same box also finds REGISTERED PEOPLE by name -- a teacher, a parent, a colleague -- before any chat with them
  // exists (the server returns only people this viewer may really message).
  const peopleSearch = !!onOpenPerson && searchable(term, 2)
  const people = useQuery({
    queryKey: chatKeys.people(term),
    queryFn: () => chatApi.searchPeople(term),
    enabled: peopleSearch,
    staleTime: 30_000,
  })
  const peopleHits = peopleSearch ? people.data?.people ?? [] : []
  const [openingPerson, setOpeningPerson] = useState<string | null>(null)
  const [personError, setPersonError] = useState(false)
  const byId = useMemo(() => new Map(conversations.map((c) => [c.id, c])), [conversations])

  // Other people's private chats that this viewer only reads are not their conversations: they never feed the tabs or
  // the "needs a reply" queue, and are listed apart, last.
  const observed = named.filter((c) => isObserved(c, staff?.id))
  const own = named.filter((c) => !isObserved(c, staff?.id))
  const archived = own.filter((c) => c.viewerState?.archived)
  // PD-35: groups a teacher supervisor joined to support sit under their own
  // filter, so they never crowd the main list.
  const joined = own.filter((c) => !c.viewerState?.archived && c.viewerState?.seat?.reason === SUPERVISION_SEAT)
  const active = own.filter((c) => !c.viewerState?.archived && c.viewerState?.seat?.reason !== SUPERVISION_SEAT)
  // PD-44: exactly what the Dashboard's waiting tile counts -- the server's
  // waiting_on_jawwid, not closed -- across the whole list, this viewer's own
  // archive and joined groups included, so the tile and this view agree.
  const waiting = own.filter((c) => c.state === 'waiting_on_jawwid' && c.archivedAt === null)
  // PD-80: undecided held messages (staff only: the server sends the count to no one else). Opening a chat never clears it.
  const held = own.filter((c) => (c.shieldHeld ?? 0) > 0 && c.archivedAt === null)
  const inView = (v: View) =>
    v === 'held' ? held
    : v === 'waiting' ? waiting
    : v === 'archived' ? archived
    : v === 'joined' ? joined
    : v === 'unread' ? active.filter(isUnread)
    : v === 'favorites' ? active.filter((c) => c.viewerState?.favorite)
    : v === 'groups' ? active.filter(isGroup)
    : active
  // Owner, 2026-12-12: ONE list, in every tab and for every role -- pinned chats first, then every chat by the time of its
  // newest message, newest first. No grouping by chat type anywhere: a message in a group lifts only that group, a message in a
  // private chat only that chat, and the private chats the viewer only reads (tagged "read only" on the row) sit in the same
  // order. What is owed an answer, and an unseen summons, are marked on the row (badge, wait time) and filtered by their own tabs.
  // The work queue still shows the longest wait first on the empty pane.
  // Owner, 2026-12-29: a chat that holds an unsent draft this viewer can see (their own, or a colleague's shared one: the row
  // says so) rises to just below the pinned chats, the draft written last on top; when the draft is sent or deleted the chat
  // returns to its place by newest message.
  const draftWrittenAt = (c: ChatConversation) => {
    const held = draftsByChat?.get(c.id)
    const d = held ? listDraftOf(held) : null
    const t = d ? Date.parse(d.draft.updatedAt) : 0
    return Number.isFinite(t) ? t : 0
  }
  const rank = (c: ChatConversation) => (c.viewerState?.pinned ? 2 : draftWrittenAt(c) > 0 ? 1 : 0)
  const newestMessage = (c: ChatConversation) => new Date(c.lastMessage?.createdAt ?? c.lastActivityAt).getTime()
  const byNewest = (a: ChatConversation, b: ChatConversation) =>
    rank(b) - rank(a) ||
    (rank(a) === 1 ? draftWrittenAt(b) - draftWrittenAt(a) : 0) ||
    newestMessage(b) - newestMessage(a) ||
    a.id.localeCompare(b.id)
  const sections: QueueSection<ChatConversation>[] = (() => {
    const all = [...inView(view), ...(view === 'all' ? observed : [])].sort(byNewest)
    return all.length > 0 ? [{ key: 'rest', rows: all }] : []
  })()
  const rows = sections.flatMap((s) => s.rows)
  // A single list needs no heading.
  const headed: boolean = false

  const options = [
    { value: 'all' as const, label: copy.filterAll, count: inView('all').length },
    { value: 'unread' as const, label: copy.filterUnread, count: inView('unread').length },
    ...(held.length > 0 || view === 'held' ? [{ value: 'held' as const, label: copy.filterHeld, count: held.length }] : []),
    { value: 'favorites' as const, label: copy.filterFavorites, count: inView('favorites').length },
    { value: 'groups' as const, label: copy.filterGroups, count: inView('groups').length },
    ...(waiting.length > 0 || view === 'waiting'
      ? [{ value: 'waiting' as const, label: copy.filterWaiting, count: waiting.length }]
      : []),
    ...(joined.length > 0 || view === 'joined'
      ? [{ value: 'joined' as const, label: copy.filterJoined, count: joined.length }]
      : []),
    ...(archived.length > 0 || view === 'archived'
      ? [{ value: 'archived' as const, label: copy.filterArchived, count: archived.length }]
      : []),
    // The server's archive (WhatsApp style): chats nobody can answer, or idle 30 days. Always offered; loaded when opened.
    { value: 'archive' as const, label: copy.filterArchive },
  ]

  return (
    <>
      <div className="workspace__head">
        <div className="workspace__title-row">
          <h1 className="workspace__title">{copy.title}</h1>
          <div className="cw-list__actions">{actions}</div>
        </div>
        <div className="cw-list__searchrow">
          <SearchField value={search} onChange={setSearch} label={onOpenMessage ? copy.searchList : copy.search} clearLabel={copy.clearSearch} />
          {onOpenMessage && (
            <button
              type="button"
              className={`btn btn--ghost btn--icon btn--sm${filtersOpen || filtered ? ' is-active' : ''}`}
              aria-label={copy.searchFilters}
              title={copy.searchFilters}
              aria-pressed={filtersOpen || filtered}
              onClick={() => {
                if (filtersOpen) {
                  setKind(undefined)
                  setDay('')
                }
                setFiltersOpen(!filtersOpen)
              }}
            >
              <Icon name="filter" size={16} />
            </button>
          )}
        </div>
        {onOpenMessage && (filtersOpen || filtered) && (
          <div className="cw-list__filters">
            <SearchKindChips value={kind} onChange={setKind} />
            <label className="cw-list__date">
              <span>{copy.searchOnDate}</span>
              <input type="date" className="input" max={todayLocal()} value={day} onChange={(e) => setDay(e.target.value)} />
            </label>
            {day && (
              <button type="button" className="btn btn--ghost btn--sm" onClick={() => setDay('')}>
                {copy.clearDate}
              </button>
            )}
          </div>
        )}
        {supTabs.length > 0 && (
          <div className="cw-sup-tabs" role="tablist" aria-label={copy.supTabs} data-testid="sup-tabs">
            {[{ id: 'all', name: copy.filterAll }, ...supTabs].map((t) => {
              const n = t.id === 'all' ? 0 : supUnread.get(t.id) ?? 0
              const heldHere = t.id !== 'all' && supHeld.has(t.id)
              return (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={activeSup === t.id}
                  className={`${activeSup === t.id ? 'cw-sup-tab cw-sup-tab--on' : 'cw-sup-tab'}${heldHere ? ' cw-sup-tab--held' : ''}`}
                  title={heldHere ? copy.heldRow : undefined}
                  onClick={() => setSupTab(t.id)}
                >
                  <bdi>{t.name}</bdi>
                  {n > 0 && <span className="count count--urgent" aria-label={copy.unreadOf(n)}>{number(n)}</span>}
                </button>
              )
            })}
          </div>
        )}
        <div
          className="cw-filters"
          onWheel={(e) => {
            // A mouse wheel moves the one-line filter row sideways.
            const row = e.currentTarget.querySelector<HTMLElement>('.seg')
            if (!row || Math.abs(e.deltaY) <= Math.abs(e.deltaX) || row.scrollWidth <= row.clientWidth) return
            row.scrollLeft += getComputedStyle(row).direction === 'rtl' ? -e.deltaY : e.deltaY
          }}
        >
          <FilterChips variant="tabs" options={options} value={view} onChange={setView} label={copy.filterLabel} formatCount={number} />
        </div>
        {usedLabels.length > 0 && (
          <div className="cw-label-filter" role="group" aria-label={copy.labelFilter}>
            {usedLabels.map((l) => (
              <button
                key={l.id}
                type="button"
                className="cw-label-filter__item"
                aria-pressed={activeLabel === l.id}
                onClick={() => setLabelId(activeLabel === l.id ? null : l.id)}
              >
                <LabelChip label={l} />
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="workspace__scroll">
        {view === 'archive' ? (
          <ArchiveView search={search} selectedId={selectedId} onSelect={onSelect} />
        ) : conversations.length === 0 ? (
          <EmptyState compact icon="conversations" title={copy.empty} />
        ) : filtered && textSearch ? null : rows.length === 0 ? (
          !textSearch && !peopleSearch && <EmptyState compact icon="search" title={copy.noMatches} />
        ) : (
          <>
          {sections.map((s) => (
            <section key={s.key} className={`cw-sec cw-sec--${s.key}`}>
              {headed && (
                <h2 className="cw-sec__title">
                  {copy.section[s.key]}
                  <span className={s.key === 'needs' ? 'count count--urgent' : s.key === 'unread' ? 'count' : 'count count--quiet'}>
                    {number(s.rows.length)}
                  </span>
                </h2>
              )}
              <ul className="conv-list" aria-label={headed ? copy.section[s.key] : copy.title}>
                {s.rows.map((c) => (
                  <ConversationRow
                    key={c.id}
                    c={c}
                    selected={c.id === selectedId}
                    onSelect={() => onSelect(c.id)}
                    selfId={staff?.id}
                    locale={locale}
                    onLabel={() => setLabelling(c.id)}
                    typers={typingIn.get(c.id)}
                    drafts={draftsByChat?.get(c.id)}
                  />
                ))}
              </ul>
            </section>
          ))}
          </>
        )}
        {peopleSearch && (
          <section className="cw-hits cw-people" aria-label={copy.searchPeople} data-testid="people-results">
            <h2 className="cw-hits__title">{copy.searchPeople}</h2>
            {people.isLoading ? (
              <p className="cw-hits__empty">…</p>
            ) : peopleHits.length === 0 ? (
              <p className="cw-hits__empty">{copy.searchPeopleNone}</p>
            ) : (
              <ul className="cw-hits__list">
                {peopleHits.map((p) => (
                  <li key={p.id}>
                    <button
                      type="button"
                      className="cw-hit-row"
                      disabled={openingPerson !== null}
                      onClick={async () => {
                        setPersonError(false)
                        setOpeningPerson(p.id)
                        try {
                          await onOpenPerson?.(p)
                        } catch {
                          setPersonError(true)
                        } finally {
                          setOpeningPerson(null)
                        }
                      }}
                    >
                      <span className={`cw-who cw-who--${toneOfKind(p.kind)}`}>
                        <Avatar name={p.displayName} seed={p.id} size="sm" kind={p.kind} id={p.id} />
                      </span>
                      <span className="cw-hit-row__main">
                        <span className="cw-hit-row__top">
                          <span className="cw-hit-row__where"><bdi className="cw-line">{p.displayName}</bdi></span>
                          <span className="cw-hit-row__time">{copy.role[p.kind]}</span>
                        </span>
                        <span className="cw-hit-row__body" dir="auto">
                          {p.familyName ? `${p.familyName} · ` : ''}
                          {p.conversationId ? copy.searchPeopleOpen : copy.searchPeopleStart}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {personError && <p className="field__error" role="alert">{copy.searchPeopleFailed}</p>}
          </section>
        )}
        {textSearch && (
          <section className="cw-hits" aria-label={copy.searchMessages}>
            <h2 className="cw-hits__title">{copy.searchMessages}</h2>
            {found.isLoading ? (
              <p className="cw-hits__empty">…</p>
            ) : hits.length === 0 ? (
              <p className="cw-hits__empty">{copy.searchMessagesNone}</p>
            ) : (
              <ul className="cw-hits__list">
                {hits.map(({ conversationId, message: m }) => {
                  const c = byId.get(conversationId)
                  const where = c ? conversationName(c, staff?.id, copy) : ''
                  const who = m.authorId === staff?.id ? copy.you : m.authorDisplayName ?? ''
                  return (
                    <li key={m.id}>
                      <button type="button" className="cw-hit-row" onClick={() => onOpenMessage?.(conversationId, m.id)}>
                        <span className={`cw-who cw-who--${toneOfKind(m.authorKind)}`}>
                          <Avatar name={who || where || '?'} seed={m.authorId ?? m.authorKind} size="sm" src={m.authorAvatarUrl} />
                        </span>
                        <span className="cw-hit-row__main">
                          <span className="cw-hit-row__top">
                            <span className="cw-hit-row__where">
                              <bdi className="cw-line">{where}</bdi>
                            </span>
                            {c?.supervisor && c.supervisor.id !== staff?.id && <span className="cw-row__sup" data-testid="hit-supervisor">{c.supervisor.name}</span>}
                            <time className="cw-hit-row__time" dateTime={m.createdAt}>{listTime(m.createdAt, locale)}</time>
                          </span>
                          <span className="cw-hit-row__body" dir="auto">
                            {who && <span className="cw-hit-row__who">{who}: </span>}
                            {m.body ? <Highlighted text={snippetAround(m.body, term)} query={term} /> : (copy.preview[m.attachments[0]?.kind ?? m.type] ?? copy.attachment)}
                          </span>
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
            {hits.length >= 40 && <p className="cw-hits__empty">{copy.searchMessagesNewest}</p>}
          </section>
        )}
      </div>
      {labelling && conversations.some((c) => c.id === labelling) && (
        <LabelsDialog
          conversationId={labelling}
          ownerId={labelOwnerFor(conversations.find((c) => c.id === labelling), supTabs, staff?.id)}
          current={conversations.find((c) => c.id === labelling)!.labels ?? []}
          onClose={() => setLabelling(null)}
        />
      )}
    </>
  )
}

export { isUnseenSummons } from './queue'

/** Unread for this viewer: real unread messages, or the chat marked unread by hand. */
const isUnread = (c: ChatConversation) => (c.unreadCount ?? 0) > 0 || !!c.viewerState?.markedUnread
/** What a chat adds to a tab's unread count: its real messages, or 1 for a bare mark. */
const unreadWeight = (c: ChatConversation) => ((c.unreadCount ?? 0) > 0 ? (c.unreadCount ?? 0) : c.viewerState?.markedUnread ? 1 : 0)

function ConversationRow({
  c,
  selected,
  onSelect,
  selfId,
  locale,
  onLabel,
  typers,
  drafts,
}: {
  c: ChatConversation
  /** PD-95: the drafts in this chat that this viewer may see. */
  drafts?: readonly MessageDraft[]
  selected: boolean
  onSelect: () => void
  selfId: string | undefined
  locale: 'ar' | 'en'
  /** Opens this chat's labels (the viewer's own). */
  onLabel: () => void
  /** Who is typing or recording here right now (any role). */
  typers?: readonly Typer[]
}) {
  const copy = chatCopyFor(locale)
  const activityLine = typers && typers.length > 0 ? typingLine(typers, liveCopyFor(locale)) : null
  const { dateTime, number } = useI18n()
  const prefs = useConversationPreferences()
  const name = conversationName(c, selfId, copy)
  const unread = c.unreadCount ?? 0
  const marked = !!c.viewerState?.markedUnread
  const isUnreadRow = unread > 0 || marked
  const pinned = !!c.viewerState?.pinned
  const muted = isMuted(c)
  const archived = !!c.viewerState?.archived
  const favorite = !!c.viewerState?.favorite
  const said = previewParts(c.lastMessage, selfId, copy, isGroup(c) ? c.members : undefined)
  const draftHere = drafts ? listDraftOf(drafts) : null
  const heldRow = (c.shieldHeld ?? 0) > 0
  const preview = c.lastMessage?.held ? copy.heldPreview : said.text || (copy.kind[c.type] ?? c.type)
  const mention = c.viewerState?.mention ?? null
  const summoned = mention?.kind === 'summons' && mention.state === 'pending'
  const covering = c.cover && c.cover.coverId === selfId ? copy.coveringFor(c.cover.supervisorName) : null
  const age = c.needsReply ? waitedFor(c.lastActivityAt, locale) : ''

  return (
    <li className="cw-row">
      <button
        type="button"
        className={`${isUnreadRow ? 'conv-row cw-row__main cw-row__main--unread' : 'conv-row cw-row__main'}${heldRow ? ' cw-row__main--held' : ''}`}
        data-held={heldRow ? 'true' : undefined}
        aria-current={selected ? 'true' : undefined}
        onClick={onSelect}
      >
        <ConversationAvatar c={c} name={name} selfId={selfId} />
        <span className="conv-row__body">
          <span className="conv-row__top">
            <span className="conv-row__name">
              <bdi className="cw-line">{name}</bdi>
              {/* PD-97: a student with several subjects: the subject beside the name (unless the title already says it). */}
              {c.subject?.name && !name.includes(c.subject.name) && (
                <bdi className="cw-line cw-row__subject" data-testid="conv-subject">{c.subject.name}</bdi>
              )}
            </span>
            {heldRow && (
              <span className="cw-row__held-mark" title={copy.heldRow} aria-label={copy.heldRow}>
                <Icon name="shield" size={14} />
              </span>
            )}
            {isTrialGroup(c) && <TrialBadge />}
            {isObserved(c, selfId) && (
              <span className="cw-row__mark" data-testid="observed-tag" title={copy.observedTag}>{copy.observedTag}</span>
            )}
            {/* Owed an answer: how long it has waited is the row's one emphasised fact (grey, then amber, then red). */}
            {c.needsReply ? (
              <span
                className={`cw-row__waited cw-wait--${waitTone(c.lastActivityAt)}`}
                title={dateTime(c.lastActivityAt)}
                aria-label={copy.waitedLabel(age)}
              >
                <Icon name="hourglass" size={14} />
                {age}
              </span>
            ) : (
              <time className="conv-row__time" dateTime={c.lastActivityAt} title={dateTime(c.lastActivityAt)}>
                {listTime(c.lastActivityAt, locale)}
              </time>
            )}
          </span>
          {c.supervisor && c.supervisor.id !== selfId && (
            <span className="cw-row__sup" data-testid="row-supervisor">{c.supervisor.name}</span>
          )}
          <span className="conv-row__bottom">
            <span className="conv-row__sub">
              {/* Why it is here, in words: who said what last. "You" or the writer leads in the pane's direction; what was said follows in its own. */}
              {activityLine ? (
                <bdi className="cw-line cw-row__activity" aria-live="polite">{activityLine}</bdi>
              ) : draftHere ? (
                <>
                  <span className="cw-row__who cw-row__draft" data-testid="row-draft">
                    <bdi>{draftHere.mine ? copy.listDraft : copy.listDraftFrom(draftHere.draft.ownerName ?? copy.draftSomeone)}</bdi>
                  </span>
                  <bdi className="cw-line">{draftPreview(draftHere.draft, draftWords(copy))}</bdi>
                </>
              ) : (
                <>
                  {said.who && !c.lastMessage?.held && (
                    <span className="cw-row__who">
                      <bdi>{said.who}</bdi>:
                    </span>
                  )}
                  <bdi className="cw-line">{preview}</bdi>
                </>
              )}
            </span>
            {/* Marks are quiet glyphs: what this viewer set on the chat, never its state. */}
            <span className="cw-row__marks">
              {mention?.kind === 'member' && !mention.seen && (
                <span className="cw-row__mark cw-row__mark--mention" title={copy.mentionedMark} aria-label={copy.mentionedMark}>
                  <Icon name="at" size={14} />
                </span>
              )}
              {covering && (
                <span className="cw-row__mark cw-row__mark--cover" title={covering} aria-label={covering}>
                  <Icon name="swap" size={14} />
                  <span className="cw-row__word">{copy.covering}</span>
                </span>
              )}
              {favorite && (
                <span className="cw-row__mark" title={copy.favoriteMark} aria-label={copy.favoriteMark}>
                  <Icon name="heart" size={14} />
                </span>
              )}
              {muted && (
                <span className="cw-row__mark" title={copy.mutedMark} aria-label={copy.mutedMark}>
                  <Icon name="bellOff" size={14} />
                </span>
              )}
              {pinned && (
                <span className="cw-row__mark" title={copy.pinnedMark} aria-label={copy.pinnedMark}>
                  <Icon name="pin" size={14} />
                </span>
              )}
            </span>
            {/* Asked in (someone wants this viewer to act), else what is unread. */}
            {summoned ? (
              <Badge tone="info">{copy.mentionedBadge}</Badge>
            ) : (
              (unread > 0 ? (
                <span className="cw-unread" aria-label={copy.unread(unread)}>
                  {number(unread)}
                </span>
              ) : (
                marked && <span className="cw-unread-dot" role="img" aria-label={copy.markedUnreadMark} />
              ))
            )}
          </span>
          {/* Owner, 2026-12-29 (like WhatsApp): the chat's labels as small tinted chips on their own line under the last message,
              three at most, then "+N" for the rest. */}
          <RowLabelChips labels={c.labels ?? []} more={copy.labelsMore} />
        </span>
      </button>
      <Menu
        label={`${copy.chatActions}: ${name}`}
        className="cw-row__menu"
        items={[
          {
            key: 'unread',
            label: isUnreadRow ? copy.markRead : copy.markUnread,
            icon: isUnreadRow ? 'eye' : 'eyeOff',
            onSelect: () => void prefs.markUnread(c.id, !isUnreadRow).catch(() => undefined),
          },
          { key: 'pin', label: pinned ? copy.unpin : copy.pin, icon: 'pin', onSelect: () => prefs.pin(c.id, !pinned) },
          { key: 'favorite', label: favorite ? copy.unfavorite : copy.favorite, icon: 'heart', onSelect: () => prefs.favorite(c.id, !favorite) },
          // Staff only server-side; the Admin Web viewer is always staff.
          { key: 'labels', label: copy.labelsMenu, icon: 'tag', onSelect: onLabel },
          { key: 'mute', label: muted ? copy.unmute : copy.mute, icon: muted ? 'notifications' : 'bellOff', onSelect: () => prefs.mute(c.id, !muted) },
          {
            key: 'archive',
            label: archived ? copy.unarchive : copy.archive,
            icon: 'archive',
            onSelect: () => prefs.archive(c.id, !archived),
          },
        ]}
      />
    </li>
  )
}
