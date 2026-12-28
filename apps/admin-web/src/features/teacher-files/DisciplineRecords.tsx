import { ViolationRow } from '@/features/discipline/ViolationRow'
import { D, useCopy as useDisciplineCopy } from '@/features/discipline/copy'
import { useViolations } from '@/features/discipline/hooks'
import { T, useCopy } from './copy'

/**
 * The teacher's lateness, absences, upheld complaints and the decisions taken on them (warning, deductions, suspension),
 * read from the same list the Attendance page uses. Read-only here: deciding stays on the Attendance page.
 * A refusal (the reader has no attendance right) simply leaves the section out.
 */
export function DisciplineRecords({ teacherId }: { teacherId: string }) {
  const tx = useCopy()
  const dx = useDisciplineCopy()
  const list = useViolations({ teacherId, state: 'all' })
  if (list.isError) return null
  const rows = list.data?.violations ?? []
  return (
    <section id="tf-discipline" className="tf-section">
      <div className="tf-section__head">
        <h2 className="tf-section__title">{tx(T.discipline)}</h2>
      </div>
      {list.isPending ? null : rows.length === 0 ? (
        <p className="tf-muted">{tx(T.noDiscipline)}</p>
      ) : (
        <div className="table-wrap">
          <table className="table stack-table">
            <thead>
              <tr>
                <th scope="col">{dx(D.teacher)}</th>
                <th scope="col">{dx(D.what)}</th>
                <th scope="col">{dx(D.step)}</th>
                <th scope="col">{dx(D.outcome)}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((v) => (
                <ViolationRow key={v.id} v={v} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
