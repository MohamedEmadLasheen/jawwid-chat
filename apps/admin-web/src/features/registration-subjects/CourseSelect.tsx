import { useQuery } from '@tanstack/react-query'
import { SearchableSelect } from '@/shared/components/SearchableSelect'
import { journeyApi, journeyKeys } from '@/features/journey/api'

/**
 * PD-102: ONE list of subjects wherever staff pick a student's subject (first registration, the trial route, intake, an added
 * subject): the academy's active courses. The value is the course NAME (the registration routes take a name and match or add it).
 * A name already on the form that is not in the list (a lead's free text, an old spelling) stays selectable, so nothing is lost.
 */
export function CourseSelect({
  id,
  value,
  onValueChange,
  placeholder,
  invalid,
}: {
  id?: string
  value: string
  onValueChange: (name: string) => void
  placeholder?: string
  invalid?: boolean
}) {
  const courses = useQuery({ queryKey: journeyKeys.courses, queryFn: journeyApi.courses, staleTime: 60_000 })
  const names = (courses.data?.courses ?? []).filter((c) => c.isActive).map((c) => c.name)
  const folded = (n: string) => n.trim().replace(/\s+/g, ' ').toLowerCase()
  const extra = value.trim() !== '' && !names.some((n) => folded(n) === folded(value)) ? [value] : []
  return (
    <SearchableSelect
      id={id}
      className="select"
      value={value}
      aria-invalid={invalid}
      onValueChange={onValueChange}
      options={[...extra, ...names].map((n) => ({ value: n, label: n }))}
      placeholder={placeholder}
    />
  )
}
