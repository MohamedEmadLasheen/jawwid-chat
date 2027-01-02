/**
 * WHICH DEVICE MAY RECEIVE WHAT, and what a call push carries.
 *
 * THE PROPERTY THIS FILE EXISTS FOR, above every other assertion here: a VoIP
 * token must never receive a non-call payload. On iOS a PushKit delivery that
 * does not immediately report a call to CallKit terminates the app, and repeat
 * offences revoke the entitlement — so "a new message reached a VoIP token" is
 * not a wasted notification, it is a crash loop and an App Review rejection.
 *
 * Before W8-W1 `NotificationService.deliver` sent every notification to every
 * active token of the recipient, so exactly that happened.
 *
 * No database, no provider, no device: this is the rule itself.
 */
import { recipientGetsCardBrand } from '@communication/notifications/lock-screen-names';
import {
  buildPushData,
  callIdFromDedupeKey,
  callerRoleLabel,
  isCallNotification,
  isReplyable,
  mayDeliverTo,
  REPLY_CATEGORY,
} from '@communication/notifications/call-push-routing';

const CALL_ID = '11111111-2222-4333-8444-555555555555';

const voip = { platform: 'ios', isVoip: true };
const iosAlert = { platform: 'ios', isVoip: false };
const android = { platform: 'android', isVoip: false };
const web = { platform: 'web', isVoip: false };

describe('what counts as a call', () => {
  it('the two ringing events, and only those', () => {
    expect(isCallNotification('call_started')).toBe(true);
    expect(isCallNotification('group_call_started')).toBe(true);
  });

  it('a MISSED call is not a call', () => {
    // There is nothing to report to CallKit for a call that already ended, so a
    // PushKit delivery for it would be the violation this module prevents.
    expect(isCallNotification('call_missed')).toBe(false);
  });

  it('nor is anything else', () => {
    for (const other of [
      'message_published',
      'approval_decision',
      'class_reminder',
      'payment_reminder',
      '',
    ]) {
      expect(isCallNotification(other)).toBe(false);
    }
  });
});

describe('the routing rule', () => {
  it('a VoIP token receives calls', () => {
    expect(mayDeliverTo(true, voip)).toBe(true);
  });

  it('A VoIP TOKEN NEVER RECEIVES A NON-CALL — the guarantee', () => {
    expect(mayDeliverTo(false, voip)).toBe(false);
  });

  it('an iOS standard token receives non-calls only', () => {
    // The call goes to PushKit; sending it here as well would ring twice.
    expect(mayDeliverTo(false, iosAlert)).toBe(true);
    expect(mayDeliverTo(true, iosAlert)).toBe(false);
  });

  it('Android receives both, because FCM has no VoIP channel', () => {
    // The naive rule `isVoip === isCall` would silently stop every Android
    // phone from ever being told about a call: no FCM token is ever VoIP.
    expect(mayDeliverTo(true, android)).toBe(true);
    expect(mayDeliverTo(false, android)).toBe(true);
  });

  it('web is treated like Android', () => {
    expect(mayDeliverTo(true, web)).toBe(true);
    expect(mayDeliverTo(false, web)).toBe(true);
  });

  it('every device kind has a defined answer for both cases', () => {
    for (const token of [voip, iosAlert, android, web]) {
      for (const isCall of [true, false]) {
        expect(typeof mayDeliverTo(isCall, token)).toBe('boolean');
      }
    }
  });
});

describe('the call id, read from the dedupe key', () => {
  it('reads the id a call producer put there', () => {
    expect(callIdFromDedupeKey(`incoming_call:${CALL_ID}:actor-1`)).toBe(CALL_ID);
    expect(callIdFromDedupeKey(`group_call_started:${CALL_ID}:actor-1`)).toBe(CALL_ID);
    expect(callIdFromDedupeKey(`missed_call:${CALL_ID}:actor-1`)).toBe(CALL_ID);
  });

  it('refuses anything that is not a uuid in that position', () => {
    expect(callIdFromDedupeKey('new_message:msg_17:actor-1')).toBeNull();
    expect(callIdFromDedupeKey('incoming_call::actor-1')).toBeNull();
    expect(callIdFromDedupeKey('incoming_call:not-a-uuid:actor-1')).toBeNull();
  });

  it('refuses a key with the wrong number of segments', () => {
    expect(callIdFromDedupeKey(CALL_ID)).toBeNull();
    expect(callIdFromDedupeKey(`a:${CALL_ID}`)).toBeNull();
    expect(callIdFromDedupeKey(`a:${CALL_ID}:b:c`)).toBeNull();
    expect(callIdFromDedupeKey('')).toBeNull();
  });
});

describe('the payload', () => {
  it('a call carries callId', () => {
    const data = buildPushData({
      eventType: 'call_started',
      notificationId: 'n_1',
      conversationId: 'c_1',
      dedupeKey: `incoming_call:${CALL_ID}:actor-1`,
    });

    expect(data).toEqual({
      eventType: 'call_started',
      notificationId: 'n_1',
      conversationId: 'c_1',
      callId: CALL_ID,
    });
  });

  it('a group call carries it too', () => {
    const data = buildPushData({
      eventType: 'group_call_started',
      notificationId: 'n_1',
      conversationId: 'c_1',
      dedupeKey: `group_call_started:${CALL_ID}:actor-1`,
    });

    expect(data.callId).toBe(CALL_ID);
  });

  it('a NON-call never carries a callId, whatever its dedupe key looks like',
    () => {
      const data = buildPushData({
        eventType: 'message_published',
        notificationId: 'n_1',
        conversationId: 'c_1',
        // Deliberately call-shaped: the event type decides, not the key.
        dedupeKey: `new_message:${CALL_ID}:actor-1`,
      });

      expect(data).not.toHaveProperty('callId');
    });

  it('a missed call carries no callId either', () => {
    const data = buildPushData({
      eventType: 'call_missed',
      notificationId: 'n_1',
      conversationId: 'c_1',
      dedupeKey: `missed_call:${CALL_ID}:actor-1`,
    });

    expect(data).not.toHaveProperty('callId');
  });

  describe('inline Reply from a notification', () => {
    const chat = { notificationId: 'n_1', conversationId: 'c_1', dedupeKey: 'k' };

    it('a chat message and an @mention are replyable and name their conversation', () => {
      for (const eventType of ['message_published', 'mention_created']) {
        const data = buildPushData({ eventType, ...chat });
        expect(data.replyable).toBe('1');
        expect(isReplyable(data)).toBe(true);
      }
      expect(REPLY_CATEGORY).toBe('JAWWID_MESSAGE_REPLY');
    });

    it('a call, a lesson notice and a chat push with no conversation are never replyable', () => {
      expect(buildPushData({ eventType: 'call_started', ...chat })).not.toHaveProperty('replyable');
      expect(buildPushData({ eventType: 'group_call_started', ...chat })).not.toHaveProperty('replyable');
      expect(buildPushData({ eventType: 'lesson_cancelled', ...chat })).not.toHaveProperty('replyable');
      expect(buildPushData({ eventType: 'message_published', notificationId: 'n', dedupeKey: 'k' })).not.toHaveProperty('replyable');
      expect(isReplyable({ eventType: 'call_started', conversationId: 'c', replyable: '1' })).toBe(false);
    });

    it('carries no message text', () => {
      const data = buildPushData({ eventType: 'message_published', ...chat });
      expect(Object.keys(data).sort()).toEqual(['conversationId', 'eventType', 'notificationId', 'replyable']);
    });
  });

  describe('PD-32 amendment: what a tap opens', () => {
    const base = { eventType: 'feedback_replied', notificationId: 'n_1', dedupeKey: 'feedback_replied:f-1:actor-1' };

    it('an ordinary push carries its Center entry\'s action: the kind and the ids, nothing else', () => {
      const data = buildPushData({ ...base, action: { kind: 'open_feedback', feedbackId: 'f-1', note: 'secret words', teacherName: 'teacher_t' } });
      expect(data).toEqual({ eventType: 'feedback_replied', notificationId: 'n_1', actionKind: 'open_feedback', feedbackId: 'f-1' });
    });

    it('a call carries no action, whatever it is given: its payload is unchanged', () => {
      const data = buildPushData({
        eventType: 'call_started',
        notificationId: 'n_1',
        conversationId: 'c_1',
        dedupeKey: `incoming_call:${CALL_ID}:actor-1`,
        action: { kind: 'open_conversation', conversationId: 'c_1' },
      });
      expect(data).toEqual({ eventType: 'call_started', notificationId: 'n_1', conversationId: 'c_1', callId: CALL_ID });
    });

    it('anything not shaped like a kind or an id is dropped, never passed through', () => {
      expect(buildPushData({ ...base, action: { kind: 'Open Feedback!', feedbackId: 'f-1' } })).not.toHaveProperty('actionKind');
      expect(buildPushData({ ...base, action: { kind: 'open_feedback', feedbackId: '../../admin' } })).toEqual({
        eventType: 'feedback_replied',
        notificationId: 'n_1',
        actionKind: 'open_feedback',
      });
      expect(buildPushData({ ...base, action: { kind: 'open_feedback', feedbackId: 7 } })).not.toHaveProperty('feedbackId');
      expect(buildPushData({ ...base, action: ['open_feedback'] })).not.toHaveProperty('actionKind');
      expect(buildPushData({ ...base, action: null })).not.toHaveProperty('actionKind');
    });
  });

  it('a call whose id cannot be read still produces a usable payload', () => {
    // Better an absent id than an invented one: the push still wakes the app.
    const data = buildPushData({
      eventType: 'call_started',
      notificationId: 'n_1',
      conversationId: 'c_1',
      dedupeKey: 'incoming_call:garbage:actor-1',
    });

    expect(data).not.toHaveProperty('callId');
    expect(data.eventType).toBe('call_started');
  });

  it('an absent conversationId is omitted, not sent as empty', () => {
    const data = buildPushData({
      eventType: 'call_started',
      notificationId: 'n_1',
      conversationId: null,
      dedupeKey: `incoming_call:${CALL_ID}:actor-1`,
    });

    expect(data).not.toHaveProperty('conversationId');
  });

  it('the payload can carry nothing else — four keys is the maximum', () => {
    const data = buildPushData({
      eventType: 'call_started',
      notificationId: 'n_1',
      conversationId: 'c_1',
      dedupeKey: `incoming_call:${CALL_ID}:actor-1`,
    });

    // It is BUILT, never copied from a row, so there is no field a future
    // column could arrive through.
    expect(Object.keys(data).sort()).toEqual([
      'callId',
      'conversationId',
      'eventType',
      'notificationId',
    ]);
    const carried = JSON.stringify(data);
    expect(carried).not.toMatch(/eyJ[A-Za-z0-9_-]{10,}/); // no JWT
    expect(carried).not.toMatch(/jawwid-/); // no room name
    expect(carried).not.toMatch(/roomName|livekit|accessToken|apiSecret/i);
    expect(carried).not.toMatch(/@|\+\d{6,}/); // no contact channel
  });
});

describe('buildPushData: the academy flag (2026-12-09)', () => {
  const base = { eventType: 'call_started', notificationId: 'n1', conversationId: 'c1', dedupeKey: 'incoming_call:11111111-1111-4111-8111-111111111111:22222222-2222-4222-8222-222222222222' };

  it('carries officialAcademy=1 for a call from the academy account, and nothing else about the caller', () => {
    const data = buildPushData({ ...base, officialAcademy: true });
    expect(data.officialAcademy).toBe('1');
    expect(Object.keys(data).sort()).toEqual(['callId', 'conversationId', 'eventType', 'notificationId', 'officialAcademy']);
  });

  it('is absent when the caller is not the academy account', () => {
    expect(buildPushData({ ...base })).not.toHaveProperty('officialAcademy');
    expect(buildPushData({ ...base, officialAcademy: false })).not.toHaveProperty('officialAcademy');
  });

  it('never rides on a non-call notification', () => {
    const data = buildPushData({ eventType: 'new_message', notificationId: 'n1', dedupeKey: 'new_message:x:y', officialAcademy: true });
    expect(data).not.toHaveProperty('officialAcademy');
  });
});

describe('buildPushData: the verified organization flag', () => {
  const base = { eventType: 'call_started', notificationId: 'n1', conversationId: 'c1', dedupeKey: 'incoming_call:11111111-1111-4111-8111-111111111111:22222222-2222-4222-8222-222222222222' };

  it('carries verified=1 for a call from any staff member or teacher of the verified organization, and no name', () => {
    const data = buildPushData({ ...base, verified: true });
    expect(data.verified).toBe('1');
    expect(data).not.toHaveProperty('officialAcademy');
    expect(Object.keys(data).sort()).toEqual(['callId', 'conversationId', 'eventType', 'notificationId', 'verified']);
  });

  it('is absent otherwise, and never on a non-call notification', () => {
    expect(buildPushData({ ...base })).not.toHaveProperty('verified');
    expect(buildPushData({ ...base, verified: false })).not.toHaveProperty('verified');
    expect(buildPushData({ eventType: 'new_message', notificationId: 'n1', dedupeKey: 'new_message:x:y', verified: true })).not.toHaveProperty('verified');
  });
});

describe('buildPushData: the caller line for the locked-phone card (2026-12-10)', () => {
  const base = { eventType: 'call_started', notificationId: 'n1', conversationId: 'c1', dedupeKey: 'incoming_call:11111111-1111-4111-8111-111111111111:22222222-2222-4222-8222-222222222222' };

  it('carries the caller name, the role and the language, in Arabic', () => {
    const data = buildPushData({ ...base, locale: 'ar', callerDisplayName: 'متصل تجريبي', callerRole: callerRoleLabel('admin', 'ar') });
    expect(data).toMatchObject({ callerDisplayName: 'متصل تجريبي', callerRole: 'مشرف', locale: 'ar' });
  });

  it('carries the caller name, the role and the language, in English', () => {
    const data = buildPushData({ ...base, locale: 'en', callerDisplayName: 'Sample Caller', callerRole: callerRoleLabel('admin', 'en') });
    expect(data).toMatchObject({ callerDisplayName: 'Sample Caller', callerRole: 'Supervisor', locale: 'en' });
  });

  it('an older payload shape (no name, no language) is exactly what it was: no new key appears', () => {
    const data = buildPushData({ ...base });
    expect(Object.keys(data).sort()).toEqual(['callId', 'conversationId', 'eventType', 'notificationId']);
  });

  it('a name with no role is a name alone; a role with no name is dropped (a role alone is not a caller)', () => {
    expect(buildPushData({ ...base, callerDisplayName: 'Sample Caller' })).not.toHaveProperty('callerRole');
    const roleOnly = buildPushData({ ...base, callerRole: 'Supervisor' });
    expect(roleOnly).not.toHaveProperty('callerRole');
    expect(roleOnly).not.toHaveProperty('callerDisplayName');
  });

  it('only a call can carry them', () => {
    const data = buildPushData({ eventType: 'new_message', notificationId: 'n1', dedupeKey: 'new_message:x:y', locale: 'ar', callerDisplayName: 'متصل تجريبي', callerRole: 'مشرف' });
    for (const key of ['callerDisplayName', 'callerRole', 'locale']) expect(data).not.toHaveProperty(key);
  });

  it('is one bounded line: control characters and newlines are flattened, length is capped', () => {
    const data = buildPushData({ ...base, callerDisplayName: `  Ma\nriam\u2028  X${'y'.repeat(200)}`, callerRole: 'Supervisor' });
    expect(data.callerDisplayName).not.toMatch(/[\n\r\u2028]/);
    expect(data.callerDisplayName.length).toBeLessThanOrEqual(60);
  });

  it('an unknown language is not carried', () => {
    expect(buildPushData({ ...base, locale: 'fr' })).not.toHaveProperty('locale');
  });
});

describe('callerRoleLabel: the words the app\'s call screen uses', () => {
  it('names each role in both languages', () => {
    expect([callerRoleLabel('admin', 'ar'), callerRoleLabel('manager', 'ar'), callerRoleLabel('teacher', 'ar')]).toEqual(['مشرف', 'مدير', 'معلّم']);
    expect([callerRoleLabel('admin', 'en'), callerRoleLabel('manager', 'en'), callerRoleLabel('teacher', 'en')]).toEqual(['Supervisor', 'Manager', 'Teacher']);
  });
  it('an unknown role has no label, so the card shows the name alone', () => {
    expect(callerRoleLabel('owner', 'ar')).toBeNull();
    expect(callerRoleLabel(null, 'en')).toBeNull();
  });
});

describe('PD-104: the card brand for management recipients', () => {
  const base = { eventType: 'call_started', notificationId: 'n1', dedupeKey: 'call:00000000-0000-4000-8000-000000000001:u1' };

  it('carries cardBrand جَوِّد only when asked, and only on a call', () => {
    expect(buildPushData({ ...base, cardBrand: true }).cardBrand).toBe('جَوِّد');
    expect(buildPushData(base)).not.toHaveProperty('cardBrand');
    expect(buildPushData({ ...base, eventType: 'message.new', cardBrand: true })).not.toHaveProperty('cardBrand');
  });

  it.each([
    ['super_admin', true],
    ['manager', true],
    ['admin', true],
    ['coverage', true],
    ['finance', false],
    ['technical', false],
    ['academic', false],
  ])('staff role %s gets the brand: %s', async (role, expected) => {
    const prisma = { staff: { findUnique: jest.fn().mockResolvedValue({ role, isActive: true }) } } as never;
    expect(await recipientGetsCardBrand(prisma, 'x')).toBe(expected);
  });

  it('a parent or teacher (no staff row) does not', async () => {
    const prisma = { staff: { findUnique: jest.fn().mockResolvedValue(null) } } as never;
    expect(await recipientGetsCardBrand(prisma, 'x')).toBe(false);
  });
});
