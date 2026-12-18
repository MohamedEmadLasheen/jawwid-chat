import { describe, expect, it } from 'vitest'
import type { Pair } from '@/features/organization/copy'
import type { SourceType } from './api'
import { SOURCE_LABEL, SOURCE_TITLE } from './copy'
import { sourceLink, titleOf } from './format'

const en = (pair: Pair, params: Record<string, string | number> = {}) =>
  pair.en.replace(/\{(\w+)\}/g, (_m, k: string) => String(params[k] ?? `{${k}}`))
const fmt = { locale: 'en', dateTime: (iso: string) => `at ${iso}`, date: (iso: string) => iso.slice(0, 10) }
const task = (type: SourceType, id: string, titleParams: Record<string, unknown>) => ({
  title: '',
  source: { type, id },
  titleParams,
})

describe('PD-47 PR-6a: the set-up sources', () => {
  it('say what is waiting, from their source now, and lead to where it is done', () => {
    expect(titleOf(task('family_unsupervised', 'f1', { familyName: 'family_x', count: 2 }), en, fmt))
      .toBe('Choose an Operations supervisor: family_x, 2 waiting')
    expect(titleOf(task('teacher_setup', 't1', { teacherName: 'teacher_c', count: 7 }), en, fmt))
      .toBe('Finish setting up teacher_c: 7 left')
    expect(titleOf(task('new_student_assign', 'l1', { prospectName: 'prospect_p', startsAt: '2026-10-29T10:00:00Z' }), en, fmt))
      .toBe('Assign the new family: prospect_p, trial at 2026-10-29T10:00:00Z')
    expect(titleOf(task('new_student_group', 'e1', { familyName: 'family_y' }), en, fmt)).toBe('Open the family group: family_y')

    expect(sourceLink(task('teacher_setup', 't1', {}))).toBe('/teachers/files/t1')
    for (const type of ['family_unsupervised', 'new_student_assign', 'new_student_group'] as const) {
      expect(sourceLink(task(type, 'x', {}))).toBe('/trials/new-students')
    }
  })

  it('every one has its label and title in both languages, with no placeholder left unfilled', () => {
    for (const type of ['family_unsupervised', 'teacher_setup', 'new_student_assign', 'new_student_group'] as const) {
      expect(SOURCE_LABEL[type].en && SOURCE_LABEL[type].ar).toBeTruthy()
      expect(SOURCE_TITLE[type].en && SOURCE_TITLE[type].ar).toBeTruthy()
      expect(SOURCE_TITLE[type].ar.match(/\{\w+\}/g)?.sort()).toEqual(SOURCE_TITLE[type].en.match(/\{\w+\}/g)?.sort())
    }
  })
})

describe('PD-47 PR-6b: work handed between people', () => {
  it('a teacher without a supervisor names the teacher and leads to their file, not to the spell', () => {
    const t = task('teacher_unsupervised', 'spell1', { teacherName: 'teacher_u', teacherId: 't9' })
    expect(titleOf(t, en, fmt)).toBe('Choose a supervisor for teacher_u')
    expect(sourceLink(t)).toBe('/teachers/files/t9')
    expect(sourceLink(task('teacher_unsupervised', 'spell1', {}))).toBeNull()
  })

  it('a trial\'s two steps name the prospect only, and lead to the trials', () => {
    const at = '2026-10-29T10:00:00Z'
    expect(titleOf(task('trial_attendance', 'l1', { prospectName: 'prospect_p', startsAt: at }), en, fmt))
      .toBe('Record attendance: prospect_p, trial at 2026-10-29T10:00:00Z')
    expect(titleOf(task('trial_outcome', 'l1', { prospectName: 'prospect_p', startsAt: at }), en, fmt))
      .toBe('Record the trial outcome: prospect_p, trial at 2026-10-29T10:00:00Z')
    expect(sourceLink(task('trial_attendance', 'l1', {}))).toBe('/trials')
    expect(sourceLink(task('trial_outcome', 'l1', {}))).toBe('/trials')
  })

  it('a certificate step names the printed name and opens its certificate, not the event', () => {
    const t = task('certificate_review', 'event1', { printedName: 'learner_l', certificateId: 'c7' })
    expect(titleOf(t, en, fmt)).toBe('Review the certificate design: learner_l')
    expect(sourceLink(t)).toBe('/certificates?id=c7')
    expect(sourceLink(task('certificate_send', 'event1', {}))).toBe('/certificates')
  })

  it('every one has its label and title in both languages, with no placeholder left unfilled', () => {
    for (const type of ['teacher_unsupervised', 'trial_attendance', 'trial_outcome', 'certificate_accept', 'certificate_design',
      'certificate_resubmit', 'certificate_review', 'certificate_send'] as const) {
      expect(SOURCE_LABEL[type].en && SOURCE_LABEL[type].ar).toBeTruthy()
      expect(SOURCE_TITLE[type].ar.match(/\{\w+\}/g)?.sort()).toEqual(SOURCE_TITLE[type].en.match(/\{\w+\}/g)?.sort())
    }
  })
})

describe('PD-47 PR-6c: the Teachers department\'s decisions', () => {
  it('a complaint names the teacher only, and leads to the complaints', () => {
    const t = task('complaint', 'e1', { teacherName: 'teacher_c', teacherId: 't1' })
    expect(titleOf(t, en, fmt)).toBe('Resolve a complaint about teacher_c')
    expect(sourceLink(t)).toBe('/teachers/supervision?section=complaints')
  })

  it('a parent\'s feedback names the teacher and the child, never what was written', () => {
    const t = task('feedback', 'f1', { teacherName: 'teacher_c', learnerName: 'learner_l', category: 'praise' })
    expect(titleOf(t, en, fmt)).toBe('Answer a parent about teacher_c: learner_l')
    expect(sourceLink(t)).toBe('/teachers/supervision?section=feedback')
  })

  it('a schedule request names the child and leads to Needs action', () => {
    const t = task('schedule_change', 'q1', { learnerName: 'learner_l', learnerId: 'l1' })
    expect(titleOf(t, en, fmt)).toBe('Decide on new lesson times: learner_l')
    expect(sourceLink(t)).toBe('/teachers/needs-action')
  })

  it('a make-up owed names the child and the lesson\'s time', () => {
    const t = task('makeup_owed', 'l1', { learnerName: 'learner_l', startsAt: '2026-10-29T10:00:00Z', lessonId: 'l1' })
    expect(titleOf(t, en, fmt)).toBe('Make sure a lesson is made up: learner_l, at 2026-10-29T10:00:00Z')
    expect(sourceLink(t)).toBe('/teachers/needs-action')
  })

  it('every one has its label and title in both languages, with no placeholder left unfilled', () => {
    for (const type of ['complaint', 'feedback', 'schedule_change', 'makeup_owed'] as const) {
      expect(SOURCE_LABEL[type].en && SOURCE_LABEL[type].ar).toBeTruthy()
      expect(SOURCE_TITLE[type].ar.match(/\{\w+\}/g)?.sort()).toEqual(SOURCE_TITLE[type].en.match(/\{\w+\}/g)?.sort())
    }
  })
})

describe('PD-56: an erased account leaves work for staff', () => {
  it('a family left with nobody who can sign in names the family and opens its first child', () => {
    const t = task('family_without_account', 'f1', { familyName: 'family_x', learnerId: 'l1', count: 2 })
    expect(titleOf(t, en, fmt)).toBe('A family has nobody who can sign in: family_x, 2 children')
    expect(sourceLink(t)).toBe('/students/l1')
    expect(sourceLink(task('family_without_account', 'f1', { familyName: 'family_x', count: 0 }))).toBeNull()
  })

  it('a teacher who deleted their account (nothing was left open) leads to the Teacher File, to record the departure', () => {
    const t = task('teacher_account_deleted', 't1', { teacherId: 't1', count: 0 })
    expect(titleOf(t, en, fmt)).toBe('A teacher deleted their account: record their departure')
    expect(sourceLink(t)).toBe('/teachers/files/t1')
  })

  it('a teacher who asked to delete their account (PD-56 O-3) names them and leads to their Teacher File', () => {
    const t = task('teacher_deletion_request', 'r1', { teacherName: 'teacher_x', teacherId: 't9', deadlineAt: '2026-12-07T13:45:00Z' })
    expect(titleOf(t, en, fmt)).toBe('Close the lessons and payroll of teacher_x, who asked to delete their account')
    expect(sourceLink(t)).toBe('/teachers/files/t9')
    expect(sourceLink(task('teacher_deletion_request', 'r1', {}))).toBeNull()
  })

  it('a forced erasure hands each learner to staff, and keeps open payroll in front of them (PD-56 O-3 review)', () => {
    const l = task('learner_needs_teacher', 'h1', { learnerName: 'child_x', learnerId: 'l7', count: 2 })
    expect(titleOf(l, en, fmt)).toBe('Find a new teacher for child_x: their teacher’s account was deleted (2 lessons ahead to move or cancel)')
    expect(sourceLink(l)).toBe('/students/l7')
    const p = task('erased_teacher_payroll', 't9', { teacherId: 't9' })
    expect(titleOf(p, en, fmt)).toBe('Payroll still open for a deleted teacher: pay what is owed (their bank details are deleted once it is settled)')
    expect(sourceLink(p)).toBe('/teachers/files/t9')
  })

  it('both have their label and title in both languages, with no placeholder left unfilled', () => {
    for (const type of ['family_without_account', 'teacher_account_deleted', 'teacher_deletion_request', 'learner_needs_teacher', 'erased_teacher_payroll'] as const) {
      expect(SOURCE_LABEL[type].en && SOURCE_LABEL[type].ar).toBeTruthy()
      expect(SOURCE_TITLE[type].ar.match(/\{\w+\}/g)?.sort()).toEqual(SOURCE_TITLE[type].en.match(/\{\w+\}/g)?.sort())
      expect(titleOf(task(type, 's1', { familyName: 'F', teacherName: 'T', learnerName: 'L', teacherId: 's1', learnerId: 'l1', count: 1 }), en, fmt)).not.toMatch(/[{}]/)
    }
  })
})

describe('AMB-9: a group left without a live admin', () => {
  it('names the group, says what waits on it, and opens the group in Chat', () => {
    const t = task('group_admin_absent', 'spell1', { groupTitle: 'learner_l · Jawwid', conversationId: 'c 1', groupType: 'student_group' })
    expect(titleOf(t, en, fmt)).toBe('Add an admin to the group: learner_l · Jawwid (the teacher and parents cannot write until then)')
    expect(sourceLink(t)).toBe('/chat/c%201')
    expect(sourceLink(task('group_admin_absent', 'spell1', {}))).toBeNull()
  })

  it('has its label and title in both languages, with the same placeholders', () => {
    expect(SOURCE_LABEL.group_admin_absent.en && SOURCE_LABEL.group_admin_absent.ar).toBeTruthy()
    expect(SOURCE_TITLE.group_admin_absent.ar.match(/\{\w+\}/g)).toEqual(SOURCE_TITLE.group_admin_absent.en.match(/\{\w+\}/g))
  })
})

describe('PD-80: a held message', () => {
  it('has its Arabic title and opens the message in the staff chat', () => {
    expect(SOURCE_TITLE.contact_shield_hold.ar).toBe('رسالة محجوزة تحتاج قرارك')
    expect(SOURCE_LABEL.contact_shield_hold.ar).toBeTruthy()
    const t = task('contact_shield_hold', 'h1', { conversationId: 'c1', messageId: 'm1', holdId: 'h1', senderKind: 'parent' })
    expect(sourceLink(t)).toBe('/chat/c1?m=m1')
    expect(sourceLink(task('contact_shield_hold', 'h1', { conversationId: 'c1' }))).toBe('/chat/c1')
    expect(sourceLink(task('contact_shield_hold', 'h1', {}))).toBeNull()
  })
})
