import { describe, expect, it } from 'vitest'
import { conversationMatches, type ParentHits } from './conversationSearch'

const c = (...cps: number[]) => String.fromCodePoint(...cps)
const AHMAD_HAMZA = c(0x623, 0x62d, 0x645, 0x62f) // أحمد
const AHMAD_PLAIN = c(0x627, 0x62d, 0x645, 0x62f) // احمد
const hits = (contacts: string[] = [], families: string[] = []): ParentHits => ({ contactIds: new Set(contacts), familyIds: new Set(families) })

const direct = { familyId: 'f1', members: [{ actorId: 'p1', displayName: AHMAD_HAMZA }, { actorId: 's1', displayName: 'Sara Staff' }] }

describe('conversationMatches', () => {
  it('finds a person by name with Arabic folding, case and extra spaces', () => {
    expect(conversationMatches(direct, `  ${AHMAD_PLAIN}  `, 'x')).toBe(true)
    expect(conversationMatches(direct, 'SARA', 'x')).toBe(true)
    expect(conversationMatches(direct, 'nobody', 'x')).toBe(false)
  })

  it('finds the conversation of a parent the Parents list found by phone or e-mail, in any format', () => {
    // The API resolved "+971 54 471 6883" to the parent whose stored phone is 0544716883; the box only sees ids.
    expect(conversationMatches({ familyId: 'f9', members: [{ actorId: 'p1' }] }, '+971 54 471 6883', 'x', hits(['p1']))).toBe(true)
    expect(conversationMatches({ familyId: 'f9', members: [{ actorId: 'p2' }] }, '+971 54 471 6883', 'x', hits(['p1']))).toBe(false)
    expect(conversationMatches({ familyId: 'f1', members: [] }, 'mona@x.test', 'x', hits([], ['f1']))).toBe(true)
  })

  it("finds a family's conversations by the child's name (group about the child, or the family)", () => {
    expect(conversationMatches({ learner: { name: 'Yusuf Ali' } }, 'yusuf', 'x')).toBe(true)
    expect(conversationMatches({ familyId: 'f1', members: [] }, 'yusuf', 'x', hits([], ['f1']))).toBe(true)
  })

  it('shows everything for an empty box and never matches a phone typed against names alone', () => {
    expect(conversationMatches(direct, '   ', 'x')).toBe(true)
    expect(conversationMatches(direct, '0544716883', 'x')).toBe(false)
  })
})
