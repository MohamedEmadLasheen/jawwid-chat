import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../app/providers.dart';
import '../../../core/call_media/audio_route.dart';
import '../../../core/call_media/call_media_client.dart';
import '../../../core/call_media/media_room.dart';
import '../../../core/call_media/microphone_permission.dart';
import '../../../core/call_native/call_native_providers.dart';
import '../../../core/call_native/call_presentation.dart';
import '../../../core/call_ring/call_ringtone.dart';
import '../../../core/data/repositories.dart';
import '../../../core/data/wire/wire_vocab.dart';
import '../../../core/diagnostics/call_diag.dart'; // CALLDIAG
import '../../../core/errors/app_error.dart';
import '../../../core/realtime/call_event.dart';
import '../data/scheduled_call_repository.dart';
import '../domain/scheduled_call.dart';
import 'call_media_providers.dart';
import 'call_session.dart';
import 'media_rejoiner.dart';

/// What the interface is showing. PRESENTATION ONLY.
///
/// These are not the call's lifecycle. The lifecycle is the server's and has
/// three states — `ringing`, `active`, `ended` — with three outcomes. These are
/// the screens a person sees while that happens, which is a different and larger
/// set: "connecting" and "reconnecting" are both `active` to the server, and
/// `ended` covers answered, missed and declined.
enum CallUiPhase {
  /// No call on this device.
  idle,

  /// `POST /calls` is in flight. Nothing is ringing yet.
  starting,

  /// We placed the call and it is ringing. *"Calling…"*
  outgoingRinging,

  /// Somebody is calling us and we have not answered.
  incomingRinging,

  /// Answered, and the media room is being joined. *"Connecting…"*
  connecting,

  /// In the room with the microphone published.
  live,

  /// The media connection dropped and we are trying again. THE CALL IS NOT OVER:
  /// only the server ends calls.
  reconnecting,

  /// Terminal. [CallUiState.outcome] carries the server's word for it, when the
  /// server has said it.
  ended,

  /// We could not get the call up. Offers a retry.
  failed,
}

/// Why a call could not be established, reduced to the few things a person can
/// act on. Never a `COMM.*` code, and never a technical message.
/// Who placed the call, as THIS device saw it happen: [CallController.start] is
/// outgoing, a `call.incoming` is incoming. Presentation only — it picks the
/// words for an outcome the server already named ("No answer" vs "Missed call").
enum CallDirection { outgoing, incoming }

enum CallUiFailure {
  /// The microphone is unavailable or was refused.
  microphone,

  /// The server refused: the pairing is not authorized, the call is gone, or
  /// this actor may not join it. Not retryable, and not explained further —
  /// `screens/call.md` §2 wants a safe error and a stop.
  notAllowed,

  /// A transport or media failure. Retryable.
  network,

  /// OA-12: the server refused because a lesson call seats one learner
  /// ([WireErrors.lessonOneLearner]). Says so plainly rather than "not
  /// available": to whoever started the call in neutral words, and to a
  /// guardian answering another child's lesson call, that every child has
  /// their own lesson.
  oneLearnerLesson,
}

/// Everything the call interface renders, in one value.
class CallUiState {
  const CallUiState({
    this.phase = CallUiPhase.idle,
    this.callId,
    this.conversationId,
    this.peerLabel,
    this.peerRole,
    this.peerOfficialAcademy = false,
    this.peerVerified = false,
    this.isGroup = false,
    this.direction,
    this.microphoneMuted = false,
    this.speakerPreferred = false,
    this.canSwitchSpeaker = false,
    this.hasRemoteAudio = false,
    this.outcome,
    this.duration,
    this.failure,
    this.endReason,
    this.interruptedUntil,
    this.holdsCall = false,
  });

  final CallUiPhase phase;

  /// The server's call id. Never rendered.
  final String? callId;

  /// The conversation this call belongs to. Never rendered.
  final String? conversationId;

  /// A display name, and only ever a display name. No phone number exists in
  /// this product and none can appear here (G-07).
  final String? peerLabel;

  /// The caller's own role key, for an incoming call. Presentation only.
  final String? peerRole;

  /// The server said this caller is the official academy account (the only thing that may draw the verified check).
  final bool peerOfficialAcademy;

  /// The server said this caller is staff or a teacher of the verified organization (draws the same check).
  final bool peerVerified;

  final bool isGroup;

  /// See [CallDirection]. Null only while idle.
  final CallDirection? direction;

  /// Orthogonal to [phase], exactly as W4's snapshot is: a muted participant is
  /// still connected and still published.
  final bool microphoneMuted;

  final bool speakerPreferred;

  /// Whether this platform can move audio at all. False hides the control rather
  /// than offering one that does nothing.
  final bool canSwitchSpeaker;

  final bool hasRemoteAudio;

  /// The server's outcome, once the server has stated it. NULL IS MEANINGFUL: a
  /// call we ended ourselves is terminal the moment the request succeeds, but
  /// whether it was `answered` or `missed` is the server's to say, and this stays
  /// null until `call.ended` says so. Guessing would be the client writing
  /// history.
  final CallOutcome? outcome;

  /// From the server's `call.ended`, which derives it from `answered_at`. Never
  /// timed locally.
  final Duration? duration;

  final CallUiFailure? failure;

  /// CHATSCHED-013: why the call ended, from the server's `call.ended` (or
  /// [CallEndReason.connectionLost] when a rejoin found the call already over).
  final CallEndReason? endReason;

  /// CHATSCHED-013: the call dropped below two in the room; the server ends it
  /// at this moment unless somebody rejoins first. Null while connected.
  final DateTime? interruptedUntil;

  /// A failure that may leave the call ALIVE on the server: hanging up was refused, so the call can still be going
  /// and its own `call.ended` is still to come. Every other failure (a join, an accept, the media) leaves this device
  /// out of the call: nothing here holds it, and a later ring is a different call that must be shown.
  final bool holdsCall;

  bool get isTerminal => phase == CallUiPhase.ended || phase == CallUiPhase.failed;

  /// Whether a call is on screen at all.
  bool get isPresent => phase != CallUiPhase.idle;

  /// Whether the in-call controls apply.
  bool get isConnectedish =>
      phase == CallUiPhase.live || phase == CallUiPhase.reconnecting;

  CallUiState copyWith({
    CallUiPhase? phase,
    String? callId,
    String? conversationId,
    String? peerLabel,
    String? peerRole,
    bool? peerOfficialAcademy,
    bool? peerVerified,
    bool? isGroup,
    CallDirection? direction,
    bool? microphoneMuted,
    bool? speakerPreferred,
    bool? canSwitchSpeaker,
    bool? hasRemoteAudio,
    CallOutcome? outcome,
    Duration? duration,
    CallUiFailure? failure,
    bool clearFailure = false,
    CallEndReason? endReason,
    DateTime? interruptedUntil,
    bool clearInterrupted = false,
    bool? holdsCall,
  }) {
    return CallUiState(
      phase: phase ?? this.phase,
      callId: callId ?? this.callId,
      conversationId: conversationId ?? this.conversationId,
      peerLabel: peerLabel ?? this.peerLabel,
      peerRole: peerRole ?? this.peerRole,
      peerOfficialAcademy: peerOfficialAcademy ?? this.peerOfficialAcademy,
      peerVerified: peerVerified ?? this.peerVerified,
      isGroup: isGroup ?? this.isGroup,
      direction: direction ?? this.direction,
      microphoneMuted: microphoneMuted ?? this.microphoneMuted,
      speakerPreferred: speakerPreferred ?? this.speakerPreferred,
      canSwitchSpeaker: canSwitchSpeaker ?? this.canSwitchSpeaker,
      hasRemoteAudio: hasRemoteAudio ?? this.hasRemoteAudio,
      outcome: outcome ?? this.outcome,
      duration: duration ?? this.duration,
      failure: clearFailure ? null : (failure ?? this.failure),
      endReason: endReason ?? this.endReason,
      interruptedUntil: clearInterrupted ? null : (interruptedUntil ?? this.interruptedUntil),
      holdsCall: holdsCall ?? this.holdsCall,
    );
  }
}

/// THE CALL EXPERIENCE. One owner, one state machine, no second lifecycle.
///
/// WHAT IT IS NOT. It is not a call lifecycle. W6 locked that one and it lives on
/// the server:
///
///   accept   -> active            end while active  -> ended / answered
///   decline  -> ended / declined  end while ringing -> ended / missed
///   ring timeout -> ended / missed          ENDED is terminal
///
/// This consumes those facts. It does not reconstruct them, and specifically it
/// NEVER treats any of the following as the end of a call:
///
///   * a participant's `left_at`            — never read here at all
///   * a media participant leaving the room — presence, not lifecycle (W5)
///   * our own media connection dropping    — that is [CallUiPhase.reconnecting]
///   * a participant disappearing
///   * a timer of any kind                  — the only timer here retries OUR media
///     join; it never ends a call. A drop's deadline is the SERVER's
///     (CHATSCHED-013: `call.interrupted` names it, `call.ended` with
///     `connection_lost` keeps it), and is only ever shown here
///
/// Terminality arrives from exactly two places: the server's `call.ended` /
/// `call.declined` events, and a successful terminal request we ourselves made.
/// OA-12 adds one more SERVER word, for this device only: the server took THIS
/// guardian off a lesson call (`call.participant_left` naming us with reason
/// `one_learner_lesson`, or our rejoin refused with COMM.LESSON_ONE_LEARNER).
/// The call goes on for the others; it is over here.
///
/// IDEMPOTENT AND ORDER-FREE. `call.declined` and `call.ended` are written in ONE
/// server transaction and share a `created_at`, so their delivery order is not a
/// guarantee the outbox makes. Either order settles once: one navigation, one
/// teardown, one terminal state. `call.ended` is the authority on the outcome and
/// may refine a terminal state it did not create; nothing else re-runs teardown.
///
/// THE SESSION OWNS IT. `build()` watches the signed-in account id, so signing
/// out or switching user disposes this notifier — which tears down the media
/// client and drops the room. The structural property W3 established for the
/// realtime client, for the same reason: no call object outlives the principal
/// it belongs to.
class CallController extends Notifier<CallUiState> {
  CallRepository? _calls;
  AudioRoute? _audio;

  CallMediaClient? _media;
  StreamSubscription<CallMediaSnapshot>? _mediaSub;
  StreamSubscription<CallEvent>? _eventSub;

  /// The system call screen (W8-W3). Presentation only -- see
  /// `call_presentation.dart` for why it holds no lifecycle.
  CallPresentation? _native;
  StreamSubscription<NativeCallAction>? _nativeSub;

  /// THE IN-APP RING (see [CallRingDriver]): presentation only, it reads the phase.
  CallRingDriver? _ring;

  /// Calls this device has asked the native layer to take off the screen, so a
  /// second terminal event does not ask again. Bounded by one call at a time.
  final _dismissed = <String>{};

  /// S-06: calls this device's microphone joined, whose ongoing-call service
  /// (Android) is up -- so it is started once and stopped once.
  final _ongoing = <String>{};

  /// The last state set, kept so `ref.onDispose` can see which call was on
  /// screen without reading `state` while the provider is being disposed.
  CallUiState? _lastState;

  @override
  set state(CallUiState value) {
    _lastState = value;
    super.state = value;
  }

  /// True while WE are taking the media down, so the `disconnected` snapshot that
  /// follows is not mistaken for a drop.
  bool _leavingMedia = false;

  /// CHATSCHED-013 (owner): after a drop, keep rejoining (MediaRejoiner: at
  /// once, then on a growing wait) until the media is back or the SERVER ends
  /// the call -- 60 s after the drop, as connection lost. It used to try once
  /// and then say "reconnecting" for ever. Bounded by the server's grace, not
  /// by a count: the call itself is what stops it -- and, for a phone that is
  /// offline and never hears `call.ended`, by [callRejoinLimitProvider] (the
  /// grace and 30 s more), after which the call is over here too.
  Duration _rejoinLimit = MediaRejoiner.defaultGiveUpAfter;
  late final MediaRejoiner _rejoiner = MediaRejoiner(
    () {
      final callId = state.callId;
      if (!_alive || state.isTerminal || callId == null) return;
      unawaited(_media?.connect(callId: callId));
    },
    giveUpAfter: _rejoinLimit,
    onGiveUp: () {
      if (!_alive || state.isTerminal) return;
      final callId = state.callId;
      // Review 2 of #367: the server is told too, best effort -- with the room's
      // `left` never delivered, nothing else would end the call there.
      if (callId != null) {
        unawaited(_calls?.end(callId: callId, connectionLost: true).catchError((Object _) {}));
      }
      _goTerminal(outcome: state.outcome, reason: CallEndReason.connectionLost);
    },
  );

  /// True between a drop and audio coming back.
  ///
  /// It is what separates *"Connecting…"* from *"Reconnecting…"*: the media phases
  /// are identical in both cases — join, publish — and only the history
  /// distinguishes them. `screens/call.md` §3 asks for different words and for the
  /// controls to stay, so the difference has to be held somewhere.
  bool _rejoining = false;

  @override
  CallUiState build() {
    // THE IDENTITY IS THE LIFECYCLE. Watching the account id means a sign-out or
    // a user switch recreates this notifier, and the dispose below runs first.
    ref.watch(authControllerProvider.select((state) => state.user?.id));

    try {
      _calls = ref.watch(callRepositoryProvider);
    } catch (_) {
      // A build with no call repository registered has no call experience. Not a
      // fault; the affordance is absent and nothing here can be started.
      _calls = null;
    }
    _audio = ref.watch(audioRouteProvider);
    _rejoinLimit = ref.read(callRejoinLimitProvider);

    // Terminal events, and incoming calls, from the session's own client (W3).
    //
    // A REAL SUBSCRIPTION, NOT `ref.listen`. Measured, not assumed: a `ref.listen`
    // registered here only delivers while something is listening to THIS provider,
    // so an incoming call would be noticed or missed depending on whether a widget
    // happened to be watching. A ringing phone cannot depend on that. Subscribing
    // to the client's own stream makes the delivery independent of Riverpod's
    // listener bookkeeping, and `ref.onDispose` below still ties it to the session.
    final client = ref.watch(callRealtimeClientProvider);
    _eventSub = client?.events.listen(_onServerEvent);

    // The system call screen, subscribed the same way and for the same reason:
    // a CallKit answer arrives whenever the person taps it, not when a widget
    // happens to be watching this provider. NOT session-scoped -- on a cold
    // VoIP wake the screen is up before this app knows it has a session.
    _native = ref.watch(callPresentationProvider);
    _nativeSub = _native?.actions().listen(_onNativeAction);
    unawaited(_native?.start());

    // The in-app ringtone follows the phase. Registered before anything can
    // change the state, so no ring is ever missed; `ref.onDispose` ends it.
    final ring = _ring = CallRingDriver(
      ringtone: ref.watch(callRingtoneProvider),
      grace: ref.read(callRingGraceProvider),
    );
    listenSelf((previous, next) => ring.onPhase(
          ringing: next.phase == CallUiPhase.incomingRinging,
          wasRinging: previous?.phase == CallUiPhase.incomingRinging && previous?.callId == next.callId,
          callId: next.callId,
        ));

    ref.onDispose(() {
      _ring?.dispose();
      _rejoiner.stop();
      // LR-74: a sign-out or user switch mid-call must not leave the
      // ongoing-call service (and its notification) running for a call this
      // session no longer owns.
      _finishOngoing();
      unawaited(_eventSub?.cancel());
      _eventSub = null;
      unawaited(_nativeSub?.cancel());
      _nativeSub = null;
      unawaited(_mediaSub?.cancel());
      _mediaSub = null;
      // Release the room. `dispose()` is idempotent in W4 and guards its own
      // double-release, so this is safe however we got here.
      unawaited(_media?.dispose());
      _media = null;
      _releaseNative();
    });

    _lastState = null;
    return CallUiState(canSwitchSpeaker: _audio?.canSwitch ?? false);
  }

  bool get _alive => ref.mounted;

  /// Only a record of a call remains: ended, or a start the server never took.
  bool get _isOver =>
      state.phase == CallUiPhase.ended ||
      // A failure that left this device out of the call (a join that failed, a refused accept, the media) is over:
      // a ring that fails while joining must never block the next one. Only a refused hang-up may leave it alive.
      (state.phase == CallUiPhase.failed && !state.holdsCall);

  // ---------------------------------------------------------------- outgoing

  /// Place a call in a conversation.
  ///
  /// The server decides whether it may happen. The capability answer that drew
  /// the button is advisory and may already be stale, so a refusal here is
  /// normal and is rendered as [CallUiFailure.notAllowed] — never as a retry.
  ///
  /// THE MICROPHONE IS ASKED BEFORE DIALLING (LR-74). The caller joins media
  /// when the callee answers, and by then the caller's app may be behind the
  /// lock screen, where neither a permission prompt nor (Android 12+) a
  /// foreground-service start is possible. So the question is asked here, while
  /// the person who just pressed Call is looking at the app -- which is also
  /// what `screens/call.md` §7 asks for ("before dialling rather than after").
  /// A refusal rings nobody. Once the call is ringing, the ongoing-call service
  /// starts at once, still in front, so the answer can come in the background.
  Future<void> start({
    required String conversationId,
    required String peerLabel,
    required bool isGroup,
  }) async {
    final calls = _calls;
    if (calls == null) return;
    // A finished call is not a call: a screen that only says how the last one ended gives way
    // to a new one, so a second call to the same group is placed instead of silently ignored.
    if (state.isPresent && !_isOver) return;
    if (state.isPresent) await _teardownMedia();

    state = CallUiState(
      phase: CallUiPhase.starting,
      direction: CallDirection.outgoing,
      conversationId: conversationId,
      peerLabel: peerLabel,
      isGroup: isGroup,
      canSwitchSpeaker: _audio?.canSwitch ?? false,
      speakerPreferred: _audio?.speakerPreferred ?? false,
    );

    final access = await _askMicrophone();
    if (!_alive || state.phase != CallUiPhase.starting) return;
    if (access != null && access != MicrophoneAccess.granted) {
      // No call exists on the server yet, so there is nothing to end: the
      // failure holds no callId, and "Try again" asks again.
      state = state.copyWith(phase: CallUiPhase.failed, failure: CallUiFailure.microphone);
      return;
    }

    try {
      final started = await calls.start(conversationId: conversationId);
      if (!_alive || state.phase != CallUiPhase.starting) return;
      // `started.roomName` is deliberately dropped. The room is signed into the
      // media token by the server; nothing here needs its name and nothing
      // renders it.
      state = state.copyWith(
        phase: CallUiPhase.outgoingRinging,
        callId: started.callId,
      );
      if (access == MicrophoneAccess.granted) _startOngoing(started.callId);
    } catch (error) {
      if (!_alive) return;
      state = state.copyWith(phase: CallUiPhase.failed, failure: _classify(error));
    }
  }

  /// Join a scheduled call or a call link (PD-13). ADDITIVE: it enters the call
  /// through the same two states the existing paths reach, and changes neither.
  ///
  /// `POST /scheduled-calls/:id/join` runs FIRST, while nothing is on screen, so
  /// a refusal (not open yet, cancelled, a parent on a group call nobody has
  /// started) is returned for the caller to explain in words instead of putting
  /// up a call screen that can only say "not available". Then:
  ///
  /// * `started` -- this member placed the call. The state is exactly the one
  ///   [start] reaches after `POST /calls` succeeds: outgoing, ringing, with the
  ///   server's call id. `call.accepted` joins the media as it does for [start].
  /// * `joined` -- a call is live and this member has a seat. If this device is
  ///   already ringing for that call, it is simply [accept]ed. Otherwise the same
  ///   accept -> token -> media path an incoming answer takes: `POST
  ///   /calls/:id/accept`, then [_joinMedia] (which fetches the token).
  ///
  /// NO PHANTOM CALLS. While this device is ringing for a call in a DIFFERENT
  /// conversation, the server is not asked at all: a Join could START a second
  /// call that rings everyone else while this device is busy ignoring it. So
  /// [conversationId] -- the scheduled call's own conversation -- is required,
  /// and only a ring in that same conversation lets the Join through.
  ///
  /// The server decides every step; this decides nothing.
  Future<ScheduledJoinResult> joinScheduled({
    required String scheduledCallId,
    required String conversationId,
    required String peerLabel,
    required bool isGroup,
  }) async {
    final calls = _calls;
    ScheduledCallRepository? scheduled;
    try {
      scheduled = ref.read(scheduledCallRepositoryProvider);
    } catch (_) {
      scheduled = null;
    }
    if (calls == null || scheduled == null) return ScheduledJoinResult.unavailable;
    // A ringing incoming call IN THIS CONVERSATION may be the very call being
    // joined. A ring anywhere else, or anything else that may still exist on
    // the server, is never interrupted -- and the server is not even asked.
    final ringingHere = state.phase == CallUiPhase.incomingRinging &&
        state.conversationId == conversationId;
    if (state.isPresent && !_isOver && !ringingHere) {
      return ScheduledJoinResult.busy;
    }

    final ScheduledJoin join;
    try {
      join = await scheduled.join(scheduledCallId);
    } catch (error) {
      return _classifyScheduledJoin(error);
    }
    if (!_alive) return ScheduledJoinResult.unavailable;

    final ringingForIt =
        state.phase == CallUiPhase.incomingRinging && state.callId == join.callId;

    switch (join.mode) {
      case ScheduledJoinMode.started:
        if (state.isPresent && !_isOver) {
          // Something rang while the request was in flight. The call this member
          // just started is ringing nobody's screen here, so it is hung up rather
          // than left ringing the others.
          unawaited(calls.end(callId: join.callId).catchError((Object _) {}));
          return ScheduledJoinResult.busy;
        }
        if (state.isPresent) await _teardownMedia();
        if (!_alive) return ScheduledJoinResult.unavailable;
        state = CallUiState(
          phase: CallUiPhase.outgoingRinging,
          direction: CallDirection.outgoing,
          callId: join.callId,
          conversationId: join.conversationId,
          peerLabel: peerLabel,
          isGroup: isGroup,
          canSwitchSpeaker: _audio?.canSwitch ?? false,
          speakerPreferred: _audio?.speakerPreferred ?? false,
        );
        // LR-74: as [start] -- the microphone, and with it the ongoing-call
        // service, while this member is still in front. The server already
        // rings the others, so a refusal here changes nothing; the answer's
        // media join reports it as it always has. An answer that arrives
        // while this prompt is still open SHARES it ([callMicrophoneProvider]):
        // a second concurrent platform request would read "denied".
        unawaited(_prepareOutgoing(join.callId));
        return ScheduledJoinResult.joined;

      case ScheduledJoinMode.joined:
        if (ringingForIt) {
          await accept();
          return ScheduledJoinResult.joined;
        }
        if (state.isPresent && !_isOver) return ScheduledJoinResult.busy;
        if (state.isPresent) await _teardownMedia();
        if (!_alive) return ScheduledJoinResult.unavailable;
        state = CallUiState(
          phase: CallUiPhase.connecting,
          direction: CallDirection.incoming,
          callId: join.callId,
          conversationId: join.conversationId,
          peerLabel: peerLabel,
          isGroup: isGroup,
          canSwitchSpeaker: _audio?.canSwitch ?? false,
          speakerPreferred: _audio?.speakerPreferred ?? false,
        );
        try {
          await calls.accept(callId: join.callId);
        } catch (error) {
          if (!_alive) return ScheduledJoinResult.unavailable;
          state = state.copyWith(phase: CallUiPhase.failed, failure: _classify(error));
          return ScheduledJoinResult.joined;
        }
        if (!_alive || state.phase != CallUiPhase.connecting) {
          return ScheduledJoinResult.joined;
        }
        await _joinMedia(join.callId);
        return ScheduledJoinResult.joined;
    }
  }

  ScheduledJoinResult _classifyScheduledJoin(Object error) {
    if (error is! AppError) return ScheduledJoinResult.network;
    switch (error.code) {
      case ScheduledCallCodes.notJoinable:
        return ScheduledJoinResult.notJoinable;
      case ScheduledCallCodes.parentCannotStartGroupCall:
        return ScheduledJoinResult.waitingForHost;
      case ScheduledCallCodes.notFound:
        return ScheduledJoinResult.notAllowed;
    }
    return _classify(error) == CallUiFailure.network
        ? ScheduledJoinResult.network
        : ScheduledJoinResult.notAllowed;
  }

  // ---------------------------------------------------------------- incoming

  /// Answer a ringing call.
  Future<void> accept() async {
    final calls = _calls;
    final callId = state.callId;
    if (calls == null || callId == null) return;
    if (state.phase != CallUiPhase.incomingRinging) return;

    state = state.copyWith(phase: CallUiPhase.connecting, clearFailure: true);
    try {
      await calls.accept(callId: callId);
    } catch (error) {
      if (!_alive) return;
      // THE SYSTEM SCREEN CANNOT STAY UP ON A FAILED ANSWER (W8-W3). The
      // in-app screen offers a retry and is the place for one; CallKit has no
      // such affordance, so a call it can no longer do anything with must come
      // off it either way. An already-ended call is the server's 409 -- the W6
      // contract, not an inference here.
      _dismissNative(
        callId,
        _alreadyOver(error is AppError ? error.code : null)
            ? CallDismissReason.remoteEnded
            : CallDismissReason.failed,
      );
      state = state.copyWith(phase: CallUiPhase.failed, failure: _classify(error));
      return;
    }
    if (!_alive || state.phase != CallUiPhase.connecting) return;
    await _joinMedia(callId);
  }

  /// Refuse a ringing call.
  ///
  /// A 200 here is the server telling us the call is over: W6 makes decline the
  /// terminal transition, `ended` with `outcome = declined`, unconditionally —
  /// group calls included. So this is terminal locally too, and the
  /// `call.declined` / `call.ended` pair that follows settles onto the same
  /// state instead of doing it again.
  Future<void> decline() async {
    final calls = _calls;
    final callId = state.callId;
    if (calls == null || callId == null) return;
    if (state.phase != CallUiPhase.incomingRinging) return;

    try {
      await calls.decline(callId: callId);
      if (!_alive) return;
      _goTerminal(outcome: CallOutcome.declined);
    } catch (error) {
      if (!_alive) return;
      // A call that has already ended is not an error worth a red screen: the
      // refusal is moot because the call is over either way.
      if (error is AppError && _alreadyOver(error.code)) {
        _goTerminal(outcome: null);
        return;
      }
      state = state.copyWith(phase: CallUiPhase.failed, failure: _classify(error));
    }
  }

  // ------------------------------------------------------------------ in-call

  /// Hang up.
  ///
  /// The OUTCOME IS NOT DECIDED HERE. A successful `POST /calls/:id/end` is the
  /// server telling us the call is terminal, so the screen may close — but
  /// whether history will read `answered` or `missed` is derived server-side from
  /// `answered_at`, and this leaves [CallUiState.outcome] null until `call.ended`
  /// says which. Choosing one here is exactly the "client writes history" defect
  /// W6 removed from the HTTP surface.
  Future<void> hangUp() async {
    final calls = _calls;
    final callId = state.callId;
    if (calls == null || callId == null || state.isTerminal) return;

    try {
      await calls.end(callId: callId);
    } catch (error) {
      if (!_alive) return;
      if (!(error is AppError && _alreadyOver(error.code))) {
        // Ending is cleanup; a failure to reach the server must not strand the
        // user in a call screen they cannot leave. The call may still be live on
        // the server, and its own `call.ended` will arrive when it ends.
        state = state.copyWith(phase: CallUiPhase.failed, failure: _classify(error), holdsCall: true);
        return;
      }
    }
    if (!_alive) return;
    _goTerminal(outcome: null);
  }

  /// Mute or unmute this device's microphone.
  Future<void> toggleMute() async {
    final media = _media;
    if (media == null || !state.isConnectedish) return;
    state.microphoneMuted ? await media.unmute() : await media.mute();
  }

  /// Move audio between the earpiece and the loudspeaker.
  Future<void> toggleSpeaker() async {
    final audio = _audio;
    if (audio == null || !audio.canSwitch) return;
    final next = !state.speakerPreferred;
    await audio.setSpeakerPreferred(next);
    if (!_alive) return;
    state = state.copyWith(speakerPreferred: audio.speakerPreferred);
  }

  /// Retry after a failure, from the beginning.
  ///
  /// A failed call is not resumed: the call it belonged to may be long gone, and
  /// rejoining a room for it would be the client deciding a dead call is alive.
  /// This starts a NEW call in the same conversation, which is what the user
  /// pressing "Try again" means.
  Future<void> retry() async {
    if (state.phase != CallUiPhase.failed) return;
    final conversationId = state.conversationId;
    final peerLabel = state.peerLabel;
    if (conversationId == null) return;

    await _teardownMedia();
    if (!_alive) return;
    _finishOngoing();
    final isGroup = state.isGroup;
    state = CallUiState(canSwitchSpeaker: _audio?.canSwitch ?? false);
    await start(
      conversationId: conversationId,
      peerLabel: peerLabel ?? '',
      isGroup: isGroup,
    );
  }

  /// "Call again" after a call that is over: a NEW call in the same
  /// conversation, which the server authorizes like any other.
  ///
  /// Only from [CallUiPhase.ended]. A failed call may still exist on the server,
  /// and that one is hung up or retried, never replaced by a second.
  Future<void> callAgain() async {
    if (state.phase != CallUiPhase.ended) return;
    final conversationId = state.conversationId;
    if (conversationId == null) return;
    final peerLabel = state.peerLabel ?? '';
    final isGroup = state.isGroup;

    await _teardownMedia();
    if (!_alive) return;
    state = CallUiState(canSwitchSpeaker: _audio?.canSwitch ?? false);
    await start(
      conversationId: conversationId,
      peerLabel: peerLabel,
      isGroup: isGroup,
    );
  }

  /// Leave the terminal screen and return to idle.
  ///
  /// A FAILED call may still hold its media (a hang-up that never reached the
  /// server, while live): it never passed through [_goTerminal], so the
  /// microphone would keep sending with no screen and no notification. It is
  /// released here. For an ended call this is a no-op -- already torn down.
  void dismiss() {
    if (!state.isTerminal) return;
    _rejoiner.stop();
    unawaited(_teardownMedia());
    _finishOngoing();
    state = CallUiState(canSwitchSpeaker: _audio?.canSwitch ?? false);
  }

  // ------------------------------------------------------------ server events

  void _onServerEvent(CallEvent event) {
    switch (event) {
      case CallIncoming(
          :final callId,
          :final isGroup,
          :final initiatorName,
          :final initiatorRole,
          :final initiatorOfficialAcademy,
          :final initiatorVerified,
          :final conversationId,
        ):
        // One call at a time. `screens/call.md` §7: a second call arriving during
        // a call is declined with a missed entry — there is no call waiting in
        // MVP — and the SERVER records that, so this simply does not present it.
        //
        // But a FINISHED call is not a call: a screen that only says how the
        // last one ended gives way to the new ring instead of silently
        // swallowing it. Anything that may still exist on the server (a failure
        // with a callId included) is never interrupted.
        // A ring for ANOTHER call replaces a stale unanswered ring: the old one can only be a ring whose
        // end was never delivered, and keeping it would swallow this call.
        final staleRing = state.phase == CallUiPhase.incomingRinging && state.callId != callId;
        callDiag('dart.socket_call.incoming', callId: callId, name: initiatorName, role: initiatorRole, academy: initiatorOfficialAcademy, group: isGroup, note: 'phase=${state.phase.name} haveState=${state.isPresent}'); // CALLDIAG
        // THE NATIVE REPORT CAME FIRST (a cold wake, or a tap on the notification): the call is already on screen as a
        // placeholder with NO identity -- the push carries none, by the privacy rule. This event is the same call's
        // identity arriving, so it FILLS the placeholder in instead of being dropped as "a second call". Without this the
        // incoming screen of exactly those calls never knew who was calling, nor whether it was the academy.
        final placeholder = state.phase == CallUiPhase.incomingRinging &&
            state.callId == callId &&
            (state.peerLabel == null || state.peerLabel!.isEmpty);
        if (placeholder) {
          callDiag('dart.socket_call.incoming', callId: callId, note: 'FILLED the native placeholder'); // CALLDIAG
          state = state.copyWith(
            conversationId: conversationId,
            peerLabel: initiatorName,
            peerRole: initiatorRole,
            peerOfficialAcademy: initiatorOfficialAcademy,
            peerVerified: initiatorVerified,
            isGroup: isGroup,
            direction: CallDirection.incoming,
          );
          return;
        }
        if (state.isPresent && !_isOver && !staleRing) {
          callDiag('dart.socket_call.incoming', callId: callId, note: 'IGNORED: a call is already present'); // CALLDIAG
          return;
        }
        if (state.isPresent) unawaited(_teardownMedia());
        state = CallUiState(
          phase: CallUiPhase.incomingRinging,
          direction: CallDirection.incoming,
          callId: callId,
          conversationId: conversationId,
          peerLabel: initiatorName,
          peerRole: initiatorRole,
          peerOfficialAcademy: initiatorOfficialAcademy,
          peerVerified: initiatorVerified,
          isGroup: isGroup,
          canSwitchSpeaker: _audio?.canSwitch ?? false,
          speakerPreferred: _audio?.speakerPreferred ?? false,
        );

      case CallAccepted(:final callId):
        if (callId != state.callId) return;

        // THE CALLER'S CUE TO JOIN MEDIA, and phase is what identifies it as ours
        // to act on rather than an actor-id comparison: the account id is not the
        // actor id (W3), and comparing them would be exactly the identity
        // conflation W3 refused. Only a device that is still ringing an outgoing
        // call joins here; the answering device already joined in `accept()`.
        if (state.phase == CallUiPhase.outgoingRinging) {
          state = state.copyWith(phase: CallUiPhase.connecting);
          unawaited(_joinMedia(callId));
          return;
        }

        // ANOTHER OF THIS ACCOUNT'S DEVICES ANSWERED (W8-W3).
        //
        // Still ringing here means it was answered somewhere else -- this
        // device's own accept() would have left `incomingRinging` already. The
        // call is now ACTIVE, so `call.ended` is NOT coming, and without this a
        // second phone rings on after the first one picked up.
        //
        // Server-driven, not inferred: `call.accepted` is the server's word,
        // delivered to this actor's room by W8-W0b. Nothing is timed and
        // nothing is guessed.
        if (state.phase == CallUiPhase.incomingRinging) {
          _dismissNative(callId, CallDismissReason.answeredElsewhere);
          _goTerminal(outcome: CallOutcome.answered, authoritative: true);
        }

      case CallDeclined(:final callId):
        if (callId != state.callId) return;
        _goTerminal(outcome: CallOutcome.declined);

      case CallEnded(:final callId, :final outcome, :final duration, :final reason):
        if (callId != state.callId) return;
        // The authority on the outcome, even for a state it did not create.
        _goTerminal(outcome: outcome, duration: duration, reason: reason, authoritative: true);

      case CallInterrupted(:final callId, :final until):
        // CHATSCHED-013: shown ("waiting for them to reconnect"), never acted
        // on: the server keeps the deadline and sends `call.ended` at it.
        if (callId != state.callId || state.isTerminal) return;
        state = state.copyWith(interruptedUntil: until);

      case CallResumed(:final callId):
        if (callId != state.callId || state.isTerminal) return;
        state = state.copyWith(clearInterrupted: true);

      case CallParticipantLeft(:final callId, :final actorId, :final reason):
        // Presence never ends a call (see the class note). The one exception
        // is the SERVER's word that it took THIS participant off a lesson call
        // (OA-12): the call goes on for the others, and is over here -- with
        // the reason, so the person reads why and not "connection lost".
        if (callId != state.callId || state.isTerminal) return;
        if (reason != CallParticipantLeftReason.oneLearnerLesson) return;
        final me = ref.read(viewerActorIdProvider)?.call();
        if (me == null || me.isEmpty || actorId != me) return;
        _goTerminal(outcome: state.outcome, reason: CallEndReason.oneLearnerLesson, authoritative: true);
    }
  }

  // ------------------------------------------------------------ native calls

  /// An action from the system call screen (W8-W3).
  ///
  /// EVERY ONE OF THESE IS FORWARDED, never acted on locally. Answer becomes
  /// the same `POST /calls/:id/accept` the in-app button sends; decline and end
  /// likewise. The server re-runs the full authorization chain and remains the
  /// only thing that decides what a call is doing, so a native tap cannot move
  /// a call by itself and a forged one cannot move it at all.
  void _onNativeAction(NativeCallAction action) {
    if (!_alive) return;
    callDiag('dart.native_action', callId: action.callId, note: '${action.kind.name} conv=${action.conversationId ?? '-'}'); // CALLDIAG

    switch (action.kind) {
      case NativeCallActionKind.incoming:
        // A VoIP push was reported to CallKit before this engine existed. The
        // realtime `call.incoming` is the authority and usually arrives too,
        // so this only fills the gap when the socket is not up yet.
        //
        // NO PEER NAME. The push payload carries none (B-3 is a separate
        // authorization), and inventing one here would put a guess on a lock
        // screen. The realtime event supersedes this state when it lands.
        //
        // CallKit now owns the ring: the in-app one stays off for this call.
        _ring?.systemPresents(action.callId);
        final staleNativeRing = state.phase == CallUiPhase.incomingRinging && state.callId != action.callId;
        if (state.isPresent && !_isOver && !staleNativeRing) return;
        state = CallUiState(
          phase: CallUiPhase.incomingRinging,
          callId: action.callId,
          conversationId: action.conversationId,
          isGroup: false,
          canSwitchSpeaker: _audio?.canSwitch ?? false,
          speakerPreferred: _audio?.speakerPreferred ?? false,
        );

      case NativeCallActionKind.answer:
        if (action.callId != state.callId) return;
        unawaited(accept());

      case NativeCallActionKind.decline:
        if (action.callId != state.callId) return;
        unawaited(decline());

      case NativeCallActionKind.end:
        if (action.callId != state.callId) return;
        // CallKit HAS ONE END ACTION for both "refuse this ringing call" and
        // "hang up this one", and those are different server operations --
        // decline writes outcome `declined`, end on a ringing call writes
        // `missed`. The phase decides, and the phase came from the server.
        //
        // Deciding it HERE is what keeps the native side stateless: it would
        // otherwise have to remember whether this call had been answered,
        // which is the first step towards a second lifecycle.
        if (state.phase == CallUiPhase.incomingRinging) {
          unawaited(decline());
        } else {
          unawaited(hangUp());
        }
    }
  }

  /// Ask the native layer to take one call off the system screen, once.
  ///
  /// Idempotent by callId: `_goTerminal` is reachable from several directions
  /// and an already-dismissed call must not be dismissed again. The native side
  /// tolerates a repeat anyway -- this keeps the channel quiet rather than
  /// relying on that.
  void _dismissNative(String callId, CallDismissReason reason) {
    if (!_dismissed.add(callId)) return;
    unawaited(_native?.dismiss(callId: callId, reason: reason));
  }

  /// The controller is being torn down (sign-out, or a session or socket
  /// rebuild) with a call possibly still on screen. The room is dropped, so the
  /// native side must let go too: the ongoing-call service stops and Android
  /// stops showing the app over the lock screen. A call already ended has had
  /// both sent by [_goTerminal]; `_ongoing` and `_dismissed` keep this from
  /// sending them twice.
  void _releaseNative() {
    for (final callId in _ongoing) {
      unawaited(_native?.callFinished(callId: callId));
    }
    _ongoing.clear();
    final last = _lastState;
    final callId = last?.callId;
    if (callId != null && last!.phase != CallUiPhase.ended) {
      _dismissNative(callId, CallDismissReason.failed);
    }
    _lastState = null;
  }

  /// The one way into a terminal state.
  ///
  /// Called by every terminal path — our own decline, our own hang-up,
  /// `call.declined`, `call.ended` — and safe from all of them in any order.
  void _goTerminal({
    required CallOutcome? outcome,
    Duration? duration,
    CallEndReason? reason,
    bool authoritative = false,
  }) {
    _rejoiner.stop();
    if (state.phase == CallUiPhase.ended) {
      // Already terminal: no second navigation and no second teardown. An
      // authoritative event may still fill in what the server knows and we did
      // not — the outcome, the reason, and the duration it derived.
      if (authoritative) {
        state = state.copyWith(outcome: outcome, duration: duration, endReason: reason);
      }
      return;
    }

    // THE SYSTEM SCREEN COMES DOWN HERE, on the one terminal path, so every
    // route to terminal -- our decline, our hang-up, `call.declined`,
    // `call.ended`, the ring timeout -- takes it down exactly once.
    final callId = state.callId;
    if (callId != null && _ongoing.remove(callId)) {
      unawaited(_native?.callFinished(callId: callId));
    }
    if (callId != null) {
      _dismissNative(
        callId,
        outcome == CallOutcome.declined
            ? CallDismissReason.declined
            : CallDismissReason.remoteEnded,
      );
    }

    state = state.copyWith(
      phase: CallUiPhase.ended,
      outcome: outcome,
      duration: duration,
      endReason: reason,
      clearFailure: true,
      clearInterrupted: true,
    );
    unawaited(_teardownMedia());
  }

  // -------------------------------------------------------------------- media

  Future<void> _joinMedia(String callId) async {
    if (_media != null) return;

    final media = ref.read(callMediaClientFactoryProvider)();
    _media = media;
    _leavingMedia = false;
    _mediaSub = media.snapshots.listen(_onMediaSnapshot);
    // S-06: from here the microphone is in a call; Android keeps it alive in the
    // background. LR-74: only once the microphone is GRANTED -- Android 14+
    // refuses a microphone foreground service without RECORD_AUDIO, and the
    // refusal would leave the whole call with no service at all. W4 asks
    // before it joins anything, and tells us here the moment it is granted.
    await media.connect(
      callId: callId,
      onMicrophoneGranted: () {
        if (!identical(_media, media)) return;
        _startOngoing(callId);
      },
    );
  }

  /// LR-74: the outgoing half of [_startOngoing] -- ask, and start only on a
  /// grant. A build without a microphone seam asks nothing and starts nothing.
  Future<void> _prepareOutgoing(String callId) async {
    final access = await _askMicrophone();
    if (access == MicrophoneAccess.granted) _startOngoing(callId);
  }

  /// The microphone question -- the SAME shared one the media client asks
  /// ([callMicrophoneProvider]), so the two never prompt at once.
  ///
  /// Null only when the permission provider itself cannot be built. The
  /// try/catch covers exactly that read and nothing else: an error from
  /// `ensure()` is not caught here (the `record` implementation never throws;
  /// it answers [MicrophoneAccess.unavailable] instead).
  Future<MicrophoneAccess?> _askMicrophone() async {
    final MicrophonePermission microphone;
    try {
      microphone = ref.read(callMicrophoneProvider);
    } catch (_) {
      return null;
    }
    return microphone.ensure();
  }

  /// S-06: start the ongoing-call presentation (Android: the foreground
  /// service with the MICROPHONE type) for [callId], once.
  ///
  /// Callers reach here only after the microphone was granted (LR-74). A call
  /// that ended, or was replaced, while the question was open is not started:
  /// its terminal path has already run, and nothing would ever stop it.
  void _startOngoing(String callId) {
    if (!_alive || state.isTerminal || state.callId != callId) return;
    if (_ongoing.add(callId)) {
      unawaited(_native?.callConnected(callId: callId, title: state.peerLabel ?? ''));
    }
  }

  /// Leaving a FAILED call's screen (dismiss, retry) takes its ongoing-call
  /// service down too. An ended call already did, in [_goTerminal]; a failed one
  /// (a hang-up that never reached the server, a media failure) never passes
  /// through there, and without this its notification would outlive the screen.
  void _finishOngoing() {
    for (final callId in _ongoing.toList()) {
      _ongoing.remove(callId);
      unawaited(_native?.callFinished(callId: callId));
    }
  }

  void _onMediaSnapshot(CallMediaSnapshot snapshot) {
    if (!_alive || state.isTerminal) return;

    // Mute travels with every snapshot, whatever the phase: it is orthogonal.
    var next = state.copyWith(
      microphoneMuted: snapshot.microphoneMuted,
      hasRemoteAudio: snapshot.hasRemoteAudio,
    );

    switch (snapshot.phase) {
      case CallMediaPhase.connecting:
      case CallMediaPhase.roomConnected:
      case CallMediaPhase.microphonePublishing:
        next = next.copyWith(
          phase: _rejoining ? CallUiPhase.reconnecting : CallUiPhase.connecting,
        );

      case CallMediaPhase.live:
        _rejoining = false;
        _rejoiner.stop();
        next = next.copyWith(phase: CallUiPhase.live, clearFailure: true);

      case CallMediaPhase.failed:
        final failure = snapshot.refusalCode == WireErrors.lessonOneLearner
            ? CallUiFailure.oneLearnerLesson
            : _classifyMedia(snapshot.failure);
        if (_rejoining && failure == CallUiFailure.oneLearnerLesson) {
          // OA-12: the server took this guardian off a lesson call (the media
          // dropped first) and refuses the rejoin for that reason. The call is
          // over HERE -- it goes on for the others -- and says why.
          _goTerminal(outcome: state.outcome, reason: CallEndReason.oneLearnerLesson, authoritative: true);
          return;
        }
        if (_rejoining && _rejoinFoundCallOver(snapshot)) {
          // CHATSCHED-013: the SERVER refused the rejoin because the call ended
          // while we were away (a phone offline past the grace never hears
          // `call.ended`). It says how (review 2 of #367): a hang-up while we
          // were away is a hang-up; connection lost only when it does not say.
          final detail = snapshot.refusalDetail ?? const {};
          final seconds = detail['durationSeconds'];
          _goTerminal(
            outcome: switch (detail['outcome']) {
              'answered' => CallOutcome.answered,
              'missed' => CallOutcome.missed,
              'declined' => CallOutcome.declined,
              _ => state.outcome,
            },
            duration: seconds is int && seconds >= 0 ? Duration(seconds: seconds) : null,
            reason: switch (detail['endReason']) {
              'hung_up' => CallEndReason.hungUp,
              'declined' => CallEndReason.declined,
              'ring_timeout' => CallEndReason.ringTimeout,
              _ => CallEndReason.connectionLost,
            },
            authoritative: true,
          );
          return;
        }
        if (_rejoining) {
          // Still inside the server's grace as far as we know -- and a token
          // request that never got an answer (offline, a timeout) says nothing
          // about the call (review of #367): try again.
          next = next.copyWith(phase: CallUiPhase.reconnecting, failure: CallUiFailure.network);
          state = next;
          _rejoiner.schedule();
          return;
        }
        next = next.copyWith(phase: CallUiPhase.failed, failure: failure);

      case CallMediaPhase.disconnected:
        if (_leavingMedia) return;
        // A DROP IS NOT AN ENDING. W4 does not retry — deliberately, so that no
        // second lifecycle lives in the media layer — so the retry is here: until
        // the media is back or the server ends the call (CHATSCHED-013).
        _rejoining = true;
        next = next.copyWith(
          phase: CallUiPhase.reconnecting,
          failure: _rejoiner.attempts == 0 ? null : CallUiFailure.network,
        );
        state = next;
        _rejoiner.schedule();
        return;

      case CallMediaPhase.idle:
      case CallMediaPhase.disconnecting:
        // Nothing to say. `disconnecting` is a step on the way out and the phase
        // we are already showing is the truthful one.
        break;
    }

    state = next;
  }

  /// Take the media down exactly once.
  Future<void> _teardownMedia() async {
    final media = _media;
    if (media == null) return;
    _leavingMedia = true;
    _media = null;
    await _mediaSub?.cancel();
    _mediaSub = null;
    // `disconnect` then `dispose` is safe: W4 guards the double release that
    // otherwise tore the SDK down on top of itself.
    await media.disconnect();
    await media.dispose();
  }

  // ------------------------------------------------------------ classification

  /// A server refusal, reduced to something a person can act on.
  ///
  /// The `COMM.*` code decides which of three sentences to show and is never
  /// rendered itself — `screens/call.md` §3 forbids a technical code on this
  /// screen.
  CallUiFailure _classify(Object error) {
    if (error is! AppError) return CallUiFailure.network;
    final code = error.code;
    if (code == WireErrors.lessonOneLearner) return CallUiFailure.oneLearnerLesson;
    if (code != null && _notAllowedCodes.contains(code)) {
      return CallUiFailure.notAllowed;
    }
    return switch (error.kind) {
      AppErrorKind.forbidden => CallUiFailure.notAllowed,
      AppErrorKind.unauthenticated => CallUiFailure.notAllowed,
      AppErrorKind.validation => CallUiFailure.notAllowed,
      _ => CallUiFailure.network,
    };
  }

  CallUiFailure _classifyMedia(CallMediaFailure? failure) {
    return switch (failure) {
      CallMediaFailure.microphonePermissionDenied ||
      CallMediaFailure.microphoneUnavailable =>
        CallUiFailure.microphone,
      CallMediaFailure.tokenUnavailable => CallUiFailure.notAllowed,
      CallMediaFailure.connectionFailed ||
      CallMediaFailure.publishFailed =>
        CallUiFailure.network,
      null => CallUiFailure.network,
    };
  }

  /// Only the server saying so ends a call we are rejoining: the call is over, or
  /// we are no longer in it. Anything else -- above all a request that never
  /// reached the server -- is a reason to try again, as Admin Web does.
  bool _rejoinFoundCallOver(CallMediaSnapshot snapshot) =>
      snapshot.failure == CallMediaFailure.tokenUnavailable &&
      (snapshot.refusalCode == WireErrors.callAlreadyEnded || snapshot.refusalCode == WireErrors.callParticipantLeft);

  bool _alreadyOver(String? code) =>
      code == WireErrors.callAlreadyEnded ||
      code == WireErrors.callNotFound ||
      code == WireErrors.callParticipantLeft ||
      code == WireErrors.callNotRinging ||
      code == WireErrors.callAlreadyDeclined;

  static const _notAllowedCodes = <String>{
    WireErrors.teacherParentNotAuthorized,
    WireErrors.br1TeacherParentDirect,
    WireErrors.notConversationMember,
    WireErrors.actorInactive,
    WireErrors.memberIsSilent,
    WireErrors.callNotAParticipant,
    WireErrors.callAlreadyEnded,
    WireErrors.callNotFound,
    WireErrors.callParticipantLeft,
    WireErrors.conversationArchived,
  };
}

/// The one call controller. Session-scoped, because [CallController.build]
/// watches the signed-in account.
final callControllerProvider =
    NotifierProvider<CallController, CallUiState>(CallController.new);
