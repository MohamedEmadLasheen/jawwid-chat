import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useI18n } from '@/core/i18n/I18nProvider'
import { ApiError } from '@/core/api/errors'
import { Icon } from '@/shared/components/Icon'
import { SearchableSelect, type SelectOption } from '@/shared/components/SearchableSelect'
import { chatApi, chatKeys, type StaffGroupMember, type StaffGroupPerson } from './chatApi'
import { chatCopyFor, type ChatCopy } from './copy'

/**
 * Staff groups (WhatsApp-style, staff and teachers only). Behind the `staff_groups` flag: while the server says
 * `enabled: false` -- or has not answered, or errors -- nothing of the feature is drawn. The server decides every
 * request again (who may create, who administers, that no parent is ever a member).
 */
export const staffGroupKeys = {
  access: ['chat', 'staff-groups', 'access'] as const,
  candidates: ['chat', 'staff-groups', 'candidates'] as const,
}

export function useStaffGroupsEnabled(): boolean {
  const q = useQuery({ queryKey: staffGroupKeys.access, queryFn: chatApi.staffGroupsAccess, staleTime: 60_000, retry: false })
  return q.data?.enabled === true
}

export const personKey = (p: StaffGroupMember) => `${p.actorKind}:${p.actorId}`

/** The heading a person is grouped under: their department, or "Teachers". */
export const groupLabel = (p: StaffGroupPerson, copy: ChatCopy) =>
  p.actorKind === 'teacher' ? copy.sgTeachers : p.department || copy.sgNoDepartment

/** Pure: the people not yet chosen, as picker options sorted by department (teachers last). */
function toOptions(people: StaffGroupPerson[], taken: Set<string>, copy: ChatCopy): SelectOption[] {
  return people
    .filter((p) => !taken.has(personKey(p)))
    .map((p) => ({ p, g: groupLabel(p, copy) }))
    .sort((a, b) => {
      const ta = a.p.actorKind === 'teacher' ? 1 : 0
      const tb = b.p.actorKind === 'teacher' ? 1 : 0
      return ta - tb || a.g.localeCompare(b.g) || a.p.name.localeCompare(b.p.name)
    })
    .map(({ p, g }) => ({ value: personKey(p), label: p.name, hint: [g, p.roleLabel].filter(Boolean).join(' · ') }))
}

/**
 * The people picker: one searchable list (SearchableSelect) that adds the chosen person as a chip. Chips are grouped under
 * their department. Parents never appear: the server's candidate list holds only active staff and teachers.
 */
export function StaffPeoplePicker({
  people,
  taken,
  chosen,
  onAdd,
  onRemove,
  id,
}: {
  people: StaffGroupPerson[]
  /** Keys (kind:id) that cannot be offered: already chosen, or already in the group. */
  taken: Set<string>
  chosen: StaffGroupPerson[]
  onAdd: (p: StaffGroupPerson) => void
  onRemove: (p: StaffGroupPerson) => void
  id?: string
}) {
  const { locale } = useI18n()
  const copy = chatCopyFor(locale)
  const options = useMemo(() => toOptions(people, taken, copy), [people, taken, copy])
  const groups = useMemo(() => {
    const m = new Map<string, StaffGroupPerson[]>()
    for (const p of chosen) m.set(groupLabel(p, copy), [...(m.get(groupLabel(p, copy)) ?? []), p])
    return [...m.entries()]
  }, [chosen, copy])
  return (
    <>
      <SearchableSelect
        id={id}
        className="select"
        value=""
        placeholder={copy.sgPick}
        options={options}
        clearable={false}
        onValueChange={(v) => {
          const p = people.find((x) => personKey(x) === v)
          if (p) onAdd(p)
        }}
      />
      {groups.map(([label, list]) => (
        <div key={label} className="sg-group" data-testid="sg-chip-group">
          <span className="field__hint">{label}</span>
          <span className="sg-chips">
            {list.map((p) => (
              <span key={personKey(p)} className="kind-chip sg-chip">
                <span dir="auto">{p.name}</span>
                <button type="button" className="sg-chip__x" aria-label={copy.sgRemoveChip(p.name)} onClick={() => onRemove(p)}>
                  <Icon name="close" size={12} />
                </button>
              </span>
            ))}
          </span>
        </div>
      ))}
    </>
  )
}

const errorText = (e: unknown, locale: string, copy: ChatCopy) =>
  e instanceof ApiError ? e.localized(locale === 'ar' ? 'ar' : 'en') : copy.sgFailed

/** Group info: rename (admin), add / remove member (admin), leave (any member). `isAdmin` already includes the super admin. */
export function StaffGroupManage({
  conversationId,
  title,
  members,
  isAdmin,
  isMember,
  onLeft,
}: {
  conversationId: string
  title: string
  members: Array<{ actorId: string; actorKind: string }>
  isAdmin: boolean
  isMember: boolean
  onLeft?: () => void
}) {
  const { locale } = useI18n()
  const copy = chatCopyFor(locale)
  const qc = useQueryClient()
  const [name, setName] = useState(title)
  const [adding, setAdding] = useState(false)
  const [picked, setPicked] = useState<StaffGroupPerson[]>([])
  const candidates = useQuery({ queryKey: staffGroupKeys.candidates, queryFn: chatApi.staffGroupCandidates, enabled: isAdmin && adding })
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: chatKeys.conversation(conversationId) })
    void qc.invalidateQueries({ queryKey: chatKeys.list })
  }
  const rename = useMutation({ mutationFn: () => chatApi.renameStaffGroup(conversationId, name.trim()), onSuccess: refresh })
  const add = useMutation({
    mutationFn: async () => {
      for (const p of picked) await chatApi.changeStaffGroupMember(conversationId, 'add', p)
    },
    onSuccess: () => {
      setPicked([])
      setAdding(false)
      refresh()
    },
  })
  const leave = useMutation({
    mutationFn: () => chatApi.leaveStaffGroup(conversationId),
    onSuccess: () => {
      refresh()
      onLeft?.()
    },
  })
  const present = useMemo(() => new Set(members.map((m) => `${m.actorKind}:${m.actorId}`)), [members])
  const taken = useMemo(() => new Set([...present, ...picked.map(personKey)]), [present, picked])
  const failure = rename.error ?? add.error ?? leave.error

  return (
    <section className="dp-section" data-testid="staff-group-manage">
      {isAdmin && (
        <div className="field">
          <label className="field__label" htmlFor="sg-rename">{copy.sgName}</label>
          <div className="sg-row">
            <input id="sg-rename" className="input" value={name} dir="auto" maxLength={120} onChange={(e) => setName(e.target.value)} />
            <button
              type="button"
              className="btn btn--sm"
              disabled={rename.isPending || !name.trim() || name.trim() === title}
              onClick={() => rename.mutate()}
            >
              {copy.sgRename}
            </button>
          </div>
        </div>
      )}
      {isAdmin && !adding && (
        <button type="button" className="btn btn--sm" onClick={() => setAdding(true)}>
          <Icon name="plus" size={14} />
          {copy.sgAdd}
        </button>
      )}
      {isAdmin && adding && (
        <div className="field">
          <StaffPeoplePicker
            people={candidates.data ?? []}
            taken={taken}
            chosen={picked}
            onAdd={(p) => setPicked((l) => [...l, p])}
            onRemove={(p) => setPicked((l) => l.filter((x) => personKey(x) !== personKey(p)))}
          />
          <div className="sg-row">
            <button type="button" className="btn btn--sm btn--primary" disabled={add.isPending || picked.length === 0} onClick={() => add.mutate()}>
              {copy.sgAddDone}
            </button>
            <button type="button" className="btn btn--sm" onClick={() => { setAdding(false); setPicked([]) }}>
              ✕
            </button>
          </div>
        </div>
      )}
      {isMember && (
        <button
          type="button"
          className="btn btn--sm btn--danger"
          disabled={leave.isPending}
          onClick={() => {
            if (window.confirm(copy.sgLeaveConfirm)) leave.mutate()
          }}
        >
          {copy.sgLeave}
        </button>
      )}
      {failure && (
        <p className="field__error" role="alert">
          {errorText(failure, locale, copy)}
        </p>
      )}
    </section>
  )
}

/** The remove button beside a member row (group admin / super admin only; never on yourself -- use Leave). */
export function RemoveStaffMember({ conversationId, member, name }: { conversationId: string; member: StaffGroupMember; name: string }) {
  const { locale } = useI18n()
  const copy = chatCopyFor(locale)
  const qc = useQueryClient()
  const remove = useMutation({
    mutationFn: () => chatApi.changeStaffGroupMember(conversationId, 'remove', member),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: chatKeys.conversation(conversationId) })
      void qc.invalidateQueries({ queryKey: chatKeys.list })
    },
  })
  return (
    <button type="button" className="btn btn--ghost btn--icon btn--sm" disabled={remove.isPending} aria-label={copy.sgRemove(name)} title={copy.sgRemove(name)} onClick={() => remove.mutate()}>
      <Icon name="close" size={14} />
    </button>
  )
}
