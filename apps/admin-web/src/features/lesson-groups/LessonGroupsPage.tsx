import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useI18n } from '@/core/i18n/I18nProvider'
import { Badge } from '@/shared/components/Badge'
import { Icon } from '@/shared/components/Icon'
import { PageHeader } from '@/shared/components/PageHeader'
import { QueryBoundary } from '@/shared/components/States'
import { formatMoney } from '@/features/instalments/copy'
import { studentsCount, useScheduleText } from '@/features/schedule/copy'
import { G, KIND_TEXT } from './copy'
import { GroupForm } from './GroupForm'
import { useGroups } from './hooks'
import { lessonGroupPath } from './paths'
import './lesson-groups.css'

/** الجروبات والكورسات: the list, and the way to make a new one. Operations, Sales and the super admin (the server decides each call). */
export function LessonGroupsPage() {
  const { locale, number } = useI18n()
  const tx = useScheduleText()
  const navigate = useNavigate()
  const q = useGroups()
  const [creating, setCreating] = useState(false)
  const groups = q.data?.groups ?? []
  return (
    <div className="page">
      <div className="page__inner">
        <PageHeader
          title={tx(G.title)}
          subtitle={tx(G.subtitle)}
          actions={
            <button type="button" className="btn btn--primary" onClick={() => setCreating(true)}>
              <Icon name="plus" size={16} />
              {tx(G.newGroup)}
            </button>
          }
        />
        <QueryBoundary isLoading={q.isLoading} error={q.error} isEmpty={groups.length === 0} emptyTitle={tx(G.empty)} emptyHint={tx(G.emptyHint)} emptyIcon="users" onRetry={() => void q.refetch()}>
          <section className="card card--flush">
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th scope="col">{tx(G.name)}</th>
                    <th scope="col">{tx(G.teacher)}</th>
                    <th scope="col">{tx(G.supervisor)}</th>
                    <th scope="col" className="num">{tx(G.students)}</th>
                    <th scope="col" className="num">{tx(G.price)}</th>
                  </tr>
                </thead>
                <tbody>
                  {groups.map((g) => (
                    <tr key={g.id}>
                      <th scope="row">
                        <Link to={lessonGroupPath(g.id)} dir="auto">{g.name}</Link>
                        <span className="lg-sub">{g.subject}</span>
                        <span className="lg-mark"><Badge tone="gold">{tx(KIND_TEXT[g.kind])}</Badge></span>
                        {g.closed && <span className="lg-mark"><Badge tone="neutral">{tx(G.closed)}</Badge></span>}
                        {!g.closed && g.studentCount === 1 && <span className="lg-mark"><Badge tone="warn" dot>{tx(G.oneLeft)}</Badge></span>}
                      </th>
                      <td dir="auto">{g.teacher.name}</td>
                      <td dir="auto">{g.supervisor.name}</td>
                      <td className="num">{g.maxStudents != null ? tx(G.studentsOf, { n: number(g.studentCount), max: number(g.maxStudents) }) : studentsCount(g.studentCount, locale)}</td>
                      <td className="num">{formatMoney(g.priceMinor, g.currency, locale)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </QueryBoundary>
      </div>
      {creating && <GroupForm onClose={() => setCreating(false)} onSaved={(g) => navigate(lessonGroupPath(g.id))} />}
    </div>
  )
}
