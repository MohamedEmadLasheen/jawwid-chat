import { ConversationType, StaffRole } from '../contracts/vocab';

/**
 * PD-95: WHO MAY SEE A DRAFT. One pure rule, used by every read, every action and every realtime poke, so there is one
 * place to get it wrong and one place to test.
 *
 * A draft is seen by its writer, always. A STAFF draft is also seen by other staff, but only when
 *   - the writer is not the super admin (the super admin's drafts are the super admin's alone);
 *   - the chat is not a staff-only room or group, or a private chat between staff only: there the person a draft is meant
 *     for would see it before it is sent;
 * and only by staff who may open that chat already (the caller checks canRead; this rule never widens anyone's access).
 * A teacher's or a parent's draft is never seen by anybody else, and never leaves its writer.
 */
export interface DraftConversationShape {
  type: string;
  /** The kinds ('staff' | 'teacher' | 'contact') of the people now in the chat. Only read for a direct chat. */
  liveMemberKinds: readonly string[];
}

export function isStaffOnlyPrivate(conv: DraftConversationShape): boolean {
  if (conv.type === ConversationType.STAFF_GROUP || conv.type === ConversationType.DEPARTMENT_ROOM) return true;
  if (conv.type === ConversationType.DIRECT) {
    return conv.liveMemberKinds.length > 0 && conv.liveMemberKinds.every((k) => k === 'staff');
  }
  return false;
}

/** May colleagues (staff who can open the chat) see a draft written by this person here? */
export function isSharedStaffDraft(owner: { kind: string; staffRole?: string | null }, conv: DraftConversationShape): boolean {
  if (owner.kind !== 'staff') return false;
  if (owner.staffRole === StaffRole.SUPER_ADMIN) return false;
  return !isStaffOnlyPrivate(conv);
}

/**
 * The visibility decision, given that the viewer's right to open the chat has been checked.
 * `viewer` is a person, `owner` the draft's writer.
 */
export function mayViewDraft(
  viewer: { actorId: string; kind: string },
  owner: { actorId: string; kind: string; staffRole?: string | null },
  conv: DraftConversationShape,
): boolean {
  if (viewer.actorId === owner.actorId) return true;
  if (viewer.kind !== 'staff') return false;
  return isSharedStaffDraft(owner, conv);
}
