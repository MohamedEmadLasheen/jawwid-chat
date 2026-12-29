import { Badge } from '@/shared/components/Badge'
import type { SubjectRef } from './api'

/** The subject a lesson, slot, report or counter belongs to. Renders nothing for an old student (no `subject` in the payload). */
export function SubjectTag({ subject }: { subject: SubjectRef | null | undefined }) {
  if (!subject?.name) return null
  return (
    <span data-testid="subject-tag" className="subj-tag">
      <Badge tone="info">
        <bdi>{subject.name}</bdi>
      </Badge>
    </span>
  )
}
