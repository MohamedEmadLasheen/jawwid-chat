import { useI18n } from '@/core/i18n/I18nProvider'
import { FilterChips } from '@/shared/components/FilterChips'
import { chatCopyFor } from './copy'
import type { SearchKind } from './chatApi'

type Choice = 'all' | SearchKind

/** The WhatsApp-style type filters under a message search: All, photos and videos, files, voice messages, links. */
export function SearchKindChips({ value, onChange }: { value: SearchKind | undefined; onChange: (kind: SearchKind | undefined) => void }) {
  const { locale } = useI18n()
  const copy = chatCopyFor(locale)
  return (
    <FilterChips<Choice>
      label={copy.searchFilters}
      value={value ?? 'all'}
      onChange={(v) => onChange(v === 'all' ? undefined : v)}
      options={[
        { value: 'all', label: copy.kindAll },
        { value: 'media', label: copy.kindMedia },
        { value: 'files', label: copy.kindFiles },
        { value: 'voice', label: copy.kindVoice },
        { value: 'links', label: copy.kindLinks },
      ]}
    />
  )
}

/** Today as a local YYYY-MM-DD (the newest day a date field may pick). */
export function todayLocal(): string {
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
