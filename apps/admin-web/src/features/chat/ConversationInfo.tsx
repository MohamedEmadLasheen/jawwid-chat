import { useId, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useI18n } from '@/core/i18n/I18nProvider'
import { useSession } from '@/core/auth/SessionProvider'
import { ApiError } from '@/core/api/errors'
import { useGroupCandidates, useStructure } from '@/features/organization/hooks'
import { ChangeSupervisorDialog, transferNotice } from '@/features/organization/ChangeSupervisorDialog'
import { T as OrgT, useCopy as useOrgCopy } from '@/features/organization/copy'
import { orgApi, orgKeys } from '@/features/organization/api'
import { Avatar } from '@/shared/components/Avatar'
import { Dialog, DialogCancelButton } from '@/shared/components/Dialog'
import { Icon } from '@/shared/components/Icon'
import { QueryBoundary } from '@/shared/components/States'
import { SearchField } from '@/shared/components/SearchField'
import { nameMatches } from './search'
import { chatApi, chatKeys, type ChatConversation } from './chatApi'
import { chatCopyFor } from './copy'
import { conversationName, isGroup, isMuted, toneOfKind } from './chatView'
import { useConversationPreferences } from './useChatActions'
import { GroupChildren } from '@/features/journey/GroupChildren'
import { LessonPanel } from '@/features/lesson-panel/LessonPanel'
import { journeyKeys } from '@/features/journey/api'
import { GroupTimesDialog, GROUP_TIMES_COPY } from './GroupTimesDialog'
import { ChangeTeacherDialog } from '@/features/teachers/ChangeTeacherDialog'
import { O } from '@/features/teachers/opsCopy'
import { useMayChangeTeacher } from '@/features/teachers/hooks'
import { Link, useNavigate } from 'react-router-dom'
import { MediaDialog } from './MediaDialog'
import { parentPath } from '@/features/profiles/api'
import { useMayOpenParentProfiles } from '@/features/profiles/hooks'
import { ROLE_LABEL } from '@/features/profile/copy'
import { FamilyTab, useFamily } from './FamilyContext'
import { FilterChips } from '@/shared/components/FilterChips'
import { LabelChip } from './LabelsDialog'
import { RemoveStaffMember, StaffGroupManage, useStaffGroupsEnabled } from './StaffGroupParts'
import { GroupPhotoControl } from './GroupPhotoControl'
import { DeletePermanentlyDialog } from './DeletePermanentlyDialog'

/** An archived chat, for the people the server allows (super admin, managers): delete it for good, after a confirmation. */
function ArchivedDelete({ c }: { c: ChatConversation }) {
  const { locale } = useI18n()
  const copy = chatCopyFor(locale)
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  return (
    <section className="dp-section">
      <div className="cw-info__actions">
        <button type="button" className="btn btn--danger btn--sm" data-testid="archive-delete" onClick={() => setOpen(true)}>
          <Icon name="trash" size={14} />
          {copy.deletePermanently}
        </button>
      </div>
      {open && <DeletePermanentlyDialog c={c} onClose={() => setOpen(false)} onDeleted={() => navigate('/chat')} />}
    </section>
  )
}

/** Owner, 2026-12-17: whoever manages a family group (its supervisor, backup, manager, the super admin) renames it. */
function FamilyGroupRename({ c }: { c: ChatConversation }) {
  const { locale } = useI18n()
  const copy = chatCopyFor(locale)
  const qc = useQueryClient()
  const id = useId()
  const [name, setName] = useState(c.title ?? '')
  const rename = useMutation({
    mutationFn: () => chatApi.renameStaffGroup(c.id, name.trim()),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: chatKeys.conversation(c.id) })
      void qc.invalidateQueries({ queryKey: chatKeys.list })
    },
  })
  return (
    <section className="dp-section" data-testid="family-group-rename">
      <div className="field">
        <label className="field__label" htmlFor={id}>{copy.sgName}</label>
        <div className="sg-row">
          <input id={id} className="input" value={name} dir="auto" maxLength={120} onChange={(e) => setName(e.target.value)} />
          <button
            type="button"
            className="btn btn--sm"
            disabled={rename.isPending || !name.trim() || name.trim() === (c.title ?? '')}
            onClick={() => rename.mutate()}
          >
            {copy.sgRename}
          </button>
        </div>
        {rename.error ? <span className="field__error" role="alert">{rename.error instanceof ApiError ? rename.error.message : String(rename.error)}</span> : null}
      </div>
    </section>
  )
}

/**
 * Contact info / group info: who is in the conversation, and this viewer's
 * own settings for it. Membership changes are staff-only and server-checked;
 * a 1:1 never changes members, so it offers none.
 */
export function ConversationInfo({ c }: { c: ChatConversation }) {
  const { locale, dateTime } = useI18n()
  const copy = chatCopyFor(locale)
  const { staff } = useSession()
  const mayOpenParents = useMayOpenParentProfiles()
  const prefs = useConversationPreferences()
  const [adding, setAdding] = useState(false)
  const [mediaOpen, setMediaOpen] = useState(false)
  const navigate = useNavigate()
  const name = conversationName(c, staff?.id, copy)
  const group = isGroup(c)
  const muted = isMuted(c)
  const members = c.members ?? []
  const staffGroupOn = useStaffGroupsEnabled()
  const staffGroup = c.type === 'staff_group' && staffGroupOn
  const me = members.find((m) => m.actorId === staff?.id)
  const staffGroupAdmin = staffGroup && (staff?.role === 'super_admin' || me?.isGroupAdmin === true)
  const lessonGroup = c.type === 'student_group' || c.type === 'family_group'

  // Two tabs: the family (money, children, the parent), which leads when this
  // viewer is offered it, and the conversation itself. Where the server
  // refuses the family there is no Family tab at all.
  const family = useFamily(c)
  const hasFamily = family.offered && (family.pending || !!family.parent || !!family.billing)
  const [chosen, setChosen] = useState<'family' | 'conversation' | null>(null)
  const tab = hasFamily ? chosen ?? 'family' : 'conversation'

  return (
    <div className="cw-info">
      {hasFamily && (
        <div className="cw-info__tabs">
          <FilterChips
            variant="tabs"
            label={copy.panelTabs}
            value={tab}
            onChange={setChosen}
            options={[
              { value: 'family' as const, label: copy.panelFamily },
              { value: 'conversation' as const, label: copy.panelConversation },
            ]}
          />
        </div>
      )}

      {tab === 'family' && !family.pending && <FamilyTab parent={family.parent} billing={family.billing} />}

      {tab === 'conversation' && <>
      <section className="dp-section">
        <button type="button" className="btn btn--sm" onClick={() => setMediaOpen(true)}>
          <Icon name="image" size={14} />
          {copy.mediaOpen}
        </button>
      </section>
      {mediaOpen && (
        <MediaDialog
          conversationId={c.id}
          onClose={() => setMediaOpen(false)}
          onShow={(id) => {
            setMediaOpen(false)
            navigate(`/chat/${encodeURIComponent(c.id)}?m=${encodeURIComponent(id)}`)
          }}
        />
      )}
      {group && c.viewerMayChangePhoto && <GroupPhotoControl c={c} copy={copy} />}
      {c.type === 'family_group' && c.viewerMayRename && <FamilyGroupRename c={c} />}
      <section className="dp-section">
        <div className="cw-info__members-head">
          <h3 className="dp-section__title">{copy.members}</h3>
          {group && c.familyId && (
            <button type="button" className="btn btn--sm" onClick={() => setAdding(true)}>
              <Icon name="plus" size={14} />
              {copy.addMember}
            </button>
          )}
        </div>
        <ul className="cw-members">
          {/* PD-36: asked in, not (yet) a member -- at the top, highlighted, with who asked and when. */}
          {(c.summoned ?? []).map((x) => (
            <li key={`summoned-${x.actorId}`} className="cw-member cw-member--summoned">
              <span className="cw-who cw-who--staff">
                <Avatar name={x.displayName || '?'} seed={x.actorId} size="sm" kind="staff" id={x.actorId} />
              </span>
              <span className="cw-member__name">
                <span dir="auto">{x.displayName}</span>
                <span className="cw-member__note">
                  {copy.mentionWaiting}
                  {copy.listSeparator}
                  {copy.mentionedBy(x.mentionedByName ?? copy.mentionSomeoneHere, dateTime(x.at))}
                </span>
              </span>
              <span className="kind-chip kind-chip--staff">
                {ROLE_LABEL[x.staffRole]?.[locale === 'ar' ? 'ar' : 'en'] ?? copy.role.staff}
              </span>
            </li>
          ))}
          {members.map((m) => (
            <li key={m.actorId} className="cw-member">
              <span className={`cw-who cw-who--${toneOfKind(m.actorKind)}`}>
                <Avatar name={m.displayName || '?'} seed={m.actorId} size="sm" src={m.avatarUrl} />
              </span>
              <span className="cw-member__name" dir="auto">
                {m.actorKind === 'contact' && mayOpenParents ? (
                  // PD-17: a parent opens their Parent Profile -- offered only to the administration.
                  <Link to={parentPath(m.actorId)}>{m.displayName}</Link>
                ) : m.actorId === staff?.id ? (
                  `${m.displayName} (${copy.you})`
                ) : (
                  m.displayName
                )}
              </span>
              {staffGroup && m.isGroupAdmin && <span className="kind-chip kind-chip--staff">{copy.sgAdmin}</span>}
              <span className={`kind-chip kind-chip--${m.actorKind}`}>{copy.role[m.actorKind] ?? m.actorKind}</span>
              {staffGroupAdmin && m.actorId !== staff?.id && (m.actorKind === 'staff' || m.actorKind === 'teacher') && (
                <RemoveStaffMember conversationId={c.id} member={{ actorId: m.actorId, actorKind: m.actorKind }} name={m.displayName} />
              )}
            </li>
          ))}
        </ul>
      </section>

      {staffGroup && (
        <StaffGroupManage
          conversationId={c.id}
          title={c.title ?? ''}
          members={members}
          isAdmin={staffGroupAdmin}
          isMember={!!me}
        />
      )}

      <section className="dp-section">
        <h3 className="dp-section__title">{copy.notifications}</h3>
        <div className="cw-info__actions">
          <label className="cw-switch">
            <input type="checkbox" role="switch" checked={muted} onChange={() => prefs.mute(c.id, !muted)} />
            <Icon name="bellOff" size={16} />
            <span>{copy.mute}</span>
          </label>
          <button type="button" className="btn btn--sm" onClick={() => prefs.pin(c.id, !c.viewerState?.pinned)}>
            <Icon name="pin" size={14} />
            {c.viewerState?.pinned ? copy.unpin : copy.pin}
          </button>
          <button type="button" className="btn btn--sm" onClick={() => prefs.archive(c.id, !c.viewerState?.archived)}>
            <Icon name="archive" size={14} />
            {c.viewerState?.archived ? copy.unarchive : copy.archive}
          </button>
        </div>
      </section>

      {c.archiveKind && c.viewerMayDeleteArchived && <ArchivedDelete c={c} />}

      {(c.labels ?? []).length > 0 && (
        <section className="dp-section">
          <h3 className="dp-section__title">{copy.labels}</h3>
          <span className="cw-row__labels">
            {c.labels!.map((l) => (
              <LabelChip key={l.id} label={l} />
            ))}
          </span>
        </section>
      )}

      {/* A lesson group's children in full: course, weekly times, package, teacher; edited here. */}
      {/* PD-63 stage 4: the supervisor's package and lessons; the server shows it to staff with authority over the child only. */}
      {lessonGroup && <LessonPanel conversationId={c.id} />}
      {lessonGroup && <GroupChildren conversationId={c.id} />}
      {lessonGroup && <GroupSupervisor c={c} name={name} />}
      {lessonGroup && <GroupTeacher c={c} name={name} />}
      {lessonGroup && <GroupTimes c={c} name={name} />}
      </>}

      {adding && c.familyId && <AddMemberDialog c={c} familyId={c.familyId} onClose={() => setAdding(false)} />}
    </div>
  )
}

/**
 * PD-24: the group's supervisor, and -- for the super admin and the Operations
 * manager -- a way to hand the group to another one. The same conversation
 * stays, with every member, message and file; the server moves every child of
 * the group and decides who may.
 */
function GroupSupervisor({ c, name }: { c: ChatConversation; name: string }) {
  const otx = useOrgCopy()
  const { staff } = useSession()
  const queryClient = useQueryClient()
  const mayAsk = staff?.role === 'super_admin' || staff?.role === 'manager'
  const structure = useStructure(mayAsk)
  const ops = structure.data?.departments.find((d) => d.kind === 'operations')
  const mayChange = !!ops && (staff?.role === 'super_admin' || ops.manager?.id === staff?.id)
  const [open, setOpen] = useState(false)
  const [done, setDone] = useState<string | null>(null)
  if (!mayChange || !ops) return null
  const supervisorIds = new Set(ops.members.filter((m) => m.position === 'supervisor').map((m) => m.id))
  const seated = (c.members ?? []).find((m) => m.actorKind === 'staff' && supervisorIds.has(m.actorId))
  const current = seated ? { id: seated.actorId, name: seated.displayName } : null

  return (
    <section className="dp-section">
      <div className="cw-info__members-head">
        <h3 className="dp-section__title">{otx(OrgT.currentSupervisor)}</h3>
        <button type="button" className="btn btn--sm" onClick={() => setOpen(true)}>
          <Icon name="users" size={14} />
          {otx(OrgT.changeSupervisor)}
        </button>
      </div>
      <p dir="auto">{current?.name ?? '—'}</p>
      {done && <p className="banner banner--info" role="status">{done}</p>}
      {open && (
        <ChangeSupervisorDialog
          name={name}
          current={current}
          submit={(body) => orgApi.transferGroup(c.id, body)}
          onClose={() => setOpen(false)}
          onDone={(result, supervisorName) => {
            setOpen(false)
            setDone(transferNotice(otx, result, supervisorName))
            void queryClient.invalidateQueries({ queryKey: chatKeys.all })
            void queryClient.invalidateQueries({ queryKey: orgKeys.structure })
          }}
        />
      )}
    </section>
  )
}

/**
 * PD-31: change the teacher of the group's children -- every child taught by
 * the outgoing teacher moves together, in one transaction, and the group (its
 * members, messages and files) stays. Offered to the super admin, the Teachers
 * department and Operations; the server decides, within PD-8 scope.
 */
function GroupTeacher({ c, name }: { c: ChatConversation; name: string }) {
  const { locale } = useI18n()
  const tx = (p: { en: string; ar: string }) => (locale === 'ar' ? p.ar : p.en)
  const queryClient = useQueryClient()
  const may = useMayChangeTeacher()
  const [open, setOpen] = useState(false)
  const [done, setDone] = useState<string | null>(null)
  if (!may) return null
  return (
    <section className="dp-section">
      <div className="cw-info__members-head">
        <h3 className="dp-section__title">{tx(O.teacher)}</h3>
        <button type="button" className="btn btn--sm" onClick={() => { setDone(null); setOpen(true) }}>
          <Icon name="academy" size={14} />
          {tx(O.changeTeacher)}
        </button>
      </div>
      {done && <p className="banner banner--info" role="status">{done}</p>}
      {open && (
        <ChangeTeacherDialog
          target={{ kind: 'group', id: c.id, name }}
          onClose={() => setOpen(false)}
          onDone={(text) => {
            setOpen(false)
            setDone(text)
            void queryClient.invalidateQueries({ queryKey: chatKeys.all })
            void queryClient.invalidateQueries({ queryKey: journeyKeys.learners(c.id) })
          }}
        />
      )}
    </section>
  )
}

/**
 * The people this staff member may put in a group of this family -- the same
 * source the New family group dialog reads (GET /org/group-candidates) -- minus
 * whoever is already in it. Guidance only: POST /:id/members re-checks the
 * person, their family and their role, and records the reason.
 */
function AddMemberDialog({ c, familyId, onClose }: { c: ChatConversation; familyId: string; onClose: () => void }) {
  const { locale } = useI18n()
  const copy = chatCopyFor(locale)
  const queryClient = useQueryClient()
  const reasonId = useId()
  const [reason, setReason] = useState('')
  const [find, setFind] = useState('')
  const candidates = useGroupCandidates()
  // Staff of every department, from the server's own decision (the same one POST /members re-checks).
  const staff = useQuery({ queryKey: chatKeys.addableStaff(c.id), queryFn: () => chatApi.addableStaff(c.id) })

  const people = useMemo(() => {
    const family = candidates.data?.families.find((f) => f.familyId === familyId)
    const present = new Set((c.members ?? []).map((m) => m.actorId))
    const teachers = new Map<string, string>()
    for (const child of family?.children ?? []) if (child.teacher) teachers.set(child.teacher.id, child.teacher.name)
    return [
      ...(family?.parents ?? []).map((p) => ({ id: p.id, name: p.name, kind: 'contact' as const, department: null as string | null })),
      ...[...teachers].map(([id, name]) => ({ id, name, kind: 'teacher' as const, department: null as string | null })),
      ...(staff.data ?? []).map((p) => ({ id: p.actorId, name: p.name, kind: 'staff' as const, department: p.department })),
    ].filter((p) => !present.has(p.id) && nameMatches(p.name, find))
  }, [candidates.data, staff.data, familyId, c.members, find])

  const add = useMutation({
    mutationFn: (p: { id: string; kind: 'contact' | 'teacher' | 'staff' }) =>
      chatApi.addMember(
        c.id,
        { actorId: p.id, actorKind: p.kind, memberRole: p.kind === 'contact' ? 'parent' : p.kind === 'staff' ? 'admin' : 'teacher' },
        reason.trim(),
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: chatKeys.conversation(c.id) })
      void queryClient.invalidateQueries({ queryKey: chatKeys.list })
      onClose()
    },
  })

  return (
    <Dialog title={copy.addMember} onClose={onClose} footer={<DialogCancelButton onClick={onClose} />}>
      <p className="field__hint">{copy.addMemberHint}</p>
      <div className="field">
        <label className="field__label" htmlFor={reasonId}>{copy.addMemberReason}</label>
        <input id={reasonId} className="input" value={reason} onChange={(e) => setReason(e.target.value)} dir="auto" />
      </div>
      <SearchField value={find} onChange={setFind} label={copy.directSearch} clearLabel={copy.directClear} />
      {add.error !== null && (
        <p className="field__error" role="alert">
          {add.error instanceof ApiError ? add.error.localized(locale) : copy.actionFailed}
        </p>
      )}
      <QueryBoundary
        isLoading={candidates.isLoading || staff.isLoading}
        error={candidates.error}
        onRetry={() => void candidates.refetch()}
        isEmpty={people.length === 0}
        emptyTitle={copy.addMemberNone}
      >
        <ul className="dc-list">
          {people.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                className="dc-person"
                disabled={add.isPending || !reason.trim()}
                onClick={() => add.mutate(p)}
              >
                <span className="cw-member">
                  <span className={`cw-who cw-who--${toneOfKind(p.kind)}`}>
                    <Avatar name={p.name} seed={p.id} size="sm" kind={p.kind} id={p.id} />
                  </span>
                  <span dir="auto" className="dc-person__name">{p.name}</span>
                </span>
                <span className="dc-person__kind">
                  {add.isPending ? copy.adding : p.department ? `${copy.role[p.kind]} · ${p.department}` : copy.role[p.kind]}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </QueryBoundary>
    </Dialog>
  )
}

/**
 * PD-102: change the group's weekly lesson times from inside the group, for every child and subject in it, saved together.
 * Offered to staff; the server decides with the rule of the student's own page (the child's supervisor and backup, the
 * Operations manager, the Teachers department, the super admin).
 */
function GroupTimes({ c, name }: { c: ChatConversation; name: string }) {
  const { locale } = useI18n()
  const { staff } = useSession()
  const [open, setOpen] = useState(false)
  const [done, setDone] = useState<string | null>(null)
  if (!staff) return null
  const label = locale === 'ar' ? GROUP_TIMES_COPY.button.ar : GROUP_TIMES_COPY.button.en
  return (
    <section className="dp-section">
      <div className="cw-info__members-head">
        <h3 className="dp-section__title">{locale === 'ar' ? GROUP_TIMES_COPY.times.ar : GROUP_TIMES_COPY.times.en}</h3>
        <button type="button" className="btn btn--sm" data-testid="group-change-times" onClick={() => { setDone(null); setOpen(true) }}>
          <Icon name="calendar" size={14} />
          {label}
        </button>
      </div>
      {done && <p className="banner banner--info" role="status">{done}</p>}
      {open && <GroupTimesDialog conversationId={c.id} name={name} onClose={() => setOpen(false)} onDone={(text) => { setOpen(false); setDone(text) }} />}
    </section>
  )
}
