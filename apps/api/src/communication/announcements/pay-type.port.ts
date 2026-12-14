/**
 * PD-72 phase 2: the narrow port through which an announcement learns a teacher's PAY TYPE (shift or hourly).
 *
 * Payroll is confined to src/teacher-file (test/unit/privacy/teacher-file-confinement.spec.ts), so the one
 * implementation lives there. The port can return a teacher id and one word, `shift` or `hourly`. It cannot return
 * an amount, a rate, a currency or a month: those are not in its type.
 */
export const TEACHER_PAY_TYPES = Symbol('TeacherPayTypes');

export type PayType = 'shift' | 'hourly';
export const PAY_TYPES: readonly PayType[] = ['shift', 'hourly'];

export interface TeacherPayTypes {
  /**
   * The CURRENT pay type of every teacher of the organization that has pay terms in force (latest terms whose
   * effective month has begun). A teacher with no terms in force is absent from the map (unknown pay type).
   */
  currentByTeacher(organizationId: string): Promise<ReadonlyMap<string, PayType>>;
}
