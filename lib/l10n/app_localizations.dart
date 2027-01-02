import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:intl/intl.dart' as intl;

import 'app_localizations_ar.dart';
import 'app_localizations_en.dart';

// ignore_for_file: type=lint

/// Callers can lookup localized strings with an instance of L10n
/// returned by `L10n.of(context)`.
///
/// Applications need to include `L10n.delegate()` in their app's
/// `localizationDelegates` list, and the locales they support in the app's
/// `supportedLocales` list. For example:
///
/// ```dart
/// import 'l10n/app_localizations.dart';
///
/// return MaterialApp(
///   localizationsDelegates: L10n.localizationsDelegates,
///   supportedLocales: L10n.supportedLocales,
///   home: MyApplicationHome(),
/// );
/// ```
///
/// ## Update pubspec.yaml
///
/// Please make sure to update your pubspec.yaml to include the following
/// packages:
///
/// ```yaml
/// dependencies:
///   # Internationalization support.
///   flutter_localizations:
///     sdk: flutter
///   intl: any # Use the pinned version from flutter_localizations
///
///   # Rest of dependencies
/// ```
///
/// ## iOS Applications
///
/// iOS applications define key application metadata, including supported
/// locales, in an Info.plist file that is built into the application bundle.
/// To configure the locales supported by your app, you’ll need to edit this
/// file.
///
/// First, open your project’s ios/Runner.xcworkspace Xcode workspace file.
/// Then, in the Project Navigator, open the Info.plist file under the Runner
/// project’s Runner folder.
///
/// Next, select the Information Property List item, select Add Item from the
/// Editor menu, then select Localizations from the pop-up menu.
///
/// Select and expand the newly-created Localizations item then, for each
/// locale your application supports, add a new item and select the locale
/// you wish to add from the pop-up menu in the Value field. This list should
/// be consistent with the languages listed in the L10n.supportedLocales
/// property.
abstract class L10n {
  L10n(String locale)
    : localeName = intl.Intl.canonicalizedLocale(locale.toString());

  final String localeName;

  static L10n of(BuildContext context) {
    return Localizations.of<L10n>(context, L10n)!;
  }

  static const LocalizationsDelegate<L10n> delegate = _L10nDelegate();

  /// A list of this localizations delegate along with the default localizations
  /// delegates.
  ///
  /// Returns a list of localizations delegates containing this delegate along with
  /// GlobalMaterialLocalizations.delegate, GlobalCupertinoLocalizations.delegate,
  /// and GlobalWidgetsLocalizations.delegate.
  ///
  /// Additional delegates can be added by appending to this list in
  /// MaterialApp. This list does not have to be used at all if a custom list
  /// of delegates is preferred or required.
  static const List<LocalizationsDelegate<dynamic>> localizationsDelegates =
      <LocalizationsDelegate<dynamic>>[
        delegate,
        GlobalMaterialLocalizations.delegate,
        GlobalCupertinoLocalizations.delegate,
        GlobalWidgetsLocalizations.delegate,
      ];

  /// A list of this localizations delegate's supported locales.
  static const List<Locale> supportedLocales = <Locale>[
    Locale('ar'),
    Locale('en'),
  ];

  /// No description provided for @appName.
  ///
  /// In en, this message translates to:
  /// **'Jawwid'**
  String get appName;

  /// No description provided for @signInTitle.
  ///
  /// In en, this message translates to:
  /// **'Sign in to Jawwid'**
  String get signInTitle;

  /// No description provided for @signInSubtitle.
  ///
  /// In en, this message translates to:
  /// **'Your account is created by Jawwid. There is no public sign-up.'**
  String get signInSubtitle;

  /// No description provided for @usernameLabel.
  ///
  /// In en, this message translates to:
  /// **'Username'**
  String get usernameLabel;

  /// No description provided for @passwordLabel.
  ///
  /// In en, this message translates to:
  /// **'Password'**
  String get passwordLabel;

  /// No description provided for @signInAction.
  ///
  /// In en, this message translates to:
  /// **'Sign in'**
  String get signInAction;

  /// No description provided for @signInFailedCredentials.
  ///
  /// In en, this message translates to:
  /// **'That username or password is not correct.'**
  String get signInFailedCredentials;

  /// No description provided for @signInFailedDisabled.
  ///
  /// In en, this message translates to:
  /// **'This account is no longer active. Please contact Jawwid.'**
  String get signInFailedDisabled;

  /// No description provided for @signInFailedLocked.
  ///
  /// In en, this message translates to:
  /// **'Too many attempts. Try again in a few minutes.'**
  String get signInFailedLocked;

  /// No description provided for @signInFailedRoleUnsupported.
  ///
  /// In en, this message translates to:
  /// **'This account cannot sign in to the Jawwid app. Staff accounts use the Jawwid console.'**
  String get signInFailedRoleUnsupported;

  /// No description provided for @sessionExpiredTitle.
  ///
  /// In en, this message translates to:
  /// **'You have been signed out'**
  String get sessionExpiredTitle;

  /// No description provided for @sessionExpiredBody.
  ///
  /// In en, this message translates to:
  /// **'Your session ended. Please sign in again.'**
  String get sessionExpiredBody;

  /// No description provided for @sessionUnreachableBody.
  ///
  /// In en, this message translates to:
  /// **'Couldn\'t reach Jawwid to open your session. You\'re still signed in — check your connection and try again.'**
  String get sessionUnreachableBody;

  /// No description provided for @signOutAction.
  ///
  /// In en, this message translates to:
  /// **'Sign out'**
  String get signOutAction;

  /// No description provided for @signOutConfirm.
  ///
  /// In en, this message translates to:
  /// **'Sign out of Jawwid on this device?'**
  String get signOutConfirm;

  /// No description provided for @tabChats.
  ///
  /// In en, this message translates to:
  /// **'Chats'**
  String get tabChats;

  /// No description provided for @tabCalls.
  ///
  /// In en, this message translates to:
  /// **'Calls'**
  String get tabCalls;

  /// No description provided for @handledBy.
  ///
  /// In en, this message translates to:
  /// **'Handled by {name}'**
  String handledBy(String name);

  /// No description provided for @conversationsEmptyTitle.
  ///
  /// In en, this message translates to:
  /// **'No conversations yet'**
  String get conversationsEmptyTitle;

  /// No description provided for @conversationsEmptyBodyParent.
  ///
  /// In en, this message translates to:
  /// **'When Jawwid or your child\'s group sends a message, it will appear here.'**
  String get conversationsEmptyBodyParent;

  /// No description provided for @conversationsEmptyBodyTeacher.
  ///
  /// In en, this message translates to:
  /// **'Your assigned student groups will appear here.'**
  String get conversationsEmptyBodyTeacher;

  /// No description provided for @conversationsErrorTitle.
  ///
  /// In en, this message translates to:
  /// **'Could not load your chats'**
  String get conversationsErrorTitle;

  /// No description provided for @unreadCount.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 unread message} other{{count} unread messages}}'**
  String unreadCount(int count);

  /// No description provided for @muteAction.
  ///
  /// In en, this message translates to:
  /// **'Mute'**
  String get muteAction;

  /// No description provided for @unmuteAction.
  ///
  /// In en, this message translates to:
  /// **'Unmute'**
  String get unmuteAction;

  /// No description provided for @archiveAction.
  ///
  /// In en, this message translates to:
  /// **'Archive'**
  String get archiveAction;

  /// No description provided for @markUnreadAction.
  ///
  /// In en, this message translates to:
  /// **'Mark as unread'**
  String get markUnreadAction;

  /// No description provided for @markReadAction.
  ///
  /// In en, this message translates to:
  /// **'Mark as read'**
  String get markReadAction;

  /// No description provided for @markedUnreadLabel.
  ///
  /// In en, this message translates to:
  /// **'Marked as unread'**
  String get markedUnreadLabel;

  /// No description provided for @unarchiveAction.
  ///
  /// In en, this message translates to:
  /// **'Unarchive'**
  String get unarchiveAction;

  /// No description provided for @archivedLabel.
  ///
  /// In en, this message translates to:
  /// **'Archived'**
  String get archivedLabel;

  /// No description provided for @mutedLabel.
  ///
  /// In en, this message translates to:
  /// **'Muted'**
  String get mutedLabel;

  /// No description provided for @composerHint.
  ///
  /// In en, this message translates to:
  /// **'Message'**
  String get composerHint;

  /// No description provided for @composerSend.
  ///
  /// In en, this message translates to:
  /// **'Send'**
  String get composerSend;

  /// No description provided for @composerAttach.
  ///
  /// In en, this message translates to:
  /// **'Attach'**
  String get composerAttach;

  /// No description provided for @composerRecord.
  ///
  /// In en, this message translates to:
  /// **'Record a voice note'**
  String get composerRecord;

  /// No description provided for @composerRecording.
  ///
  /// In en, this message translates to:
  /// **'Recording'**
  String get composerRecording;

  /// No description provided for @composerSlideToCancel.
  ///
  /// In en, this message translates to:
  /// **'Slide to cancel'**
  String get composerSlideToCancel;

  /// No description provided for @composerReadOnly.
  ///
  /// In en, this message translates to:
  /// **'You can no longer send messages here.'**
  String get composerReadOnly;

  /// LD-12: COMM.CONTENT_NOT_ALLOWED on a text. Shown above the composer, which keeps the text.
  ///
  /// In en, this message translates to:
  /// **'This message has words that are not allowed here. Please change them and send it again.'**
  String get composerContentNotAllowed;

  /// No description provided for @voiceRecordingInProgress.
  ///
  /// In en, this message translates to:
  /// **'Recording a voice message'**
  String get voiceRecordingInProgress;

  /// No description provided for @voiceRecordingElapsed.
  ///
  /// In en, this message translates to:
  /// **'{duration} recorded'**
  String voiceRecordingElapsed(String duration);

  /// No description provided for @voiceStopRecording.
  ///
  /// In en, this message translates to:
  /// **'Stop recording'**
  String get voiceStopRecording;

  /// No description provided for @voiceDeleteRecording.
  ///
  /// In en, this message translates to:
  /// **'Delete recording'**
  String get voiceDeleteRecording;

  /// No description provided for @voiceReviewTitle.
  ///
  /// In en, this message translates to:
  /// **'Review your voice message'**
  String get voiceReviewTitle;

  /// No description provided for @voiceSendRecording.
  ///
  /// In en, this message translates to:
  /// **'Send voice message'**
  String get voiceSendRecording;

  /// No description provided for @voicePlay.
  ///
  /// In en, this message translates to:
  /// **'Play'**
  String get voicePlay;

  /// No description provided for @voicePause.
  ///
  /// In en, this message translates to:
  /// **'Pause'**
  String get voicePause;

  /// No description provided for @voiceReplay.
  ///
  /// In en, this message translates to:
  /// **'Play again'**
  String get voiceReplay;

  /// No description provided for @voiceMessageLabel.
  ///
  /// In en, this message translates to:
  /// **'Voice message'**
  String get voiceMessageLabel;

  /// No description provided for @voiceMessageDuration.
  ///
  /// In en, this message translates to:
  /// **'Voice message, {duration}'**
  String voiceMessageDuration(String duration);

  /// No description provided for @voiceLoading.
  ///
  /// In en, this message translates to:
  /// **'Loading audio…'**
  String get voiceLoading;

  /// No description provided for @voicePlaybackFailed.
  ///
  /// In en, this message translates to:
  /// **'This voice message could not be played.'**
  String get voicePlaybackFailed;

  /// No description provided for @voiceUploading.
  ///
  /// In en, this message translates to:
  /// **'Sending voice message'**
  String get voiceUploading;

  /// No description provided for @voicePermissionDeniedTitle.
  ///
  /// In en, this message translates to:
  /// **'Microphone access is off'**
  String get voicePermissionDeniedTitle;

  /// No description provided for @voicePermissionDeniedBody.
  ///
  /// In en, this message translates to:
  /// **'Allow microphone access in your device settings to record a voice message.'**
  String get voicePermissionDeniedBody;

  /// No description provided for @voiceUnsupported.
  ///
  /// In en, this message translates to:
  /// **'This device cannot record voice messages.'**
  String get voiceUnsupported;

  /// No description provided for @voiceHoldToRecord.
  ///
  /// In en, this message translates to:
  /// **'Hold the microphone to record a voice message'**
  String get voiceHoldToRecord;

  /// No description provided for @voiceSlideToCancel.
  ///
  /// In en, this message translates to:
  /// **'Slide to cancel'**
  String get voiceSlideToCancel;

  /// No description provided for @voiceTooShort.
  ///
  /// In en, this message translates to:
  /// **'Hold longer to record a voice message.'**
  String get voiceTooShort;

  /// No description provided for @voiceRecordingFailed.
  ///
  /// In en, this message translates to:
  /// **'The recording could not be completed. Please try again.'**
  String get voiceRecordingFailed;

  /// No description provided for @messageStateSending.
  ///
  /// In en, this message translates to:
  /// **'Sending'**
  String get messageStateSending;

  /// No description provided for @messageStateSent.
  ///
  /// In en, this message translates to:
  /// **'Sent'**
  String get messageStateSent;

  /// No description provided for @messageStateDelivered.
  ///
  /// In en, this message translates to:
  /// **'Delivered'**
  String get messageStateDelivered;

  /// No description provided for @messageStateRead.
  ///
  /// In en, this message translates to:
  /// **'Read'**
  String get messageStateRead;

  /// No description provided for @messageStateFailed.
  ///
  /// In en, this message translates to:
  /// **'Not sent'**
  String get messageStateFailed;

  /// LD-12: COMM.CONTENT_NOT_ALLOWED on a photo, video, voice note or file; the bubble offers Discard, not Retry.
  ///
  /// In en, this message translates to:
  /// **'Not sent: the caption has words that are not allowed'**
  String get messageContentNotAllowed;

  /// No description provided for @messageStatePendingApproval.
  ///
  /// In en, this message translates to:
  /// **'Pending approval'**
  String get messageStatePendingApproval;

  /// No description provided for @messageStateRejected.
  ///
  /// In en, this message translates to:
  /// **'Not approved'**
  String get messageStateRejected;

  /// No description provided for @messageRejectedReason.
  ///
  /// In en, this message translates to:
  /// **'Not approved: {reason}'**
  String messageRejectedReason(String reason);

  /// No description provided for @messageDeleted.
  ///
  /// In en, this message translates to:
  /// **'This message was deleted'**
  String get messageDeleted;

  /// No description provided for @messageRetry.
  ///
  /// In en, this message translates to:
  /// **'Retry'**
  String get messageRetry;

  /// No description provided for @messageDiscard.
  ///
  /// In en, this message translates to:
  /// **'Discard'**
  String get messageDiscard;

  /// No description provided for @messageQueuedOffline.
  ///
  /// In en, this message translates to:
  /// **'Waiting for a connection'**
  String get messageQueuedOffline;

  /// No description provided for @replyAction.
  ///
  /// In en, this message translates to:
  /// **'Reply'**
  String get replyAction;

  /// No description provided for @replyingTo.
  ///
  /// In en, this message translates to:
  /// **'Replying to {name}'**
  String replyingTo(String name);

  /// No description provided for @reactAction.
  ///
  /// In en, this message translates to:
  /// **'React'**
  String get reactAction;

  /// No description provided for @copyAction.
  ///
  /// In en, this message translates to:
  /// **'Copy'**
  String get copyAction;

  /// No description provided for @typingSingle.
  ///
  /// In en, this message translates to:
  /// **'{name} is typing…'**
  String typingSingle(String name);

  /// No description provided for @typingMany.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, one{{count} person is typing…} other{{count} people are typing…}}'**
  String typingMany(int count);

  /// No description provided for @loadingOlder.
  ///
  /// In en, this message translates to:
  /// **'Loading earlier messages…'**
  String get loadingOlder;

  /// No description provided for @loadOlderFailed.
  ///
  /// In en, this message translates to:
  /// **'Could not load earlier messages.'**
  String get loadOlderFailed;

  /// No description provided for @messagesEmptyTitle.
  ///
  /// In en, this message translates to:
  /// **'No messages yet'**
  String get messagesEmptyTitle;

  /// No description provided for @messagesEmptyBody.
  ///
  /// In en, this message translates to:
  /// **'Say hello to start the conversation.'**
  String get messagesEmptyBody;

  /// No description provided for @groupMembersTitle.
  ///
  /// In en, this message translates to:
  /// **'Members'**
  String get groupMembersTitle;

  /// No description provided for @groupMemberRoleParent.
  ///
  /// In en, this message translates to:
  /// **'Parent'**
  String get groupMemberRoleParent;

  /// No description provided for @groupMemberRoleTeacher.
  ///
  /// In en, this message translates to:
  /// **'Teacher'**
  String get groupMemberRoleTeacher;

  /// No description provided for @groupMemberRoleAdmin.
  ///
  /// In en, this message translates to:
  /// **'Jawwid'**
  String get groupMemberRoleAdmin;

  /// No description provided for @groupApprovalNotice.
  ///
  /// In en, this message translates to:
  /// **'Messages here are reviewed by Jawwid before everyone sees them.'**
  String get groupApprovalNotice;

  /// No description provided for @callVoice.
  ///
  /// In en, this message translates to:
  /// **'Voice call'**
  String get callVoice;

  /// No description provided for @callGroup.
  ///
  /// In en, this message translates to:
  /// **'Group call'**
  String get callGroup;

  /// No description provided for @callIncoming.
  ///
  /// In en, this message translates to:
  /// **'Incoming call'**
  String get callIncoming;

  /// No description provided for @callConnecting.
  ///
  /// In en, this message translates to:
  /// **'Connecting…'**
  String get callConnecting;

  /// No description provided for @callReconnecting.
  ///
  /// In en, this message translates to:
  /// **'Reconnecting…'**
  String get callReconnecting;

  /// CHATSCHED-013: in a call, the other side dropped; the call ends after 60 s unless they come back.
  ///
  /// In en, this message translates to:
  /// **'Connection lost. Waiting for them to reconnect…'**
  String get callWaitingForReconnect;

  /// CHATSCHED-013: the call ended because a participant dropped and did not reconnect within 60 s.
  ///
  /// In en, this message translates to:
  /// **'Call ended: the connection was lost'**
  String get callEndedConnectionLost;

  /// CHATSCHED-013: in call history and the chat's call card, beside the outcome.
  ///
  /// In en, this message translates to:
  /// **'Connection lost'**
  String get callHistoryConnectionLost;

  /// No description provided for @callAccept.
  ///
  /// In en, this message translates to:
  /// **'Accept'**
  String get callAccept;

  /// No description provided for @callDecline.
  ///
  /// In en, this message translates to:
  /// **'Decline'**
  String get callDecline;

  /// No description provided for @callEnd.
  ///
  /// In en, this message translates to:
  /// **'End'**
  String get callEnd;

  /// No description provided for @callMute.
  ///
  /// In en, this message translates to:
  /// **'Mute'**
  String get callMute;

  /// No description provided for @callUnmute.
  ///
  /// In en, this message translates to:
  /// **'Unmute'**
  String get callUnmute;

  /// No description provided for @callSpeaker.
  ///
  /// In en, this message translates to:
  /// **'Speaker'**
  String get callSpeaker;

  /// No description provided for @callHistoryTitle.
  ///
  /// In en, this message translates to:
  /// **'Calls'**
  String get callHistoryTitle;

  /// No description provided for @callHistoryEmpty.
  ///
  /// In en, this message translates to:
  /// **'No calls yet'**
  String get callHistoryEmpty;

  /// No description provided for @callOutcomeAnswered.
  ///
  /// In en, this message translates to:
  /// **'Answered'**
  String get callOutcomeAnswered;

  /// No description provided for @callOutcomeMissed.
  ///
  /// In en, this message translates to:
  /// **'Missed'**
  String get callOutcomeMissed;

  /// No description provided for @callOutcomeDeclined.
  ///
  /// In en, this message translates to:
  /// **'Declined'**
  String get callOutcomeDeclined;

  /// No description provided for @callOutcomeInProgress.
  ///
  /// In en, this message translates to:
  /// **'In progress'**
  String get callOutcomeInProgress;

  /// No description provided for @callDuration.
  ///
  /// In en, this message translates to:
  /// **'{minutes}m {seconds}s'**
  String callDuration(int minutes, int seconds);

  /// No description provided for @callFailedMicrophone.
  ///
  /// In en, this message translates to:
  /// **'Jawwid needs microphone access to make calls.'**
  String get callFailedMicrophone;

  /// No description provided for @callFailedNotAllowed.
  ///
  /// In en, this message translates to:
  /// **'This call is not available.'**
  String get callFailedNotAllowed;

  /// No description provided for @callFailedOneLearnerLesson.
  ///
  /// In en, this message translates to:
  /// **'This lesson is for one student. Every other child has their own lesson.'**
  String get callFailedOneLearnerLesson;

  /// No description provided for @callFailedOneLearnerLessonStart.
  ///
  /// In en, this message translates to:
  /// **'During a lesson, a call is for one student only.'**
  String get callFailedOneLearnerLessonStart;

  /// No description provided for @callFailedNetwork.
  ///
  /// In en, this message translates to:
  /// **'The call could not connect. Check your connection and try again.'**
  String get callFailedNetwork;

  /// No description provided for @callOutgoing.
  ///
  /// In en, this message translates to:
  /// **'Calling…'**
  String get callOutgoing;

  /// No description provided for @callEnded.
  ///
  /// In en, this message translates to:
  /// **'Call ended'**
  String get callEnded;

  /// No description provided for @callSendMessageInstead.
  ///
  /// In en, this message translates to:
  /// **'Send a message instead'**
  String get callSendMessageInstead;

  /// No description provided for @callNoAnswer.
  ///
  /// In en, this message translates to:
  /// **'No answer'**
  String get callNoAnswer;

  /// No description provided for @callMissedIncoming.
  ///
  /// In en, this message translates to:
  /// **'Missed call'**
  String get callMissedIncoming;

  /// No description provided for @callAgain.
  ///
  /// In en, this message translates to:
  /// **'Call again'**
  String get callAgain;

  /// No description provided for @callRecordVoice.
  ///
  /// In en, this message translates to:
  /// **'Record voice message'**
  String get callRecordVoice;

  /// No description provided for @callMessage.
  ///
  /// In en, this message translates to:
  /// **'Message'**
  String get callMessage;

  /// The state line of a ringing call, before the animated dots.
  ///
  /// In en, this message translates to:
  /// **'Incoming voice call'**
  String get callIncomingVoice;

  /// The academy's name on a call from its official account. English in every locale, by decision (2026-12-09).
  ///
  /// In en, this message translates to:
  /// **'Jawwid Academy'**
  String get callAcademyName;

  /// No description provided for @callVerifiedLabel.
  ///
  /// In en, this message translates to:
  /// **'Official academy account'**
  String get callVerifiedLabel;

  /// No description provided for @callVerifiedExplain.
  ///
  /// In en, this message translates to:
  /// **'This is the official academy account, verified by the academy itself.'**
  String get callVerifiedExplain;

  /// No description provided for @callRoleSupervisor.
  ///
  /// In en, this message translates to:
  /// **'Supervisor'**
  String get callRoleSupervisor;

  /// No description provided for @callRoleManager.
  ///
  /// In en, this message translates to:
  /// **'Manager'**
  String get callRoleManager;

  /// No description provided for @callRoleTeacher.
  ///
  /// In en, this message translates to:
  /// **'Teacher'**
  String get callRoleTeacher;

  /// No description provided for @notificationsTitle.
  ///
  /// In en, this message translates to:
  /// **'Updates'**
  String get notificationsTitle;

  /// No description provided for @notificationsEmpty.
  ///
  /// In en, this message translates to:
  /// **'You are all caught up'**
  String get notificationsEmpty;

  /// No description provided for @notificationPermissionTitle.
  ///
  /// In en, this message translates to:
  /// **'Turn on notifications'**
  String get notificationPermissionTitle;

  /// No description provided for @notificationPermissionBody.
  ///
  /// In en, this message translates to:
  /// **'Notifications are how messages and calls from your teacher reach you in Jawwid. Tap Continue, then allow them on the next screen.'**
  String get notificationPermissionBody;

  /// No description provided for @notificationPermissionAction.
  ///
  /// In en, this message translates to:
  /// **'Open settings'**
  String get notificationPermissionAction;

  /// No description provided for @profileTitle.
  ///
  /// In en, this message translates to:
  /// **'Profile'**
  String get profileTitle;

  /// No description provided for @settingsTitle.
  ///
  /// In en, this message translates to:
  /// **'Settings'**
  String get settingsTitle;

  /// No description provided for @settingsLanguage.
  ///
  /// In en, this message translates to:
  /// **'Language'**
  String get settingsLanguage;

  /// No description provided for @settingsAppearance.
  ///
  /// In en, this message translates to:
  /// **'Appearance'**
  String get settingsAppearance;

  /// No description provided for @settingsAppearanceAuto.
  ///
  /// In en, this message translates to:
  /// **'Auto'**
  String get settingsAppearanceAuto;

  /// No description provided for @settingsAppearanceLight.
  ///
  /// In en, this message translates to:
  /// **'Light'**
  String get settingsAppearanceLight;

  /// No description provided for @settingsAppearanceDark.
  ///
  /// In en, this message translates to:
  /// **'Dark'**
  String get settingsAppearanceDark;

  /// No description provided for @settingsLanguageArabic.
  ///
  /// In en, this message translates to:
  /// **'العربية'**
  String get settingsLanguageArabic;

  /// No description provided for @settingsLanguageEnglish.
  ///
  /// In en, this message translates to:
  /// **'English'**
  String get settingsLanguageEnglish;

  /// No description provided for @settingsLanguageSystem.
  ///
  /// In en, this message translates to:
  /// **'Automatic (account language, then phone)'**
  String get settingsLanguageSystem;

  /// No description provided for @settingsNotifications.
  ///
  /// In en, this message translates to:
  /// **'Notifications'**
  String get settingsNotifications;

  /// No description provided for @settingsDevices.
  ///
  /// In en, this message translates to:
  /// **'Devices & sessions'**
  String get settingsDevices;

  /// No description provided for @devicesThisDevice.
  ///
  /// In en, this message translates to:
  /// **'This device'**
  String get devicesThisDevice;

  /// No description provided for @devicesLastActive.
  ///
  /// In en, this message translates to:
  /// **'Last active {when}'**
  String devicesLastActive(String when);

  /// No description provided for @devicesSignOutOther.
  ///
  /// In en, this message translates to:
  /// **'Sign out this device'**
  String get devicesSignOutOther;

  /// No description provided for @devicesSignedIn.
  ///
  /// In en, this message translates to:
  /// **'Signed in {date}'**
  String devicesSignedIn(String date);

  /// No description provided for @devicesJustNow.
  ///
  /// In en, this message translates to:
  /// **'just now'**
  String get devicesJustNow;

  /// No description provided for @devicesMinutesAgo.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 minute ago} other{{count} minutes ago}}'**
  String devicesMinutesAgo(int count);

  /// No description provided for @devicesHoursAgo.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 hour ago} other{{count} hours ago}}'**
  String devicesHoursAgo(int count);

  /// No description provided for @devicesDaysAgo.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 day ago} other{{count} days ago}}'**
  String devicesDaysAgo(int count);

  /// No description provided for @devicesNeverUsed.
  ///
  /// In en, this message translates to:
  /// **'Not used since sign-in'**
  String get devicesNeverUsed;

  /// No description provided for @devicesPlatformIphone.
  ///
  /// In en, this message translates to:
  /// **'iPhone'**
  String get devicesPlatformIphone;

  /// No description provided for @devicesPlatformAndroid.
  ///
  /// In en, this message translates to:
  /// **'Android phone'**
  String get devicesPlatformAndroid;

  /// No description provided for @devicesPlatformWeb.
  ///
  /// In en, this message translates to:
  /// **'Web browser'**
  String get devicesPlatformWeb;

  /// No description provided for @devicesPlatformUnknown.
  ///
  /// In en, this message translates to:
  /// **'Unknown device'**
  String get devicesPlatformUnknown;

  /// No description provided for @devicesSignOutConfirmTitle.
  ///
  /// In en, this message translates to:
  /// **'Sign out {device}?'**
  String devicesSignOutConfirmTitle(String device);

  /// No description provided for @devicesSignOutConfirmBody.
  ///
  /// In en, this message translates to:
  /// **'That device will need your password to sign in again.'**
  String get devicesSignOutConfirmBody;

  /// No description provided for @devicesSignOutAllOthers.
  ///
  /// In en, this message translates to:
  /// **'Sign out all other devices'**
  String get devicesSignOutAllOthers;

  /// No description provided for @devicesSignOutAllOthersConfirm.
  ///
  /// In en, this message translates to:
  /// **'Sign out of every other device? Only this device stays signed in.'**
  String get devicesSignOutAllOthersConfirm;

  /// No description provided for @devicesSignedOutOne.
  ///
  /// In en, this message translates to:
  /// **'Signed out of that device'**
  String get devicesSignedOutOne;

  /// No description provided for @devicesSignedOutOthers.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =0{No other devices were signed in} =1{Signed out of 1 device} other{Signed out of {count} devices}}'**
  String devicesSignedOutOthers(int count);

  /// No description provided for @devicesSignOutFailed.
  ///
  /// In en, this message translates to:
  /// **'Could not sign that device out. Try again.'**
  String get devicesSignOutFailed;

  /// No description provided for @devicesEmpty.
  ///
  /// In en, this message translates to:
  /// **'No active sessions'**
  String get devicesEmpty;

  /// No description provided for @appLockTitle.
  ///
  /// In en, this message translates to:
  /// **'App lock'**
  String get appLockTitle;

  /// Names the unlock methods the way the platform does: Android says fingerprint and screen lock, and face only as 'if supported' (a weak face unlock is not available to apps); iOS says Face ID and passcode. platform is android or other.
  ///
  /// In en, this message translates to:
  /// **'{platform, select, android{Lock with fingerprint, face (if supported) or screen lock} other{Lock with Face ID, fingerprint or passcode}}'**
  String appLockToggle(String platform);

  /// No description provided for @appLockRequired.
  ///
  /// In en, this message translates to:
  /// **'Required for staff accounts: the app asks for Face ID, a fingerprint or the phone passcode when you open it.'**
  String get appLockRequired;

  /// No description provided for @appLockToggleSubtitle.
  ///
  /// In en, this message translates to:
  /// **'Ask to unlock when you return to the app'**
  String get appLockToggleSubtitle;

  /// Names the unlock methods the way the platform does: Android says fingerprint and screen lock, and face only as 'if supported' (a weak face unlock is not available to apps); iOS says Face ID and passcode. platform is android or other.
  ///
  /// In en, this message translates to:
  /// **'{platform, select, android{Set up a fingerprint or a screen lock on this device to use app lock.} other{Set up Face ID, a fingerprint or a passcode on this device to use app lock.}}'**
  String appLockUnavailable(String platform);

  /// Beside the App lock hint on Android: opens the phone's own screen for adding a fingerprint or a screen lock.
  ///
  /// In en, this message translates to:
  /// **'Open settings'**
  String get appLockOpenSettings;

  /// No description provided for @appLockTimeoutLabel.
  ///
  /// In en, this message translates to:
  /// **'Lock automatically'**
  String get appLockTimeoutLabel;

  /// No description provided for @appLockTimeoutImmediately.
  ///
  /// In en, this message translates to:
  /// **'Immediately'**
  String get appLockTimeoutImmediately;

  /// No description provided for @appLockTimeoutOneMinute.
  ///
  /// In en, this message translates to:
  /// **'After 1 minute'**
  String get appLockTimeoutOneMinute;

  /// No description provided for @appLockTimeoutFifteenMinutes.
  ///
  /// In en, this message translates to:
  /// **'After 15 minutes'**
  String get appLockTimeoutFifteenMinutes;

  /// No description provided for @appLockTimeoutOneHour.
  ///
  /// In en, this message translates to:
  /// **'After 1 hour'**
  String get appLockTimeoutOneHour;

  /// No description provided for @appLockReason.
  ///
  /// In en, this message translates to:
  /// **'Unlock Jawwid'**
  String get appLockReason;

  /// No description provided for @appLockLockedTitle.
  ///
  /// In en, this message translates to:
  /// **'Jawwid is locked'**
  String get appLockLockedTitle;

  /// No description provided for @appLockLockedBody.
  ///
  /// In en, this message translates to:
  /// **'Unlock to see your chats.'**
  String get appLockLockedBody;

  /// No description provided for @appLockUnlockAction.
  ///
  /// In en, this message translates to:
  /// **'Unlock'**
  String get appLockUnlockAction;

  /// No description provided for @appLockFailed.
  ///
  /// In en, this message translates to:
  /// **'Could not unlock. Try again.'**
  String get appLockFailed;

  /// No description provided for @appLockOfferTitle.
  ///
  /// In en, this message translates to:
  /// **'Lock the app?'**
  String get appLockOfferTitle;

  /// Names the unlock methods the way the platform does: Android says fingerprint and screen lock, and face only as 'if supported' (a weak face unlock is not available to apps); iOS says Face ID and passcode. platform is android or other.
  ///
  /// In en, this message translates to:
  /// **'{platform, select, android{Use your fingerprint, face (if supported) or screen lock to open Jawwid, so your chats stay private if someone else picks up your phone. You can change this anytime in Settings.} other{Use Face ID, your fingerprint or your passcode to open Jawwid, so your chats stay private if someone else picks up your phone. You can change this anytime in Settings.}}'**
  String appLockOfferBody(String platform);

  /// No description provided for @appLockOfferAccept.
  ///
  /// In en, this message translates to:
  /// **'Turn on'**
  String get appLockOfferAccept;

  /// No description provided for @appLockOfferDecline.
  ///
  /// In en, this message translates to:
  /// **'Not now'**
  String get appLockOfferDecline;

  /// No description provided for @searchHint.
  ///
  /// In en, this message translates to:
  /// **'Search your chats'**
  String get searchHint;

  /// No description provided for @searchEmpty.
  ///
  /// In en, this message translates to:
  /// **'Nothing matched your search'**
  String get searchEmpty;

  /// No description provided for @retryAction.
  ///
  /// In en, this message translates to:
  /// **'Try again'**
  String get retryAction;

  /// No description provided for @cancelAction.
  ///
  /// In en, this message translates to:
  /// **'Cancel'**
  String get cancelAction;

  /// No description provided for @okAction.
  ///
  /// In en, this message translates to:
  /// **'OK'**
  String get okAction;

  /// No description provided for @closeAction.
  ///
  /// In en, this message translates to:
  /// **'Close'**
  String get closeAction;

  /// No description provided for @errorNetworkTitle.
  ///
  /// In en, this message translates to:
  /// **'No connection'**
  String get errorNetworkTitle;

  /// No description provided for @errorNetworkBody.
  ///
  /// In en, this message translates to:
  /// **'Check your internet connection and try again.'**
  String get errorNetworkBody;

  /// No description provided for @errorTimeoutTitle.
  ///
  /// In en, this message translates to:
  /// **'This is taking too long'**
  String get errorTimeoutTitle;

  /// No description provided for @errorServerTitle.
  ///
  /// In en, this message translates to:
  /// **'Something went wrong'**
  String get errorServerTitle;

  /// No description provided for @errorServerBody.
  ///
  /// In en, this message translates to:
  /// **'Please try again in a moment.'**
  String get errorServerBody;

  /// No description provided for @errorForbiddenTitle.
  ///
  /// In en, this message translates to:
  /// **'Not available'**
  String get errorForbiddenTitle;

  /// No description provided for @errorForbiddenBody.
  ///
  /// In en, this message translates to:
  /// **'You do not have access to this.'**
  String get errorForbiddenBody;

  /// No description provided for @errorNotFoundTitle.
  ///
  /// In en, this message translates to:
  /// **'Not found'**
  String get errorNotFoundTitle;

  /// No description provided for @errorNotFoundBody.
  ///
  /// In en, this message translates to:
  /// **'This is no longer available.'**
  String get errorNotFoundBody;

  /// No description provided for @todayLabel.
  ///
  /// In en, this message translates to:
  /// **'Today'**
  String get todayLabel;

  /// No description provided for @yesterdayLabel.
  ///
  /// In en, this message translates to:
  /// **'Yesterday'**
  String get yesterdayLabel;

  /// No description provided for @filterAll.
  ///
  /// In en, this message translates to:
  /// **'All'**
  String get filterAll;

  /// No description provided for @filterUnread.
  ///
  /// In en, this message translates to:
  /// **'Unread'**
  String get filterUnread;

  /// No description provided for @filterGroups.
  ///
  /// In en, this message translates to:
  /// **'Groups'**
  String get filterGroups;

  /// No description provided for @filterHeld.
  ///
  /// In en, this message translates to:
  /// **'Held'**
  String get filterHeld;

  /// No description provided for @filterEmptyHeld.
  ///
  /// In en, this message translates to:
  /// **'Nothing held'**
  String get filterEmptyHeld;

  /// No description provided for @filterEmptyHeldBody.
  ///
  /// In en, this message translates to:
  /// **'No chat has a held message waiting for a decision.'**
  String get filterEmptyHeldBody;

  /// No description provided for @heldRowLabel.
  ///
  /// In en, this message translates to:
  /// **'Held'**
  String get heldRowLabel;

  /// No description provided for @heldPreview.
  ///
  /// In en, this message translates to:
  /// **'A message is held for review'**
  String get heldPreview;

  /// No description provided for @filterFavorites.
  ///
  /// In en, this message translates to:
  /// **'Favourites'**
  String get filterFavorites;

  /// No description provided for @filterEmptyUnread.
  ///
  /// In en, this message translates to:
  /// **'Nothing unread'**
  String get filterEmptyUnread;

  /// No description provided for @filterEmptyUnreadBody.
  ///
  /// In en, this message translates to:
  /// **'You have read everything. New messages will appear here.'**
  String get filterEmptyUnreadBody;

  /// No description provided for @filterEmptyGroups.
  ///
  /// In en, this message translates to:
  /// **'No student groups yet'**
  String get filterEmptyGroups;

  /// No description provided for @filterEmptyFavorites.
  ///
  /// In en, this message translates to:
  /// **'No favourites yet'**
  String get filterEmptyFavorites;

  /// No description provided for @filterEmptyFavoritesBody.
  ///
  /// In en, this message translates to:
  /// **'Press and hold a conversation to add it to your favourites.'**
  String get filterEmptyFavoritesBody;

  /// No description provided for @favoriteAction.
  ///
  /// In en, this message translates to:
  /// **'Add to favourites'**
  String get favoriteAction;

  /// No description provided for @unfavoriteAction.
  ///
  /// In en, this message translates to:
  /// **'Remove from favourites'**
  String get unfavoriteAction;

  /// No description provided for @favoriteLabel.
  ///
  /// In en, this message translates to:
  /// **'Favourite'**
  String get favoriteLabel;

  /// No description provided for @searchClear.
  ///
  /// In en, this message translates to:
  /// **'Clear search'**
  String get searchClear;

  /// No description provided for @searchEmptyBody.
  ///
  /// In en, this message translates to:
  /// **'Search covers conversation and group names.'**
  String get searchEmptyBody;

  /// No description provided for @archivedShow.
  ///
  /// In en, this message translates to:
  /// **'Show archived'**
  String get archivedShow;

  /// No description provided for @archivedHide.
  ///
  /// In en, this message translates to:
  /// **'Hide archived'**
  String get archivedHide;

  /// No description provided for @chatArchiveTitle.
  ///
  /// In en, this message translates to:
  /// **'Archive'**
  String get chatArchiveTitle;

  /// No description provided for @chatArchiveOpen.
  ///
  /// In en, this message translates to:
  /// **'Archive'**
  String get chatArchiveOpen;

  /// No description provided for @chatArchiveDeadTitle.
  ///
  /// In en, this message translates to:
  /// **'Nobody left to answer'**
  String get chatArchiveDeadTitle;

  /// No description provided for @chatArchiveDeadBody.
  ///
  /// In en, this message translates to:
  /// **'A member left, or an account was removed or deactivated.'**
  String get chatArchiveDeadBody;

  /// No description provided for @chatArchiveIdleTitle.
  ///
  /// In en, this message translates to:
  /// **'Quiet for 30 days'**
  String get chatArchiveIdleTitle;

  /// No description provided for @chatArchiveIdleBody.
  ///
  /// In en, this message translates to:
  /// **'Both people are still here but nobody wrote for 30 days. A new message brings the chat back to the main list.'**
  String get chatArchiveIdleBody;

  /// No description provided for @chatArchiveEmptyTitle.
  ///
  /// In en, this message translates to:
  /// **'The archive is empty'**
  String get chatArchiveEmptyTitle;

  /// No description provided for @chatArchiveEmptyBody.
  ///
  /// In en, this message translates to:
  /// **'Chats nobody can answer, and chats quiet for 30 days, will appear here.'**
  String get chatArchiveEmptyBody;

  /// No description provided for @chatArchiveErrorTitle.
  ///
  /// In en, this message translates to:
  /// **'Could not load the archive'**
  String get chatArchiveErrorTitle;

  /// No description provided for @chatArchiveDeletePermanently.
  ///
  /// In en, this message translates to:
  /// **'Delete permanently'**
  String get chatArchiveDeletePermanently;

  /// No description provided for @chatArchiveDeleteTitle.
  ///
  /// In en, this message translates to:
  /// **'Delete this chat permanently?'**
  String get chatArchiveDeleteTitle;

  /// The chat's name.
  ///
  /// In en, this message translates to:
  /// **'\"{title}\" will be deleted for good. This cannot be undone, and it removes all its messages and media.'**
  String chatArchiveDeleteBody(String title);

  /// No description provided for @chatArchiveDeleted.
  ///
  /// In en, this message translates to:
  /// **'The chat was deleted permanently.'**
  String get chatArchiveDeleted;

  /// No description provided for @chatArchiveDeleteFailed.
  ///
  /// In en, this message translates to:
  /// **'Could not delete the chat. Try again.'**
  String get chatArchiveDeleteFailed;

  /// No description provided for @callHistoryEmptyBody.
  ///
  /// In en, this message translates to:
  /// **'Calls you take part in will appear here.'**
  String get callHistoryEmptyBody;

  /// No description provided for @callsUnavailableTitle.
  ///
  /// In en, this message translates to:
  /// **'Calls are not available yet'**
  String get callsUnavailableTitle;

  /// No description provided for @callsUnavailableBody.
  ///
  /// In en, this message translates to:
  /// **'Calling has not been switched on for this app yet. Nothing is missing from your account.'**
  String get callsUnavailableBody;

  /// No description provided for @conversationActionsTitle.
  ///
  /// In en, this message translates to:
  /// **'Conversation options'**
  String get conversationActionsTitle;

  /// No description provided for @groupInfoTitle.
  ///
  /// In en, this message translates to:
  /// **'Group info'**
  String get groupInfoTitle;

  /// No description provided for @groupLearnerLabel.
  ///
  /// In en, this message translates to:
  /// **'Student'**
  String get groupLearnerLabel;

  /// No description provided for @groupMemberUnresolved.
  ///
  /// In en, this message translates to:
  /// **'Member'**
  String get groupMemberUnresolved;

  /// No description provided for @memberMessageAction.
  ///
  /// In en, this message translates to:
  /// **'Message'**
  String get memberMessageAction;

  /// No description provided for @myAccountTitle.
  ///
  /// In en, this message translates to:
  /// **'My account'**
  String get myAccountTitle;

  /// No description provided for @childrenTitle.
  ///
  /// In en, this message translates to:
  /// **'Children'**
  String get childrenTitle;

  /// No description provided for @childGroupLabel.
  ///
  /// In en, this message translates to:
  /// **'Group'**
  String get childGroupLabel;

  /// No description provided for @childTeacherLabel.
  ///
  /// In en, this message translates to:
  /// **'Teacher'**
  String get childTeacherLabel;

  /// No description provided for @childLevelLabel.
  ///
  /// In en, this message translates to:
  /// **'Level'**
  String get childLevelLabel;

  /// No description provided for @childSubscriptionLabel.
  ///
  /// In en, this message translates to:
  /// **'Lesson package'**
  String get childSubscriptionLabel;

  /// No description provided for @childScheduleLabel.
  ///
  /// In en, this message translates to:
  /// **'Schedule'**
  String get childScheduleLabel;

  /// No description provided for @childrenEmpty.
  ///
  /// In en, this message translates to:
  /// **'No children are linked to your account yet.'**
  String get childrenEmpty;

  /// No description provided for @contactInfoTitle.
  ///
  /// In en, this message translates to:
  /// **'Contact information'**
  String get contactInfoTitle;

  /// No description provided for @contactInfoUnavailable.
  ///
  /// In en, this message translates to:
  /// **'Jawwid does not hold phone numbers or email addresses in this app yet.'**
  String get contactInfoUnavailable;

  /// No description provided for @fieldNotAvailableYet.
  ///
  /// In en, this message translates to:
  /// **'Not available yet'**
  String get fieldNotAvailableYet;

  /// No description provided for @profileNoDirectContact.
  ///
  /// In en, this message translates to:
  /// **'You can reach the teacher in your child\'s group.'**
  String get profileNoDirectContact;

  /// Header of the long-press sheet on a message.
  ///
  /// In en, this message translates to:
  /// **'Message options'**
  String get messageActionsTitle;

  /// Opens the choice between deleting for me and for everyone.
  ///
  /// In en, this message translates to:
  /// **'Delete'**
  String get deleteAction;

  /// Hides a message for this user only.
  ///
  /// In en, this message translates to:
  /// **'Delete for me'**
  String get deleteForMeAction;

  /// Retracts a message for every member of the conversation.
  ///
  /// In en, this message translates to:
  /// **'Delete for everyone'**
  String get deleteForEveryoneAction;

  /// Explains that delete-for-me is private to this reader.
  ///
  /// In en, this message translates to:
  /// **'It stays visible to everyone else.'**
  String get deleteForMeExplainer;

  /// Explains that delete-for-everyone retracts the message.
  ///
  /// In en, this message translates to:
  /// **'Removed from the conversation for everyone.'**
  String get deleteForEveryoneExplainer;

  /// Brief confirmation after copying a message.
  ///
  /// In en, this message translates to:
  /// **'Copied'**
  String get copiedConfirmation;

  /// Opens an attachment.
  ///
  /// In en, this message translates to:
  /// **'Open'**
  String get openAction;

  /// Saves an attachment to the device.
  ///
  /// In en, this message translates to:
  /// **'Save'**
  String get saveAction;

  /// No description provided for @attachCamera.
  ///
  /// In en, this message translates to:
  /// **'Camera'**
  String get attachCamera;

  /// Attachment menu entry for the photo library.
  ///
  /// In en, this message translates to:
  /// **'Photo'**
  String get attachPhoto;

  /// Attachment menu entry for a document.
  ///
  /// In en, this message translates to:
  /// **'File'**
  String get attachFile;

  /// PARENT-017: attachment menu entry for a video from the library.
  ///
  /// In en, this message translates to:
  /// **'Video'**
  String get attachVideo;

  /// PARENT-017: attachment menu entry that records a video with the camera (up to 3 minutes).
  ///
  /// In en, this message translates to:
  /// **'Record video'**
  String get attachRecordVideo;

  /// PARENT-017: shown when recording a video was refused the camera or the microphone.
  ///
  /// In en, this message translates to:
  /// **'Jawwid needs the camera and the microphone to record a video. You can allow them in Settings.'**
  String get videoRecordPermissionDenied;

  /// PARENT-017: the button on a sending video that stops its upload and takes the message back.
  ///
  /// In en, this message translates to:
  /// **'Cancel sending'**
  String get cancelUpload;

  /// PARENT-017: how far a video's upload has gone. A percentage, not a count: a String, so no plural form applies.
  ///
  /// In en, this message translates to:
  /// **'Sending… {percent}%'**
  String uploadingPercent(String percent);

  /// Stands in for a photo where a message has no text.
  ///
  /// In en, this message translates to:
  /// **'Photo'**
  String get attachmentPhotoLabel;

  /// Stands in for a document where a message has no text.
  ///
  /// In en, this message translates to:
  /// **'File'**
  String get attachmentFileLabel;

  /// Stands in for a voice note where a message has no text.
  ///
  /// In en, this message translates to:
  /// **'Voice message'**
  String get attachmentVoiceLabel;

  /// Stands in for a video where a message has no text (chat list preview).
  ///
  /// In en, this message translates to:
  /// **'Video'**
  String get attachmentVideoLabel;

  /// Header of the preview shown before an attachment is sent.
  ///
  /// In en, this message translates to:
  /// **'Send this?'**
  String get attachmentSendTitle;

  /// Shown when a chosen file is over the size the academy accepts.
  ///
  /// In en, this message translates to:
  /// **'That file is too large to send.'**
  String get attachmentTooLarge;

  /// Shown when a chosen file is not an accepted type.
  ///
  /// In en, this message translates to:
  /// **'That kind of file can\'t be sent here.'**
  String get attachmentTypeNotAllowed;

  /// Shown when the photo or file picker fails.
  ///
  /// In en, this message translates to:
  /// **'Couldn\'t open that. Please try again.'**
  String get attachmentPickFailed;

  /// No description provided for @cameraPermissionDenied.
  ///
  /// In en, this message translates to:
  /// **'Jawwid needs permission to use the camera. You can allow it in Settings.'**
  String get cameraPermissionDenied;

  /// No description provided for @cameraUnavailable.
  ///
  /// In en, this message translates to:
  /// **'This device has no camera available.'**
  String get cameraUnavailable;

  /// Shown when photo-library permission was refused.
  ///
  /// In en, this message translates to:
  /// **'Jawwid needs permission to open your photos. You can allow it in Settings.'**
  String get attachmentPermissionDenied;

  /// Shown when the device has no picker.
  ///
  /// In en, this message translates to:
  /// **'This device can\'t pick files.'**
  String get attachmentUnsupported;

  /// Shown on a bubble whose attachment failed to upload.
  ///
  /// In en, this message translates to:
  /// **'Unable to send the file. Please try again.'**
  String get attachmentUploadFailed;

  /// Shown while an attachment is uploading.
  ///
  /// In en, this message translates to:
  /// **'Sending…'**
  String get attachmentUploading;

  /// The bar above the first unread message when a chat is opened.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 new message} other{{count} new messages}}'**
  String unreadDividerLabel(int count);

  /// A reply's quoted original no longer exists.
  ///
  /// In en, this message translates to:
  /// **'This message was deleted'**
  String get replyOriginalDeleted;

  /// Tooltip of the round button that returns to the newest message.
  ///
  /// In en, this message translates to:
  /// **'Jump to the latest message'**
  String get scrollToLatest;

  /// Stands in for a quoted message that has not been loaded yet.
  ///
  /// In en, this message translates to:
  /// **'Original message'**
  String get replyOriginalUnavailable;

  /// Opens the shared photos, files and voice notes of a conversation.
  ///
  /// In en, this message translates to:
  /// **'Media & files'**
  String get mediaAndFilesTitle;

  /// Tab of shared photos.
  ///
  /// In en, this message translates to:
  /// **'Photos'**
  String get mediaPhotosTab;

  /// Tab of shared files.
  ///
  /// In en, this message translates to:
  /// **'Files'**
  String get mediaFilesTab;

  /// Tab of shared voice messages.
  ///
  /// In en, this message translates to:
  /// **'Voice'**
  String get mediaVoiceTab;

  /// Empty state of the media and files screen.
  ///
  /// In en, this message translates to:
  /// **'Nothing shared here yet'**
  String get mediaEmpty;

  /// Explains what the media screen will hold.
  ///
  /// In en, this message translates to:
  /// **'Photos, files and voice messages from this conversation appear here.'**
  String get mediaEmptyBody;

  /// Pages further back through a conversation to find more shared items.
  ///
  /// In en, this message translates to:
  /// **'Load older'**
  String get mediaLoadOlder;

  /// State of a muted conversation. Messages still arrive.
  ///
  /// In en, this message translates to:
  /// **'Notifications muted'**
  String get notificationsMuted;

  /// Clarifies that muting only silences notifications.
  ///
  /// In en, this message translates to:
  /// **'You still receive messages.'**
  String get notificationsMutedExplainer;

  /// Screen-reader label for a reaction chip.
  ///
  /// In en, this message translates to:
  /// **'{emoji}, {count} reactions'**
  String reactionCountSemantics(String emoji, int count);

  /// Screen-reader label for a reaction chip the viewer is part of.
  ///
  /// In en, this message translates to:
  /// **'{emoji}, including yours'**
  String reactionYoursSemantics(String emoji);

  /// File size in kilobytes.
  ///
  /// In en, this message translates to:
  /// **'{size} KB'**
  String fileSizeKb(String size);

  /// File size in megabytes.
  ///
  /// In en, this message translates to:
  /// **'{size} MB'**
  String fileSizeMb(String size);

  /// Accessible label for one ring in the stories rail.
  ///
  /// In en, this message translates to:
  /// **'Unviewed story: {label}'**
  String storyRingUnviewed(String label);

  /// Accessible label for one ring in the stories rail.
  ///
  /// In en, this message translates to:
  /// **'Viewed story: {label}'**
  String storyRingViewed(String label);

  /// No description provided for @storyClose.
  ///
  /// In en, this message translates to:
  /// **'Close story'**
  String get storyClose;

  /// No description provided for @storyPrevious.
  ///
  /// In en, this message translates to:
  /// **'Previous story'**
  String get storyPrevious;

  /// No description provided for @storyNext.
  ///
  /// In en, this message translates to:
  /// **'Next story'**
  String get storyNext;

  /// No description provided for @storyImageLabel.
  ///
  /// In en, this message translates to:
  /// **'Story image'**
  String get storyImageLabel;

  /// No description provided for @storyMediaFailed.
  ///
  /// In en, this message translates to:
  /// **'This picture could not be loaded.'**
  String get storyMediaFailed;

  /// No description provided for @storyUnavailable.
  ///
  /// In en, this message translates to:
  /// **'This story is no longer available.'**
  String get storyUnavailable;

  /// No description provided for @storyVideoLabel.
  ///
  /// In en, this message translates to:
  /// **'Story video'**
  String get storyVideoLabel;

  /// No description provided for @storyVideoFailed.
  ///
  /// In en, this message translates to:
  /// **'This video could not be played.'**
  String get storyVideoFailed;

  /// No description provided for @storyVideoRetry.
  ///
  /// In en, this message translates to:
  /// **'Try again'**
  String get storyVideoRetry;

  /// Stories viewer (2026-10-17): storyTextLabel
  ///
  /// In en, this message translates to:
  /// **'Story'**
  String get storyTextLabel;

  /// Stories viewer (2026-10-17): storyVoiceLabel
  ///
  /// In en, this message translates to:
  /// **'Voice story'**
  String get storyVoiceLabel;

  /// Stories viewer (2026-10-17): storyVoiceFailed
  ///
  /// In en, this message translates to:
  /// **'This voice note could not be played.'**
  String get storyVoiceFailed;

  /// Stories viewer (2026-10-17): storyVoicePlay
  ///
  /// In en, this message translates to:
  /// **'Play voice story'**
  String get storyVoicePlay;

  /// Stories viewer (2026-10-17): storyVoicePause
  ///
  /// In en, this message translates to:
  /// **'Pause voice story'**
  String get storyVoicePause;

  /// Stories viewer (2026-10-17): storyCtaWhatsApp
  ///
  /// In en, this message translates to:
  /// **'Chat on WhatsApp'**
  String get storyCtaWhatsApp;

  /// Stories viewer (2026-10-17): storyCtaMessage
  ///
  /// In en, this message translates to:
  /// **'Send a message'**
  String get storyCtaMessage;

  /// Stories viewer (2026-10-17): storyCtaLink
  ///
  /// In en, this message translates to:
  /// **'Learn more'**
  String get storyCtaLink;

  /// Stories viewer (2026-10-17): storyCtaFailed
  ///
  /// In en, this message translates to:
  /// **'That didn\'t open. Please try again.'**
  String get storyCtaFailed;

  /// Shown in the stories rail when the signed-in account has no live stories.
  ///
  /// In en, this message translates to:
  /// **'No stories yet'**
  String get storiesEmpty;

  /// No description provided for @storiesEmptyBody.
  ///
  /// In en, this message translates to:
  /// **'Stories published to you will appear here.'**
  String get storiesEmptyBody;

  /// A system message: the Student Group was provisioned for this learner.
  ///
  /// In en, this message translates to:
  /// **'Student Group created for {learner}'**
  String systemGroupCreated(String learner);

  /// No description provided for @systemGroupCreatedNoLearner.
  ///
  /// In en, this message translates to:
  /// **'Student Group created'**
  String get systemGroupCreatedNoLearner;

  /// No description provided for @systemGroupMembersUpdated.
  ///
  /// In en, this message translates to:
  /// **'Group members updated (+{added} / −{removed})'**
  String systemGroupMembersUpdated(int added, int removed);

  /// No description provided for @systemGroupArchived.
  ///
  /// In en, this message translates to:
  /// **'Group archived'**
  String get systemGroupArchived;

  /// PD-24 system message: the group was handed to another supervisor; history kept.
  ///
  /// In en, this message translates to:
  /// **'{name} is now this group\'s supervisor'**
  String systemGroupSupervisorChanged(String name);

  /// No description provided for @systemGroupSupervisorChangedNoName.
  ///
  /// In en, this message translates to:
  /// **'This group\'s supervisor changed'**
  String get systemGroupSupervisorChangedNoName;

  /// PD-24 system message in the parent's 1:1 with their supervisor after a transfer.
  ///
  /// In en, this message translates to:
  /// **'{name} is now your supervisor; the chat history is kept'**
  String systemDirectSupervisorChanged(String name);

  /// No description provided for @systemDirectSupervisorChangedNoName.
  ///
  /// In en, this message translates to:
  /// **'Your supervisor changed; the chat history is kept'**
  String get systemDirectSupervisorChangedNoName;

  /// No description provided for @systemGroupLearnerDetached.
  ///
  /// In en, this message translates to:
  /// **'A child of this group moved to another supervisor'**
  String get systemGroupLearnerDetached;

  /// PD-42: a child added to the family joined its group.
  ///
  /// In en, this message translates to:
  /// **'{learner} joined this group'**
  String systemGroupLearnerAdded(String learner);

  /// No description provided for @systemGroupLearnerAddedNoName.
  ///
  /// In en, this message translates to:
  /// **'A child joined this group'**
  String get systemGroupLearnerAddedNoName;

  /// No description provided for @systemCoverStarted.
  ///
  /// In en, this message translates to:
  /// **'{cover} is covering for {supervisor}'**
  String systemCoverStarted(String cover, String supervisor);

  /// No description provided for @systemCoverExtended.
  ///
  /// In en, this message translates to:
  /// **'{cover} is still covering for {supervisor}'**
  String systemCoverExtended(String cover, String supervisor);

  /// No description provided for @systemCoverEnded.
  ///
  /// In en, this message translates to:
  /// **'{supervisor} is back; the cover has ended'**
  String systemCoverEnded(String supervisor);

  /// No description provided for @systemCoverStartedNoName.
  ///
  /// In en, this message translates to:
  /// **'A backup supervisor is covering'**
  String get systemCoverStartedNoName;

  /// No description provided for @systemCoverEndedNoName.
  ///
  /// In en, this message translates to:
  /// **'The cover has ended'**
  String get systemCoverEndedNoName;

  /// No description provided for @conversationCoverLine.
  ///
  /// In en, this message translates to:
  /// **'{cover} is covering'**
  String conversationCoverLine(String cover);

  /// PD-35 system line: a staff member took a visible seat in the group. who = systemSeatWho or a name.
  ///
  /// In en, this message translates to:
  /// **'{who} joined to support'**
  String systemSeatJoined(String who);

  /// PD-35 system line: a staff member follows a family 1:1 (no seat in the pair).
  ///
  /// In en, this message translates to:
  /// **'{who} is following this chat'**
  String systemSeatSteppedIn(String who);

  /// PD-35 system line: a staff member left their seat.
  ///
  /// In en, this message translates to:
  /// **'{name} left'**
  String systemSeatLeft(String name);

  /// PD-35 system line: a seat ended after days with no message.
  ///
  /// In en, this message translates to:
  /// **'{name} left (no activity)'**
  String systemSeatLeftIdle(String name);

  /// PD-35: a name with its role word, inside a seat line.
  ///
  /// In en, this message translates to:
  /// **'{name} ({role})'**
  String systemSeatWho(String name, String role);

  /// No description provided for @systemSeatSomeone.
  ///
  /// In en, this message translates to:
  /// **'A team member'**
  String get systemSeatSomeone;

  /// No description provided for @systemSeatJoinedNoName.
  ///
  /// In en, this message translates to:
  /// **'A team member joined'**
  String get systemSeatJoinedNoName;

  /// No description provided for @systemSeatSteppedInNoName.
  ///
  /// In en, this message translates to:
  /// **'A team member is following this chat'**
  String get systemSeatSteppedInNoName;

  /// No description provided for @systemSeatLeftNoName.
  ///
  /// In en, this message translates to:
  /// **'A team member left'**
  String get systemSeatLeftNoName;

  /// No description provided for @seatRoleTeacherSupervisor.
  ///
  /// In en, this message translates to:
  /// **'teacher supervisor'**
  String get seatRoleTeacherSupervisor;

  /// No description provided for @seatRoleSupervisor.
  ///
  /// In en, this message translates to:
  /// **'supervisor'**
  String get seatRoleSupervisor;

  /// No description provided for @seatRoleManager.
  ///
  /// In en, this message translates to:
  /// **'manager'**
  String get seatRoleManager;

  /// No description provided for @seatRoleAdministration.
  ///
  /// In en, this message translates to:
  /// **'administration'**
  String get seatRoleAdministration;

  /// No description provided for @systemUpdate.
  ///
  /// In en, this message translates to:
  /// **'System update'**
  String get systemUpdate;

  /// Section header in the + menu for lesson tickets.
  ///
  /// In en, this message translates to:
  /// **'Lesson'**
  String get lessonTicketsHeader;

  /// No description provided for @ticketReport.
  ///
  /// In en, this message translates to:
  /// **'Lesson report'**
  String get ticketReport;

  /// No description provided for @ticketWriteReport.
  ///
  /// In en, this message translates to:
  /// **'Write lesson report'**
  String get ticketWriteReport;

  /// In the chat's + menu, under the one upcoming lesson it offers per child: the child's later lessons and owed make-ups, one tap further.
  ///
  /// In en, this message translates to:
  /// **'Other lessons ({count})'**
  String lessonsOtherLessons(int count);

  /// No description provided for @lessonsOtherLessonsTitle.
  ///
  /// In en, this message translates to:
  /// **'Other lessons'**
  String get lessonsOtherLessonsTitle;

  /// In the chat's + menu, under the one lesson report it offers: a link to the Schedule, filtered to the lessons still owed a report.
  ///
  /// In en, this message translates to:
  /// **'Other unreported lessons ({count})'**
  String lessonsOtherUnreported(int count);

  /// No description provided for @scheduleFilterAll.
  ///
  /// In en, this message translates to:
  /// **'All'**
  String get scheduleFilterAll;

  /// No description provided for @scheduleFilterNeedsReport.
  ///
  /// In en, this message translates to:
  /// **'Needs a report ({count})'**
  String scheduleFilterNeedsReport(int count);

  /// No description provided for @scheduleNeedsReportHeader.
  ///
  /// In en, this message translates to:
  /// **'Still owed a report'**
  String get scheduleNeedsReportHeader;

  /// No description provided for @scheduleLessonNoActions.
  ///
  /// In en, this message translates to:
  /// **'Nothing to do for this lesson now.'**
  String get scheduleLessonNoActions;

  /// No description provided for @scheduleLessonLoadFailed.
  ///
  /// In en, this message translates to:
  /// **'Couldn\'t load this lesson. Try again.'**
  String get scheduleLessonLoadFailed;

  /// No description provided for @ticketAbsence.
  ///
  /// In en, this message translates to:
  /// **'Student absent'**
  String get ticketAbsence;

  /// Subtitle naming which lesson a ticket is for.
  ///
  /// In en, this message translates to:
  /// **'Lesson of {when}'**
  String ticketLessonAt(String when);

  /// No description provided for @reportCoveredLabel.
  ///
  /// In en, this message translates to:
  /// **'What was covered'**
  String get reportCoveredLabel;

  /// No description provided for @reportHomeworkLabel.
  ///
  /// In en, this message translates to:
  /// **'Homework (optional)'**
  String get reportHomeworkLabel;

  /// No description provided for @reportRatingLabel.
  ///
  /// In en, this message translates to:
  /// **'Rating (optional)'**
  String get reportRatingLabel;

  /// No description provided for @reportNoteLabel.
  ///
  /// In en, this message translates to:
  /// **'Note (optional)'**
  String get reportNoteLabel;

  /// No description provided for @ticketAbsenceHint.
  ///
  /// In en, this message translates to:
  /// **'No apology was received and the lesson time has passed.'**
  String get ticketAbsenceHint;

  /// No description provided for @ticketSubmit.
  ///
  /// In en, this message translates to:
  /// **'Send'**
  String get ticketSubmit;

  /// No description provided for @ticketSent.
  ///
  /// In en, this message translates to:
  /// **'Sent'**
  String get ticketSent;

  /// No description provided for @ticketFailed.
  ///
  /// In en, this message translates to:
  /// **'Couldn\'t send. Please try again.'**
  String get ticketFailed;

  /// No description provided for @ticketNoLongerAllowed.
  ///
  /// In en, this message translates to:
  /// **'This lesson can no longer be updated this way.'**
  String get ticketNoLongerAllowed;

  /// No description provided for @certificateAlreadySuggested.
  ///
  /// In en, this message translates to:
  /// **'This certificate is already suggested for this child.'**
  String get certificateAlreadySuggested;

  /// No description provided for @cardReportTitle.
  ///
  /// In en, this message translates to:
  /// **'Lesson report'**
  String get cardReportTitle;

  /// No description provided for @cardAbsenceTitle.
  ///
  /// In en, this message translates to:
  /// **'Absent from the lesson'**
  String get cardAbsenceTitle;

  /// No description provided for @cardApologyTitle.
  ///
  /// In en, this message translates to:
  /// **'Apology'**
  String get cardApologyTitle;

  /// No description provided for @cardTeacherApologyTitle.
  ///
  /// In en, this message translates to:
  /// **'The teacher can\'t teach this lesson'**
  String get cardTeacherApologyTitle;

  /// No description provided for @cardCancelledTitle.
  ///
  /// In en, this message translates to:
  /// **'Lesson cancelled'**
  String get cardCancelledTitle;

  /// No description provided for @cardTeacherAbsentTitle.
  ///
  /// In en, this message translates to:
  /// **'Lesson not held — the teacher was absent'**
  String get cardTeacherAbsentTitle;

  /// No description provided for @cardLateApologyTitle.
  ///
  /// In en, this message translates to:
  /// **'Late apology'**
  String get cardLateApologyTitle;

  /// No description provided for @cardRulingExcusedTitle.
  ///
  /// In en, this message translates to:
  /// **'Apology accepted'**
  String get cardRulingExcusedTitle;

  /// No description provided for @cardRulingCreditedTitle.
  ///
  /// In en, this message translates to:
  /// **'Recorded as an absence'**
  String get cardRulingCreditedTitle;

  /// No description provided for @cardUnderReview.
  ///
  /// In en, this message translates to:
  /// **'Under review by the supervision team'**
  String get cardUnderReview;

  /// No description provided for @cardMakeupOwed.
  ///
  /// In en, this message translates to:
  /// **'A make-up lesson will be arranged.'**
  String get cardMakeupOwed;

  /// No description provided for @cardCovered.
  ///
  /// In en, this message translates to:
  /// **'Covered'**
  String get cardCovered;

  /// No description provided for @cardHomework.
  ///
  /// In en, this message translates to:
  /// **'Homework'**
  String get cardHomework;

  /// No description provided for @cardRating.
  ///
  /// In en, this message translates to:
  /// **'Rating'**
  String get cardRating;

  /// No description provided for @cardNote.
  ///
  /// In en, this message translates to:
  /// **'Note'**
  String get cardNote;

  /// No description provided for @cardReason.
  ///
  /// In en, this message translates to:
  /// **'Reason'**
  String get cardReason;

  /// Lesson card row label: the booked make-up lesson's day, date and time follow (on the make-up card and on the excuse card it replaces).
  ///
  /// In en, this message translates to:
  /// **'Make-up lesson'**
  String get cardMakeupLesson;

  /// Make-up card row label: the day, date and time of the missed lesson the make-up replaces follow.
  ///
  /// In en, this message translates to:
  /// **'Instead of the lesson on'**
  String get cardMakeupInsteadOf;

  /// PD-15: lesson card row label for the internal excuse/apology reason, shown to staff and the teacher only, never to a family.
  ///
  /// In en, this message translates to:
  /// **'Reason (staff and the teacher only)'**
  String get cardStaffReason;

  /// PD-50: label of the free-text note beside an excuse category -- on the lesson card (staff and the teacher only, never a family) and on the teacher's apology form.
  ///
  /// In en, this message translates to:
  /// **'Note (staff and the teacher only)'**
  String get cardStaffNote;

  /// PD-50: lesson card row label for the family's own words on a late apology, fetched from the lesson; shown to staff and the teacher only, never to a family.
  ///
  /// In en, this message translates to:
  /// **'Details from the family (staff and the teacher only)'**
  String get cardFamilyDetails;

  /// PD-50: an excuse category, shown on the apology forms and to the family on the lesson card.
  ///
  /// In en, this message translates to:
  /// **'Travel'**
  String get excuseCategoryTravel;

  /// No description provided for @excuseCategoryIllness.
  ///
  /// In en, this message translates to:
  /// **'Illness'**
  String get excuseCategoryIllness;

  /// No description provided for @excuseCategoryExams.
  ///
  /// In en, this message translates to:
  /// **'Exams'**
  String get excuseCategoryExams;

  /// No description provided for @excuseCategoryEmergency.
  ///
  /// In en, this message translates to:
  /// **'An emergency'**
  String get excuseCategoryEmergency;

  /// No description provided for @excuseCategoryOther.
  ///
  /// In en, this message translates to:
  /// **'Other'**
  String get excuseCategoryOther;

  /// No description provided for @ticketBookMakeup.
  ///
  /// In en, this message translates to:
  /// **'Book the make-up lesson'**
  String get ticketBookMakeup;

  /// No description provided for @makeupPickDay.
  ///
  /// In en, this message translates to:
  /// **'Choose a day'**
  String get makeupPickDay;

  /// No description provided for @makeupPickTime.
  ///
  /// In en, this message translates to:
  /// **'Choose a time'**
  String get makeupPickTime;

  /// No description provided for @makeupNoSlots.
  ///
  /// In en, this message translates to:
  /// **'No free times in the next two weeks. The supervision team will arrange the make-up.'**
  String get makeupNoSlots;

  /// No description provided for @makeupBook.
  ///
  /// In en, this message translates to:
  /// **'Book'**
  String get makeupBook;

  /// Length of the make-up lesson.
  ///
  /// In en, this message translates to:
  /// **'{minutes} minutes'**
  String makeupLength(int minutes);

  /// No description provided for @scheduleChangeNoOptions.
  ///
  /// In en, this message translates to:
  /// **'There are no other free times right now.'**
  String get scheduleChangeNoOptions;

  /// No description provided for @ticketLoadFailed.
  ///
  /// In en, this message translates to:
  /// **'Couldn\'t load the free times. Please try again.'**
  String get ticketLoadFailed;

  /// No description provided for @cardMakeupBookedTitle.
  ///
  /// In en, this message translates to:
  /// **'Make-up lesson booked'**
  String get cardMakeupBookedTitle;

  /// No description provided for @cardMakeupResolvedTitle.
  ///
  /// In en, this message translates to:
  /// **'Missed lesson resolved'**
  String get cardMakeupResolvedTitle;

  /// No description provided for @cardMakeupActionSubstitute.
  ///
  /// In en, this message translates to:
  /// **'A substitute teacher'**
  String get cardMakeupActionSubstitute;

  /// No description provided for @cardMakeupActionCredit.
  ///
  /// In en, this message translates to:
  /// **'A credit to the family'**
  String get cardMakeupActionCredit;

  /// No description provided for @cardMakeupActionExtension.
  ///
  /// In en, this message translates to:
  /// **'The package is extended'**
  String get cardMakeupActionExtension;

  /// No description provided for @cardMakeupActionWaived.
  ///
  /// In en, this message translates to:
  /// **'No make-up needed'**
  String get cardMakeupActionWaived;

  /// No description provided for @cardScheduleRequestedTitle.
  ///
  /// In en, this message translates to:
  /// **'Request to change the regular times'**
  String get cardScheduleRequestedTitle;

  /// No description provided for @cardScheduleApprovedTitle.
  ///
  /// In en, this message translates to:
  /// **'New regular times confirmed'**
  String get cardScheduleApprovedTitle;

  /// No description provided for @cardScheduleRejectedTitle.
  ///
  /// In en, this message translates to:
  /// **'The change of regular times was not approved'**
  String get cardScheduleRejectedTitle;

  /// A regular weekly time, e.g. 'Every Monday 17:00'.
  ///
  /// In en, this message translates to:
  /// **'Every {when}'**
  String cardEveryWeek(String when);

  /// No description provided for @tabSchedule.
  ///
  /// In en, this message translates to:
  /// **'Schedule'**
  String get tabSchedule;

  /// No description provided for @scheduleEmpty.
  ///
  /// In en, this message translates to:
  /// **'No lessons in the next two weeks.'**
  String get scheduleEmpty;

  /// No description provided for @scheduleLoadFailed.
  ///
  /// In en, this message translates to:
  /// **'Couldn\'t load your schedule.'**
  String get scheduleLoadFailed;

  /// No description provided for @phaseUpcoming.
  ///
  /// In en, this message translates to:
  /// **'Upcoming'**
  String get phaseUpcoming;

  /// No description provided for @phaseInProgress.
  ///
  /// In en, this message translates to:
  /// **'In progress'**
  String get phaseInProgress;

  /// No description provided for @phaseAwaitingClose.
  ///
  /// In en, this message translates to:
  /// **'Needs report'**
  String get phaseAwaitingClose;

  /// No description provided for @phaseOverdue.
  ///
  /// In en, this message translates to:
  /// **'Report overdue'**
  String get phaseOverdue;

  /// No description provided for @outcomeHeld.
  ///
  /// In en, this message translates to:
  /// **'Held'**
  String get outcomeHeld;

  /// No description provided for @outcomeStudentApology.
  ///
  /// In en, this message translates to:
  /// **'Student apologised'**
  String get outcomeStudentApology;

  /// No description provided for @outcomeTeacherApology.
  ///
  /// In en, this message translates to:
  /// **'Teacher apologised'**
  String get outcomeTeacherApology;

  /// No description provided for @outcomeAdminCancelled.
  ///
  /// In en, this message translates to:
  /// **'Cancelled'**
  String get outcomeAdminCancelled;

  /// No description provided for @outcomeStudentNoShow.
  ///
  /// In en, this message translates to:
  /// **'Student absent'**
  String get outcomeStudentNoShow;

  /// No description provided for @outcomeTeacherNoShow.
  ///
  /// In en, this message translates to:
  /// **'Teacher absent'**
  String get outcomeTeacherNoShow;

  /// No description provided for @outcomeRescheduled.
  ///
  /// In en, this message translates to:
  /// **'Moved'**
  String get outcomeRescheduled;

  /// No description provided for @lessonKindMakeup.
  ///
  /// In en, this message translates to:
  /// **'Make-up'**
  String get lessonKindMakeup;

  /// No description provided for @cardTransferredTitle.
  ///
  /// In en, this message translates to:
  /// **'New teacher'**
  String get cardTransferredTitle;

  /// Card telling a family who teaches their child after a transfer.
  ///
  /// In en, this message translates to:
  /// **'{teacher} will teach from now on.'**
  String cardTransferredBody(String teacher);

  /// No description provided for @cardHandoverTitle.
  ///
  /// In en, this message translates to:
  /// **'A new student'**
  String get cardHandoverTitle;

  /// No description provided for @cardHandoverFrom.
  ///
  /// In en, this message translates to:
  /// **'Previous teacher'**
  String get cardHandoverFrom;

  /// No description provided for @cardHandoverNote.
  ///
  /// In en, this message translates to:
  /// **'Handover'**
  String get cardHandoverNote;

  /// No description provided for @cardPausedTitle.
  ///
  /// In en, this message translates to:
  /// **'Lessons paused'**
  String get cardPausedTitle;

  /// Return date of a paused learner.
  ///
  /// In en, this message translates to:
  /// **'Until {date}'**
  String cardPausedUntil(String date);

  /// No description provided for @cardStoppedTitle.
  ///
  /// In en, this message translates to:
  /// **'Lessons stopped'**
  String get cardStoppedTitle;

  /// No description provided for @cardReturnSoonTitle.
  ///
  /// In en, this message translates to:
  /// **'Lessons resume soon'**
  String get cardReturnSoonTitle;

  /// The day a paused learner's lessons resume.
  ///
  /// In en, this message translates to:
  /// **'Back on {date}'**
  String cardReturnOn(String date);

  /// No description provided for @cardResumedTitle.
  ///
  /// In en, this message translates to:
  /// **'Lessons resumed'**
  String get cardResumedTitle;

  /// No description provided for @cardBonusTitle.
  ///
  /// In en, this message translates to:
  /// **'A bonus for you'**
  String get cardBonusTitle;

  /// No description provided for @progressTitle.
  ///
  /// In en, this message translates to:
  /// **'This month'**
  String get progressTitle;

  /// No description provided for @progressAttended.
  ///
  /// In en, this message translates to:
  /// **'Attended'**
  String get progressAttended;

  /// No description provided for @progressApologised.
  ///
  /// In en, this message translates to:
  /// **'Apologised'**
  String get progressApologised;

  /// No description provided for @progressAbsent.
  ///
  /// In en, this message translates to:
  /// **'Absent'**
  String get progressAbsent;

  /// Consecutive lessons attended.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =0{No streak yet} =1{1 lesson in a row} other{{count} lessons in a row}}'**
  String progressStreak(int count);

  /// All-time attended lessons.
  ///
  /// In en, this message translates to:
  /// **'{count} lessons attended in total'**
  String progressAllTime(int count);

  /// Make-up lessons the family is owed.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 make-up lesson owed} other{{count} make-up lessons owed}}'**
  String progressMakeupsOwed(int count);

  /// When the next lesson is.
  ///
  /// In en, this message translates to:
  /// **'Next lesson: {when}'**
  String progressNext(String when);

  /// What the latest report says was covered.
  ///
  /// In en, this message translates to:
  /// **'Last lesson: {covered}'**
  String progressLastCovered(String covered);

  /// No description provided for @progressCertificates.
  ///
  /// In en, this message translates to:
  /// **'Certificates will appear here.'**
  String get progressCertificates;

  /// No description provided for @progressUnavailable.
  ///
  /// In en, this message translates to:
  /// **'Progress isn\'t available right now.'**
  String get progressUnavailable;

  /// No description provided for @scheduleViewList.
  ///
  /// In en, this message translates to:
  /// **'List'**
  String get scheduleViewList;

  /// No description provided for @scheduleViewDay.
  ///
  /// In en, this message translates to:
  /// **'Day'**
  String get scheduleViewDay;

  /// No description provided for @scheduleViewWeek.
  ///
  /// In en, this message translates to:
  /// **'Week'**
  String get scheduleViewWeek;

  /// No description provided for @scheduleViewMonth.
  ///
  /// In en, this message translates to:
  /// **'Month'**
  String get scheduleViewMonth;

  /// No description provided for @calendarPrevious.
  ///
  /// In en, this message translates to:
  /// **'Previous'**
  String get calendarPrevious;

  /// No description provided for @calendarNext.
  ///
  /// In en, this message translates to:
  /// **'Next'**
  String get calendarNext;

  /// No description provided for @calendarToday.
  ///
  /// In en, this message translates to:
  /// **'Today'**
  String get calendarToday;

  /// No description provided for @calendarLoadFailed.
  ///
  /// In en, this message translates to:
  /// **'Couldn\'t load your schedule. Try again.'**
  String get calendarLoadFailed;

  /// No description provided for @calendarBooked.
  ///
  /// In en, this message translates to:
  /// **'{hours} h of lessons'**
  String calendarBooked(String hours);

  /// No description provided for @calendarHeld.
  ///
  /// In en, this message translates to:
  /// **'{hours} h held'**
  String calendarHeld(String hours);

  /// No description provided for @calendarStudents.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =0{No students} =1{1 student} other{{count} students}}'**
  String calendarStudents(int count);

  /// No description provided for @calendarTrialStudents.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{+1 trial student} other{+{count} trial students}}'**
  String calendarTrialStudents(int count);

  /// No description provided for @calendarShiftUsed.
  ///
  /// In en, this message translates to:
  /// **'{percent} of your shift booked'**
  String calendarShiftUsed(String percent);

  /// No description provided for @calendarEmptyInShift.
  ///
  /// In en, this message translates to:
  /// **'{hours} h empty in your shift'**
  String calendarEmptyInShift(String hours);

  /// No description provided for @calendarOutsideHours.
  ///
  /// In en, this message translates to:
  /// **'{hours} h outside your shift'**
  String calendarOutsideHours(String hours);

  /// No description provided for @calendarLegendEmpty.
  ///
  /// In en, this message translates to:
  /// **'Available time without a student'**
  String get calendarLegendEmpty;

  /// No description provided for @calendarLegendOutside.
  ///
  /// In en, this message translates to:
  /// **'Outside the shift'**
  String get calendarLegendOutside;

  /// No description provided for @calendarLegendLeave.
  ///
  /// In en, this message translates to:
  /// **'Leave'**
  String get calendarLegendLeave;

  /// No description provided for @calendarLegendWork.
  ///
  /// In en, this message translates to:
  /// **'Working hours'**
  String get calendarLegendWork;

  /// No description provided for @calendarStatusActive.
  ///
  /// In en, this message translates to:
  /// **'Active'**
  String get calendarStatusActive;

  /// No description provided for @calendarStatusTrial.
  ///
  /// In en, this message translates to:
  /// **'Trial'**
  String get calendarStatusTrial;

  /// No description provided for @calendarStatusPaused.
  ///
  /// In en, this message translates to:
  /// **'Temporarily paused'**
  String get calendarStatusPaused;

  /// No description provided for @calendarOutsideShift.
  ///
  /// In en, this message translates to:
  /// **'Outside the shift'**
  String get calendarOutsideShift;

  /// No description provided for @calendarNoLessons.
  ///
  /// In en, this message translates to:
  /// **'No lessons'**
  String get calendarNoLessons;

  /// No description provided for @calendarDayLessons.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =0{No lessons} =1{1 lesson} other{{count} lessons}}'**
  String calendarDayLessons(int count);

  /// No description provided for @calendarTimesIn.
  ///
  /// In en, this message translates to:
  /// **'Times in {zone}'**
  String calendarTimesIn(String zone);

  /// No description provided for @calendarHoursShort.
  ///
  /// In en, this message translates to:
  /// **'{hours} h'**
  String calendarHoursShort(String hours);

  /// No description provided for @workloadTitle.
  ///
  /// In en, this message translates to:
  /// **'This month'**
  String get workloadTitle;

  /// Lessons held this month and their hours.
  ///
  /// In en, this message translates to:
  /// **'{lessons} lessons · {hours} h'**
  String workloadHeld(int lessons, String hours);

  /// Lessons ended without a report.
  ///
  /// In en, this message translates to:
  /// **'{count} need a report'**
  String workloadNeedsReport(int count);

  /// Share of reports submitted on time.
  ///
  /// In en, this message translates to:
  /// **'{percent} reports on time'**
  String workloadOnTime(String percent);

  /// No description provided for @supervisionChatTitle.
  ///
  /// In en, this message translates to:
  /// **'Supervision'**
  String get supervisionChatTitle;

  /// No description provided for @supervisionChatSubtitle.
  ///
  /// In en, this message translates to:
  /// **'Teachers department · private'**
  String get supervisionChatSubtitle;

  /// No description provided for @supervisionTicketsHeader.
  ///
  /// In en, this message translates to:
  /// **'Requests'**
  String get supervisionTicketsHeader;

  /// No description provided for @ticketCertificate.
  ///
  /// In en, this message translates to:
  /// **'Suggest a certificate'**
  String get ticketCertificate;

  /// No description provided for @ticketLeave.
  ///
  /// In en, this message translates to:
  /// **'Request leave'**
  String get ticketLeave;

  /// No description provided for @certificateFormTitle.
  ///
  /// In en, this message translates to:
  /// **'Suggest a certificate'**
  String get certificateFormTitle;

  /// No description provided for @certificateFormHint.
  ///
  /// In en, this message translates to:
  /// **'Sent privately to the student\'s Operations supervisor, who decides. If it is accepted, the certificate is designed and posted to the student\'s group, where you and the parents receive it.'**
  String get certificateFormHint;

  /// No description provided for @certificateStudent.
  ///
  /// In en, this message translates to:
  /// **'Student'**
  String get certificateStudent;

  /// No description provided for @certificateTitleField.
  ///
  /// In en, this message translates to:
  /// **'Certificate'**
  String get certificateTitleField;

  /// No description provided for @certificateTitleHint.
  ///
  /// In en, this message translates to:
  /// **'e.g. Juz Amma'**
  String get certificateTitleHint;

  /// No description provided for @certificateAchievement.
  ///
  /// In en, this message translates to:
  /// **'Achievement'**
  String get certificateAchievement;

  /// No description provided for @certificateAchievedOn.
  ///
  /// In en, this message translates to:
  /// **'Date achieved'**
  String get certificateAchievedOn;

  /// No description provided for @certificateGrade.
  ///
  /// In en, this message translates to:
  /// **'Grade (optional)'**
  String get certificateGrade;

  /// No description provided for @certificatePrintedName.
  ///
  /// In en, this message translates to:
  /// **'Name as it should be printed'**
  String get certificatePrintedName;

  /// No description provided for @certificateNote.
  ///
  /// In en, this message translates to:
  /// **'Note to the department (optional)'**
  String get certificateNote;

  /// No description provided for @leaveFormTitle.
  ///
  /// In en, this message translates to:
  /// **'Request leave'**
  String get leaveFormTitle;

  /// No description provided for @leaveFormHint.
  ///
  /// In en, this message translates to:
  /// **'Sent privately to the Teachers department. Approved days are deducted from your balance.'**
  String get leaveFormHint;

  /// No description provided for @leaveFirstDay.
  ///
  /// In en, this message translates to:
  /// **'First day'**
  String get leaveFirstDay;

  /// No description provided for @leaveLastDay.
  ///
  /// In en, this message translates to:
  /// **'Last day'**
  String get leaveLastDay;

  /// No description provided for @leaveReason.
  ///
  /// In en, this message translates to:
  /// **'Reason'**
  String get leaveReason;

  /// No description provided for @leaveDaysCount.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 day} other{{count} days}}'**
  String leaveDaysCount(int count);

  /// No description provided for @leaveBalanceNow.
  ///
  /// In en, this message translates to:
  /// **'Your balance now: {balance}'**
  String leaveBalanceNow(String balance);

  /// No description provided for @leaveSameYear.
  ///
  /// In en, this message translates to:
  /// **'Send a separate request for each year.'**
  String get leaveSameYear;

  /// No description provided for @leaveLastBeforeFirst.
  ///
  /// In en, this message translates to:
  /// **'The last day is before the first day.'**
  String get leaveLastBeforeFirst;

  /// No description provided for @formRequired.
  ///
  /// In en, this message translates to:
  /// **'Required'**
  String get formRequired;

  /// No description provided for @formSend.
  ///
  /// In en, this message translates to:
  /// **'Send'**
  String get formSend;

  /// No description provided for @myLeaveTitle.
  ///
  /// In en, this message translates to:
  /// **'My leave'**
  String get myLeaveTitle;

  /// No description provided for @myLeaveAllowance.
  ///
  /// In en, this message translates to:
  /// **'Allowance {year}'**
  String myLeaveAllowance(String year);

  /// No description provided for @myLeaveUsed.
  ///
  /// In en, this message translates to:
  /// **'Used'**
  String get myLeaveUsed;

  /// No description provided for @myLeaveBalance.
  ///
  /// In en, this message translates to:
  /// **'Balance'**
  String get myLeaveBalance;

  /// No description provided for @myLeaveNoAllowance.
  ///
  /// In en, this message translates to:
  /// **'Not set yet'**
  String get myLeaveNoAllowance;

  /// No description provided for @myLeaveNoRequests.
  ///
  /// In en, this message translates to:
  /// **'No leave requests this year.'**
  String get myLeaveNoRequests;

  /// No description provided for @myLeaveRequest.
  ///
  /// In en, this message translates to:
  /// **'Request leave'**
  String get myLeaveRequest;

  /// No description provided for @myLeaveWithdraw.
  ///
  /// In en, this message translates to:
  /// **'Withdraw'**
  String get myLeaveWithdraw;

  /// No description provided for @myLeaveWithdrawConfirm.
  ///
  /// In en, this message translates to:
  /// **'Withdraw this leave request?'**
  String get myLeaveWithdrawConfirm;

  /// No description provided for @leaveStateRequested.
  ///
  /// In en, this message translates to:
  /// **'Waiting'**
  String get leaveStateRequested;

  /// No description provided for @leaveStateApproved.
  ///
  /// In en, this message translates to:
  /// **'Approved'**
  String get leaveStateApproved;

  /// No description provided for @leaveStateDeclined.
  ///
  /// In en, this message translates to:
  /// **'Not approved'**
  String get leaveStateDeclined;

  /// No description provided for @leaveStateWithdrawn.
  ///
  /// In en, this message translates to:
  /// **'Withdrawn'**
  String get leaveStateWithdrawn;

  /// No description provided for @leaveStateCancelled.
  ///
  /// In en, this message translates to:
  /// **'Cancelled'**
  String get leaveStateCancelled;

  /// No description provided for @cardCertificateRequestedTitle.
  ///
  /// In en, this message translates to:
  /// **'Certificate suggestion'**
  String get cardCertificateRequestedTitle;

  /// No description provided for @cardCertificateIssuedTitle.
  ///
  /// In en, this message translates to:
  /// **'Certificate'**
  String get cardCertificateIssuedTitle;

  /// No description provided for @cardCertificateDeclinedTitle.
  ///
  /// In en, this message translates to:
  /// **'Certificate suggestion not approved'**
  String get cardCertificateDeclinedTitle;

  /// No description provided for @cardCertificateAcceptedTitle.
  ///
  /// In en, this message translates to:
  /// **'Certificate suggestion accepted'**
  String get cardCertificateAcceptedTitle;

  /// No description provided for @cardCertificateAwardedTitle.
  ///
  /// In en, this message translates to:
  /// **'Certificate of appreciation'**
  String get cardCertificateAwardedTitle;

  /// No description provided for @cardAwardType.
  ///
  /// In en, this message translates to:
  /// **'Award'**
  String get cardAwardType;

  /// No description provided for @cardAwardPeriod.
  ///
  /// In en, this message translates to:
  /// **'Period'**
  String get cardAwardPeriod;

  /// No description provided for @cardAwardThanks.
  ///
  /// In en, this message translates to:
  /// **'Thank you for your work! The certificate is attached.'**
  String get cardAwardThanks;

  /// No description provided for @cardLeaveRequestedTitle.
  ///
  /// In en, this message translates to:
  /// **'Leave request'**
  String get cardLeaveRequestedTitle;

  /// No description provided for @cardLeaveApprovedTitle.
  ///
  /// In en, this message translates to:
  /// **'Leave approved'**
  String get cardLeaveApprovedTitle;

  /// No description provided for @cardLeaveDeclinedTitle.
  ///
  /// In en, this message translates to:
  /// **'Leave not approved'**
  String get cardLeaveDeclinedTitle;

  /// No description provided for @cardLeaveWithdrawnTitle.
  ///
  /// In en, this message translates to:
  /// **'Leave request withdrawn'**
  String get cardLeaveWithdrawnTitle;

  /// No description provided for @cardLeaveCancelledTitle.
  ///
  /// In en, this message translates to:
  /// **'Leave cancelled'**
  String get cardLeaveCancelledTitle;

  /// No description provided for @cardAchievement.
  ///
  /// In en, this message translates to:
  /// **'Achievement'**
  String get cardAchievement;

  /// No description provided for @cardGrade.
  ///
  /// In en, this message translates to:
  /// **'Grade'**
  String get cardGrade;

  /// No description provided for @cardDays.
  ///
  /// In en, this message translates to:
  /// **'Days'**
  String get cardDays;

  /// No description provided for @cardBalance.
  ///
  /// In en, this message translates to:
  /// **'Balance'**
  String get cardBalance;

  /// No description provided for @cardDaysReturned.
  ///
  /// In en, this message translates to:
  /// **'Days returned'**
  String get cardDaysReturned;

  /// No description provided for @cardCongratulations.
  ///
  /// In en, this message translates to:
  /// **'Congratulations! The certificate is attached.'**
  String get cardCongratulations;

  /// No description provided for @leaveNotAllowed.
  ///
  /// In en, this message translates to:
  /// **'These dates can\'t be requested: they overlap another request or have already passed.'**
  String get leaveNotAllowed;

  /// No description provided for @progressCertificatesTitle.
  ///
  /// In en, this message translates to:
  /// **'Certificates'**
  String get progressCertificatesTitle;

  /// No description provided for @cardDisciplineWarningTitle.
  ///
  /// In en, this message translates to:
  /// **'Warning'**
  String get cardDisciplineWarningTitle;

  /// No description provided for @cardDisciplineDeduction1Title.
  ///
  /// In en, this message translates to:
  /// **'First deduction'**
  String get cardDisciplineDeduction1Title;

  /// No description provided for @cardDisciplineDeduction2Title.
  ///
  /// In en, this message translates to:
  /// **'Second deduction'**
  String get cardDisciplineDeduction2Title;

  /// No description provided for @cardDisciplineTemporaryTitle.
  ///
  /// In en, this message translates to:
  /// **'Temporary suspension'**
  String get cardDisciplineTemporaryTitle;

  /// No description provided for @cardDisciplinePermanentTitle.
  ///
  /// In en, this message translates to:
  /// **'Permanent suspension'**
  String get cardDisciplinePermanentTitle;

  /// No description provided for @cardViolation.
  ///
  /// In en, this message translates to:
  /// **'What happened'**
  String get cardViolation;

  /// No description provided for @cardViolationLate.
  ///
  /// In en, this message translates to:
  /// **'{minutes} minutes late'**
  String cardViolationLate(String minutes);

  /// No description provided for @cardViolationNoShow.
  ///
  /// In en, this message translates to:
  /// **'Absent from the lesson'**
  String get cardViolationNoShow;

  /// No description provided for @cardViolationApology.
  ///
  /// In en, this message translates to:
  /// **'Apologised for the lesson'**
  String get cardViolationApology;

  /// No description provided for @cardViolationAbsence.
  ///
  /// In en, this message translates to:
  /// **'Absent'**
  String get cardViolationAbsence;

  /// No description provided for @cardViolationComplaint.
  ///
  /// In en, this message translates to:
  /// **'A complaint was upheld'**
  String get cardViolationComplaint;

  /// No description provided for @chatTeacherOnLeave.
  ///
  /// In en, this message translates to:
  /// **'{name} is on leave until {date}. Messages still reach them.'**
  String chatTeacherOnLeave(String name, String date);

  /// No description provided for @chatTeacherAway.
  ///
  /// In en, this message translates to:
  /// **'{name} is away until {date}. Messages still reach them.'**
  String chatTeacherAway(String name, String date);

  /// No description provided for @cardViolationStep.
  ///
  /// In en, this message translates to:
  /// **'Violation {step} this month'**
  String cardViolationStep(String step);

  /// No description provided for @cardPayrollNote.
  ///
  /// In en, this message translates to:
  /// **'The amount is set in payroll.'**
  String get cardPayrollNote;

  /// No description provided for @trialGroupTitle.
  ///
  /// In en, this message translates to:
  /// **'Trial lessons'**
  String get trialGroupTitle;

  /// No description provided for @trialGroupSubtitle.
  ///
  /// In en, this message translates to:
  /// **'Sales · staff only'**
  String get trialGroupSubtitle;

  /// No description provided for @trialTicketsHeader.
  ///
  /// In en, this message translates to:
  /// **'Trials'**
  String get trialTicketsHeader;

  /// No description provided for @trialReportTitle.
  ///
  /// In en, this message translates to:
  /// **'Trial report'**
  String get trialReportTitle;

  /// No description provided for @trialAttended.
  ///
  /// In en, this message translates to:
  /// **'Attended'**
  String get trialAttended;

  /// No description provided for @trialDidNotAttend.
  ///
  /// In en, this message translates to:
  /// **'Did not attend'**
  String get trialDidNotAttend;

  /// No description provided for @trialCovered.
  ///
  /// In en, this message translates to:
  /// **'What was covered'**
  String get trialCovered;

  /// No description provided for @trialRating.
  ///
  /// In en, this message translates to:
  /// **'Rating'**
  String get trialRating;

  /// No description provided for @trialNote.
  ///
  /// In en, this message translates to:
  /// **'Note (optional)'**
  String get trialNote;

  /// No description provided for @cardTrialBookedTitle.
  ///
  /// In en, this message translates to:
  /// **'Trial lesson booked'**
  String get cardTrialBookedTitle;

  /// No description provided for @cardTrialCancelledTitle.
  ///
  /// In en, this message translates to:
  /// **'Trial cancelled'**
  String get cardTrialCancelledTitle;

  /// No description provided for @cardTrialReportTitle.
  ///
  /// In en, this message translates to:
  /// **'Trial report'**
  String get cardTrialReportTitle;

  /// No description provided for @cardTrialNoShowTitle.
  ///
  /// In en, this message translates to:
  /// **'The student did not attend the trial lesson.'**
  String get cardTrialNoShowTitle;

  /// No description provided for @cardTrialSubscribedTitle.
  ///
  /// In en, this message translates to:
  /// **'The student has enrolled.'**
  String get cardTrialSubscribedTitle;

  /// No description provided for @cardTrialNotSubscribedTitle.
  ///
  /// In en, this message translates to:
  /// **'The student did not enrol.'**
  String get cardTrialNotSubscribedTitle;

  /// No description provided for @cardTrialLevel.
  ///
  /// In en, this message translates to:
  /// **'Level'**
  String get cardTrialLevel;

  /// No description provided for @cardTrialCorrectionTitle.
  ///
  /// In en, this message translates to:
  /// **'Outcome corrected'**
  String get cardTrialCorrectionTitle;

  /// No description provided for @cardTrialNewOutcome.
  ///
  /// In en, this message translates to:
  /// **'Now'**
  String get cardTrialNewOutcome;

  /// No description provided for @callsSearchHint.
  ///
  /// In en, this message translates to:
  /// **'Search by name'**
  String get callsSearchHint;

  /// No description provided for @callActionStart.
  ///
  /// In en, this message translates to:
  /// **'Start call'**
  String get callActionStart;

  /// No description provided for @callActionNewLink.
  ///
  /// In en, this message translates to:
  /// **'New call link'**
  String get callActionNewLink;

  /// No description provided for @callActionSelectMember.
  ///
  /// In en, this message translates to:
  /// **'Select a member'**
  String get callActionSelectMember;

  /// No description provided for @callActionSchedule.
  ///
  /// In en, this message translates to:
  /// **'Schedule call'**
  String get callActionSchedule;

  /// No description provided for @callsSectionUpcoming.
  ///
  /// In en, this message translates to:
  /// **'Upcoming'**
  String get callsSectionUpcoming;

  /// No description provided for @callsSectionFavorites.
  ///
  /// In en, this message translates to:
  /// **'Favourites'**
  String get callsSectionFavorites;

  /// No description provided for @callsSectionRecent.
  ///
  /// In en, this message translates to:
  /// **'Recent'**
  String get callsSectionRecent;

  /// No description provided for @callsUpcomingEmpty.
  ///
  /// In en, this message translates to:
  /// **'No scheduled calls'**
  String get callsUpcomingEmpty;

  /// No description provided for @callsUpcomingError.
  ///
  /// In en, this message translates to:
  /// **'Upcoming calls could not be loaded.'**
  String get callsUpcomingError;

  /// No description provided for @callsFavoritesEmpty.
  ///
  /// In en, this message translates to:
  /// **'Add a chat to your favourites to call it from here.'**
  String get callsFavoritesEmpty;

  /// No description provided for @callsSearchNoMatch.
  ///
  /// In en, this message translates to:
  /// **'Nothing matched your search'**
  String get callsSearchNoMatch;

  /// No description provided for @callsUnnamed.
  ///
  /// In en, this message translates to:
  /// **'Unnamed chat'**
  String get callsUnnamed;

  /// No description provided for @callBack.
  ///
  /// In en, this message translates to:
  /// **'Call back'**
  String get callBack;

  /// No description provided for @callDirectionOutgoing.
  ///
  /// In en, this message translates to:
  /// **'Outgoing'**
  String get callDirectionOutgoing;

  /// No description provided for @callDirectionIncoming.
  ///
  /// In en, this message translates to:
  /// **'Incoming'**
  String get callDirectionIncoming;

  /// No description provided for @callWhen.
  ///
  /// In en, this message translates to:
  /// **'{day}, {time}'**
  String callWhen(String day, String time);

  /// No description provided for @callPickerPeople.
  ///
  /// In en, this message translates to:
  /// **'People'**
  String get callPickerPeople;

  /// No description provided for @callPickerGroups.
  ///
  /// In en, this message translates to:
  /// **'Groups'**
  String get callPickerGroups;

  /// No description provided for @callPickerEmpty.
  ///
  /// In en, this message translates to:
  /// **'There are no chats to choose from.'**
  String get callPickerEmpty;

  /// No description provided for @callPickerNoMatch.
  ///
  /// In en, this message translates to:
  /// **'No chats match your search'**
  String get callPickerNoMatch;

  /// No description provided for @callRefusedParentGroup.
  ///
  /// In en, this message translates to:
  /// **'Only staff or the teacher can start a group call'**
  String get callRefusedParentGroup;

  /// No description provided for @callRefusedGeneric.
  ///
  /// In en, this message translates to:
  /// **'Calls are not available in this chat'**
  String get callRefusedGeneric;

  /// No description provided for @scheduledCallDefaultTitle.
  ///
  /// In en, this message translates to:
  /// **'Scheduled call'**
  String get scheduledCallDefaultTitle;

  /// No description provided for @scheduledCallLinkLabel.
  ///
  /// In en, this message translates to:
  /// **'Call link'**
  String get scheduledCallLinkLabel;

  /// No description provided for @scheduledCallStateOpen.
  ///
  /// In en, this message translates to:
  /// **'Open now'**
  String get scheduledCallStateOpen;

  /// No description provided for @scheduledCallStateUpcoming.
  ///
  /// In en, this message translates to:
  /// **'Scheduled'**
  String get scheduledCallStateUpcoming;

  /// No description provided for @scheduledCallJoin.
  ///
  /// In en, this message translates to:
  /// **'Join'**
  String get scheduledCallJoin;

  /// No description provided for @scheduledCallCancel.
  ///
  /// In en, this message translates to:
  /// **'Cancel call'**
  String get scheduledCallCancel;

  /// No description provided for @scheduledCallCancelConfirmTitle.
  ///
  /// In en, this message translates to:
  /// **'Cancel this call?'**
  String get scheduledCallCancelConfirmTitle;

  /// No description provided for @scheduledCallCancelConfirmBody.
  ///
  /// In en, this message translates to:
  /// **'Everyone in the chat will see that it was cancelled.'**
  String get scheduledCallCancelConfirmBody;

  /// No description provided for @scheduledCallKeep.
  ///
  /// In en, this message translates to:
  /// **'Keep'**
  String get scheduledCallKeep;

  /// No description provided for @scheduledCallCancelled.
  ///
  /// In en, this message translates to:
  /// **'Call cancelled'**
  String get scheduledCallCancelled;

  /// No description provided for @scheduledCallBy.
  ///
  /// In en, this message translates to:
  /// **'By {name}'**
  String scheduledCallBy(String name);

  /// No description provided for @scheduledCallJoinHint.
  ///
  /// In en, this message translates to:
  /// **'You can join from 10 minutes before the start.'**
  String get scheduledCallJoinHint;

  /// No description provided for @scheduledJoinNotJoinable.
  ///
  /// In en, this message translates to:
  /// **'This call is not open to join right now'**
  String get scheduledJoinNotJoinable;

  /// No description provided for @scheduledJoinWaitingForHost.
  ///
  /// In en, this message translates to:
  /// **'The call starts when staff or the teacher join'**
  String get scheduledJoinWaitingForHost;

  /// No description provided for @scheduledJoinBusy.
  ///
  /// In en, this message translates to:
  /// **'Finish your current call first'**
  String get scheduledJoinBusy;

  /// No description provided for @callScheduleDate.
  ///
  /// In en, this message translates to:
  /// **'Date'**
  String get callScheduleDate;

  /// No description provided for @callScheduleTime.
  ///
  /// In en, this message translates to:
  /// **'Time'**
  String get callScheduleTime;

  /// No description provided for @callScheduleTitleLabel.
  ///
  /// In en, this message translates to:
  /// **'Title (optional)'**
  String get callScheduleTitleLabel;

  /// No description provided for @callScheduleInPast.
  ///
  /// In en, this message translates to:
  /// **'Choose a time in the future'**
  String get callScheduleInPast;

  /// No description provided for @callSchedulePosted.
  ///
  /// In en, this message translates to:
  /// **'Scheduled — posted in {chat}'**
  String callSchedulePosted(String chat);

  /// No description provided for @callLinkPosted.
  ///
  /// In en, this message translates to:
  /// **'Call link posted in {chat}'**
  String callLinkPosted(String chat);

  /// No description provided for @callLinkJoinNow.
  ///
  /// In en, this message translates to:
  /// **'Join now'**
  String get callLinkJoinNow;

  /// No description provided for @callLinkOpenChat.
  ///
  /// In en, this message translates to:
  /// **'Open chat'**
  String get callLinkOpenChat;

  /// No description provided for @profilePhotoTitle.
  ///
  /// In en, this message translates to:
  /// **'Profile photo'**
  String get profilePhotoTitle;

  /// No description provided for @profilePhotoHint.
  ///
  /// In en, this message translates to:
  /// **'Everyone you chat with sees this photo.'**
  String get profilePhotoHint;

  /// No description provided for @profilePhotoAdd.
  ///
  /// In en, this message translates to:
  /// **'Add photo'**
  String get profilePhotoAdd;

  /// No description provided for @profilePhotoChange.
  ///
  /// In en, this message translates to:
  /// **'Change photo'**
  String get profilePhotoChange;

  /// No description provided for @profilePhotoRemove.
  ///
  /// In en, this message translates to:
  /// **'Remove photo'**
  String get profilePhotoRemove;

  /// No description provided for @profilePhotoSaving.
  ///
  /// In en, this message translates to:
  /// **'Saving…'**
  String get profilePhotoSaving;

  /// No description provided for @profilePhotoFailed.
  ///
  /// In en, this message translates to:
  /// **'The photo could not be saved. Try again.'**
  String get profilePhotoFailed;

  /// No description provided for @profilePhotoInvalid.
  ///
  /// In en, this message translates to:
  /// **'Use a JPEG, PNG or WebP photo, at least 64 × 64 pixels and under 2 MB.'**
  String get profilePhotoInvalid;

  /// No description provided for @childrenPhotosTitle.
  ///
  /// In en, this message translates to:
  /// **'Children\'s photos'**
  String get childrenPhotosTitle;

  /// No description provided for @childrenPhotosHint.
  ///
  /// In en, this message translates to:
  /// **'Shown in your child\'s groups, to their teacher and supervisor.'**
  String get childrenPhotosHint;

  /// No description provided for @starAction.
  ///
  /// In en, this message translates to:
  /// **'Star'**
  String get starAction;

  /// No description provided for @unstarAction.
  ///
  /// In en, this message translates to:
  /// **'Unstar'**
  String get unstarAction;

  /// No description provided for @pinAction.
  ///
  /// In en, this message translates to:
  /// **'Pin message'**
  String get pinAction;

  /// No description provided for @unpinAction.
  ///
  /// In en, this message translates to:
  /// **'Unpin message'**
  String get unpinAction;

  /// No description provided for @starredMark.
  ///
  /// In en, this message translates to:
  /// **'Starred'**
  String get starredMark;

  /// No description provided for @pinnedMark.
  ///
  /// In en, this message translates to:
  /// **'Pinned'**
  String get pinnedMark;

  /// No description provided for @pinnedBannerOne.
  ///
  /// In en, this message translates to:
  /// **'Pinned message'**
  String get pinnedBannerOne;

  /// No description provided for @pinnedBannerOf.
  ///
  /// In en, this message translates to:
  /// **'Pinned message {index} of {total}'**
  String pinnedBannerOf(int index, int total);

  /// No description provided for @starredMessagesTitle.
  ///
  /// In en, this message translates to:
  /// **'Starred messages'**
  String get starredMessagesTitle;

  /// No description provided for @starredMessagesEmpty.
  ///
  /// In en, this message translates to:
  /// **'No starred messages yet. Long-press a message and choose Star.'**
  String get starredMessagesEmpty;

  /// No description provided for @forwardAction.
  ///
  /// In en, this message translates to:
  /// **'Forward'**
  String get forwardAction;

  /// No description provided for @forwardTitle.
  ///
  /// In en, this message translates to:
  /// **'Forward to…'**
  String get forwardTitle;

  /// No description provided for @forwardEmpty.
  ///
  /// In en, this message translates to:
  /// **'No chats to forward to.'**
  String get forwardEmpty;

  /// No description provided for @forwardSendTo.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =0{Send} other{Send to {count}}}'**
  String forwardSendTo(int count);

  /// No description provided for @forwardMax.
  ///
  /// In en, this message translates to:
  /// **'You can choose at most 10 chats.'**
  String get forwardMax;

  /// No description provided for @forwardDone.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{Forwarded to 1 chat} other{Forwarded to {count} chats}}'**
  String forwardDone(int count);

  /// No description provided for @forwardedLabel.
  ///
  /// In en, this message translates to:
  /// **'Forwarded'**
  String get forwardedLabel;

  /// No description provided for @sentBySupportLabel.
  ///
  /// In en, this message translates to:
  /// **'Sent by support'**
  String get sentBySupportLabel;

  /// No description provided for @sentByCoveringLabel.
  ///
  /// In en, this message translates to:
  /// **'{name}, covering for {supervisor}'**
  String sentByCoveringLabel(String name, String supervisor);

  /// Shown next to a message's time when its author edited it after sending.
  ///
  /// In en, this message translates to:
  /// **'Edited'**
  String get editedMark;

  /// No description provided for @selectAction.
  ///
  /// In en, this message translates to:
  /// **'Select'**
  String get selectAction;

  /// No description provided for @moreActions.
  ///
  /// In en, this message translates to:
  /// **'More'**
  String get moreActions;

  /// No description provided for @selectedCount.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 selected} other{{count} selected}}'**
  String selectedCount(int count);

  /// No description provided for @cancelSelection.
  ///
  /// In en, this message translates to:
  /// **'Cancel selection'**
  String get cancelSelection;

  /// No description provided for @searchInChat.
  ///
  /// In en, this message translates to:
  /// **'Search in chat'**
  String get searchInChat;

  /// No description provided for @searchMessagesHint.
  ///
  /// In en, this message translates to:
  /// **'Search messages'**
  String get searchMessagesHint;

  /// No description provided for @searchClose.
  ///
  /// In en, this message translates to:
  /// **'Close search'**
  String get searchClose;

  /// No description provided for @searchOlder.
  ///
  /// In en, this message translates to:
  /// **'Older match'**
  String get searchOlder;

  /// No description provided for @searchNewer.
  ///
  /// In en, this message translates to:
  /// **'Newer match'**
  String get searchNewer;

  /// No description provided for @searchNoMatches.
  ///
  /// In en, this message translates to:
  /// **'No matching messages'**
  String get searchNoMatches;

  /// Search filter: no type filter.
  ///
  /// In en, this message translates to:
  /// **'All'**
  String get searchFilterAll;

  /// Search filter and media tab: photos and videos.
  ///
  /// In en, this message translates to:
  /// **'Photos & videos'**
  String get searchFilterMedia;

  /// Search filter and media tab: documents.
  ///
  /// In en, this message translates to:
  /// **'Files'**
  String get searchFilterFiles;

  /// Search filter and media tab: voice notes.
  ///
  /// In en, this message translates to:
  /// **'Voice messages'**
  String get searchFilterVoice;

  /// Search filter and media tab: messages containing a link.
  ///
  /// In en, this message translates to:
  /// **'Links'**
  String get searchFilterLinks;

  /// Tooltip of the calendar button in chat search.
  ///
  /// In en, this message translates to:
  /// **'Jump to date'**
  String get searchPickDate;

  /// Shown when the chosen date is after the last message.
  ///
  /// In en, this message translates to:
  /// **'No messages from that date on'**
  String get searchNoMessagesFromDate;

  /// Tooltip to remove the chosen date.
  ///
  /// In en, this message translates to:
  /// **'Clear date'**
  String get searchClearDate;

  /// Tab of shared photos and videos.
  ///
  /// In en, this message translates to:
  /// **'Photos & videos'**
  String get mediaMediaTab;

  /// Tab of shared links.
  ///
  /// In en, this message translates to:
  /// **'Links'**
  String get mediaLinksTab;

  /// Tooltip: open the message in the chat.
  ///
  /// In en, this message translates to:
  /// **'Show in chat'**
  String get mediaOpenInChat;

  /// No description provided for @searchTooShort.
  ///
  /// In en, this message translates to:
  /// **'Type at least 2 characters'**
  String get searchTooShort;

  /// No description provided for @searchPosition.
  ///
  /// In en, this message translates to:
  /// **'{index} of {total}'**
  String searchPosition(int index, String total);

  /// No description provided for @searchPeopleSection.
  ///
  /// In en, this message translates to:
  /// **'People'**
  String get searchPeopleSection;

  /// No description provided for @membersSearchHint.
  ///
  /// In en, this message translates to:
  /// **'Search members'**
  String get membersSearchHint;

  /// No description provided for @membersSearchNone.
  ///
  /// In en, this message translates to:
  /// **'No member matches your search'**
  String get membersSearchNone;

  /// No description provided for @searchMessagesSection.
  ///
  /// In en, this message translates to:
  /// **'Messages'**
  String get searchMessagesSection;

  /// No description provided for @searchMessagesNone.
  ///
  /// In en, this message translates to:
  /// **'No matching messages in your chats'**
  String get searchMessagesNone;

  /// No description provided for @chatThemeAction.
  ///
  /// In en, this message translates to:
  /// **'Chat theme'**
  String get chatThemeAction;

  /// No description provided for @chatWallpaperBadType.
  ///
  /// In en, this message translates to:
  /// **'That is not a valid JPEG, PNG or WebP image.'**
  String get chatWallpaperBadType;

  /// No description provided for @chatWallpaperTooLarge.
  ///
  /// In en, this message translates to:
  /// **'That image is too large (4 MB at most).'**
  String get chatWallpaperTooLarge;

  /// No description provided for @chatWallpaperBadSize.
  ///
  /// In en, this message translates to:
  /// **'The image must be between 200 and 4096 pixels on each side.'**
  String get chatWallpaperBadSize;

  /// No description provided for @chatWallpaperAnimated.
  ///
  /// In en, this message translates to:
  /// **'An animated image cannot be used as a wallpaper.'**
  String get chatWallpaperAnimated;

  /// No description provided for @chatThemeHint.
  ///
  /// In en, this message translates to:
  /// **'Only you see this. It changes this chat\'s background on all your devices.'**
  String get chatThemeHint;

  /// No description provided for @chatThemeDefault.
  ///
  /// In en, this message translates to:
  /// **'Default'**
  String get chatThemeDefault;

  /// No description provided for @chatThemeLagoon.
  ///
  /// In en, this message translates to:
  /// **'Lagoon'**
  String get chatThemeLagoon;

  /// No description provided for @chatThemeSand.
  ///
  /// In en, this message translates to:
  /// **'Sand'**
  String get chatThemeSand;

  /// No description provided for @chatThemeRose.
  ///
  /// In en, this message translates to:
  /// **'Rose'**
  String get chatThemeRose;

  /// No description provided for @chatThemeSky.
  ///
  /// In en, this message translates to:
  /// **'Sky'**
  String get chatThemeSky;

  /// No description provided for @chatThemeLilac.
  ///
  /// In en, this message translates to:
  /// **'Lilac'**
  String get chatThemeLilac;

  /// No description provided for @chatThemeOlive.
  ///
  /// In en, this message translates to:
  /// **'Olive'**
  String get chatThemeOlive;

  /// No description provided for @chatThemeSlate.
  ///
  /// In en, this message translates to:
  /// **'Slate'**
  String get chatThemeSlate;

  /// No description provided for @chatThemeDusk.
  ///
  /// In en, this message translates to:
  /// **'Dusk'**
  String get chatThemeDusk;

  /// No description provided for @chatWallpaperTitle.
  ///
  /// In en, this message translates to:
  /// **'Photo wallpaper'**
  String get chatWallpaperTitle;

  /// No description provided for @chatWallpaperChoose.
  ///
  /// In en, this message translates to:
  /// **'Choose a photo'**
  String get chatWallpaperChoose;

  /// No description provided for @chatWallpaperReplace.
  ///
  /// In en, this message translates to:
  /// **'Change photo'**
  String get chatWallpaperReplace;

  /// No description provided for @chatWallpaperRemove.
  ///
  /// In en, this message translates to:
  /// **'Remove photo'**
  String get chatWallpaperRemove;

  /// No description provided for @teacherProfileTitle.
  ///
  /// In en, this message translates to:
  /// **'Teacher professional profile'**
  String get teacherProfileTitle;

  /// No description provided for @teacherProfileSettingsEntry.
  ///
  /// In en, this message translates to:
  /// **'Professional profile'**
  String get teacherProfileSettingsEntry;

  /// No description provided for @teacherProfileSettingsSubtitle.
  ///
  /// In en, this message translates to:
  /// **'What families read about you'**
  String get teacherProfileSettingsSubtitle;

  /// No description provided for @teacherProfileAboutSection.
  ///
  /// In en, this message translates to:
  /// **'About'**
  String get teacherProfileAboutSection;

  /// No description provided for @teacherProfileBioLabel.
  ///
  /// In en, this message translates to:
  /// **'Bio'**
  String get teacherProfileBioLabel;

  /// No description provided for @teacherProfileBioHint.
  ///
  /// In en, this message translates to:
  /// **'A short introduction for families.'**
  String get teacherProfileBioHint;

  /// No description provided for @teacherProfileProfessionalSection.
  ///
  /// In en, this message translates to:
  /// **'Professional information'**
  String get teacherProfileProfessionalSection;

  /// No description provided for @teacherProfileSpecializationLabel.
  ///
  /// In en, this message translates to:
  /// **'Specialization'**
  String get teacherProfileSpecializationLabel;

  /// No description provided for @teacherProfileQualificationsLabel.
  ///
  /// In en, this message translates to:
  /// **'Qualifications'**
  String get teacherProfileQualificationsLabel;

  /// No description provided for @teacherProfileExperienceLabel.
  ///
  /// In en, this message translates to:
  /// **'Experience'**
  String get teacherProfileExperienceLabel;

  /// No description provided for @teacherProfileLanguagesLabel.
  ///
  /// In en, this message translates to:
  /// **'Languages'**
  String get teacherProfileLanguagesLabel;

  /// No description provided for @teacherProfileLanguagesHint.
  ///
  /// In en, this message translates to:
  /// **'Separate each language with a comma.'**
  String get teacherProfileLanguagesHint;

  /// No description provided for @teacherProfileCertificatesSection.
  ///
  /// In en, this message translates to:
  /// **'Certificates'**
  String get teacherProfileCertificatesSection;

  /// No description provided for @teacherProfileCertificatesEmpty.
  ///
  /// In en, this message translates to:
  /// **'No certificates yet.'**
  String get teacherProfileCertificatesEmpty;

  /// No description provided for @teacherProfileAddCertificate.
  ///
  /// In en, this message translates to:
  /// **'Add certificate'**
  String get teacherProfileAddCertificate;

  /// No description provided for @teacherProfileCertificateTitleLabel.
  ///
  /// In en, this message translates to:
  /// **'Certificate title'**
  String get teacherProfileCertificateTitleLabel;

  /// No description provided for @teacherProfileCertificateIssuerLabel.
  ///
  /// In en, this message translates to:
  /// **'Issuing organization'**
  String get teacherProfileCertificateIssuerLabel;

  /// No description provided for @teacherProfileCertificateYearLabel.
  ///
  /// In en, this message translates to:
  /// **'Year issued'**
  String get teacherProfileCertificateYearLabel;

  /// No description provided for @teacherProfileCertificateFile.
  ///
  /// In en, this message translates to:
  /// **'Choose file'**
  String get teacherProfileCertificateFile;

  /// No description provided for @teacherProfileCertificateFileChosen.
  ///
  /// In en, this message translates to:
  /// **'{name} ready to upload'**
  String teacherProfileCertificateFileChosen(String name);

  /// No description provided for @teacherProfileCertificateUploading.
  ///
  /// In en, this message translates to:
  /// **'Uploading…'**
  String get teacherProfileCertificateUploading;

  /// No description provided for @teacherProfileCertificateOpen.
  ///
  /// In en, this message translates to:
  /// **'Open'**
  String get teacherProfileCertificateOpen;

  /// No description provided for @teacherProfileCertificateRemove.
  ///
  /// In en, this message translates to:
  /// **'Remove'**
  String get teacherProfileCertificateRemove;

  /// No description provided for @teacherProfileCertificateRemoveTitle.
  ///
  /// In en, this message translates to:
  /// **'Remove this certificate?'**
  String get teacherProfileCertificateRemoveTitle;

  /// No description provided for @teacherProfileCertificateRemoveBody.
  ///
  /// In en, this message translates to:
  /// **'It will be removed from your profile. The file is deleted.'**
  String get teacherProfileCertificateRemoveBody;

  /// No description provided for @teacherProfileCertificatePending.
  ///
  /// In en, this message translates to:
  /// **'Awaiting review'**
  String get teacherProfileCertificatePending;

  /// No description provided for @teacherProfileCertificateApproved.
  ///
  /// In en, this message translates to:
  /// **'Approved'**
  String get teacherProfileCertificateApproved;

  /// No description provided for @teacherProfileCertificateRejected.
  ///
  /// In en, this message translates to:
  /// **'Not accepted'**
  String get teacherProfileCertificateRejected;

  /// No description provided for @teacherProfileSave.
  ///
  /// In en, this message translates to:
  /// **'Save'**
  String get teacherProfileSave;

  /// No description provided for @teacherProfileSaving.
  ///
  /// In en, this message translates to:
  /// **'Saving…'**
  String get teacherProfileSaving;

  /// No description provided for @teacherProfileSaved.
  ///
  /// In en, this message translates to:
  /// **'Saved'**
  String get teacherProfileSaved;

  /// No description provided for @teacherProfileEmptyTitle.
  ///
  /// In en, this message translates to:
  /// **'Build your professional profile'**
  String get teacherProfileEmptyTitle;

  /// No description provided for @teacherProfileEmptyBody.
  ///
  /// In en, this message translates to:
  /// **'Tell families about your background. Your changes are saved and visible right away.'**
  String get teacherProfileEmptyBody;

  /// No description provided for @teacherProfileUnavailable.
  ///
  /// In en, this message translates to:
  /// **'Your professional profile is not available right now.'**
  String get teacherProfileUnavailable;

  /// No description provided for @teacherProfileCertificateTitleRequired.
  ///
  /// In en, this message translates to:
  /// **'Give the certificate a title.'**
  String get teacherProfileCertificateTitleRequired;

  /// No description provided for @teacherProfileCertificateFileRequired.
  ///
  /// In en, this message translates to:
  /// **'Choose a file first.'**
  String get teacherProfileCertificateFileRequired;

  /// No description provided for @teacherProfileCertificateBadType.
  ///
  /// In en, this message translates to:
  /// **'Choose a PDF, JPEG or PNG.'**
  String get teacherProfileCertificateBadType;

  /// No description provided for @teacherProfileCertificateTooLarge.
  ///
  /// In en, this message translates to:
  /// **'That file is larger than 10 MB.'**
  String get teacherProfileCertificateTooLarge;

  /// No description provided for @teacherProfileCertificateEdit.
  ///
  /// In en, this message translates to:
  /// **'Edit'**
  String get teacherProfileCertificateEdit;

  /// No description provided for @teacherProfileCertificateEditTitle.
  ///
  /// In en, this message translates to:
  /// **'Edit certificate'**
  String get teacherProfileCertificateEditTitle;

  /// No description provided for @teacherProfileCertificateEditNote.
  ///
  /// In en, this message translates to:
  /// **'Editing the details sends this certificate for review again. The file is not changed.'**
  String get teacherProfileCertificateEditNote;

  /// No description provided for @teacherProfileNameLabel.
  ///
  /// In en, this message translates to:
  /// **'Your name'**
  String get teacherProfileNameLabel;

  /// No description provided for @teacherProfileNameSave.
  ///
  /// In en, this message translates to:
  /// **'Save name'**
  String get teacherProfileNameSave;

  /// No description provided for @teacherProfileNameSaved.
  ///
  /// In en, this message translates to:
  /// **'Name saved'**
  String get teacherProfileNameSaved;

  /// No description provided for @teacherProfileNameRequired.
  ///
  /// In en, this message translates to:
  /// **'Enter your name.'**
  String get teacherProfileNameRequired;

  /// No description provided for @teacherProfilePhotoChoose.
  ///
  /// In en, this message translates to:
  /// **'Profile photo'**
  String get teacherProfilePhotoChoose;

  /// No description provided for @teacherProfilePhotoReplace.
  ///
  /// In en, this message translates to:
  /// **'Replace photo'**
  String get teacherProfilePhotoReplace;

  /// No description provided for @teacherProfilePhotoRemove.
  ///
  /// In en, this message translates to:
  /// **'Remove photo'**
  String get teacherProfilePhotoRemove;

  /// No description provided for @teacherProfilePhotoRemoveTitle.
  ///
  /// In en, this message translates to:
  /// **'Remove your photo?'**
  String get teacherProfilePhotoRemoveTitle;

  /// No description provided for @teacherProfilePhotoRemoveBody.
  ///
  /// In en, this message translates to:
  /// **'Your profile will show your initials instead.'**
  String get teacherProfilePhotoRemoveBody;

  /// No description provided for @teacherProfilePhotoUploading.
  ///
  /// In en, this message translates to:
  /// **'Uploading photo…'**
  String get teacherProfilePhotoUploading;

  /// No description provided for @teacherProfileCertificateSave.
  ///
  /// In en, this message translates to:
  /// **'Save certificate'**
  String get teacherProfileCertificateSave;

  /// No description provided for @myProfileTitle.
  ///
  /// In en, this message translates to:
  /// **'My profile'**
  String get myProfileTitle;

  /// No description provided for @myProfileSettingsSubtitle.
  ///
  /// In en, this message translates to:
  /// **'Your photo, name and about'**
  String get myProfileSettingsSubtitle;

  /// No description provided for @profileAboutLabel.
  ///
  /// In en, this message translates to:
  /// **'About'**
  String get profileAboutLabel;

  /// No description provided for @profileAboutHint.
  ///
  /// In en, this message translates to:
  /// **'A little about you'**
  String get profileAboutHint;

  /// No description provided for @profileAboutEmpty.
  ///
  /// In en, this message translates to:
  /// **'Nothing added yet'**
  String get profileAboutEmpty;

  /// No description provided for @profileNameLabel.
  ///
  /// In en, this message translates to:
  /// **'Name'**
  String get profileNameLabel;

  /// No description provided for @profileNameEmptyError.
  ///
  /// In en, this message translates to:
  /// **'Please enter a name'**
  String get profileNameEmptyError;

  /// No description provided for @profileNameTooLongError.
  ///
  /// In en, this message translates to:
  /// **'That name is too long'**
  String get profileNameTooLongError;

  /// No description provided for @profileAboutTooLongError.
  ///
  /// In en, this message translates to:
  /// **'That is too long'**
  String get profileAboutTooLongError;

  /// No description provided for @profileEdit.
  ///
  /// In en, this message translates to:
  /// **'Edit'**
  String get profileEdit;

  /// No description provided for @profileSave.
  ///
  /// In en, this message translates to:
  /// **'Save'**
  String get profileSave;

  /// No description provided for @profileCancel.
  ///
  /// In en, this message translates to:
  /// **'Cancel'**
  String get profileCancel;

  /// No description provided for @profileSaved.
  ///
  /// In en, this message translates to:
  /// **'Saved'**
  String get profileSaved;

  /// No description provided for @profileSaveFailed.
  ///
  /// In en, this message translates to:
  /// **'That could not be saved. Please try again.'**
  String get profileSaveFailed;

  /// No description provided for @profilePhotoRemoveFailed.
  ///
  /// In en, this message translates to:
  /// **'That photo could not be removed. Please try again.'**
  String get profilePhotoRemoveFailed;

  /// No description provided for @profilePhotoEditLabel.
  ///
  /// In en, this message translates to:
  /// **'Change your photo'**
  String get profilePhotoEditLabel;

  /// No description provided for @profileChildPhotoEditLabel.
  ///
  /// In en, this message translates to:
  /// **'Change {name}\'s photo'**
  String profileChildPhotoEditLabel(String name);

  /// No description provided for @profileChildEditTitle.
  ///
  /// In en, this message translates to:
  /// **'{name}\'s profile'**
  String profileChildEditTitle(String name);

  /// No description provided for @profileLoadFailed.
  ///
  /// In en, this message translates to:
  /// **'Your profile could not be loaded.'**
  String get profileLoadFailed;

  /// No description provided for @ticketReportChoose.
  ///
  /// In en, this message translates to:
  /// **'What happened in this lesson?'**
  String get ticketReportChoose;

  /// No description provided for @ticketReportAttended.
  ///
  /// In en, this message translates to:
  /// **'Student attended'**
  String get ticketReportAttended;

  /// No description provided for @ticketReportNotAttended.
  ///
  /// In en, this message translates to:
  /// **'Student did not attend'**
  String get ticketReportNotAttended;

  /// No description provided for @ticketAbsenceConfirm.
  ///
  /// In en, this message translates to:
  /// **'The group will be told that the student did not attend this lesson.'**
  String get ticketAbsenceConfirm;

  /// No description provided for @reportLessonNumberLabel.
  ///
  /// In en, this message translates to:
  /// **'Lesson number'**
  String get reportLessonNumberLabel;

  /// No description provided for @reportTopicsLabel.
  ///
  /// In en, this message translates to:
  /// **'What did the student learn?'**
  String get reportTopicsLabel;

  /// No description provided for @reportDetailsLabel.
  ///
  /// In en, this message translates to:
  /// **'Details (optional, short)'**
  String get reportDetailsLabel;

  /// No description provided for @reportPerformanceLabel.
  ///
  /// In en, this message translates to:
  /// **'Performance in this lesson'**
  String get reportPerformanceLabel;

  /// No description provided for @reportNextLabel.
  ///
  /// In en, this message translates to:
  /// **'For the next lesson'**
  String get reportNextLabel;

  /// No description provided for @reportHomeworkDetailsLabel.
  ///
  /// In en, this message translates to:
  /// **'Homework details (optional)'**
  String get reportHomeworkDetailsLabel;

  /// No description provided for @reportPrivateNoteLabel.
  ///
  /// In en, this message translates to:
  /// **'Private note (supervisors only)'**
  String get reportPrivateNoteLabel;

  /// No description provided for @reportNeedsCovered.
  ///
  /// In en, this message translates to:
  /// **'Choose a topic or write a short line.'**
  String get reportNeedsCovered;

  /// No description provided for @reportEdit.
  ///
  /// In en, this message translates to:
  /// **'Edit report'**
  String get reportEdit;

  /// No description provided for @reportUpdated.
  ///
  /// In en, this message translates to:
  /// **'Report updated'**
  String get reportUpdated;

  /// No description provided for @topicNewMemorization.
  ///
  /// In en, this message translates to:
  /// **'New memorization'**
  String get topicNewMemorization;

  /// No description provided for @topicRevision.
  ///
  /// In en, this message translates to:
  /// **'Revision'**
  String get topicRevision;

  /// No description provided for @topicRecitation.
  ///
  /// In en, this message translates to:
  /// **'Recitation'**
  String get topicRecitation;

  /// No description provided for @topicTajweed.
  ///
  /// In en, this message translates to:
  /// **'Tajweed rules'**
  String get topicTajweed;

  /// No description provided for @topicReading.
  ///
  /// In en, this message translates to:
  /// **'Reading'**
  String get topicReading;

  /// No description provided for @topicWriting.
  ///
  /// In en, this message translates to:
  /// **'Writing'**
  String get topicWriting;

  /// No description provided for @topicGrammar.
  ///
  /// In en, this message translates to:
  /// **'Grammar'**
  String get topicGrammar;

  /// No description provided for @topicVocabulary.
  ///
  /// In en, this message translates to:
  /// **'Vocabulary'**
  String get topicVocabulary;

  /// No description provided for @topicIslamicStudies.
  ///
  /// In en, this message translates to:
  /// **'Islamic studies'**
  String get topicIslamicStudies;

  /// No description provided for @topicAssessment.
  ///
  /// In en, this message translates to:
  /// **'Test / assessment'**
  String get topicAssessment;

  /// No description provided for @taskMemorizeNew.
  ///
  /// In en, this message translates to:
  /// **'Memorize the new part'**
  String get taskMemorizeNew;

  /// No description provided for @taskRevisePrevious.
  ///
  /// In en, this message translates to:
  /// **'Revise previous lessons'**
  String get taskRevisePrevious;

  /// No description provided for @taskPractiseRecitation.
  ///
  /// In en, this message translates to:
  /// **'Practise recitation'**
  String get taskPractiseRecitation;

  /// No description provided for @taskPractiseReading.
  ///
  /// In en, this message translates to:
  /// **'Practise reading'**
  String get taskPractiseReading;

  /// No description provided for @taskWrittenHomework.
  ///
  /// In en, this message translates to:
  /// **'Written homework'**
  String get taskWrittenHomework;

  /// No description provided for @taskPrepareNext.
  ///
  /// In en, this message translates to:
  /// **'Prepare the next lesson'**
  String get taskPrepareNext;

  /// No description provided for @taskNothing.
  ///
  /// In en, this message translates to:
  /// **'Nothing this time'**
  String get taskNothing;

  /// No description provided for @level5.
  ///
  /// In en, this message translates to:
  /// **'Excellent'**
  String get level5;

  /// No description provided for @level4.
  ///
  /// In en, this message translates to:
  /// **'Very good'**
  String get level4;

  /// No description provided for @level3.
  ///
  /// In en, this message translates to:
  /// **'Good'**
  String get level3;

  /// No description provided for @level2.
  ///
  /// In en, this message translates to:
  /// **'Fair'**
  String get level2;

  /// No description provided for @level1.
  ///
  /// In en, this message translates to:
  /// **'Needs more work'**
  String get level1;

  /// No description provided for @cardLessonNumber.
  ///
  /// In en, this message translates to:
  /// **'Lesson no.'**
  String get cardLessonNumber;

  /// No description provided for @cardNextLesson.
  ///
  /// In en, this message translates to:
  /// **'For the next lesson'**
  String get cardNextLesson;

  /// No description provided for @cardPerformance.
  ///
  /// In en, this message translates to:
  /// **'Performance'**
  String get cardPerformance;

  /// No description provided for @cardCorrectedTitle.
  ///
  /// In en, this message translates to:
  /// **'Lesson record corrected'**
  String get cardCorrectedTitle;

  /// No description provided for @cardCorrectedNow.
  ///
  /// In en, this message translates to:
  /// **'Now recorded as'**
  String get cardCorrectedNow;

  /// No description provided for @cardExcusedAfterTitle.
  ///
  /// In en, this message translates to:
  /// **'Excused after the lesson started'**
  String get cardExcusedAfterTitle;

  /// No description provided for @cardReportCorrected.
  ///
  /// In en, this message translates to:
  /// **'Corrected by the supervisor'**
  String get cardReportCorrected;

  /// No description provided for @cardOutcomeHeld.
  ///
  /// In en, this message translates to:
  /// **'The student attended'**
  String get cardOutcomeHeld;

  /// No description provided for @cardOutcomeStudentNoShow.
  ///
  /// In en, this message translates to:
  /// **'The student did not attend'**
  String get cardOutcomeStudentNoShow;

  /// No description provided for @cardOutcomeExcusedBefore.
  ///
  /// In en, this message translates to:
  /// **'Student excused before the start'**
  String get cardOutcomeExcusedBefore;

  /// No description provided for @cardOutcomeExcusedAfter.
  ///
  /// In en, this message translates to:
  /// **'Student excused after the start'**
  String get cardOutcomeExcusedAfter;

  /// No description provided for @cardOutcomeTeacherApology.
  ///
  /// In en, this message translates to:
  /// **'The teacher apologised'**
  String get cardOutcomeTeacherApology;

  /// No description provided for @cardOutcomeTeacherNoShow.
  ///
  /// In en, this message translates to:
  /// **'The teacher was absent'**
  String get cardOutcomeTeacherNoShow;

  /// No description provided for @cardOutcomeCancelled.
  ///
  /// In en, this message translates to:
  /// **'Cancelled'**
  String get cardOutcomeCancelled;

  /// No description provided for @makeupOtherTime.
  ///
  /// In en, this message translates to:
  /// **'Another agreed date and time'**
  String get makeupOtherTime;

  /// No description provided for @makeupAgreedHint.
  ///
  /// In en, this message translates to:
  /// **'Record the make-up once you and the family have agreed on a time.'**
  String get makeupAgreedHint;

  /// The make-up time picked outside the free-slot list.
  ///
  /// In en, this message translates to:
  /// **'Chosen: {when}'**
  String makeupChosen(String when);

  /// No description provided for @groupChildrenTitle.
  ///
  /// In en, this message translates to:
  /// **'Children in this group'**
  String get groupChildrenTitle;

  /// A child's age in whole years.
  ///
  /// In en, this message translates to:
  /// **'{age, plural, =1{1 year} other{{age} years}}'**
  String groupChildAge(int age);

  /// No description provided for @groupChildAgeLabel.
  ///
  /// In en, this message translates to:
  /// **'Age'**
  String get groupChildAgeLabel;

  /// No description provided for @groupChildCourse.
  ///
  /// In en, this message translates to:
  /// **'Course'**
  String get groupChildCourse;

  /// No description provided for @groupChildSchedule.
  ///
  /// In en, this message translates to:
  /// **'Lesson days and times'**
  String get groupChildSchedule;

  /// No description provided for @groupChildPackage.
  ///
  /// In en, this message translates to:
  /// **'Package'**
  String get groupChildPackage;

  /// The package size in lessons.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 lesson} other{{count} lessons}}'**
  String groupChildPackageLessons(int count);

  /// No description provided for @groupChildTeacher.
  ///
  /// In en, this message translates to:
  /// **'Teacher'**
  String get groupChildTeacher;

  /// No description provided for @groupChildNotSet.
  ///
  /// In en, this message translates to:
  /// **'Not set'**
  String get groupChildNotSet;

  /// No description provided for @groupChildNoSchedule.
  ///
  /// In en, this message translates to:
  /// **'No regular times yet'**
  String get groupChildNoSchedule;

  /// A lesson's length in minutes.
  ///
  /// In en, this message translates to:
  /// **'{minutes, plural, =1{1 min} other{{minutes} min}}'**
  String groupChildMinutes(int minutes);

  /// No description provided for @signupOpen.
  ///
  /// In en, this message translates to:
  /// **'First time? Set up your account'**
  String get signupOpen;

  /// No description provided for @signupTitle.
  ///
  /// In en, this message translates to:
  /// **'Set up your account'**
  String get signupTitle;

  /// No description provided for @signupEmailIntro.
  ///
  /// In en, this message translates to:
  /// **'Enter the e-mail address you gave the academy when you enrolled.'**
  String get signupEmailIntro;

  /// No description provided for @signupEmailLabel.
  ///
  /// In en, this message translates to:
  /// **'E-mail'**
  String get signupEmailLabel;

  /// No description provided for @signupEmailInvalid.
  ///
  /// In en, this message translates to:
  /// **'Enter a valid e-mail address.'**
  String get signupEmailInvalid;

  /// No description provided for @signupSendCode.
  ///
  /// In en, this message translates to:
  /// **'Get my code'**
  String get signupSendCode;

  /// No description provided for @signupCodeSent.
  ///
  /// In en, this message translates to:
  /// **'Your supervisor will send you a 6-digit code on WhatsApp. Enter it below with the password you want.'**
  String get signupCodeSent;

  /// No description provided for @signupCodeLabel.
  ///
  /// In en, this message translates to:
  /// **'6-digit code'**
  String get signupCodeLabel;

  /// No description provided for @signupPasswordLabel.
  ///
  /// In en, this message translates to:
  /// **'New password (at least 4 characters)'**
  String get signupPasswordLabel;

  /// No description provided for @signupPasswordConfirmLabel.
  ///
  /// In en, this message translates to:
  /// **'Repeat the password'**
  String get signupPasswordConfirmLabel;

  /// No description provided for @signupPasswordTooShort.
  ///
  /// In en, this message translates to:
  /// **'Use at least 4 characters.'**
  String get signupPasswordTooShort;

  /// No description provided for @signupPasswordsDiffer.
  ///
  /// In en, this message translates to:
  /// **'The passwords do not match.'**
  String get signupPasswordsDiffer;

  /// No description provided for @signupFinish.
  ///
  /// In en, this message translates to:
  /// **'Set up my account'**
  String get signupFinish;

  /// No description provided for @signupCodeInvalid.
  ///
  /// In en, this message translates to:
  /// **'The e-mail and the code do not match. Check that the e-mail is typed correctly and that you are using the code you were sent.'**
  String get signupCodeInvalid;

  /// No description provided for @signupNewCode.
  ///
  /// In en, this message translates to:
  /// **'Send my code again'**
  String get signupNewCode;

  /// No description provided for @signupTooMany.
  ///
  /// In en, this message translates to:
  /// **'Too many attempts. Try again in a few minutes.'**
  String get signupTooMany;

  /// No description provided for @signupFailed.
  ///
  /// In en, this message translates to:
  /// **'Something went wrong. Try again.'**
  String get signupFailed;

  /// No description provided for @resetOpen.
  ///
  /// In en, this message translates to:
  /// **'Forgot your password? I have a set-up or reset code'**
  String get resetOpen;

  /// No description provided for @resetTitle.
  ///
  /// In en, this message translates to:
  /// **'Set your password'**
  String get resetTitle;

  /// No description provided for @resetIntro.
  ///
  /// In en, this message translates to:
  /// **'Ask the academy for a one-time code. Then enter your login, the code and a new password of your own. Nobody else will know it.'**
  String get resetIntro;

  /// No description provided for @resetUsernameLabel.
  ///
  /// In en, this message translates to:
  /// **'Your login (e-mail)'**
  String get resetUsernameLabel;

  /// No description provided for @resetUsernameRequired.
  ///
  /// In en, this message translates to:
  /// **'Enter your login.'**
  String get resetUsernameRequired;

  /// No description provided for @resetCodeLabel.
  ///
  /// In en, this message translates to:
  /// **'6-digit code'**
  String get resetCodeLabel;

  /// No description provided for @resetCodeInvalid.
  ///
  /// In en, this message translates to:
  /// **'That code is not valid, has expired or was already used. Ask the academy for a new one.'**
  String get resetCodeInvalid;

  /// No description provided for @resetFinish.
  ///
  /// In en, this message translates to:
  /// **'Set password'**
  String get resetFinish;

  /// No description provided for @recoveryOpen.
  ///
  /// In en, this message translates to:
  /// **'Forgot your password?'**
  String get recoveryOpen;

  /// TEACHER-023: Settings row and screen title.
  ///
  /// In en, this message translates to:
  /// **'Change password'**
  String get changePasswordTitle;

  /// No description provided for @changePasswordCurrentLabel.
  ///
  /// In en, this message translates to:
  /// **'Current password'**
  String get changePasswordCurrentLabel;

  /// No description provided for @changePasswordWrongCurrent.
  ///
  /// In en, this message translates to:
  /// **'That is not your current password.'**
  String get changePasswordWrongCurrent;

  /// No description provided for @changePasswordCurrentRequired.
  ///
  /// In en, this message translates to:
  /// **'Enter your current password.'**
  String get changePasswordCurrentRequired;

  /// No description provided for @changePasswordUnchanged.
  ///
  /// In en, this message translates to:
  /// **'Choose a password different from your current one.'**
  String get changePasswordUnchanged;

  /// No description provided for @changePasswordAction.
  ///
  /// In en, this message translates to:
  /// **'Change password'**
  String get changePasswordAction;

  /// No description provided for @changePasswordDone.
  ///
  /// In en, this message translates to:
  /// **'Password changed. You were signed out on your other devices.'**
  String get changePasswordDone;

  /// No description provided for @recoveryTitle.
  ///
  /// In en, this message translates to:
  /// **'Get back into your account'**
  String get recoveryTitle;

  /// No description provided for @recoveryIntro.
  ///
  /// In en, this message translates to:
  /// **'Choose what you need help with. It only takes a minute.'**
  String get recoveryIntro;

  /// No description provided for @recoveryUnavailable.
  ///
  /// In en, this message translates to:
  /// **'To get back into your account, ask your supervisor for a one-time reset code, then enter it here.'**
  String get recoveryUnavailable;

  /// No description provided for @recoveryForgotPassword.
  ///
  /// In en, this message translates to:
  /// **'I forgot my password'**
  String get recoveryForgotPassword;

  /// No description provided for @recoveryForgotPasswordHint.
  ///
  /// In en, this message translates to:
  /// **'Parents: we\'ll e-mail a code to the address you sign in with.'**
  String get recoveryForgotPasswordHint;

  /// No description provided for @recoveryForgotEmail.
  ///
  /// In en, this message translates to:
  /// **'I forgot my e-mail'**
  String get recoveryForgotEmail;

  /// No description provided for @recoveryForgotEmailHint.
  ///
  /// In en, this message translates to:
  /// **'We\'ll send a code on WhatsApp to the phone number the academy has for you.'**
  String get recoveryForgotEmailHint;

  /// No description provided for @recoveryHaveCode.
  ///
  /// In en, this message translates to:
  /// **'I have a set-up or reset code'**
  String get recoveryHaveCode;

  /// No description provided for @recoveryHaveCodeHint.
  ///
  /// In en, this message translates to:
  /// **'Your supervisor gave you a one-time set-up or reset code.'**
  String get recoveryHaveCodeHint;

  /// No description provided for @recoveryStillStuck.
  ///
  /// In en, this message translates to:
  /// **'Still stuck? Your supervisor can send you a one-time reset code.'**
  String get recoveryStillStuck;

  /// No description provided for @recoveryStep.
  ///
  /// In en, this message translates to:
  /// **'Step {number} of {total}'**
  String recoveryStep(int number, int total);

  /// No description provided for @recoverySendCode.
  ///
  /// In en, this message translates to:
  /// **'Send code'**
  String get recoverySendCode;

  /// No description provided for @recoveryResend.
  ///
  /// In en, this message translates to:
  /// **'Send a new code'**
  String get recoveryResend;

  /// No description provided for @recoveryResendIn.
  ///
  /// In en, this message translates to:
  /// **'Send a new code in {seconds} s'**
  String recoveryResendIn(int seconds);

  /// No description provided for @recoveryResent.
  ///
  /// In en, this message translates to:
  /// **'A new code is on its way. Only the newest code works.'**
  String get recoveryResent;

  /// No description provided for @recoveryContinue.
  ///
  /// In en, this message translates to:
  /// **'Continue'**
  String get recoveryContinue;

  /// No description provided for @recoveryChangeEmail.
  ///
  /// In en, this message translates to:
  /// **'Use a different e-mail'**
  String get recoveryChangeEmail;

  /// No description provided for @recoveryChangePhone.
  ///
  /// In en, this message translates to:
  /// **'Use a different number'**
  String get recoveryChangePhone;

  /// No description provided for @recoveryCodeFormat.
  ///
  /// In en, this message translates to:
  /// **'Enter the 6 digits of the code.'**
  String get recoveryCodeFormat;

  /// No description provided for @recoveryCodeInvalid.
  ///
  /// In en, this message translates to:
  /// **'That code is wrong or has expired. Check it, or send a new one.'**
  String get recoveryCodeInvalid;

  /// No description provided for @forgotPasswordTitle.
  ///
  /// In en, this message translates to:
  /// **'Reset your password'**
  String get forgotPasswordTitle;

  /// No description provided for @forgotPasswordIntro.
  ///
  /// In en, this message translates to:
  /// **'Parents: enter the e-mail you sign in with and we\'ll send you a 6-digit code. Teachers and staff: nothing is sent from here. Your code comes from your supervisor; go back and choose “I have a set-up or reset code”.'**
  String get forgotPasswordIntro;

  /// No description provided for @forgotPasswordCodeSent.
  ///
  /// In en, this message translates to:
  /// **'If {email} is a parent account, a 6-digit code is on its way. It works for {minutes, plural, =1{1 minute} other{{minutes} minutes}}; check your spam folder if you can\'t see it. Then choose a new password. Teachers and staff: nothing is sent from here; your code comes from your supervisor.'**
  String forgotPasswordCodeSent(String email, int minutes);

  /// No description provided for @forgotEmailTitle.
  ///
  /// In en, this message translates to:
  /// **'Find your sign-in e-mail'**
  String get forgotEmailTitle;

  /// No description provided for @forgotEmailIntro.
  ///
  /// In en, this message translates to:
  /// **'Enter your phone number, the one the academy has for you. We\'ll send a 6-digit code to it on WhatsApp.'**
  String get forgotEmailIntro;

  /// No description provided for @forgotEmailPhoneLabel.
  ///
  /// In en, this message translates to:
  /// **'Phone number'**
  String get forgotEmailPhoneLabel;

  /// No description provided for @forgotEmailPhoneHint.
  ///
  /// In en, this message translates to:
  /// **'If your number is not Egyptian, start with + and the country code.'**
  String get forgotEmailPhoneHint;

  /// No description provided for @forgotEmailPhoneInvalid.
  ///
  /// In en, this message translates to:
  /// **'Enter your phone number.'**
  String get forgotEmailPhoneInvalid;

  /// No description provided for @forgotEmailCodeSent.
  ///
  /// In en, this message translates to:
  /// **'If this number is on file, a 6-digit code is on its way on WhatsApp. It works for {minutes, plural, =1{1 minute} other{{minutes} minutes}}.'**
  String forgotEmailCodeSent(int minutes);

  /// No description provided for @forgotEmailFound.
  ///
  /// In en, this message translates to:
  /// **'Your sign-in e-mail is:'**
  String get forgotEmailFound;

  /// No description provided for @forgotEmailFoundMany.
  ///
  /// In en, this message translates to:
  /// **'This phone number belongs to more than one account. Choose the one you want:'**
  String get forgotEmailFoundMany;

  /// No description provided for @forgotEmailSignIn.
  ///
  /// In en, this message translates to:
  /// **'Sign in with this e-mail'**
  String get forgotEmailSignIn;

  /// No description provided for @forgotEmailSetPassword.
  ///
  /// In en, this message translates to:
  /// **'I forgot my password too'**
  String get forgotEmailSetPassword;

  /// No description provided for @studentProfileTitle.
  ///
  /// In en, this message translates to:
  /// **'Student profile'**
  String get studentProfileTitle;

  /// No description provided for @studentProfileView.
  ///
  /// In en, this message translates to:
  /// **'View profile'**
  String get studentProfileView;

  /// No description provided for @studentProfileTeacher.
  ///
  /// In en, this message translates to:
  /// **'Assigned teacher'**
  String get studentProfileTeacher;

  /// No description provided for @studentProfileSchedule.
  ///
  /// In en, this message translates to:
  /// **'Class schedule'**
  String get studentProfileSchedule;

  /// Under a student's weekly lesson times: the time zone they are written in (an IANA name such as Africa/Cairo).
  ///
  /// In en, this message translates to:
  /// **'Times in {zone}'**
  String studentProfileTimeZone(String zone);

  /// No description provided for @studentProfileNotYoursTitle.
  ///
  /// In en, this message translates to:
  /// **'You can\'t open this student\'s profile'**
  String get studentProfileNotYoursTitle;

  /// No description provided for @studentProfileNotYoursBody.
  ///
  /// In en, this message translates to:
  /// **'Only the student\'s own teacher can see it.'**
  String get studentProfileNotYoursBody;

  /// No description provided for @myPaymentsTitle.
  ///
  /// In en, this message translates to:
  /// **'Payments'**
  String get myPaymentsTitle;

  /// No description provided for @myPaymentsSettingsSubtitle.
  ///
  /// In en, this message translates to:
  /// **'Your instalments and what has been paid'**
  String get myPaymentsSettingsSubtitle;

  /// No description provided for @billingPlanLabel.
  ///
  /// In en, this message translates to:
  /// **'Plan'**
  String get billingPlanLabel;

  /// The family's subscription plan, by its length in months.
  ///
  /// In en, this message translates to:
  /// **'{months, plural, =1{1-month plan} other{{months}-month plan}}'**
  String billingPlanMonths(int months);

  /// No description provided for @billingNoPlan.
  ///
  /// In en, this message translates to:
  /// **'No plan'**
  String get billingNoPlan;

  /// No description provided for @billingMethodLabel.
  ///
  /// In en, this message translates to:
  /// **'Payment method'**
  String get billingMethodLabel;

  /// No description provided for @billingMethodInvoice.
  ///
  /// In en, this message translates to:
  /// **'Invoice'**
  String get billingMethodInvoice;

  /// No description provided for @billingMethodBankTransfer.
  ///
  /// In en, this message translates to:
  /// **'Bank transfer'**
  String get billingMethodBankTransfer;

  /// No description provided for @billingNotSet.
  ///
  /// In en, this message translates to:
  /// **'Not set'**
  String get billingNotSet;

  /// No description provided for @billingPaidTotal.
  ///
  /// In en, this message translates to:
  /// **'Paid'**
  String get billingPaidTotal;

  /// No description provided for @billingOutstandingTotal.
  ///
  /// In en, this message translates to:
  /// **'Outstanding'**
  String get billingOutstandingTotal;

  /// No description provided for @billingOverdueTotal.
  ///
  /// In en, this message translates to:
  /// **'of which overdue'**
  String get billingOverdueTotal;

  /// No description provided for @billingInstalmentsTitle.
  ///
  /// In en, this message translates to:
  /// **'Instalments'**
  String get billingInstalmentsTitle;

  /// No description provided for @billingStatusOverdue.
  ///
  /// In en, this message translates to:
  /// **'Overdue'**
  String get billingStatusOverdue;

  /// No description provided for @billingStatusDue.
  ///
  /// In en, this message translates to:
  /// **'Due today'**
  String get billingStatusDue;

  /// No description provided for @billingStatusUpcoming.
  ///
  /// In en, this message translates to:
  /// **'Upcoming'**
  String get billingStatusUpcoming;

  /// No description provided for @billingStatusPaid.
  ///
  /// In en, this message translates to:
  /// **'Paid'**
  String get billingStatusPaid;

  /// No description provided for @billingFamily.
  ///
  /// In en, this message translates to:
  /// **'Family'**
  String get billingFamily;

  /// An instalment's due date, already formatted for the reader.
  ///
  /// In en, this message translates to:
  /// **'Due {date}'**
  String billingDueOn(String date);

  /// A paid instalment: the day it was paid and how.
  ///
  /// In en, this message translates to:
  /// **'Paid {date} · {method}'**
  String billingPaidOn(String date, String method);

  /// A paid instalment whose payment method is not known.
  ///
  /// In en, this message translates to:
  /// **'Paid {date}'**
  String billingPaidOnNoMethod(String date);

  /// How many days an overdue instalment is late.
  ///
  /// In en, this message translates to:
  /// **'{days, plural, =1{1 day late} other{{days} days late}}'**
  String billingDaysLate(int days);

  /// How many days until an upcoming instalment is due.
  ///
  /// In en, this message translates to:
  /// **'{days, plural, =1{in 1 day} other{in {days} days}}'**
  String billingDaysUntil(int days);

  /// No description provided for @billingEmptyTitle.
  ///
  /// In en, this message translates to:
  /// **'No payments yet'**
  String get billingEmptyTitle;

  /// No description provided for @billingEmptyBody.
  ///
  /// In en, this message translates to:
  /// **'Your instalments will appear here.'**
  String get billingEmptyBody;

  /// No description provided for @billingDeniedTitle.
  ///
  /// In en, this message translates to:
  /// **'Payments are shown to the family\'s parents'**
  String get billingDeniedTitle;

  /// No description provided for @billingDeniedBody.
  ///
  /// In en, this message translates to:
  /// **'If you have a question, ask the academy.'**
  String get billingDeniedBody;

  /// No description provided for @tabPayments.
  ///
  /// In en, this message translates to:
  /// **'Payments'**
  String get tabPayments;

  /// PD-30: the parent's bottom tab and screen for each child's subscription and the family's payments.
  ///
  /// In en, this message translates to:
  /// **'Packages'**
  String get tabSubscriptions;

  /// PD-30: a plan's length, as in "3 Months — 24 Lessons".
  ///
  /// In en, this message translates to:
  /// **'{months, plural, =1{1 Month} other{{months} Months}}'**
  String subscriptionMonthCount(int months);

  /// PD-30: a plan's lessons, as in "3 Months — 24 Lessons".
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 Lesson} other{{count} Lessons}}'**
  String subscriptionLessonCount(int count);

  /// PD-30: a plan's length beside its lessons: "3 Months — 24 Lessons".
  ///
  /// In en, this message translates to:
  /// **'{months} — {lessons}'**
  String subscriptionPlanLessons(String months, String lessons);

  /// PD-30: a child with no subscription on record.
  ///
  /// In en, this message translates to:
  /// **'No lesson package yet'**
  String get subscriptionNone;

  /// PD-30: a child's lessons left in their subscriptions.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =0{No lessons left} =1{1 lesson left} other{{count} lessons left}}'**
  String subscriptionLessonsLeft(int count);

  /// PD-30: lessons used up; the lessons that may still happen while renewal is awaited.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =0{No grace lessons left} =1{1 grace lesson left} other{{count} grace lessons left}}'**
  String subscriptionGraceLeft(int count);

  /// PD-30: a child's subscription chip: lessons go on.
  ///
  /// In en, this message translates to:
  /// **'Active'**
  String get subscriptionStateOpen;

  /// PD-30: a child's subscription chip: lessons used up, grace lessons left.
  ///
  /// In en, this message translates to:
  /// **'Next package due'**
  String get subscriptionStateGrace;

  /// PD-30: a child's subscription chip: locked for payment.
  ///
  /// In en, this message translates to:
  /// **'Paused'**
  String get subscriptionStateLocked;

  /// PD-30: why a child is locked: the subscription's lessons are used up.
  ///
  /// In en, this message translates to:
  /// **'Lessons used up'**
  String get subscriptionLessonsUsedUp;

  /// PD-30: why a child is locked: an instalment unpaid since the day after its due date.
  ///
  /// In en, this message translates to:
  /// **'Instalment {label} overdue since {date}'**
  String subscriptionOverdueSince(String label, String date);

  /// PD-30: a locked child with nothing to pay yet: ask the academy to renew.
  ///
  /// In en, this message translates to:
  /// **'Request the next package'**
  String get subscriptionRequestRenewal;

  /// PD-30: the renewal was asked for today.
  ///
  /// In en, this message translates to:
  /// **'Next package requested'**
  String get subscriptionRenewalRequested;

  /// PD-30 D-3 (owner, 2026-11-06): the informational banner above the composer when a child's new lesson bookings are paused. The chat stays open.
  ///
  /// In en, this message translates to:
  /// **'New lessons are paused'**
  String get lockBannerTitle;

  /// PD-30: the locked banner, a parent's line: the child's lessons are used up.
  ///
  /// In en, this message translates to:
  /// **'{name}: lessons used up'**
  String lockBannerChildBalance(String name);

  /// PD-30: the locked banner, a parent's line: an instalment is overdue.
  ///
  /// In en, this message translates to:
  /// **'{name}: instalment {label} overdue since {date}'**
  String lockBannerChildOverdue(String name, String label, String date);

  /// PD-30 D-3: a child's line when the server sent no reason (a parent or staff).
  ///
  /// In en, this message translates to:
  /// **'{name}: new lessons paused'**
  String lockBannerChildPaused(String name);

  /// PD-30 D-3: the banner's line everyone reads, the teacher included. Nothing financial.
  ///
  /// In en, this message translates to:
  /// **'The chat stays open, and lessons already booked go ahead.'**
  String get lockBannerGeneric;

  /// PD-30: the banner's button, a parent only.
  ///
  /// In en, this message translates to:
  /// **'Go to Packages'**
  String get lockBannerOpenSubscriptions;

  /// PD-63 stage 4: where a parent's composer was, when the package has no lessons left.
  ///
  /// In en, this message translates to:
  /// **'This package is finished'**
  String get packageClosedTitle;

  /// PD-63 stage 4: what still works.
  ///
  /// In en, this message translates to:
  /// **'You can still read every message, report and card in this group. Writing opens again when the package is renewed.'**
  String get packageClosedRead;

  /// PD-63 stage 4: what the finished package covered.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, one{{name}: 1 lesson, {from} to {to}} other{{name}: {count} lessons, {from} to {to}}}'**
  String packageClosedCovered(String name, int count, String from, String to);

  /// PD-63 stage 4: the same, when the dates are not known.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, one{{name}: 1 lesson} other{{name}: {count} lessons}}'**
  String packageClosedCoveredShort(String name, int count);

  /// PD-63 stage 4: how to renew.
  ///
  /// In en, this message translates to:
  /// **'To renew, open Packages and request the next one, or tell your supervisor. The group opens again by itself as soon as the renewal is recorded.'**
  String get packageClosedHow;

  /// PD-30: the report's lesson number within the child's subscription.
  ///
  /// In en, this message translates to:
  /// **'Lesson {number} of {total}'**
  String reportLessonOf(int number, int total);

  /// PD-30: a report card's lesson number within the subscription.
  ///
  /// In en, this message translates to:
  /// **'{number} of {total}'**
  String cardLessonNumberOf(int number, int total);

  /// PD-30: a Schedule lesson suspended.
  ///
  /// In en, this message translates to:
  /// **'Suspended'**
  String get outcomeSuspended;

  /// PD-30: a Schedule lesson the system suspended while the child's group is locked for payment. No amount, no reason.
  ///
  /// In en, this message translates to:
  /// **'Suspended — payment'**
  String get outcomeSuspendedPayment;

  /// PD-30 D-3: the group card when a child's new lessons pause (no reason: the teacher reads it).
  ///
  /// In en, this message translates to:
  /// **'New lessons paused'**
  String get cardLessonsPausedTitle;

  /// PD-30 D-3: the group card's line under the child. Nothing financial: the teacher reads it.
  ///
  /// In en, this message translates to:
  /// **'Lessons already booked go ahead, and this chat stays open.'**
  String get cardLessonsPausedBody;

  /// PD-30: the family's direct-chat card when a child is locked.
  ///
  /// In en, this message translates to:
  /// **'New lessons paused — payment'**
  String get cardSubscriptionLockedTitle;

  /// PD-30 D-3: the last line of the family's direct-chat card.
  ///
  /// In en, this message translates to:
  /// **'Lessons already booked go ahead. To book new lessons, request the next package or pay the instalment in Packages.'**
  String get cardSubscriptionLockedHint;

  /// PD-30: the group card when a locked child's lessons resume.
  ///
  /// In en, this message translates to:
  /// **'New lessons are back on'**
  String get cardSubscriptionUnlockedTitle;

  /// No description provided for @roleSales.
  ///
  /// In en, this message translates to:
  /// **'Sales'**
  String get roleSales;

  /// No description provided for @roleSuperAdmin.
  ///
  /// In en, this message translates to:
  /// **'Super admin'**
  String get roleSuperAdmin;

  /// No description provided for @conversationsEmptyBodySales.
  ///
  /// In en, this message translates to:
  /// **'Trial groups and your conversations will appear here.'**
  String get conversationsEmptyBodySales;

  /// No description provided for @internalNoteLabel.
  ///
  /// In en, this message translates to:
  /// **'Internal note'**
  String get internalNoteLabel;

  /// No description provided for @trialGroupNotMember.
  ///
  /// In en, this message translates to:
  /// **'You are not a member of this group yet.'**
  String get trialGroupNotMember;

  /// No description provided for @trialGroupJoin.
  ///
  /// In en, this message translates to:
  /// **'Join this group'**
  String get trialGroupJoin;

  /// No description provided for @salesSearchHint.
  ///
  /// In en, this message translates to:
  /// **'Search parents or families'**
  String get salesSearchHint;

  /// No description provided for @salesSearchEmpty.
  ///
  /// In en, this message translates to:
  /// **'No parents found'**
  String get salesSearchEmpty;

  /// No description provided for @salesSearchTruncated.
  ///
  /// In en, this message translates to:
  /// **'Showing the first results. Type more to narrow the search.'**
  String get salesSearchTruncated;

  /// How many children a family has, in a search result.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =0{No children} =1{1 child} other{{count} children}}'**
  String salesChildrenCount(int count);

  /// No description provided for @salesPaymentsDenied.
  ///
  /// In en, this message translates to:
  /// **'Payments are not available for your account.'**
  String get salesPaymentsDenied;

  /// No description provided for @billingCurrencyLabel.
  ///
  /// In en, this message translates to:
  /// **'Currency'**
  String get billingCurrencyLabel;

  /// No description provided for @billingStatusVoided.
  ///
  /// In en, this message translates to:
  /// **'Voided'**
  String get billingStatusVoided;

  /// A paid instalment: when, how, and which staff member recorded it.
  ///
  /// In en, this message translates to:
  /// **'Paid {date} · {method} · recorded by {name}'**
  String salesPaidRecordedBy(String date, String method, String name);

  /// A voided instalment: who voided it and why.
  ///
  /// In en, this message translates to:
  /// **'Voided by {name}: {reason}'**
  String salesVoidedBy(String name, String reason);

  /// ADMIN-012: heading above a family's payments that are not towards an instalment (recorded by hand, or a paid request).
  ///
  /// In en, this message translates to:
  /// **'Other payments'**
  String get salesOtherPaymentsTitle;

  /// ADMIN-012: how much of a payment was refunded.
  ///
  /// In en, this message translates to:
  /// **'Refunded {amount}'**
  String salesRefundedAmount(String amount);

  /// A voided instalment whose voiding staff member is not known.
  ///
  /// In en, this message translates to:
  /// **'Voided: {reason}'**
  String salesVoidedReason(String reason);

  /// No description provided for @salesRecordPayment.
  ///
  /// In en, this message translates to:
  /// **'Record payment'**
  String get salesRecordPayment;

  /// No description provided for @salesVoid.
  ///
  /// In en, this message translates to:
  /// **'Void'**
  String get salesVoid;

  /// No description provided for @salesPaidOnLabel.
  ///
  /// In en, this message translates to:
  /// **'Paid on'**
  String get salesPaidOnLabel;

  /// No description provided for @salesReferenceLabel.
  ///
  /// In en, this message translates to:
  /// **'Reference (optional)'**
  String get salesReferenceLabel;

  /// No description provided for @salesRecordSave.
  ///
  /// In en, this message translates to:
  /// **'Record'**
  String get salesRecordSave;

  /// No description provided for @salesVoidTitle.
  ///
  /// In en, this message translates to:
  /// **'Void this instalment?'**
  String get salesVoidTitle;

  /// No description provided for @salesVoidFinal.
  ///
  /// In en, this message translates to:
  /// **'Voiding is final: the instalment can no longer be paid.'**
  String get salesVoidFinal;

  /// No description provided for @salesVoidReasonLabel.
  ///
  /// In en, this message translates to:
  /// **'Reason'**
  String get salesVoidReasonLabel;

  /// No description provided for @salesVoidConfirm.
  ///
  /// In en, this message translates to:
  /// **'Void instalment'**
  String get salesVoidConfirm;

  /// No description provided for @salesBillingStateConflict.
  ///
  /// In en, this message translates to:
  /// **'This instalment was already paid or voided. The list has been refreshed.'**
  String get salesBillingStateConflict;

  /// No description provided for @salesBillingInvalid.
  ///
  /// In en, this message translates to:
  /// **'Check the date and the reference, then try again.'**
  String get salesBillingInvalid;

  /// No description provided for @salesWriteFailed.
  ///
  /// In en, this message translates to:
  /// **'Could not save. Try again.'**
  String get salesWriteFailed;

  /// PD-22: Settings -> Date & time.
  ///
  /// In en, this message translates to:
  /// **'Date & time'**
  String get settingsDateTime;

  /// PD-22: Settings -> Date & time.
  ///
  /// In en, this message translates to:
  /// **'Time zone: {zone}'**
  String settingsDateTimeSubtitle(String zone);

  /// PD-22: Settings -> Date & time.
  ///
  /// In en, this message translates to:
  /// **'Set automatically'**
  String get timeZoneSetAutomatically;

  /// PD-22: Settings -> Date & time.
  ///
  /// In en, this message translates to:
  /// **'Uses your phone\'s time zone, and changes by itself when you travel.'**
  String get timeZoneAutomaticHint;

  /// PD-22: Settings -> Date & time.
  ///
  /// In en, this message translates to:
  /// **'Time zone'**
  String get timeZoneLabel;

  /// PD-22: Settings -> Date & time.
  ///
  /// In en, this message translates to:
  /// **'Not known yet'**
  String get timeZoneUnknown;

  /// PD-22: Settings -> Date & time.
  ///
  /// In en, this message translates to:
  /// **'Lesson times, reminders and notifications are shown in this time zone.'**
  String get timeZoneAppliesTo;

  /// PD-22: Settings -> Date & time.
  ///
  /// In en, this message translates to:
  /// **'Search for a city'**
  String get timeZoneSearchHint;

  /// PD-22: Settings -> Date & time.
  ///
  /// In en, this message translates to:
  /// **'No time zone matches.'**
  String get timeZoneNoMatch;

  /// PD-22: Settings -> Date & time.
  ///
  /// In en, this message translates to:
  /// **'Could not change the time zone. Try again.'**
  String get timeZoneSaveFailed;

  /// PD-27: Settings -> Payments.
  ///
  /// In en, this message translates to:
  /// **'Amount due'**
  String get billingAmountDueTitle;

  /// PD-27: Settings -> Payments.
  ///
  /// In en, this message translates to:
  /// **'Pay'**
  String get billingPay;

  /// PD-27: Settings -> Payments.
  ///
  /// In en, this message translates to:
  /// **'Paid {paid} of {total}'**
  String billingPaidOfTotal(String paid, String total);

  /// PD-27: Settings -> Payments.
  ///
  /// In en, this message translates to:
  /// **'{start} – {end}'**
  String billingPeriod(String start, String end);

  /// PD-27: Settings -> Payments.
  ///
  /// In en, this message translates to:
  /// **'We\'re confirming your payment. This can take a minute.'**
  String get billingConfirmingPayment;

  /// Pay sheet: what the payment buys. Store payments policy (App Store 3.1.3(d), Google Play 1:1 services): must say live, one-to-one, not recorded.
  ///
  /// In en, this message translates to:
  /// **'Live one-to-one Quran lessons: one teacher and one student, in real time. Lessons are not recorded.'**
  String get billingLiveOneToOneService;

  /// PD-27: Settings -> Payments.
  ///
  /// In en, this message translates to:
  /// **'How would you like to pay?'**
  String get billingPaySheetTitle;

  /// PD-27: Settings -> Payments.
  ///
  /// In en, this message translates to:
  /// **'Pay by card'**
  String get billingPayByCard;

  /// PD-27: Settings -> Payments.
  ///
  /// In en, this message translates to:
  /// **'Opens a secure payment page'**
  String get billingPayByCardHint;

  /// PD-27: Settings -> Payments.
  ///
  /// In en, this message translates to:
  /// **'Transfer the amount, then upload the receipt'**
  String get billingBankTransferHint;

  /// PD-27: banner on an open payment whose last card attempt failed. Followed by the reason and the next step (apps/api card-failure.ts).
  ///
  /// In en, this message translates to:
  /// **'Your last card payment did not go through:'**
  String get billingCardFailureLead;

  /// PD-27: the card-failure banner's next step.
  ///
  /// In en, this message translates to:
  /// **'Try another card, or pay by bank transfer.'**
  String get billingCardFailureNext;

  /// PD-27: card-failure reason (insufficient_funds).
  ///
  /// In en, this message translates to:
  /// **'your bank declined it for insufficient funds.'**
  String get billingCardFailureInsufficientFunds;

  /// PD-27: card-failure reason (expired_card).
  ///
  /// In en, this message translates to:
  /// **'the card has expired.'**
  String get billingCardFailureExpiredCard;

  /// PD-27: card-failure reason (incorrect_cvc, invalid_cvc).
  ///
  /// In en, this message translates to:
  /// **'the security code (CVC) was incorrect.'**
  String get billingCardFailureIncorrectCvc;

  /// PD-27: card-failure reason (incorrect_number, invalid_number).
  ///
  /// In en, this message translates to:
  /// **'the card number was incorrect.'**
  String get billingCardFailureIncorrectNumber;

  /// PD-27: card-failure reason (authentication_required, payment_intent_authentication_failure).
  ///
  /// In en, this message translates to:
  /// **'your bank\'s verification (3D Secure) was not completed.'**
  String get billingCardFailureAuthentication;

  /// PD-27: card-failure reason (processing_error).
  ///
  /// In en, this message translates to:
  /// **'there was an error processing the card.'**
  String get billingCardFailureProcessingError;

  /// PD-27: card-failure reason for every other code. Never says stolen, lost or fraud.
  ///
  /// In en, this message translates to:
  /// **'your bank declined the card.'**
  String get billingCardFailureDeclined;

  /// PD-27: Settings -> Payments.
  ///
  /// In en, this message translates to:
  /// **'Card payment isn\'t available right now. You can pay by bank transfer.'**
  String get billingPaymentsUnavailable;

  /// PD-27: Settings -> Payments.
  ///
  /// In en, this message translates to:
  /// **'This has already been paid or is no longer open. The list has been refreshed.'**
  String get billingNoLongerOpen;

  /// W61 S2: pay sheet -- a bank-transfer receipt for this payment is waiting for the academy.
  ///
  /// In en, this message translates to:
  /// **'A transfer receipt for this request is waiting for the academy to check. Paying by card too may charge you twice.'**
  String get billingReceiptPendingNotice;

  /// W61 S2: pay sheet -- the waiting receipts cover what is left, so the card is paused until they are decided.
  ///
  /// In en, this message translates to:
  /// **'Card payment will be available again if the academy cannot confirm the transfer.'**
  String get billingReceiptPendingCardPaused;

  /// PD-27: Settings -> Payments.
  ///
  /// In en, this message translates to:
  /// **'Couldn\'t open the page. Try again.'**
  String get billingCouldNotOpen;

  /// PD-27: Settings -> Payments.
  ///
  /// In en, this message translates to:
  /// **'Amount to transfer'**
  String get billingTransferAmount;

  /// PD-27: Settings -> Payments.
  ///
  /// In en, this message translates to:
  /// **'Bank'**
  String get billingBankName;

  /// PD-27: Settings -> Payments.
  ///
  /// In en, this message translates to:
  /// **'Account name'**
  String get billingAccountName;

  /// PD-27: Settings -> Payments.
  ///
  /// In en, this message translates to:
  /// **'IBAN'**
  String get billingIban;

  /// PD-27: Settings -> Payments.
  ///
  /// In en, this message translates to:
  /// **'Account number'**
  String get billingAccountNumber;

  /// PD-27: Settings -> Payments.
  ///
  /// In en, this message translates to:
  /// **'SWIFT'**
  String get billingSwift;

  /// PD-27: Settings -> Payments.
  ///
  /// In en, this message translates to:
  /// **'Copy'**
  String get billingCopy;

  /// PD-27: Settings -> Payments.
  ///
  /// In en, this message translates to:
  /// **'Copied'**
  String get billingCopied;

  /// PD-27: Settings -> Payments.
  ///
  /// In en, this message translates to:
  /// **'The academy hasn\'t added its bank details yet. Ask your supervisor for them.'**
  String get billingNoBankAccount;

  /// PD-27: Settings -> Payments.
  ///
  /// In en, this message translates to:
  /// **'Upload receipt'**
  String get billingUploadReceiptTitle;

  /// PD-27: Settings -> Payments.
  ///
  /// In en, this message translates to:
  /// **'Photo'**
  String get billingReceiptPhoto;

  /// PD-27: Settings -> Payments.
  ///
  /// In en, this message translates to:
  /// **'Camera'**
  String get billingReceiptCamera;

  /// PD-27: Settings -> Payments.
  ///
  /// In en, this message translates to:
  /// **'PDF'**
  String get billingReceiptPdf;

  /// PD-27: Settings -> Payments.
  ///
  /// In en, this message translates to:
  /// **'A screenshot or PDF of the transfer: JPEG, PNG, WebP or PDF, up to 10 MB.'**
  String get billingReceiptFileHint;

  /// PD-27: Settings -> Payments.
  ///
  /// In en, this message translates to:
  /// **'Photo attached'**
  String get billingReceiptAttachedPhoto;

  /// PD-27: Settings -> Payments.
  ///
  /// In en, this message translates to:
  /// **'Remove'**
  String get billingReceiptRemove;

  /// PD-27: Settings -> Payments.
  ///
  /// In en, this message translates to:
  /// **'Amount you transferred ({currency})'**
  String billingReceiptAmountLabel(String currency);

  /// PD-27: Settings -> Payments.
  ///
  /// In en, this message translates to:
  /// **'Transfer date'**
  String get billingReceiptDateLabel;

  /// PD-27: Settings -> Payments.
  ///
  /// In en, this message translates to:
  /// **'Note (optional)'**
  String get billingReceiptNoteLabel;

  /// PD-27: Settings -> Payments.
  ///
  /// In en, this message translates to:
  /// **'Send receipt'**
  String get billingReceiptSend;

  /// PD-27: Settings -> Payments.
  ///
  /// In en, this message translates to:
  /// **'Receipt sent. The academy will confirm it soon.'**
  String get billingReceiptSent;

  /// PD-27: Settings -> Payments.
  ///
  /// In en, this message translates to:
  /// **'Attach the receipt first.'**
  String get billingReceiptNeedFile;

  /// PD-27: Settings -> Payments.
  ///
  /// In en, this message translates to:
  /// **'Enter the amount you transferred.'**
  String get billingReceiptBadAmount;

  /// PD-27: Settings -> Payments.
  ///
  /// In en, this message translates to:
  /// **'Use a JPEG, PNG or WebP image, or a PDF.'**
  String get billingReceiptWrongType;

  /// PD-27: Settings -> Payments.
  ///
  /// In en, this message translates to:
  /// **'The file is larger than 10 MB.'**
  String get billingReceiptTooLarge;

  /// PD-27: Settings -> Payments.
  ///
  /// In en, this message translates to:
  /// **'Allow access in Settings, then try again.'**
  String get billingReceiptPickDenied;

  /// PD-27: Settings -> Payments.
  ///
  /// In en, this message translates to:
  /// **'Couldn\'t use that file. Try another one.'**
  String get billingReceiptPickFailed;

  /// PD-27: Settings -> Payments.
  ///
  /// In en, this message translates to:
  /// **'Check the amount and the date, then try again.'**
  String get billingReceiptInvalid;

  /// PD-27: Settings -> Payments.
  ///
  /// In en, this message translates to:
  /// **'Transfer receipts'**
  String get billingReceiptsTitle;

  /// PD-27: Settings -> Payments.
  ///
  /// In en, this message translates to:
  /// **'Pending verification'**
  String get billingReceiptPending;

  /// PD-27: Settings -> Payments.
  ///
  /// In en, this message translates to:
  /// **'Approved'**
  String get billingReceiptApproved;

  /// PD-27: Settings -> Payments.
  ///
  /// In en, this message translates to:
  /// **'Rejected'**
  String get billingReceiptRejected;

  /// PD-27: Settings -> Payments.
  ///
  /// In en, this message translates to:
  /// **'Reason: {reason}'**
  String billingReceiptRejectReason(String reason);

  /// PD-27: Settings -> Payments.
  ///
  /// In en, this message translates to:
  /// **'Transferred {date}'**
  String billingTransferredOn(String date);

  /// PD-27: Settings -> Payments.
  ///
  /// In en, this message translates to:
  /// **'Invoices'**
  String get billingInvoicesTitle;

  /// PD-27: Settings -> Payments.
  ///
  /// In en, this message translates to:
  /// **'Issued {date}'**
  String billingInvoiceIssued(String date);

  /// PD-27: Settings -> Payments.
  ///
  /// In en, this message translates to:
  /// **'Refunded'**
  String get billingInvoiceRefunded;

  /// PD-27: Settings -> Payments.
  ///
  /// In en, this message translates to:
  /// **'Partially refunded'**
  String get billingInvoicePartiallyRefunded;

  /// PD-27: Settings -> Payments.
  ///
  /// In en, this message translates to:
  /// **'Download'**
  String get billingInvoiceDownload;

  /// PD-27: Settings -> Payments.
  ///
  /// In en, this message translates to:
  /// **'Refunded {amount}'**
  String billingRefundedAmount(String amount);

  /// PD-27: Settings -> Payments.
  ///
  /// In en, this message translates to:
  /// **'Card'**
  String get billingMethodCard;

  /// PD-27: Settings -> Payments.
  ///
  /// In en, this message translates to:
  /// **'Cash'**
  String get billingMethodCash;

  /// PD-27: Settings -> Payments.
  ///
  /// In en, this message translates to:
  /// **'Too many attempts. Wait a while, then try again.'**
  String get billingTooManyAttempts;

  /// PD-27: Settings -> Payments.
  ///
  /// In en, this message translates to:
  /// **'This receipt can\'t be added: the amount is already paid or closed, or other receipts are still waiting to be checked.'**
  String get billingReceiptNotAccepted;

  /// PD-28: web portal sign-in checkbox (PD-23 'keep me signed in'). Only shown in a browser.
  ///
  /// In en, this message translates to:
  /// **'Keep me signed in on this device'**
  String get signInKeepSignedIn;

  /// PD-28: shown in the browser to a signed-in account that is not a teacher.
  ///
  /// In en, this message translates to:
  /// **'The web portal is for teachers'**
  String get webPortalTitle;

  /// PD-28: the web portal refusal, for a parent.
  ///
  /// In en, this message translates to:
  /// **'Please use the Jawwid app on your phone.'**
  String get webPortalFamilyBody;

  /// PD-28: the web portal refusal, for a staff member.
  ///
  /// In en, this message translates to:
  /// **'Please use Admin Web, or the Jawwid app on your phone.'**
  String get webPortalStaffBody;

  /// PD-28: shown in the browser instead of starting a recording.
  ///
  /// In en, this message translates to:
  /// **'Voice notes can be recorded in the phone app.'**
  String get voiceNoteWebUnavailable;

  /// PD-29: the child's Materials page title.
  ///
  /// In en, this message translates to:
  /// **'Materials'**
  String get materialsTitle;

  /// PD-29: an activity (a lesson page in the app) failed to load -- TLS, the network or a 404 -- instead of a blank page; Try again reloads it.
  ///
  /// In en, this message translates to:
  /// **'This lesson couldn\'t load.'**
  String get activityLoadFailed;

  /// PD-29: the entry to a child's Materials page.
  ///
  /// In en, this message translates to:
  /// **'Library, practice this week and the memorization map'**
  String get materialsEntrySubtitle;

  /// PD-29 tab.
  ///
  /// In en, this message translates to:
  /// **'Library'**
  String get materialsTabLibrary;

  /// PD-29 the practice line on a lesson report's card.
  ///
  /// In en, this message translates to:
  /// **'Practice this week'**
  String get materialsTabPractice;

  /// PD-29 amendment tab: what was opened for the child this academy week.
  ///
  /// In en, this message translates to:
  /// **'Opened this week'**
  String get materialsTabOpened;

  /// PD-29 amendment empty Opened this week.
  ///
  /// In en, this message translates to:
  /// **'Nothing opened yet this week'**
  String get materialsOpenedEmpty;

  /// PD-29 amendment which week Opened this week covers.
  ///
  /// In en, this message translates to:
  /// **'The week runs Saturday to Friday, academy time.'**
  String get materialsOpenedWeekNote;

  /// PD-29 amendment an item's last opening this week.
  ///
  /// In en, this message translates to:
  /// **'Last opened {when}'**
  String materialsOpenedLast(String when);

  /// PD-29 subject.
  ///
  /// In en, this message translates to:
  /// **'Quran'**
  String get materialsSubjectQuran;

  /// PD-29 subject.
  ///
  /// In en, this message translates to:
  /// **'Arabic language'**
  String get materialsSubjectArabic;

  /// PD-29 subject.
  ///
  /// In en, this message translates to:
  /// **'Islamic studies'**
  String get materialsSubjectIslamic;

  /// PD-29 Quran strand.
  ///
  /// In en, this message translates to:
  /// **'Memorization'**
  String get materialsStrandMemorization;

  /// PD-29 Quran strand.
  ///
  /// In en, this message translates to:
  /// **'Recitation'**
  String get materialsStrandRecitation;

  /// PD-29 Quran strand.
  ///
  /// In en, this message translates to:
  /// **'Word meanings'**
  String get materialsStrandWordMeanings;

  /// PD-29 Quran strand.
  ///
  /// In en, this message translates to:
  /// **'Tafsir'**
  String get materialsStrandTafsir;

  /// PD-29 item kind.
  ///
  /// In en, this message translates to:
  /// **'Activity'**
  String get materialsKindActivity;

  /// PD-29 item kind.
  ///
  /// In en, this message translates to:
  /// **'Audio'**
  String get materialsKindAudio;

  /// PD-29 item kind.
  ///
  /// In en, this message translates to:
  /// **'Video'**
  String get materialsKindVideo;

  /// PD-29 item kind.
  ///
  /// In en, this message translates to:
  /// **'PDF'**
  String get materialsKindPdf;

  /// PD-29 item kind.
  ///
  /// In en, this message translates to:
  /// **'Picture'**
  String get materialsKindImage;

  /// PD-29 age filter.
  ///
  /// In en, this message translates to:
  /// **'All ages'**
  String get materialsAgeAll;

  /// PD-29 an age band, e.g. Ages 7–9.
  ///
  /// In en, this message translates to:
  /// **'Ages {band}'**
  String materialsAgeBand(String band);

  /// PD-29 the child's own band in the filter.
  ///
  /// In en, this message translates to:
  /// **'{band} · your child\'s age'**
  String materialsAgeForChild(String band);

  /// PD-29 empty library.
  ///
  /// In en, this message translates to:
  /// **'Nothing here yet for this subject and age.'**
  String get materialsLibraryEmpty;

  /// PD-29 load failure.
  ///
  /// In en, this message translates to:
  /// **'Materials could not be loaded.'**
  String get materialsUnavailable;

  /// PD-29 an ayah range to practise.
  ///
  /// In en, this message translates to:
  /// **'Surah {surah}, ayahs {from}–{to}'**
  String materialsAyahRange(String surah, String from, String to);

  /// PD-29 a whole surah to practise.
  ///
  /// In en, this message translates to:
  /// **'Surah {surah}'**
  String materialsWholeSurah(String surah);

  /// PD-29 a retired item in practice.
  ///
  /// In en, this message translates to:
  /// **'This item is no longer in the library.'**
  String get materialsItemGone;

  /// PD-29 open an activity outside the app.
  ///
  /// In en, this message translates to:
  /// **'Open in browser'**
  String get materialsOpenExternally;

  /// PD-29 open failed.
  ///
  /// In en, this message translates to:
  /// **'This could not be opened on this device.'**
  String get materialsCannotOpen;

  /// PD-29 playback failed.
  ///
  /// In en, this message translates to:
  /// **'This could not be played.'**
  String get materialsPlayFailed;

  /// PD-29 report section.
  ///
  /// In en, this message translates to:
  /// **'Practice this week'**
  String get reportPracticeLabel;

  /// PD-29 report action.
  ///
  /// In en, this message translates to:
  /// **'Add ayahs'**
  String get reportPracticeAddAyahs;

  /// PD-29 report action.
  ///
  /// In en, this message translates to:
  /// **'From the library'**
  String get reportPracticeAddItem;

  /// PD-29 report edit hint.
  ///
  /// In en, this message translates to:
  /// **'Practice stays as it was unless you change it.'**
  String get reportPracticeKeep;

  /// PD-29 surah field.
  ///
  /// In en, this message translates to:
  /// **'Surah'**
  String get reportSurahLabel;

  /// PD-29 ayah field.
  ///
  /// In en, this message translates to:
  /// **'From ayah'**
  String get reportAyahFrom;

  /// PD-29 ayah field.
  ///
  /// In en, this message translates to:
  /// **'To ayah'**
  String get reportAyahTo;

  /// PD-29 ayah range error.
  ///
  /// In en, this message translates to:
  /// **'Ayahs 1 to {count}, the first not after the last.'**
  String reportAyahInvalid(String count);

  /// PD-29 add button.
  ///
  /// In en, this message translates to:
  /// **'Add'**
  String get reportAdd;

  /// PD-29 item picker.
  ///
  /// In en, this message translates to:
  /// **'Search the library'**
  String get reportPickerSearch;

  /// PD-29 item picker.
  ///
  /// In en, this message translates to:
  /// **'No published items match.'**
  String get reportPickerEmpty;

  /// PD-31 slot picker: times before 12:00.
  ///
  /// In en, this message translates to:
  /// **'Morning'**
  String get slotsMorning;

  /// PD-31 slot picker: times from 12:00 to 17:00.
  ///
  /// In en, this message translates to:
  /// **'Afternoon'**
  String get slotsAfternoon;

  /// PD-31 slot picker: times from 17:00.
  ///
  /// In en, this message translates to:
  /// **'Evening'**
  String get slotsEvening;

  /// PD-31 slot picker: screen-reader label of a day chip.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 free time} other{{count} free times}}'**
  String slotsFreeCount(int count);

  /// PD-31: on a weekly time the teacher is busy at on these dates.
  ///
  /// In en, this message translates to:
  /// **'except {dates}'**
  String slotsExcept(String dates);

  /// PD-30/31: shown instead of the time chips while lessons are locked.
  ///
  /// In en, this message translates to:
  /// **'Lessons paused — payment'**
  String get slotsLocked;

  /// PD-31 slot picker: nothing to offer.
  ///
  /// In en, this message translates to:
  /// **'No free times right now.'**
  String get slotsNone;

  /// PD-31: a time before and after a change.
  ///
  /// In en, this message translates to:
  /// **'{from} → {to}'**
  String changeTimeSummary(String from, String to);

  /// PD-31: the child has no regular times.
  ///
  /// In en, this message translates to:
  /// **'No weekly times yet.'**
  String get weeklyNoCurrent;

  /// PD-31: a child's schedule (entry and screen title).
  ///
  /// In en, this message translates to:
  /// **'Schedule'**
  String get childScheduleTitle;

  /// PD-31: under the Schedule entry on a child's card.
  ///
  /// In en, this message translates to:
  /// **'Weekly times and upcoming lessons'**
  String get childScheduleEntrySubtitle;

  /// PD-31: section of a child's schedule.
  ///
  /// In en, this message translates to:
  /// **'Weekly times'**
  String get childScheduleWeekly;

  /// PD-31: section of a child's schedule.
  ///
  /// In en, this message translates to:
  /// **'Next four weeks'**
  String get childScheduleUpcoming;

  /// PD-31: empty lesson list.
  ///
  /// In en, this message translates to:
  /// **'No lessons in the next four weeks.'**
  String get childScheduleNoLessons;

  /// PD-31: a weekly-time request is pending.
  ///
  /// In en, this message translates to:
  /// **'A change of times is waiting for the supervision team.'**
  String get childSchedulePending;

  /// PD-31: load failure.
  ///
  /// In en, this message translates to:
  /// **'Couldn\'t load the schedule.'**
  String get childScheduleLoadFailed;

  /// PD-31: a lesson moved here, with the time it was moved from.
  ///
  /// In en, this message translates to:
  /// **'Moved from {when}'**
  String childLessonMovedFrom(String when);

  /// PD-31: the family apologised for this lesson.
  ///
  /// In en, this message translates to:
  /// **'Excused'**
  String get childLessonExcused;

  /// PD-31: lesson_moved card title.
  ///
  /// In en, this message translates to:
  /// **'Lesson moved'**
  String get cardMovedTitle;

  /// PD-31: lesson_moved card footnote.
  ///
  /// In en, this message translates to:
  /// **'Moved by the family'**
  String get cardMovedByFamily;

  /// PD-31: lesson_moved card footnote.
  ///
  /// In en, this message translates to:
  /// **'Moved by the teacher'**
  String get cardMovedByTeacher;

  /// PD-31: lesson_moved card footnote.
  ///
  /// In en, this message translates to:
  /// **'Moved by the supervision team'**
  String get cardMovedByStaff;

  /// PD-31: lessons the teacher moved this month. Neutral, not a violation.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{Lessons moved: 1} other{Lessons moved: {count}}}'**
  String workloadMoved(int count);

  /// PD-32: the Chats chip that shows the viewer's starred messages.
  ///
  /// In en, this message translates to:
  /// **'Starred'**
  String get filterStarred;

  /// No description provided for @mgmtFilterWaiting.
  ///
  /// In en, this message translates to:
  /// **'Waiting for a reply'**
  String get mgmtFilterWaiting;

  /// No description provided for @mgmtFilterJoined.
  ///
  /// In en, this message translates to:
  /// **'Joined'**
  String get mgmtFilterJoined;

  /// No description provided for @mgmtFilterArchived.
  ///
  /// In en, this message translates to:
  /// **'Archived'**
  String get mgmtFilterArchived;

  /// No description provided for @mgmtFilterArchive.
  ///
  /// In en, this message translates to:
  /// **'Archive'**
  String get mgmtFilterArchive;

  /// No description provided for @mgmtFilterLabel.
  ///
  /// In en, this message translates to:
  /// **'Chat filters'**
  String get mgmtFilterLabel;

  /// No description provided for @mgmtFilterEmpty.
  ///
  /// In en, this message translates to:
  /// **'No chats in this view.'**
  String get mgmtFilterEmpty;

  /// No description provided for @mgmtSupervisorTabs.
  ///
  /// In en, this message translates to:
  /// **'Supervisors'**
  String get mgmtSupervisorTabs;

  /// No description provided for @mgmtTabUnread.
  ///
  /// In en, this message translates to:
  /// **'{count} unread'**
  String mgmtTabUnread(int count);

  /// No description provided for @mgmtLabelFilter.
  ///
  /// In en, this message translates to:
  /// **'Filter by label'**
  String get mgmtLabelFilter;

  /// No description provided for @mgmtWaitedLabel.
  ///
  /// In en, this message translates to:
  /// **'Waiting for {age}'**
  String mgmtWaitedLabel(String age);

  /// No description provided for @mgmtWaitMinutes.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 minute} other{{count} minutes}}'**
  String mgmtWaitMinutes(int count);

  /// No description provided for @mgmtWaitHours.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 hour} other{{count} hours}}'**
  String mgmtWaitHours(int count);

  /// No description provided for @mgmtWaitDays.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 day} other{{count} days}}'**
  String mgmtWaitDays(int count);

  /// No description provided for @mgmtRowYou.
  ///
  /// In en, this message translates to:
  /// **'You'**
  String get mgmtRowYou;

  /// No description provided for @mgmtRowMentioned.
  ///
  /// In en, this message translates to:
  /// **'Mentioned'**
  String get mgmtRowMentioned;

  /// No description provided for @mgmtRowCoveringFor.
  ///
  /// In en, this message translates to:
  /// **'Covering for {name}'**
  String mgmtRowCoveringFor(String name);

  /// No description provided for @mgmtRowCovering.
  ///
  /// In en, this message translates to:
  /// **'Covering'**
  String get mgmtRowCovering;

  /// No description provided for @mgmtRowListDraftFrom.
  ///
  /// In en, this message translates to:
  /// **'Draft from {name}:'**
  String mgmtRowListDraftFrom(String name);

  /// No description provided for @mgmtActionPin.
  ///
  /// In en, this message translates to:
  /// **'Pin chat'**
  String get mgmtActionPin;

  /// No description provided for @mgmtActionUnpin.
  ///
  /// In en, this message translates to:
  /// **'Unpin chat'**
  String get mgmtActionUnpin;

  /// No description provided for @mgmtActionLabels.
  ///
  /// In en, this message translates to:
  /// **'Labels…'**
  String get mgmtActionLabels;

  /// No description provided for @mgmtActions.
  ///
  /// In en, this message translates to:
  /// **'Chat options'**
  String get mgmtActions;

  /// No description provided for @mgmtActionFailed.
  ///
  /// In en, this message translates to:
  /// **'Could not save. Try again.'**
  String get mgmtActionFailed;

  /// No description provided for @labelsTitle.
  ///
  /// In en, this message translates to:
  /// **'Labels'**
  String get labelsTitle;

  /// No description provided for @labelsHint.
  ///
  /// In en, this message translates to:
  /// **'Labels are shared only as the academy shares them: your supervisor, her backup, the manager and the super admin. Families and teachers never see them.'**
  String get labelsHint;

  /// No description provided for @labelsNone.
  ///
  /// In en, this message translates to:
  /// **'No labels yet.'**
  String get labelsNone;

  /// No description provided for @labelsNewTitle.
  ///
  /// In en, this message translates to:
  /// **'New label'**
  String get labelsNewTitle;

  /// No description provided for @labelsNameLabel.
  ///
  /// In en, this message translates to:
  /// **'Label name'**
  String get labelsNameLabel;

  /// No description provided for @labelsColorLabel.
  ///
  /// In en, this message translates to:
  /// **'Colour'**
  String get labelsColorLabel;

  /// No description provided for @labelsColorOption.
  ///
  /// In en, this message translates to:
  /// **'Colour {n}'**
  String labelsColorOption(String n);

  /// No description provided for @labelsAdd.
  ///
  /// In en, this message translates to:
  /// **'Add'**
  String get labelsAdd;

  /// No description provided for @labelsRename.
  ///
  /// In en, this message translates to:
  /// **'Rename'**
  String get labelsRename;

  /// No description provided for @labelsRecolor.
  ///
  /// In en, this message translates to:
  /// **'Change colour'**
  String get labelsRecolor;

  /// No description provided for @labelsDelete.
  ///
  /// In en, this message translates to:
  /// **'Delete label'**
  String get labelsDelete;

  /// No description provided for @labelsChipMore.
  ///
  /// In en, this message translates to:
  /// **'+{count}'**
  String labelsChipMore(int count);

  /// No description provided for @chatsOfflineBanner.
  ///
  /// In en, this message translates to:
  /// **'Live updates are disconnected. Showing the last loaded state.'**
  String get chatsOfflineBanner;

  /// No description provided for @handoverMine.
  ///
  /// In en, this message translates to:
  /// **'{name} holds your chats.'**
  String handoverMine(String name);

  /// No description provided for @handoverHolding.
  ///
  /// In en, this message translates to:
  /// **'You are holding {name}\'s chats.'**
  String handoverHolding(String name);

  /// No description provided for @handoverTakeBack.
  ///
  /// In en, this message translates to:
  /// **'Take my chats back'**
  String get handoverTakeBack;

  /// No description provided for @handoverEnd.
  ///
  /// In en, this message translates to:
  /// **'End handover'**
  String get handoverEnd;

  /// No description provided for @handoverOpen.
  ///
  /// In en, this message translates to:
  /// **'Hand over chats'**
  String get handoverOpen;

  /// No description provided for @handoverTitle.
  ///
  /// In en, this message translates to:
  /// **'Hand over chats'**
  String get handoverTitle;

  /// No description provided for @handoverHint.
  ///
  /// In en, this message translates to:
  /// **'The substitute holds every group and every private chat of this supervisor with parents. In groups she is shown as the supervisor; in private chats she writes under her own name. The supervisor keeps full access. It ends when the supervisor takes her chats back or her manager ends it.'**
  String get handoverHint;

  /// No description provided for @handoverPrimary.
  ///
  /// In en, this message translates to:
  /// **'Supervisor'**
  String get handoverPrimary;

  /// No description provided for @handoverSubstitute.
  ///
  /// In en, this message translates to:
  /// **'Substitute'**
  String get handoverSubstitute;

  /// No description provided for @handoverChoose.
  ///
  /// In en, this message translates to:
  /// **'Choose…'**
  String get handoverChoose;

  /// No description provided for @handoverGo.
  ///
  /// In en, this message translates to:
  /// **'Hand over'**
  String get handoverGo;

  /// No description provided for @handoverNow.
  ///
  /// In en, this message translates to:
  /// **'Who holds whose chats now'**
  String get handoverNow;

  /// No description provided for @handoverNone.
  ///
  /// In en, this message translates to:
  /// **'Nobody holds anyone\'s chats right now.'**
  String get handoverNone;

  /// No description provided for @handoverNothing.
  ///
  /// In en, this message translates to:
  /// **'There are no chats you can hand over.'**
  String get handoverNothing;

  /// No description provided for @handoverLine.
  ///
  /// In en, this message translates to:
  /// **'{sub} holds {primary}\'s chats'**
  String handoverLine(String sub, String primary);

  /// No description provided for @coverAwayBanner.
  ///
  /// In en, this message translates to:
  /// **'You\'re away. {backup} is covering your families.'**
  String coverAwayBanner(String backup);

  /// No description provided for @coverScheduledBanner.
  ///
  /// In en, this message translates to:
  /// **'{backup} will cover your families.'**
  String coverScheduledBanner(String backup);

  /// No description provided for @coverCoveringBanner.
  ///
  /// In en, this message translates to:
  /// **'You\'re covering {name}\'s families.'**
  String coverCoveringBanner(String name);

  /// No description provided for @coverExtend.
  ///
  /// In en, this message translates to:
  /// **'Extend'**
  String get coverExtend;

  /// No description provided for @coverEndNow.
  ///
  /// In en, this message translates to:
  /// **'End cover now'**
  String get coverEndNow;

  /// No description provided for @archiveTabDead.
  ///
  /// In en, this message translates to:
  /// **'Nobody left to answer'**
  String get archiveTabDead;

  /// No description provided for @archiveTabIdle.
  ///
  /// In en, this message translates to:
  /// **'Quiet for 30 days'**
  String get archiveTabIdle;

  /// No description provided for @archiveTabsLabel.
  ///
  /// In en, this message translates to:
  /// **'Archive sections'**
  String get archiveTabsLabel;

  /// No description provided for @archiveSectionEmpty.
  ///
  /// In en, this message translates to:
  /// **'No chats in this section.'**
  String get archiveSectionEmpty;

  /// PD-32: the small label on a trial group, beside its name.
  ///
  /// In en, this message translates to:
  /// **'Trial'**
  String get trialBadge;

  /// PD-16 amendment: AUTH.SIGNUP_LOCKED, after 10 wrong codes in 24 hours.
  ///
  /// In en, this message translates to:
  /// **'Too many wrong codes. Please contact your supervisor.'**
  String get signupLocked;

  /// PD-32: the row on a child's card, and the screen title.
  ///
  /// In en, this message translates to:
  /// **'Feedback about the teacher'**
  String get feedbackEntryTitle;

  /// PD-32: under the entry row.
  ///
  /// In en, this message translates to:
  /// **'Praise, a suggestion or a complaint'**
  String get feedbackEntrySubtitle;

  /// PD-52: a shortcut on a child's card that opens the feedback form on Praise.
  ///
  /// In en, this message translates to:
  /// **'Praise the teacher'**
  String get feedbackShortcutPraise;

  /// PD-52: a shortcut on a child's card that opens the feedback form on Complaint.
  ///
  /// In en, this message translates to:
  /// **'Report a problem'**
  String get feedbackShortcutProblem;

  /// PD-32: who the feedback is about.
  ///
  /// In en, this message translates to:
  /// **'Teacher: {name}'**
  String feedbackTeacherLine(String name);

  /// PD-32: heading over the list.
  ///
  /// In en, this message translates to:
  /// **'Your earlier feedback'**
  String get feedbackHistoryTitle;

  /// PD-32: empty list title.
  ///
  /// In en, this message translates to:
  /// **'No feedback sent yet'**
  String get feedbackEmpty;

  /// PD-32: empty list body.
  ///
  /// In en, this message translates to:
  /// **'Tell the administration what is going well, or what could be better.'**
  String get feedbackEmptyBody;

  /// PD-32: the child has no teacher, so there is no one to give feedback about.
  ///
  /// In en, this message translates to:
  /// **'No teacher is assigned to this child yet.'**
  String get feedbackNoTeacher;

  /// PD-32: the action, and the form's title.
  ///
  /// In en, this message translates to:
  /// **'New feedback'**
  String get feedbackNew;

  /// PD-32: when an item was sent.
  ///
  /// In en, this message translates to:
  /// **'Sent {date}'**
  String feedbackSentOn(String date);

  /// PD-32: status chip.
  ///
  /// In en, this message translates to:
  /// **'Received'**
  String get feedbackStatusReceived;

  /// PD-32: status chip.
  ///
  /// In en, this message translates to:
  /// **'In review'**
  String get feedbackStatusInReview;

  /// PD-32: status chip.
  ///
  /// In en, this message translates to:
  /// **'Resolved'**
  String get feedbackStatusResolved;

  /// PD-32: over the staff reply.
  ///
  /// In en, this message translates to:
  /// **'Reply from the administration'**
  String get feedbackResponseLabel;

  /// PD-32 amendment: a reply this account has not opened yet, beside its unread dot.
  ///
  /// In en, this message translates to:
  /// **'New reply from the administration'**
  String get feedbackNewReply;

  /// PD-32 amendment: under feedbackNewReply; tapping shows the reply and clears the dot.
  ///
  /// In en, this message translates to:
  /// **'Tap to read it'**
  String get feedbackOpenReply;

  /// PD-32 amendment: a notification opened an item the family no longer has.
  ///
  /// In en, this message translates to:
  /// **'This feedback is no longer available.'**
  String get feedbackItemGone;

  /// PD-32: over the category chips.
  ///
  /// In en, this message translates to:
  /// **'What kind of feedback is it?'**
  String get feedbackCategoryLabel;

  /// PD-32: category.
  ///
  /// In en, this message translates to:
  /// **'Praise'**
  String get feedbackCategoryPraise;

  /// PD-32: category.
  ///
  /// In en, this message translates to:
  /// **'Suggestion'**
  String get feedbackCategorySuggestion;

  /// PD-32: category.
  ///
  /// In en, this message translates to:
  /// **'Complaint'**
  String get feedbackCategoryComplaint;

  /// PD-32: no category chosen.
  ///
  /// In en, this message translates to:
  /// **'Choose the kind of feedback.'**
  String get feedbackChooseCategory;

  /// PD-32: the text field.
  ///
  /// In en, this message translates to:
  /// **'Your feedback'**
  String get feedbackBodyLabel;

  /// PD-32: the text field hint.
  ///
  /// In en, this message translates to:
  /// **'Write what happened, or what you would like to change.'**
  String get feedbackBodyHint;

  /// PD-32: empty text.
  ///
  /// In en, this message translates to:
  /// **'Write your feedback first.'**
  String get feedbackBodyRequired;

  /// PD-32: said once, under the field.
  ///
  /// In en, this message translates to:
  /// **'The administration reviews every message. The teacher does not see who wrote it.'**
  String get feedbackPrivacyNote;

  /// PD-32: submit button.
  ///
  /// In en, this message translates to:
  /// **'Send'**
  String get feedbackSubmit;

  /// PD-32: after a successful submit.
  ///
  /// In en, this message translates to:
  /// **'Thank you. Your feedback has reached the administration.'**
  String get feedbackSent;

  /// PD-32: COMM.FEEDBACK_LIMIT.
  ///
  /// In en, this message translates to:
  /// **'You have sent a lot of feedback today. Please try again tomorrow.'**
  String get feedbackLimit;

  /// PD-32: COMM.FEEDBACK_NOT_FOUND.
  ///
  /// In en, this message translates to:
  /// **'This child has no teacher to give feedback about right now.'**
  String get feedbackNotFound;

  /// PD-32: COMM.FEEDBACK_DENIED.
  ///
  /// In en, this message translates to:
  /// **'Only a parent can send feedback about a teacher.'**
  String get feedbackDenied;

  /// LD-12: COMM.CONTENT_NOT_ALLOWED. The form keeps the text.
  ///
  /// In en, this message translates to:
  /// **'Your feedback has words that are not allowed. Please change them and send it again.'**
  String get feedbackContentNotAllowed;

  /// PD-32: any other failure.
  ///
  /// In en, this message translates to:
  /// **'Your feedback could not be sent. Please try again.'**
  String get feedbackFailed;

  /// PD-34: the Notification Center.
  ///
  /// In en, this message translates to:
  /// **'Notifications'**
  String get notificationsCenterTitle;

  /// PD-34: the Notification Center.
  ///
  /// In en, this message translates to:
  /// **'All'**
  String get notificationsTabAll;

  /// PD-34: the Notification Center.
  ///
  /// In en, this message translates to:
  /// **'Unread'**
  String get notificationsTabUnread;

  /// PD-34: the Notification Center.
  ///
  /// In en, this message translates to:
  /// **'Requires action'**
  String get notificationsTabAction;

  /// PD-34: the Notification Center.
  ///
  /// In en, this message translates to:
  /// **'Lessons'**
  String get notificationsTabLessons;

  /// PD-34: the Notification Center.
  ///
  /// In en, this message translates to:
  /// **'Payments'**
  String get notificationsTabPayments;

  /// PD-34: the Notification Center.
  ///
  /// In en, this message translates to:
  /// **'Conversations'**
  String get notificationsTabConversations;

  /// PD-34: the Notification Center.
  ///
  /// In en, this message translates to:
  /// **'Announcements'**
  String get notificationsTabAnnouncements;

  /// PD-34: the Notification Center.
  ///
  /// In en, this message translates to:
  /// **'Mark all as read'**
  String get notificationsMarkAllRead;

  /// PD-34: the Notification Center.
  ///
  /// In en, this message translates to:
  /// **'Show older'**
  String get notificationsLoadOlder;

  /// PD-34: the Notification Center.
  ///
  /// In en, this message translates to:
  /// **'Open conversation'**
  String get notificationsActionOpenConversation;

  /// PD-34: the Notification Center.
  ///
  /// In en, this message translates to:
  /// **'View lesson'**
  String get notificationsActionViewLesson;

  /// PD-34: the Notification Center.
  ///
  /// In en, this message translates to:
  /// **'View payments'**
  String get notificationsActionViewPayments;

  /// PD-34: the Notification Center.
  ///
  /// In en, this message translates to:
  /// **'View story'**
  String get notificationsActionOpenStories;

  /// PD-34: the Notification Center.
  ///
  /// In en, this message translates to:
  /// **'View calls'**
  String get notificationsActionOpenCalls;

  /// PD-34: the Notification Center.
  ///
  /// In en, this message translates to:
  /// **'Quiet hours'**
  String get notificationSettingsQuietHours;

  /// PD-34: the Notification Center.
  ///
  /// In en, this message translates to:
  /// **'Notifications wait until quiet hours end, in your own time zone. Calls and lesson-start reminders always come through.'**
  String get notificationSettingsQuietHoursBody;

  /// PD-34: the Notification Center.
  ///
  /// In en, this message translates to:
  /// **'From'**
  String get notificationSettingsFrom;

  /// PD-34: the Notification Center.
  ///
  /// In en, this message translates to:
  /// **'Until'**
  String get notificationSettingsUntil;

  /// PD-34: the Notification Center.
  ///
  /// In en, this message translates to:
  /// **'Use the academy\'s default'**
  String get notificationSettingsUseDefault;

  /// PD-34: the Notification Center.
  ///
  /// In en, this message translates to:
  /// **'Show names on the lock screen'**
  String get notificationSettingsShowNames;

  /// PD-34: the Notification Center.
  ///
  /// In en, this message translates to:
  /// **'Show your child\'s name in lesson reminders and the amount in payment reminders while the phone is locked.'**
  String get notificationSettingsShowNamesBody;

  /// PD-34: the Notification Center.
  ///
  /// In en, this message translates to:
  /// **'Show the student\'s name in lesson reminders while the phone is locked.'**
  String get notificationSettingsShowNamesTeacherBody;

  /// PD-34: the Notification Center.
  ///
  /// In en, this message translates to:
  /// **'Push notifications'**
  String get notificationSettingsCategories;

  /// PD-34: the Notification Center.
  ///
  /// In en, this message translates to:
  /// **'Switched off, they still appear in Notifications, without an alert.'**
  String get notificationSettingsCategoriesBody;

  /// PD-34: the Notification Center.
  ///
  /// In en, this message translates to:
  /// **'Always on'**
  String get notificationSettingsLocked;

  /// PD-34: the Notification Center.
  ///
  /// In en, this message translates to:
  /// **'Messages'**
  String get notificationCategoryMessages;

  /// PD-34: the Notification Center.
  ///
  /// In en, this message translates to:
  /// **'Calls'**
  String get notificationCategoryCalls;

  /// PD-34: the Notification Center.
  ///
  /// In en, this message translates to:
  /// **'Tasks'**
  String get notificationCategoryTasks;

  /// PD-34: the Notification Center.
  ///
  /// In en, this message translates to:
  /// **'Announcements and stories'**
  String get notificationCategoryAnnouncements;

  /// PD-34: the Notification Center.
  ///
  /// In en, this message translates to:
  /// **'System'**
  String get notificationCategorySystem;

  /// PD-36: the @ list above the message box.
  ///
  /// In en, this message translates to:
  /// **'Mention someone'**
  String get mentionListLabel;

  /// No description provided for @mentionNoMatch.
  ///
  /// In en, this message translates to:
  /// **'No one here by that name'**
  String get mentionNoMatch;

  /// PD-36: on an @ list row for someone not in the chat; picking them asks them in.
  ///
  /// In en, this message translates to:
  /// **'Asked to join'**
  String get mentionAskedToJoin;

  /// PD-36: the label inserted after @ for a parent's role mention of the child's supervisor.
  ///
  /// In en, this message translates to:
  /// **'supervisor'**
  String get mentionRoleSupervisor;

  /// PD-36: the label inserted after @ for a parent's role mention of the administration.
  ///
  /// In en, this message translates to:
  /// **'admin'**
  String get mentionRoleAdmin;

  /// No description provided for @mentionRoleSupervisorHint.
  ///
  /// In en, this message translates to:
  /// **'The child\'s supervisor'**
  String get mentionRoleSupervisorHint;

  /// No description provided for @mentionRoleAdminHint.
  ///
  /// In en, this message translates to:
  /// **'The supervisor and the operations manager'**
  String get mentionRoleAdminHint;

  /// No description provided for @mentionStaffManager.
  ///
  /// In en, this message translates to:
  /// **'Manager'**
  String get mentionStaffManager;

  /// No description provided for @mentionStaffSupervisor.
  ///
  /// In en, this message translates to:
  /// **'Supervisor'**
  String get mentionStaffSupervisor;

  /// No description provided for @mentionStaffCoverage.
  ///
  /// In en, this message translates to:
  /// **'Coverage supervisor'**
  String get mentionStaffCoverage;

  /// PD-36: Group Info, someone asked in who has not joined yet.
  ///
  /// In en, this message translates to:
  /// **'Mentioned — waiting'**
  String get mentionWaiting;

  /// PD-36: who asked them in, and when.
  ///
  /// In en, this message translates to:
  /// **'asked by {name}, {date}'**
  String mentionAskedBy(String name, String date);

  /// No description provided for @mentionSomeoneHere.
  ///
  /// In en, this message translates to:
  /// **'someone in this chat'**
  String get mentionSomeoneHere;

  /// PD-36: the @ marker on a chat row.
  ///
  /// In en, this message translates to:
  /// **'You were mentioned'**
  String get mentionedMark;

  /// PD-37: one person typing in the chat header.
  ///
  /// In en, this message translates to:
  /// **'{name} is typing…'**
  String typingOne(String name);

  /// PD-37: two people typing.
  ///
  /// In en, this message translates to:
  /// **'{first} and {second} are typing…'**
  String typingTwo(String first, String second);

  /// PD-37: the long-press entry on one's own message.
  ///
  /// In en, this message translates to:
  /// **'Message info'**
  String get messageInfoAction;

  /// PD-37: Message info section.
  ///
  /// In en, this message translates to:
  /// **'Read by'**
  String get messageInfoReadBy;

  /// PD-37: Message info section.
  ///
  /// In en, this message translates to:
  /// **'Delivered to'**
  String get messageInfoDeliveredTo;

  /// PD-37: Message info section.
  ///
  /// In en, this message translates to:
  /// **'Not delivered yet'**
  String get messageInfoPending;

  /// PD-37: an empty Message info section.
  ///
  /// In en, this message translates to:
  /// **'Nobody'**
  String get messageInfoNobody;

  /// PD-37: Message info could not be read.
  ///
  /// In en, this message translates to:
  /// **'Couldn\'t load message info'**
  String get messageInfoFailed;

  /// PD-40: a department specialist without chat access signed in on the app.
  ///
  /// In en, this message translates to:
  /// **'This account uses Admin Web'**
  String get adminWebOnlyTitle;

  /// PD-40: why a department specialist cannot use the app, and where to go.
  ///
  /// In en, this message translates to:
  /// **'Department staff accounts work in Admin Web, in a browser. Sign in there with the same e-mail and password.'**
  String get adminWebOnlyBody;

  /// PD-40: dismisses the Admin Web notice and shows the sign-in form again.
  ///
  /// In en, this message translates to:
  /// **'Use another account'**
  String get adminWebOnlyAnotherAccount;

  /// PD-47: the Schedule's To do segment, with how many tasks are open.
  ///
  /// In en, this message translates to:
  /// **'To do ({count})'**
  String scheduleFilterTodo(int count);

  /// PD-47: the To do list is empty.
  ///
  /// In en, this message translates to:
  /// **'Nothing to do.'**
  String get todoEmpty;

  /// No description provided for @todoLoadFailed.
  ///
  /// In en, this message translates to:
  /// **'Couldn\'t load your tasks. Try again.'**
  String get todoLoadFailed;

  /// PD-47: a task's level (red).
  ///
  /// In en, this message translates to:
  /// **'High'**
  String get taskLevelHigh;

  /// No description provided for @taskLevelMedium.
  ///
  /// In en, this message translates to:
  /// **'Medium'**
  String get taskLevelMedium;

  /// No description provided for @taskLevelLow.
  ///
  /// In en, this message translates to:
  /// **'Low'**
  String get taskLevelLow;

  /// PD-47: why a task's level was raised.
  ///
  /// In en, this message translates to:
  /// **'Overdue'**
  String get taskReasonOverdue;

  /// No description provided for @taskReasonDueSoon.
  ///
  /// In en, this message translates to:
  /// **'Due soon'**
  String get taskReasonDueSoon;

  /// No description provided for @taskReasonSource.
  ///
  /// In en, this message translates to:
  /// **'Raised by its source'**
  String get taskReasonSource;

  /// PD-47: the tag on a financial task.
  ///
  /// In en, this message translates to:
  /// **'Finance'**
  String get taskFinance;

  /// No description provided for @taskTitleLessonReport.
  ///
  /// In en, this message translates to:
  /// **'Write the lesson report: {learner}, {when}'**
  String taskTitleLessonReport(String learner, String when);

  /// No description provided for @taskTitleReportCorrection.
  ///
  /// In en, this message translates to:
  /// **'Correct the lesson report: {learner}, {when}'**
  String taskTitleReportCorrection(String learner, String when);

  /// PD-47 PR-6b: the teacher's step of a trial.
  ///
  /// In en, this message translates to:
  /// **'Record attendance: {prospect}, trial {when}'**
  String taskTitleTrialAttendance(String prospect, String when);

  /// PD-47: a system task this build has no words for.
  ///
  /// In en, this message translates to:
  /// **'A task from the academy'**
  String get taskTitleFromAcademy;

  /// No description provided for @taskDue.
  ///
  /// In en, this message translates to:
  /// **'Due {when}'**
  String taskDue(String when);

  /// No description provided for @taskNoDue.
  ///
  /// In en, this message translates to:
  /// **'No due date'**
  String get taskNoDue;

  /// No description provided for @taskStateReturned.
  ///
  /// In en, this message translates to:
  /// **'Returned with instructions'**
  String get taskStateReturned;

  /// No description provided for @taskStateAwaiting.
  ///
  /// In en, this message translates to:
  /// **'Waiting for your manager'**
  String get taskStateAwaiting;

  /// No description provided for @taskStateWithdrawn.
  ///
  /// In en, this message translates to:
  /// **'No longer needed'**
  String get taskStateWithdrawn;

  /// No description provided for @taskGivenBy.
  ///
  /// In en, this message translates to:
  /// **'Given by {name}'**
  String taskGivenBy(String name);

  /// No description provided for @taskInstructions.
  ///
  /// In en, this message translates to:
  /// **'Instructions'**
  String get taskInstructions;

  /// No description provided for @taskWithdrawnNotice.
  ///
  /// In en, this message translates to:
  /// **'The work behind this task no longer exists. Acknowledge it to clear it.'**
  String get taskWithdrawnNotice;

  /// No description provided for @taskOpenLesson.
  ///
  /// In en, this message translates to:
  /// **'Open the lesson'**
  String get taskOpenLesson;

  /// No description provided for @taskMarkDone.
  ///
  /// In en, this message translates to:
  /// **'Mark done'**
  String get taskMarkDone;

  /// No description provided for @taskAcknowledge.
  ///
  /// In en, this message translates to:
  /// **'Acknowledge'**
  String get taskAcknowledge;

  /// PD-47: the assignee says a task is outside their responsibility.
  ///
  /// In en, this message translates to:
  /// **'Not mine'**
  String get taskNotMine;

  /// No description provided for @taskNotMineHint.
  ///
  /// In en, this message translates to:
  /// **'Say why. Your manager decides what happens next.'**
  String get taskNotMineHint;

  /// No description provided for @taskComment.
  ///
  /// In en, this message translates to:
  /// **'Add a comment'**
  String get taskComment;

  /// No description provided for @taskSend.
  ///
  /// In en, this message translates to:
  /// **'Send'**
  String get taskSend;

  /// No description provided for @taskActionFailed.
  ///
  /// In en, this message translates to:
  /// **'Couldn\'t do that. Try again.'**
  String get taskActionFailed;

  /// No description provided for @taskDoneSnack.
  ///
  /// In en, this message translates to:
  /// **'Done.'**
  String get taskDoneSnack;

  /// No description provided for @taskNotMineSent.
  ///
  /// In en, this message translates to:
  /// **'Sent to your manager.'**
  String get taskNotMineSent;

  /// No description provided for @taskCommentSent.
  ///
  /// In en, this message translates to:
  /// **'Comment added.'**
  String get taskCommentSent;

  /// PD-47: the To do count when the list stopped before the end.
  ///
  /// In en, this message translates to:
  /// **'To do ({count}+)'**
  String scheduleFilterTodoMore(int count);

  /// PD-47 PR-4: a task entry's button in the Notification Center.
  ///
  /// In en, this message translates to:
  /// **'Open my To do'**
  String get notificationsActionOpenTask;

  /// PD-32 amendment: the button on a feedback reply / complaint notice; opens that one item.
  ///
  /// In en, this message translates to:
  /// **'View feedback'**
  String get notificationsActionOpenFeedback;

  /// Management app: the button on a trial reminder; opens the trials page.
  ///
  /// In en, this message translates to:
  /// **'Open the trial lesson'**
  String get notificationsActionOpenTrial;

  /// Management app: the button on a payroll sent / approved / returned notice.
  ///
  /// In en, this message translates to:
  /// **'Open Payroll'**
  String get notificationsActionOpenPayroll;

  /// Management app: the button on a 'receipt arrived' notice; opens Payments.
  ///
  /// In en, this message translates to:
  /// **'Review receipts'**
  String get notificationsActionOpenReceipts;

  /// Management app: the button on a new teacher applicant notice.
  ///
  /// In en, this message translates to:
  /// **'Open teacher applicants'**
  String get notificationsActionOpenApplicant;

  /// Management app: the button on a staff applicant notice (new, or ready for final acceptance).
  ///
  /// In en, this message translates to:
  /// **'Open Hiring'**
  String get notificationsActionOpenHiring;

  /// PD-39 whiteboard. Teacher tab.
  ///
  /// In en, this message translates to:
  /// **'Boards'**
  String get tabBoards;

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'Boards'**
  String get boardsTitle;

  /// PD-39 whiteboard. Segment: boards in use.
  ///
  /// In en, this message translates to:
  /// **'Boards'**
  String get boardsInUse;

  /// PD-39 whiteboard. Segment and screen.
  ///
  /// In en, this message translates to:
  /// **'Deleted boards'**
  String get boardsDeleted;

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'No boards yet. Create one to start drawing.'**
  String get boardsEmpty;

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'Nothing in Deleted boards.'**
  String get boardsDeletedEmpty;

  /// PD-39 whiteboard. Owner-decided wording (design §11.3).
  ///
  /// In en, this message translates to:
  /// **'Boards in Deleted boards are restorable for 30 days, then deleted for good within 60 days.'**
  String get boardsDeletedFooter;

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'New board'**
  String get boardsNew;

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'Board name'**
  String get boardsTitleLabel;

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'Untitled board'**
  String get boardsUntitled;

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'Create'**
  String get boardsCreate;

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'Cancel'**
  String get boardsCancel;

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'Save'**
  String get boardsSave;

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'Rename'**
  String get boardsRename;

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'Duplicate'**
  String get boardsDuplicate;

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'Delete'**
  String get boardsDelete;

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'Restore'**
  String get boardsRestore;

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'Pages: {count}'**
  String boardsPages(String count);

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'Updated {date}'**
  String boardsUpdated(String date);

  /// PD-39 whiteboard. §10 5a.
  ///
  /// In en, this message translates to:
  /// **'Move «{title}» to Deleted boards?'**
  String boardsDeleteTitle(String title);

  /// PD-39 whiteboard. §10 5a.
  ///
  /// In en, this message translates to:
  /// **'You can restore it until {date}. After that it is deleted for good.'**
  String boardsDeleteBody(String date);

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'Deleted on {deleted} · Restorable until {until}'**
  String boardsDeletedOnUntil(String deleted, String until);

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'Board restored.'**
  String get boardsRestored;

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'Moved to Deleted boards.'**
  String get boardsMovedToTrash;

  /// PD-39 whiteboard. Save status.
  ///
  /// In en, this message translates to:
  /// **'Saved'**
  String get boardSaved;

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'Saving…'**
  String get boardSaving;

  /// PD-39 whiteboard. Changed here, or offline.
  ///
  /// In en, this message translates to:
  /// **'Not saved yet'**
  String get boardUnsaved;

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'This board changed somewhere else'**
  String get boardConflictTitle;

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'It was edited in another tab or device. Reload it to see that version, or keep yours as a new board.'**
  String get boardConflictBody;

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'Reload'**
  String get boardConflictReload;

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'Keep mine as a copy'**
  String get boardConflictCopy;

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'{title} (copy)'**
  String boardCopyTitle(String title);

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'This board has reached a limit: a page holds up to 512 KB, a board 50 pages, and your boards 25 MB of drawings.'**
  String get boardFailedLimit;

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'This change could not be saved.'**
  String get boardFailedInvalid;

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'The board could not be saved. Try again.'**
  String get boardFailedOther;

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'View only'**
  String get boardReadOnly;

  /// PD-39 whiteboard. §10 2c.
  ///
  /// In en, this message translates to:
  /// **'Editing boards needs a laptop or tablet. You can view this board here.'**
  String get boardEditNeedsLargerScreen;

  /// PD-39 whiteboard. §10 2c.
  ///
  /// In en, this message translates to:
  /// **'This browser can\'t edit boards. Try the latest Chrome, Edge, Safari or Firefox.'**
  String get boardEditBrowserUnsupported;

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'Page {page} of {count}'**
  String boardPageOf(String page, String count);

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'Add page'**
  String get boardAddPage;

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'Duplicate page'**
  String get boardDuplicatePage;

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'Delete page'**
  String get boardDeletePage;

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'Move page earlier'**
  String get boardMovePageEarlier;

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'Move page later'**
  String get boardMovePageLater;

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'Lines'**
  String get boardLayout;

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'Page colour'**
  String get boardBackground;

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'Plain'**
  String get boardLayoutPlain;

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'Ruled'**
  String get boardLayoutRuled;

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'Narrow ruled'**
  String get boardLayoutNarrowRuled;

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'Grid'**
  String get boardLayoutGrid;

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'Arabic handwriting lines'**
  String get boardLayoutArabicLines;

  /// PD-55 whiteboard: a page with a dot every 32 units.
  ///
  /// In en, this message translates to:
  /// **'Dotted'**
  String get boardLayoutDotted;

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'White'**
  String get boardBackgroundWhite;

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'Cream'**
  String get boardBackgroundCream;

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'Grey'**
  String get boardBackgroundGrey;

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'Blackboard green'**
  String get boardBackgroundGreen;

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'Dark'**
  String get boardBackgroundDark;

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'Select'**
  String get boardToolSelect;

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'Move the view'**
  String get boardToolHand;

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'Pen'**
  String get boardToolPen;

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'Highlighter'**
  String get boardToolHighlighter;

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'Eraser (whole strokes)'**
  String get boardToolEraser;

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'Eraser (area)'**
  String get boardToolAreaEraser;

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'Text'**
  String get boardToolText;

  /// PD-55 whiteboard: points without marking; the trail fades and is never saved.
  ///
  /// In en, this message translates to:
  /// **'Laser pointer'**
  String get boardToolLaser;

  /// PD-55 whiteboard: the text style bar.
  ///
  /// In en, this message translates to:
  /// **'Smaller text'**
  String get boardTextSmaller;

  /// PD-55 whiteboard: the text style bar.
  ///
  /// In en, this message translates to:
  /// **'Bigger text'**
  String get boardTextBigger;

  /// PD-55 whiteboard: the text style bar.
  ///
  /// In en, this message translates to:
  /// **'Bold'**
  String get boardTextBold;

  /// PD-55 whiteboard: a quick colour on the text style bar.
  ///
  /// In en, this message translates to:
  /// **'Text colour'**
  String get boardTextColour;

  /// PD-55 whiteboard: ends typing a text on the board.
  ///
  /// In en, this message translates to:
  /// **'Done'**
  String get boardTextDone;

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'Rectangle'**
  String get boardToolRect;

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'Circle'**
  String get boardToolEllipse;

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'Triangle'**
  String get boardToolTriangle;

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'Line'**
  String get boardToolLine;

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'Arrow'**
  String get boardToolArrow;

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'Stamp'**
  String get boardToolStamp;

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'Undo'**
  String get boardUndo;

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'Redo'**
  String get boardRedo;

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'Zoom in'**
  String get boardZoomIn;

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'Zoom out'**
  String get boardZoomOut;

  /// PD-55 whiteboard full-screen mode.
  ///
  /// In en, this message translates to:
  /// **'Full screen'**
  String get boardFullScreen;

  /// PD-55 whiteboard full-screen mode.
  ///
  /// In en, this message translates to:
  /// **'Exit full screen'**
  String get boardExitFullScreen;

  /// PD-55 whiteboard full-screen mode.
  ///
  /// In en, this message translates to:
  /// **'Show tools'**
  String get boardShowTools;

  /// PD-55 whiteboard full-screen mode.
  ///
  /// In en, this message translates to:
  /// **'Hide tools'**
  String get boardHideTools;

  /// PD-55 whiteboard full-screen mode.
  ///
  /// In en, this message translates to:
  /// **'Previous page'**
  String get boardPreviousPage;

  /// PD-55 whiteboard full-screen mode.
  ///
  /// In en, this message translates to:
  /// **'Next page'**
  String get boardNextPage;

  /// PD-55 whiteboard emoji picker.
  ///
  /// In en, this message translates to:
  /// **'Emoji'**
  String get boardEmoji;

  /// PD-55 whiteboard emoji picker.
  ///
  /// In en, this message translates to:
  /// **'Choose an emoji'**
  String get boardEmojiPick;

  /// PD-55 whiteboard emoji picker.
  ///
  /// In en, this message translates to:
  /// **'Smileys'**
  String get boardEmojiSmileys;

  /// PD-55 whiteboard emoji picker.
  ///
  /// In en, this message translates to:
  /// **'Animals'**
  String get boardEmojiAnimals;

  /// PD-55 whiteboard emoji picker.
  ///
  /// In en, this message translates to:
  /// **'Nature'**
  String get boardEmojiNature;

  /// PD-55 whiteboard emoji picker.
  ///
  /// In en, this message translates to:
  /// **'Food'**
  String get boardEmojiFood;

  /// PD-55 whiteboard emoji picker.
  ///
  /// In en, this message translates to:
  /// **'School and play'**
  String get boardEmojiSchool;

  /// PD-55 whiteboard emoji picker.
  ///
  /// In en, this message translates to:
  /// **'Symbols'**
  String get boardEmojiSymbols;

  /// PD-55 whiteboard page shape: wide 16:9 or tall 9:16.
  ///
  /// In en, this message translates to:
  /// **'Wide page'**
  String get boardWidePage;

  /// PD-55 whiteboard page shape: wide 16:9 or tall 9:16.
  ///
  /// In en, this message translates to:
  /// **'Tall page'**
  String get boardTallPage;

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'Fit page'**
  String get boardZoomFit;

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'Delete selection'**
  String get boardDeleteSelection;

  /// PD-55 whiteboard: copy the selection (Ctrl/Cmd+C).
  ///
  /// In en, this message translates to:
  /// **'Copy'**
  String get boardCopy;

  /// PD-55 whiteboard: paste what was copied (Ctrl/Cmd+V).
  ///
  /// In en, this message translates to:
  /// **'Paste'**
  String get boardPaste;

  /// PD-55 whiteboard: copy and paste the selection in one step (Ctrl/Cmd+D).
  ///
  /// In en, this message translates to:
  /// **'Duplicate'**
  String get boardDuplicate;

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'Colour'**
  String get boardColour;

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'Thickness'**
  String get boardThickness;

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'Tajweed'**
  String get boardTajweed;

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'Madd'**
  String get boardTajweedMadd;

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'Ghunnah'**
  String get boardTajweedGhunnah;

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'Ikhfa\''**
  String get boardTajweedIkhfa;

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'Izhar'**
  String get boardTajweedIzhar;

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'Not shown in this version'**
  String get boardElementUnknown;

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'Excellent'**
  String get boardStampExcellent;

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'Well done'**
  String get boardStampWellDone;

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'More'**
  String get boardMore;

  /// PD-39 whiteboard, Quran verses.
  ///
  /// In en, this message translates to:
  /// **'Quran verse'**
  String get boardToolVerse;

  /// PD-39 whiteboard, Quran verses.
  ///
  /// In en, this message translates to:
  /// **'Surah'**
  String get boardVerseSurah;

  /// PD-39 whiteboard, Quran verses.
  ///
  /// In en, this message translates to:
  /// **'From ayah'**
  String get boardVerseFrom;

  /// PD-39 whiteboard, Quran verses.
  ///
  /// In en, this message translates to:
  /// **'To ayah'**
  String get boardVerseTo;

  /// PD-39 whiteboard, Quran verses.
  ///
  /// In en, this message translates to:
  /// **'At most {count} ayat at a time.'**
  String boardVerseMax(String count);

  /// PD-39 whiteboard, Quran verses. The dataset attribution (CC BY 3.0 requires it).
  ///
  /// In en, this message translates to:
  /// **'Quran text: {source}'**
  String boardVerseSource(String source);

  /// PD-39 whiteboard, Quran verses.
  ///
  /// In en, this message translates to:
  /// **'Insert'**
  String get boardVerseInsert;

  /// PD-39 whiteboard, Quran verses.
  ///
  /// In en, this message translates to:
  /// **'Loading the verse…'**
  String get boardVerseLoading;

  /// PD-39 whiteboard, Quran verses. Never a fallback text (503 COMM.QURAN_UNAVAILABLE).
  ///
  /// In en, this message translates to:
  /// **'Quran text unavailable'**
  String get boardVerseUnavailable;

  /// PD-39 whiteboard, Quran verses. The served range no longer matches the stored rangeSha256.
  ///
  /// In en, this message translates to:
  /// **'Verse text updated, re-insert'**
  String get boardVerseChanged;

  /// PD-39 whiteboard: the tool that puts a picture on the page.
  ///
  /// In en, this message translates to:
  /// **'Image'**
  String get boardToolImage;

  /// PD-39 whiteboard images: while a picture uploads.
  ///
  /// In en, this message translates to:
  /// **'Adding the image…'**
  String get boardImageAdding;

  /// PD-39 whiteboard images: an image not yet shown.
  ///
  /// In en, this message translates to:
  /// **'Loading the image…'**
  String get boardImageLoading;

  /// PD-39 whiteboard images: an image that could not be loaded.
  ///
  /// In en, this message translates to:
  /// **'Image unavailable'**
  String get boardImageUnavailable;

  /// PD-39 whiteboard images: 503 COMM.WHITEBOARD_ASSETS_OFF.
  ///
  /// In en, this message translates to:
  /// **'Pictures on boards aren\'t switched on yet.'**
  String get boardImageOff;

  /// PD-39 whiteboard images: over a size, board or storage limit.
  ///
  /// In en, this message translates to:
  /// **'This picture is too large. Use one under 10 MB, or fewer pictures on this board.'**
  String get boardImageTooLarge;

  /// PD-39 whiteboard images: not a picture the server accepts.
  ///
  /// In en, this message translates to:
  /// **'That file isn\'t a picture the board can show. Use a PNG, JPEG or WebP.'**
  String get boardImageNotImage;

  /// PD-39 whiteboard images: any other failure.
  ///
  /// In en, this message translates to:
  /// **'The picture couldn\'t be added. Try again.'**
  String get boardImageFailed;

  /// PD-39 whiteboard export: board menu item.
  ///
  /// In en, this message translates to:
  /// **'Export this page as a picture (PNG)'**
  String get boardExportPng;

  /// PD-39 whiteboard export: board menu item.
  ///
  /// In en, this message translates to:
  /// **'Export the board as a PDF'**
  String get boardExportPdf;

  /// PD-39 whiteboard export: while pages are drawn and the PDF is made.
  ///
  /// In en, this message translates to:
  /// **'Preparing the export…'**
  String get boardExporting;

  /// PD-39 whiteboard export: done.
  ///
  /// In en, this message translates to:
  /// **'Exported.'**
  String get boardExportSaved;

  /// PD-39 whiteboard export: 503 COMM.WHITEBOARD_ASSETS_OFF.
  ///
  /// In en, this message translates to:
  /// **'Export isn\'t switched on yet.'**
  String get boardExportOff;

  /// PD-39 whiteboard export: 429, the export workers are busy.
  ///
  /// In en, this message translates to:
  /// **'Many exports are being made right now. Try again in a minute.'**
  String get boardExportBusy;

  /// PD-39 whiteboard export: 409 the teacher's own exports in flight (five at most), or this one already being made.
  ///
  /// In en, this message translates to:
  /// **'You already have exports being made. Wait a few minutes, then try again.'**
  String get boardExportInProgress;

  /// PD-39 whiteboard export: 409 COMM.WHITEBOARD_STATE, the export's pages expired before compose.
  ///
  /// In en, this message translates to:
  /// **'The export took too long and ran out. Export again.'**
  String get boardExportExpired;

  /// PD-39 whiteboard export: over the export limits.
  ///
  /// In en, this message translates to:
  /// **'This board is too large to export in one go.'**
  String get boardExportTooLarge;

  /// PD-39 whiteboard export: a phone or tablet build has nowhere to save a file.
  ///
  /// In en, this message translates to:
  /// **'Export works in the browser. Open the board there to export it.'**
  String get boardExportNotHere;

  /// PD-39 whiteboard export: any other failure.
  ///
  /// In en, this message translates to:
  /// **'The export couldn\'t be made. Try again.'**
  String get boardExportFailed;

  /// PD-39 whiteboard. Review of #293: never dropped, never silently written over.
  ///
  /// In en, this message translates to:
  /// **'You have changes from an earlier visit that were not saved, on pages that have changed since. Keep yours (they replace those pages) or discard them.'**
  String get boardDraftStale;

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'Keep mine'**
  String get boardDraftStaleKeep;

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'Discard'**
  String get boardDraftStaleDiscard;

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'Your unsaved changes couldn\'t be kept on this device. Stay on this board until it says Saved.'**
  String get boardDraftNotKept;

  /// PD-39 whiteboard.
  ///
  /// In en, this message translates to:
  /// **'This page is full (512 KB). Add a new page to keep writing; nothing more is saved on this one.'**
  String get boardPageFull;

  /// PD-39 whiteboard. A page action while changes are unsaved (offline).
  ///
  /// In en, this message translates to:
  /// **'Your changes have to be saved first. Try again once the board says Saved.'**
  String get boardSaveFirst;

  /// The search field at the top of every list picker (owner 2026-10-29: every list can be typed into).
  ///
  /// In en, this message translates to:
  /// **'Type to search'**
  String get pickerSearchHint;

  /// A list picker whose search matched nothing.
  ///
  /// In en, this message translates to:
  /// **'No matches'**
  String get pickerNoMatches;

  /// The age filter on the child materials library; names the picker and its sheet.
  ///
  /// In en, this message translates to:
  /// **'Age'**
  String get materialsAgeLabel;

  /// PD-37: a photo in the full-screen viewer, read by a screen reader when it is the only one.
  ///
  /// In en, this message translates to:
  /// **'Photo'**
  String get photoLabel;

  /// PD-37: which photo of the message is on screen, read by a screen reader. Positions, not counts: no noun follows either number, so there is no plural agreement to make.
  ///
  /// In en, this message translates to:
  /// **'Photo {position} of {count}'**
  String photoPositionLabel(String position, String count);

  /// PD-37: before the unsent text of a chat, in the Chats list (WhatsApp's "Draft:").
  ///
  /// In en, this message translates to:
  /// **'Draft:'**
  String get chatDraftLabel;

  /// PD-55: a praise stamp (general praise only).
  ///
  /// In en, this message translates to:
  /// **'Excellent'**
  String get rewardPraiseExcellent;

  /// No description provided for @rewardPraiseWellDone.
  ///
  /// In en, this message translates to:
  /// **'Well done'**
  String get rewardPraiseWellDone;

  /// No description provided for @rewardPraiseGreat.
  ///
  /// In en, this message translates to:
  /// **'Great'**
  String get rewardPraiseGreat;

  /// No description provided for @rewardPraiseChampion.
  ///
  /// In en, this message translates to:
  /// **'Champion'**
  String get rewardPraiseChampion;

  /// PD-55: the teacher's reward tray on the whiteboard.
  ///
  /// In en, this message translates to:
  /// **'Rewards'**
  String get rewardTrayTitle;

  /// No description provided for @rewardTrayFor.
  ///
  /// In en, this message translates to:
  /// **'For'**
  String get rewardTrayFor;

  /// No description provided for @rewardTrayEveryone.
  ///
  /// In en, this message translates to:
  /// **'Everyone'**
  String get rewardTrayEveryone;

  /// No description provided for @rewardTrayNoLesson.
  ///
  /// In en, this message translates to:
  /// **'Rewards count during a lesson. Now they decorate the board only.'**
  String get rewardTrayNoLesson;

  /// No description provided for @rewardTrayStar.
  ///
  /// In en, this message translates to:
  /// **'Star'**
  String get rewardTrayStar;

  /// No description provided for @rewardTrayStickers.
  ///
  /// In en, this message translates to:
  /// **'Stickers'**
  String get rewardTrayStickers;

  /// No description provided for @rewardTrayPraise.
  ///
  /// In en, this message translates to:
  /// **'Praise'**
  String get rewardTrayPraise;

  /// No description provided for @rewardTrayOwnWords.
  ///
  /// In en, this message translates to:
  /// **'My own words…'**
  String get rewardTrayOwnWords;

  /// No description provided for @rewardTrayCelebrate.
  ///
  /// In en, this message translates to:
  /// **'Celebrate'**
  String get rewardTrayCelebrate;

  /// No description provided for @rewardTrayUndo.
  ///
  /// In en, this message translates to:
  /// **'Undo'**
  String get rewardTrayUndo;

  /// No description provided for @rewardTraySent.
  ///
  /// In en, this message translates to:
  /// **'Reward given'**
  String get rewardTraySent;

  /// No description provided for @rewardTrayFailed.
  ///
  /// In en, this message translates to:
  /// **'The reward was not recorded. It is still on the board.'**
  String get rewardTrayFailed;

  /// PD-55: the family's celebration line.
  ///
  /// In en, this message translates to:
  /// **'Your teacher is celebrating you!'**
  String get rewardCelebrationLine;

  /// PD-55: Settings switch for the reward sounds (chime, applause, fanfare).
  ///
  /// In en, this message translates to:
  /// **'Reward sounds'**
  String get rewardSoundTitle;

  /// No description provided for @rewardSoundSubtitle.
  ///
  /// In en, this message translates to:
  /// **'A short sound when a teacher rewards your child: a chime, applause or a fanfare.'**
  String get rewardSoundSubtitle;

  /// PD-55: the family's line for a star, sticker or praise.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{A star! 1 star this lesson} other{A star! {count} stars this lesson}}'**
  String rewardStarLine(int count);

  /// PD-55: the first badge in a lesson -- named for effort, never a rank.
  ///
  /// In en, this message translates to:
  /// **'Great effort'**
  String get rewardBadgeBronze;

  /// No description provided for @rewardBadgeSilver.
  ///
  /// In en, this message translates to:
  /// **'Amazing effort'**
  String get rewardBadgeSilver;

  /// No description provided for @rewardBadgeGold.
  ///
  /// In en, this message translates to:
  /// **'Superstar'**
  String get rewardBadgeGold;

  /// PD-55: progress toward the next badge.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 more star for {badge}} other{{count} more stars for {badge}}}'**
  String rewardToNextBadge(int count, String badge);

  /// No description provided for @rewardBadgeEarned.
  ///
  /// In en, this message translates to:
  /// **'Badge: {badge}'**
  String rewardBadgeEarned(String badge);

  /// PD-55: the lesson report card's rewards row.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 star} other{{count} stars}}'**
  String rewardReportStars(int count);

  /// PD-56 (store compliance): the link to the owner's legal text, on sign-in, sign-up and Settings.
  ///
  /// In en, this message translates to:
  /// **'Privacy policy'**
  String get legalPrivacyPolicy;

  /// PD-56 (store compliance): the link to the owner's legal text, on sign-in, sign-up and Settings.
  ///
  /// In en, this message translates to:
  /// **'Terms of use'**
  String get legalTerms;

  /// P-5 (Apple 1.2 / 1.5): opens the support page (SUPPORT_URL); in Settings and under the sign-in form.
  ///
  /// In en, this message translates to:
  /// **'Help and support'**
  String get supportHelpAction;

  /// P-5 (Apple 1.2 / 1.5): opens an e-mail to the support address (SUPPORT_EMAIL); in Settings and under the sign-in form.
  ///
  /// In en, this message translates to:
  /// **'Contact support'**
  String get supportContactAction;

  /// PD-56 (store compliance): Settings → Delete account, for a parent or a teacher.
  ///
  /// In en, this message translates to:
  /// **'Delete account'**
  String get deleteAccountTitle;

  /// PD-56 (store compliance): Settings → Delete account, for a parent or a teacher.
  ///
  /// In en, this message translates to:
  /// **'Deleting your account is final and cannot be undone.'**
  String get deleteAccountIntro;

  /// PD-56 (store compliance): Settings → Delete account, for a parent or a teacher.
  ///
  /// In en, this message translates to:
  /// **'Deleted now: your name and photo (you will be shown as “Deleted user”), the contact details the academy holds for you, your password and every session, and your notifications.'**
  String get deleteAccountGoes;

  /// PD-56 O-3: Settings → Delete account, for a teacher with lessons, students or payroll still open: what goes when the requested deletion happens (within 30 days), in place of deleteAccountGoes, which says deleted now.
  ///
  /// In en, this message translates to:
  /// **'Deleted with your account, within 30 days: your name and photo (you will be shown as “Deleted user”), the contact details the academy holds for you, your password and every session, and your notifications. Until then, your account works as usual.'**
  String get deleteAccountGoesOnRequest;

  /// PD-56 (store compliance): Settings → Delete account, for a parent or a teacher.
  ///
  /// In en, this message translates to:
  /// **'Kept: payments and invoices for 7 years, the messages you sent (as “Deleted user”), and your children’s records at the academy. The staff are told so they can follow up.'**
  String get deleteAccountKeptParent;

  /// PD-56 (store compliance): Settings → Delete account, for a parent or a teacher.
  ///
  /// In en, this message translates to:
  /// **'Kept: payroll records and the messages you sent (as “Deleted user”). Your students stay with the academy, and the staff are told so they can move them.'**
  String get deleteAccountKeptTeacher;

  /// PD-56 (store compliance): Settings → Delete account, for a parent or a teacher.
  ///
  /// In en, this message translates to:
  /// **'Your password'**
  String get deleteAccountPasswordLabel;

  /// PD-56 (store compliance): Settings → Delete account, for a parent or a teacher.
  ///
  /// In en, this message translates to:
  /// **'Delete my account'**
  String get deleteAccountAction;

  /// PD-56 (store compliance): Settings → Delete account, for a parent or a teacher.
  ///
  /// In en, this message translates to:
  /// **'Delete your account for good? This cannot be undone.'**
  String get deleteAccountConfirm;

  /// PD-56 (store compliance): Settings → Delete account, for a parent or a teacher.
  ///
  /// In en, this message translates to:
  /// **'That password is not right.'**
  String get deleteAccountWrongPassword;

  /// PD-56 (store compliance): Settings → Delete account, for a parent or a teacher.
  ///
  /// In en, this message translates to:
  /// **'Staff accounts are closed by the administration.'**
  String get deleteAccountStaff;

  /// PD-56 (store compliance): Settings → Delete account, for a parent or a teacher.
  ///
  /// In en, this message translates to:
  /// **'The account could not be deleted. Try again.'**
  String get deleteAccountFailed;

  /// PD-56 (store compliance): Settings → Delete account, for a parent or a teacher.
  ///
  /// In en, this message translates to:
  /// **'Your account has been deleted.'**
  String get deleteAccountDone;

  /// PD-56 O-3: Settings → Delete account, for a teacher with lessons, students or payroll still open: a deletion request, deleted within 30 days.
  ///
  /// In en, this message translates to:
  /// **'You still have lessons, students or payroll open. You can request deletion now: the academy closes them, and your account is deleted within 30 days at the latest.'**
  String get deleteAccountRequestIntro;

  /// PD-56 O-3: Settings → Delete account, for a teacher with lessons, students or payroll still open: a deletion request, deleted within 30 days.
  ///
  /// In en, this message translates to:
  /// **'Request account deletion'**
  String get deleteAccountRequestAction;

  /// PD-56 O-3: Settings → Delete account, for a teacher with lessons, students or payroll still open: a deletion request, deleted within 30 days. The dates are already formatted for the reader.
  ///
  /// In en, this message translates to:
  /// **'Request deletion of your account? The academy closes your lessons and payroll, and your account is deleted by {date} at the latest. You can cancel the request until then.'**
  String deleteAccountRequestConfirm(String date);

  /// PD-56 O-3: Settings → Delete account, for a teacher with lessons, students or payroll still open: a deletion request, deleted within 30 days.
  ///
  /// In en, this message translates to:
  /// **'Your deletion request is recorded.'**
  String get deleteAccountRequested;

  /// PD-56 O-3: Settings → Delete account, for a teacher with lessons, students or payroll still open: a deletion request, deleted within 30 days.
  ///
  /// In en, this message translates to:
  /// **'Deletion requested'**
  String get deleteAccountRequestStatusTitle;

  /// PD-56 O-3: Settings → Delete account, for a teacher with lessons, students or payroll still open: a deletion request, deleted within 30 days. The dates are already formatted for the reader.
  ///
  /// In en, this message translates to:
  /// **'Requested on {requested}; your account will be deleted by {deadline}.'**
  String deleteAccountRequestStatus(String requested, String deadline);

  /// PD-56 O-3: Settings → Delete account, for a teacher with lessons, students or payroll still open: a deletion request, deleted within 30 days.
  ///
  /// In en, this message translates to:
  /// **'Cancel request'**
  String get deleteAccountRequestCancel;

  /// PD-56 O-3: Settings → Delete account, for a teacher with lessons, students or payroll still open: a deletion request, deleted within 30 days.
  ///
  /// In en, this message translates to:
  /// **'Cancel your deletion request? Your account stays as it is.'**
  String get deleteAccountRequestCancelConfirm;

  /// PD-56 O-3: Settings → Delete account, for a teacher with lessons, students or payroll still open: a deletion request, deleted within 30 days.
  ///
  /// In en, this message translates to:
  /// **'Keep the request'**
  String get deleteAccountRequestKeep;

  /// PD-56 O-3: Settings → Delete account, for a teacher with lessons, students or payroll still open: a deletion request, deleted within 30 days.
  ///
  /// In en, this message translates to:
  /// **'Your deletion request was cancelled.'**
  String get deleteAccountRequestCancelled;

  /// PD-56 O-3: Settings → Delete account, for a teacher with lessons, students or payroll still open: a deletion request, deleted within 30 days.
  ///
  /// In en, this message translates to:
  /// **'The request could not be cancelled. Try again.'**
  String get deleteAccountRequestCancelFailed;

  /// PD-45 PR-4: the Location row of the parent's own profile.
  ///
  /// In en, this message translates to:
  /// **'Location'**
  String get locationRowTitle;

  /// No description provided for @locationRowEmpty.
  ///
  /// In en, this message translates to:
  /// **'Not set'**
  String get locationRowEmpty;

  /// No description provided for @locationSheetTitle.
  ///
  /// In en, this message translates to:
  /// **'Where does the family live?'**
  String get locationSheetTitle;

  /// No description provided for @locationCountryLabel.
  ///
  /// In en, this message translates to:
  /// **'Country'**
  String get locationCountryLabel;

  /// PD-45 plan 5.3: the country's own field label (Governorate / Emirate / ...) in the sentence.
  ///
  /// In en, this message translates to:
  /// **'Choose a {label} from the list'**
  String locationSubdivisionError(String label);

  /// No description provided for @locationCountryError.
  ///
  /// In en, this message translates to:
  /// **'Choose a country from the list'**
  String get locationCountryError;

  /// PD-45: the country the server suggests from the number; tapping it only fills the picker, nothing is saved.
  ///
  /// In en, this message translates to:
  /// **'Suggested: {country}'**
  String locationSuggestion(String country);

  /// No description provided for @locationPromptBody.
  ///
  /// In en, this message translates to:
  /// **'Tell us where you live. You can change it any time from your profile.'**
  String get locationPromptBody;

  /// No description provided for @locationLater.
  ///
  /// In en, this message translates to:
  /// **'Later'**
  String get locationLater;

  /// No description provided for @locationLoadFailed.
  ///
  /// In en, this message translates to:
  /// **'The list could not be loaded. Please try again.'**
  String get locationLoadFailed;

  /// No description provided for @locationSaveConflict.
  ///
  /// In en, this message translates to:
  /// **'We couldn\'t save this. Please contact the academy.'**
  String get locationSaveConflict;

  /// Title of the card posted when a lesson is added outside the weekly times (CHATSCHED-001).
  ///
  /// In en, this message translates to:
  /// **'Lesson added'**
  String get cardScheduledTitle;

  /// CHATSCHED-002: footer of an old lesson card whose lesson has since moved; when = its current day and time.
  ///
  /// In en, this message translates to:
  /// **'Now: {when}'**
  String cardNowAt(String when);

  /// CHATSCHED-002: footer of an old lesson card whose lesson was held at another time.
  ///
  /// In en, this message translates to:
  /// **'Held: {when}'**
  String cardNowHeldAt(String when);

  /// CHATSCHED-002: footer of an old lesson card whose lesson was later cancelled (no reason given).
  ///
  /// In en, this message translates to:
  /// **'This lesson was cancelled'**
  String get cardNowCancelled;

  /// PD-79: footer of an old lesson card whose lesson a supervisor merged into the one before it.
  ///
  /// In en, this message translates to:
  /// **'Merged into the previous lesson'**
  String get cardNowMerged;

  /// CHATSCHED-002: footer of an old lesson card whose lesson was missed (no one is named).
  ///
  /// In en, this message translates to:
  /// **'This lesson did not take place'**
  String get cardNowMissed;

  /// Long-press menu entry on someone else's message, and the Report button on a person.
  ///
  /// In en, this message translates to:
  /// **'Report'**
  String get reportAction;

  /// PD-57: row on a person's profile.
  ///
  /// In en, this message translates to:
  /// **'Report this person'**
  String get reportPersonAction;

  /// PD-57: tooltip prefix on a member row, followed by the name.
  ///
  /// In en, this message translates to:
  /// **'Report'**
  String get reportMemberAction;

  /// PD-57: title of the Report sheet.
  ///
  /// In en, this message translates to:
  /// **'Report'**
  String get reportSheetTitle;

  /// PD-57: under the title when reporting a message. Matches §5.5(1): the reported person is never told.
  ///
  /// In en, this message translates to:
  /// **'What is wrong with this message? Only our team sees your report. The person is not told.'**
  String get reportSheetMessageIntro;

  /// PD-57: under the title when reporting a person.
  ///
  /// In en, this message translates to:
  /// **'Why are you reporting this person? Only our team sees your report. The person is not told.'**
  String get reportSheetPersonIntro;

  /// PD-57 §5.1: DRAFT label, pending owner approval N-4.
  ///
  /// In en, this message translates to:
  /// **'Harassment or bullying'**
  String get reportReasonHarassment;

  /// PD-57 §5.1: DRAFT label, pending owner approval N-4.
  ///
  /// In en, this message translates to:
  /// **'Inappropriate or sexual content'**
  String get reportReasonInappropriate;

  /// PD-57 §5.1: DRAFT label, pending owner approval N-4.
  ///
  /// In en, this message translates to:
  /// **'Spam or scam'**
  String get reportReasonSpam;

  /// PD-57 §5.1: DRAFT label, pending owner approval N-4.
  ///
  /// In en, this message translates to:
  /// **'A child\'s safety'**
  String get reportReasonChildSafety;

  /// PD-57 §5.1: DRAFT label, pending owner approval N-4.
  ///
  /// In en, this message translates to:
  /// **'Something else (a note is required)'**
  String get reportReasonOther;

  /// PD-57: label of the note field.
  ///
  /// In en, this message translates to:
  /// **'Note'**
  String get reportSheetNoteLabel;

  /// PD-57: label of the note field for the four reasons where it is optional.
  ///
  /// In en, this message translates to:
  /// **'Note (optional)'**
  String get reportNoteLabelOptional;

  /// PD-57: hint in the note field.
  ///
  /// In en, this message translates to:
  /// **'Tell us what happened, in a few words'**
  String get reportNoteHint;

  /// PD-57: shown when the reason is Something else and the note is empty (COMM.REPORT_NOTE_REQUIRED).
  ///
  /// In en, this message translates to:
  /// **'Please add a short note so we understand.'**
  String get reportNoteRequired;

  /// PD-57: the send button.
  ///
  /// In en, this message translates to:
  /// **'Send report'**
  String get reportSubmit;

  /// PD-57: confirmation title.
  ///
  /// In en, this message translates to:
  /// **'Thank you'**
  String get reportSentTitle;

  /// PD-57: calm confirmation after sending (201).
  ///
  /// In en, this message translates to:
  /// **'We received your report and our team will look at it. You can follow it, and read our answer, in My reports.'**
  String get reportSentBody;

  /// PD-57: confirmation when the same report is already open (200).
  ///
  /// In en, this message translates to:
  /// **'You already reported this and we are still looking into it. You will see our answer in My reports.'**
  String get reportAlreadyBody;

  /// PD-57: closes the confirmation.
  ///
  /// In en, this message translates to:
  /// **'Done'**
  String get reportDone;

  /// PD-57: COMM.REPORT_TARGET_NOT_VISIBLE (404).
  ///
  /// In en, this message translates to:
  /// **'We can no longer find this, so it cannot be reported.'**
  String get reportErrorNotVisible;

  /// PD-57: COMM.REPORT_SELF (400).
  ///
  /// In en, this message translates to:
  /// **'You cannot report yourself or your own messages.'**
  String get reportErrorSelf;

  /// PD-57: COMM.REPORT_NOT_REPORTABLE (400).
  ///
  /// In en, this message translates to:
  /// **'This kind of message cannot be reported.'**
  String get reportErrorNotReportable;

  /// PD-57: COMMON.RATE_LIMITED (429).
  ///
  /// In en, this message translates to:
  /// **'You have sent several reports recently. Please try again a little later.'**
  String get reportErrorRateLimited;

  /// PD-57: COMM.TERMS_NOT_ACCEPTED (403).
  ///
  /// In en, this message translates to:
  /// **'Please accept the terms of use first, then you can report.'**
  String get reportErrorTerms;

  /// PD-57: any other failure; the sheet stays open so nothing typed is lost.
  ///
  /// In en, this message translates to:
  /// **'We could not send your report. Please try again.'**
  String get reportErrorGeneric;

  /// PD-57: Settings row and screen title.
  ///
  /// In en, this message translates to:
  /// **'My reports'**
  String get myReportsTitle;

  /// PD-57: under the Settings row.
  ///
  /// In en, this message translates to:
  /// **'What you reported, and our answers'**
  String get myReportsSubtitle;

  /// PD-57: empty state title.
  ///
  /// In en, this message translates to:
  /// **'No reports'**
  String get myReportsEmptyTitle;

  /// PD-57: empty state body.
  ///
  /// In en, this message translates to:
  /// **'When you report a message or a person, you can follow it here.'**
  String get myReportsEmptyBody;

  /// PD-57: what the report was about.
  ///
  /// In en, this message translates to:
  /// **'A message'**
  String get myReportsTargetMessage;

  /// PD-57: what the report was about.
  ///
  /// In en, this message translates to:
  /// **'A person'**
  String get myReportsTargetPerson;

  /// PD-57: a reason this build does not know.
  ///
  /// In en, this message translates to:
  /// **'Other'**
  String get myReportsReasonUnknown;

  /// PD-57: report status open.
  ///
  /// In en, this message translates to:
  /// **'Received'**
  String get myReportsStatusOpen;

  /// PD-57: report status in_review.
  ///
  /// In en, this message translates to:
  /// **'Being reviewed'**
  String get myReportsStatusInReview;

  /// PD-57: report status actioned.
  ///
  /// In en, this message translates to:
  /// **'Resolved'**
  String get myReportsStatusActioned;

  /// PD-57: report status dismissed.
  ///
  /// In en, this message translates to:
  /// **'Closed'**
  String get myReportsStatusDismissed;

  /// PD-57: heading of the answer block.
  ///
  /// In en, this message translates to:
  /// **'Our answer'**
  String get myReportsAnswerLabel;

  /// PD-57: the Block button and the confirm button of the dialog.
  ///
  /// In en, this message translates to:
  /// **'Block'**
  String get blockAction;

  /// PD-57: the Unblock button (placeholder, composer bar, Blocked people, profile).
  ///
  /// In en, this message translates to:
  /// **'Unblock'**
  String get unblockAction;

  /// PD-57: row on a one-to-one profile.
  ///
  /// In en, this message translates to:
  /// **'Block this person'**
  String get blockPersonAction;

  /// PD-57: row on a one-to-one profile, when the person is blocked.
  ///
  /// In en, this message translates to:
  /// **'Unblock this person'**
  String get unblockPersonAction;

  /// PD-57: used in place of a name the server did not send.
  ///
  /// In en, this message translates to:
  /// **'this person'**
  String get blockPersonFallbackName;

  /// PD-57: title of the confirmation before blocking.
  ///
  /// In en, this message translates to:
  /// **'Block {name}?'**
  String blockConfirmTitle(String name);

  /// PD-57: what a block does.
  ///
  /// In en, this message translates to:
  /// **'They won\'t be able to message or call you, and you won\'t see their messages.'**
  String get blockConfirmBody;

  /// PD-57 D-6: the educational exceptions, said plainly.
  ///
  /// In en, this message translates to:
  /// **'Lessons continue as usual: lesson calls, lesson cards and messages from the academy still reach you.'**
  String get blockConfirmLessons;

  /// PD-57: every block notifies the responsible managers.
  ///
  /// In en, this message translates to:
  /// **'The academy is told, so they can follow up.'**
  String get blockConfirmAcademy;

  /// PD-57: calm confirmation after blocking.
  ///
  /// In en, this message translates to:
  /// **'{name} is blocked.'**
  String blockedSnack(String name);

  /// PD-57: title of the confirmation before unblocking.
  ///
  /// In en, this message translates to:
  /// **'Unblock {name}?'**
  String unblockConfirmTitle(String name);

  /// PD-57: what an unblock does.
  ///
  /// In en, this message translates to:
  /// **'You\'ll see their messages again, and they can message and call you.'**
  String get unblockConfirmBody;

  /// PD-57: calm confirmation after unblocking.
  ///
  /// In en, this message translates to:
  /// **'{name} is unblocked.'**
  String unblockedSnack(String name);

  /// PD-57: COMM.BLOCK_NOT_ALLOWED (403): staff, a protected account, or yourself. DEV-CONFIRM #26: a protected person can be neither blocked nor reported, so this points to support, never to Report.
  ///
  /// In en, this message translates to:
  /// **'This person can\'t be blocked. If you have a concern, please contact support.'**
  String get blockErrorNotAllowed;

  /// DEV-CONFIRM #26: COMM.BLOCK_NOT_ALLOWED when the build has a support e-mail. A protected person (the official account, a manager, the Super Admin) can be neither blocked nor reported, so this points to support.
  ///
  /// In en, this message translates to:
  /// **'This person can\'t be blocked. If you have a concern, please contact support at {email}.'**
  String blockErrorNotAllowedWithEmail(String email);

  /// PD-57: COMM.BLOCK_NO_SHARED_CONVERSATION (404).
  ///
  /// In en, this message translates to:
  /// **'You can only block someone you share a conversation with.'**
  String get blockErrorNoSharedConversation;

  /// PD-57: COMMON.RATE_LIMITED (429).
  ///
  /// In en, this message translates to:
  /// **'You\'ve blocked many people today. Please try again later.'**
  String get blockErrorRateLimited;

  /// PD-57: COMM.TERMS_NOT_ACCEPTED (403).
  ///
  /// In en, this message translates to:
  /// **'Please accept the terms of use first, then you can block.'**
  String get blockErrorTerms;

  /// PD-57: any other failure while blocking.
  ///
  /// In en, this message translates to:
  /// **'We couldn\'t block them right now. Please try again.'**
  String get blockErrorGeneric;

  /// PD-57: any failure while unblocking.
  ///
  /// In en, this message translates to:
  /// **'We couldn\'t unblock them right now. Please try again.'**
  String get unblockErrorGeneric;

  /// PD-57: one line in place of a blocked person's message.
  ///
  /// In en, this message translates to:
  /// **'Message hidden: you blocked this person'**
  String get hiddenByBlockPlaceholder;

  /// PD-57: stands where the composer was, in a direct chat with someone you blocked.
  ///
  /// In en, this message translates to:
  /// **'You blocked {name}. Unblock to write.'**
  String blockedComposerNotice(String name);

  /// PD-57: Settings row and screen title.
  ///
  /// In en, this message translates to:
  /// **'Blocked people'**
  String get blockedPeopleTitle;

  /// PD-57: under the Settings row.
  ///
  /// In en, this message translates to:
  /// **'People you blocked; unblock them any time'**
  String get blockedPeopleSubtitle;

  /// PD-57: empty state title.
  ///
  /// In en, this message translates to:
  /// **'No one is blocked'**
  String get blockedPeopleEmptyTitle;

  /// PD-57: empty state body.
  ///
  /// In en, this message translates to:
  /// **'When you block someone, they appear here and you can unblock them.'**
  String get blockedPeopleEmptyBody;

  /// PD-57: when the block was made.
  ///
  /// In en, this message translates to:
  /// **'Blocked {date}'**
  String blockedPeopleSince(String date);

  /// PD-57: error state of Blocked people.
  ///
  /// In en, this message translates to:
  /// **'We couldn\'t load the people you blocked.'**
  String get blockedPeopleLoadError;

  /// PD-58: title of the full-screen Terms of Use gate.
  ///
  /// In en, this message translates to:
  /// **'Before you continue'**
  String get legalGateTitle;

  /// PD-58: the line under the gate title.
  ///
  /// In en, this message translates to:
  /// **'To keep using Jawwid, please read the documents below and agree to each one.'**
  String get legalGateIntro;

  /// DRAFT: pending owner wording (N-3). PD-58: the title of the account kind's terms (family, teacher or staff) on the gate.
  ///
  /// In en, this message translates to:
  /// **'Terms of Use'**
  String get legalDocTermsTitle;

  /// DRAFT: pending owner wording (N-3). PD-58: the title of the Code of Conduct on the gate.
  ///
  /// In en, this message translates to:
  /// **'Code of Conduct'**
  String get legalDocCodeOfConductTitle;

  /// DRAFT: pending owner wording (N-3). PD-58: the title of a document this app version does not know by name.
  ///
  /// In en, this message translates to:
  /// **'Legal document'**
  String get legalDocOtherTitle;

  /// DRAFT: pending owner wording (N-3). PD-58: checkbox label for the terms (developer guide §1.5 suggestion). Never pre-ticked.
  ///
  /// In en, this message translates to:
  /// **'I have read and agree to the Terms of Use'**
  String get legalAgreeTerms;

  /// DRAFT: pending owner wording (N-3). PD-58: checkbox label for the Code of Conduct (developer guide §1.5 suggestion). Never pre-ticked.
  ///
  /// In en, this message translates to:
  /// **'I have read and agree to the Code of Conduct'**
  String get legalAgreeCodeOfConduct;

  /// DRAFT: pending owner wording (N-3). PD-58: checkbox label for a document this app version does not know by name.
  ///
  /// In en, this message translates to:
  /// **'I have read and agree to this document'**
  String get legalAgreeOther;

  /// PD-58: the link that opens a document in the browser, in the app's language.
  ///
  /// In en, this message translates to:
  /// **'Open'**
  String get legalGateOpen;

  /// PD-58: screen-reader label of the Open link; {document} is the document's title.
  ///
  /// In en, this message translates to:
  /// **'Open {document}'**
  String legalGateOpenDocument(String document);

  /// PD-58: the gate's button; enabled only once every box is ticked.
  ///
  /// In en, this message translates to:
  /// **'Agree'**
  String get legalGateAgree;

  /// PD-58: COMM.LEGAL_VERSION_STALE (409) or COMM.LEGAL_WRONG_DOCUMENTS (400): the list was reloaded and the boxes cleared.
  ///
  /// In en, this message translates to:
  /// **'These documents have changed. Please read them and agree again.'**
  String get legalGateChanged;

  /// PD-58: COMM.SUPPORT_SESSION_FORBIDDEN (403) on accept: staff in a support session cannot accept for the person.
  ///
  /// In en, this message translates to:
  /// **'A support session can\'t agree on the account holder\'s behalf. The account holder must agree themselves.'**
  String get legalGateSupportSession;

  /// PD-58: any other failure on accept (COMM.LEGAL_NOT_CONFIGURED 503, no network).
  ///
  /// In en, this message translates to:
  /// **'We couldn\'t save your agreement. Please try again.'**
  String get legalGateFailed;

  /// PD-58: legal state "unavailable": the server cannot decide the terms. Never treated as accepted.
  ///
  /// In en, this message translates to:
  /// **'Temporarily unavailable'**
  String get legalUnavailableTitle;

  /// PD-58: body of the "temporarily unavailable" notice.
  ///
  /// In en, this message translates to:
  /// **'We can\'t show the terms of use right now. Please try again in a little while.'**
  String get legalUnavailableBody;

  /// PD-58: sign-up when GET /auth/signup/legal fails (503 COMM.LEGAL_NOT_CONFIGURED): nothing is submitted.
  ///
  /// In en, this message translates to:
  /// **'Creating an account is temporarily unavailable. Please try again in a little while.'**
  String get signupLegalUnavailable;

  /// PD-58: sign-up verify refused with COMM.LEGAL_VERSION_STALE, COMM.LEGAL_WRONG_DOCUMENTS or COMM.LEGAL_REQUIRED: the documents were reloaded.
  ///
  /// In en, this message translates to:
  /// **'The terms have changed. Please read them and agree again.'**
  String get signupLegalChanged;

  /// PD-58: Try again on the "temporarily unavailable" notice (GET /me/legal) failed (no network, server error).
  ///
  /// In en, this message translates to:
  /// **'We couldn\'t load the terms of use. Please try again.'**
  String get legalLoadFailed;

  /// OA-12: top of the pay sheet for the App Review demo family (GET /me/billing reviewMode). The server makes card a demo page and refuses receipts.
  ///
  /// In en, this message translates to:
  /// **'App Review demo account: no real payment can be made. Card opens a page that explains the live card checkout, and bank transfer shows demo details only.'**
  String get billingReviewModeNotice;

  /// OA-12: top of the bank-transfer page for the App Review demo family (Send is off), and the text of the server's refusal (403 COMM.BILLING_DENIED, detail.reviewMode).
  ///
  /// In en, this message translates to:
  /// **'App Review demo account: these bank details are not real. No transfer can be made and no receipt can be sent from this account.'**
  String get billingReviewModeTransferNotice;

  /// No description provided for @chatUnavailable.
  ///
  /// In en, this message translates to:
  /// **'That chat is no longer available.'**
  String get chatUnavailable;

  /// No description provided for @notificationSettingsLockedWhy.
  ///
  /// In en, this message translates to:
  /// **'Always on here: this carries things you need to act on. To silence it, use your phone\'s notification settings for Jawwid.'**
  String get notificationSettingsLockedWhy;

  /// No description provided for @notificationSettingsCallsHint.
  ///
  /// In en, this message translates to:
  /// **'Ring and missed-call notifications when Jawwid is closed. Calls still ring while the app is open.'**
  String get notificationSettingsCallsHint;

  /// No description provided for @notificationSettingsOsNote.
  ///
  /// In en, this message translates to:
  /// **'Your phone has the last word: if notifications are off for Jawwid in your phone\'s Settings, none of these reach you, whatever is chosen here. Open Settings > Notifications > Jawwid on your phone.'**
  String get notificationSettingsOsNote;

  /// No description provided for @signupOneScreenIntro.
  ///
  /// In en, this message translates to:
  /// **'Enter your e-mail and the 6-digit code the academy or your supervisor sent you, then choose a password. You are signed in straight away.'**
  String get signupOneScreenIntro;

  /// No description provided for @signupCodeResent.
  ///
  /// In en, this message translates to:
  /// **'If a parent code is waiting for this e-mail, it has been sent again. It is the same code and it does not expire. It reaches you by e-mail or from your supervisor. Teachers and staff: ask your supervisor for a new code.'**
  String get signupCodeResent;

  /// No description provided for @conversationObservedTag.
  ///
  /// In en, this message translates to:
  /// **'Read only · someone else\'s private chat'**
  String get conversationObservedTag;

  /// No description provided for @conversationObservedBanner.
  ///
  /// In en, this message translates to:
  /// **'You are reading this private chat. It is not yours: only its two members can write in it.'**
  String get conversationObservedBanner;

  /// No description provided for @messageNotMember.
  ///
  /// In en, this message translates to:
  /// **'Not sent: only the members of this private chat can write in it'**
  String get messageNotMember;

  /// No description provided for @reportNoneOwed.
  ///
  /// In en, this message translates to:
  /// **'No lesson is owed a report right now. Once a lesson has started, its report is written here (and on your Schedule).'**
  String get reportNoneOwed;

  /// No description provided for @groupChildRequestedWaiting.
  ///
  /// In en, this message translates to:
  /// **'Requested at registration. They are confirmed as soon as a time is free with the teacher.'**
  String get groupChildRequestedWaiting;

  /// No description provided for @notificationSettingsOpenPhone.
  ///
  /// In en, this message translates to:
  /// **'Open this app\'s notification settings on your phone'**
  String get notificationSettingsOpenPhone;

  /// No description provided for @pushIssueNotificationsOff.
  ///
  /// In en, this message translates to:
  /// **'Notifications are off for Jawwid, so messages and calls from your teacher will not arrive. Turn them on in Settings.'**
  String get pushIssueNotificationsOff;

  /// No description provided for @pushIssueCallChannelMuted.
  ///
  /// In en, this message translates to:
  /// **'The Jawwid call ring is switched off in Settings, so calls will not ring.'**
  String get pushIssueCallChannelMuted;

  /// No description provided for @pushIssueCallChannelLowered.
  ///
  /// In en, this message translates to:
  /// **'The Jawwid call ring is turned down in Settings, so calls will arrive quietly.'**
  String get pushIssueCallChannelLowered;

  /// No description provided for @pushIssueOpenSettings.
  ///
  /// In en, this message translates to:
  /// **'Open settings'**
  String get pushIssueOpenSettings;

  /// PD-70: apology request card / status / sheet wording.
  ///
  /// In en, this message translates to:
  /// **'Apology request'**
  String get cardApologyRequestTitle;

  /// PD-70: apology request card / status / sheet wording.
  ///
  /// In en, this message translates to:
  /// **'The teacher asked to be excused'**
  String get cardApologyRequestTeacherTitle;

  /// PD-70: apology request card / status / sheet wording.
  ///
  /// In en, this message translates to:
  /// **'Apology request not accepted'**
  String get cardApologyRejectedTitle;

  /// PD-70: apology request card / status / sheet wording.
  ///
  /// In en, this message translates to:
  /// **'Status'**
  String get apologyRequestStatusLabel;

  /// PD-70: apology request card / status / sheet wording.
  ///
  /// In en, this message translates to:
  /// **'Waiting for supervision'**
  String get apologyRequestStatusPending;

  /// PD-70: apology request card / status / sheet wording.
  ///
  /// In en, this message translates to:
  /// **'Approved'**
  String get apologyRequestStatusApproved;

  /// PD-70: apology request card / status / sheet wording.
  ///
  /// In en, this message translates to:
  /// **'Not accepted'**
  String get apologyRequestStatusRejected;

  /// PD-70: apology request card / status / sheet wording.
  ///
  /// In en, this message translates to:
  /// **'Approve'**
  String get apologyRequestApprove;

  /// PD-70: apology request card / status / sheet wording.
  ///
  /// In en, this message translates to:
  /// **'Reject'**
  String get apologyRequestReject;

  /// PD-70: apology request card / status / sheet wording.
  ///
  /// In en, this message translates to:
  /// **'The request was approved'**
  String get apologyRequestApproved;

  /// PD-70: apology request card / status / sheet wording.
  ///
  /// In en, this message translates to:
  /// **'The request was rejected'**
  String get apologyRequestRejected;

  /// PD-70: apology request card / status / sheet wording.
  ///
  /// In en, this message translates to:
  /// **'This lesson counts toward the package and will not be made up.'**
  String get cardCountedNoMakeup;

  /// PD-70: apology request warning.
  ///
  /// In en, this message translates to:
  /// **'Approving this makes it apology {n} of {max}: the lesson counts toward the package and will not be made up.'**
  String apologyRequestApproveWarning(String n, String max);

  /// PD-68: the reasons list (from the server) could not be loaded on an apology or absence sheet.
  ///
  /// In en, this message translates to:
  /// **'The reasons could not be loaded.'**
  String get reasonsLoadFailed;

  /// PD-68: label above the optional reason chips on an absence.
  ///
  /// In en, this message translates to:
  /// **'Reason (optional)'**
  String get ticketAbsenceReasonOptional;

  /// PD-68: staff only, under a student's apology card: the label of which apology of the month it was (the value reads "2 of 2").
  ///
  /// In en, this message translates to:
  /// **'Apology this month'**
  String get cardApologyPositionLabel;

  /// No description provided for @staffGroupNew.
  ///
  /// In en, this message translates to:
  /// **'New group'**
  String get staffGroupNew;

  /// No description provided for @staffGroupNameLabel.
  ///
  /// In en, this message translates to:
  /// **'Group name'**
  String get staffGroupNameLabel;

  /// No description provided for @staffGroupNameRequired.
  ///
  /// In en, this message translates to:
  /// **'Enter a group name'**
  String get staffGroupNameRequired;

  /// No description provided for @staffGroupAddPeople.
  ///
  /// In en, this message translates to:
  /// **'Add people'**
  String get staffGroupAddPeople;

  /// No description provided for @staffGroupPickerTitle.
  ///
  /// In en, this message translates to:
  /// **'Choose a person'**
  String get staffGroupPickerTitle;

  /// No description provided for @staffGroupTeachersHeading.
  ///
  /// In en, this message translates to:
  /// **'Teachers'**
  String get staffGroupTeachersHeading;

  /// No description provided for @staffGroupOtherStaff.
  ///
  /// In en, this message translates to:
  /// **'Other staff'**
  String get staffGroupOtherStaff;

  /// No description provided for @staffGroupCreate.
  ///
  /// In en, this message translates to:
  /// **'Create group'**
  String get staffGroupCreate;

  /// No description provided for @staffGroupNeedMembers.
  ///
  /// In en, this message translates to:
  /// **'Add at least one person'**
  String get staffGroupNeedMembers;

  /// No description provided for @staffGroupCreateFailed.
  ///
  /// In en, this message translates to:
  /// **'The group could not be created. Try again.'**
  String get staffGroupCreateFailed;

  /// No description provided for @staffGroupInfoTitle.
  ///
  /// In en, this message translates to:
  /// **'Group info'**
  String get staffGroupInfoTitle;

  /// No description provided for @staffGroupAdminBadge.
  ///
  /// In en, this message translates to:
  /// **'Group admin'**
  String get staffGroupAdminBadge;

  /// No description provided for @staffGroupRename.
  ///
  /// In en, this message translates to:
  /// **'Rename group'**
  String get staffGroupRename;

  /// No description provided for @staffGroupRemoveMember.
  ///
  /// In en, this message translates to:
  /// **'Remove from group'**
  String get staffGroupRemoveMember;

  /// No description provided for @staffGroupLeave.
  ///
  /// In en, this message translates to:
  /// **'Leave group'**
  String get staffGroupLeave;

  /// No description provided for @staffGroupLeaveConfirm.
  ///
  /// In en, this message translates to:
  /// **'Leave this group? You will no longer see it in your chats.'**
  String get staffGroupLeaveConfirm;

  /// No description provided for @staffGroupActionFailed.
  ///
  /// In en, this message translates to:
  /// **'That did not work. Try again.'**
  String get staffGroupActionFailed;

  /// No description provided for @staffGroupMembersHeading.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 member} other{{count} members}}'**
  String staffGroupMembersHeading(int count);

  /// No description provided for @staffGroupRemoveConfirm.
  ///
  /// In en, this message translates to:
  /// **'Remove {name} from this group?'**
  String staffGroupRemoveConfirm(String name);

  /// No description provided for @shieldHeldFallback.
  ///
  /// In en, this message translates to:
  /// **'Your message is being reviewed before it is delivered'**
  String get shieldHeldFallback;

  /// No description provided for @shieldRefusedFallback.
  ///
  /// In en, this message translates to:
  /// **'This message was not delivered'**
  String get shieldRefusedFallback;

  /// No description provided for @shieldStaffHeldLabel.
  ///
  /// In en, this message translates to:
  /// **'Held message: awaiting your decision'**
  String get shieldStaffHeldLabel;

  /// No description provided for @shieldActionSend.
  ///
  /// In en, this message translates to:
  /// **'Send'**
  String get shieldActionSend;

  /// No description provided for @shieldActionReject.
  ///
  /// In en, this message translates to:
  /// **'Reject'**
  String get shieldActionReject;

  /// No description provided for @shieldActionRejectWarn.
  ///
  /// In en, this message translates to:
  /// **'Reject with warning'**
  String get shieldActionRejectWarn;

  /// No description provided for @shieldStatusReleased.
  ///
  /// In en, this message translates to:
  /// **'Sent'**
  String get shieldStatusReleased;

  /// No description provided for @shieldStatusRejected.
  ///
  /// In en, this message translates to:
  /// **'Rejected'**
  String get shieldStatusRejected;

  /// No description provided for @shieldStatusRejectedWarned.
  ///
  /// In en, this message translates to:
  /// **'Rejected with a warning'**
  String get shieldStatusRejectedWarned;

  /// No description provided for @shieldDecideFailed.
  ///
  /// In en, this message translates to:
  /// **'The decision could not be saved. Try again.'**
  String get shieldDecideFailed;

  /// No description provided for @shieldAlreadyDecided.
  ///
  /// In en, this message translates to:
  /// **'A colleague already decided this message.'**
  String get shieldAlreadyDecided;

  /// No description provided for @lessonLinkCopied.
  ///
  /// In en, this message translates to:
  /// **'Link copied'**
  String get lessonLinkCopied;

  /// No description provided for @lessonLinkOpenFailed.
  ///
  /// In en, this message translates to:
  /// **'The link could not be opened'**
  String get lessonLinkOpenFailed;

  /// No description provided for @lessonLinkOverrideAction.
  ///
  /// In en, this message translates to:
  /// **'Change lesson link'**
  String get lessonLinkOverrideAction;

  /// No description provided for @lessonLinkOverrideHint.
  ///
  /// In en, this message translates to:
  /// **'Lesson link'**
  String get lessonLinkOverrideHint;

  /// No description provided for @lessonLinkOverrideReset.
  ///
  /// In en, this message translates to:
  /// **'Use the academy link'**
  String get lessonLinkOverrideReset;

  /// No description provided for @lessonLinkSaveFailed.
  ///
  /// In en, this message translates to:
  /// **'The link could not be saved'**
  String get lessonLinkSaveFailed;

  /// No description provided for @chatRecordingBubble.
  ///
  /// In en, this message translates to:
  /// **'Recording…'**
  String get chatRecordingBubble;

  /// No description provided for @chatTypingBubbleLabel.
  ///
  /// In en, this message translates to:
  /// **'typing…'**
  String get chatTypingBubbleLabel;

  /// No description provided for @chatTypingDirect.
  ///
  /// In en, this message translates to:
  /// **'typing…'**
  String get chatTypingDirect;

  /// No description provided for @chatRecordingDirect.
  ///
  /// In en, this message translates to:
  /// **'recording audio…'**
  String get chatRecordingDirect;

  /// No description provided for @chatRecordingOne.
  ///
  /// In en, this message translates to:
  /// **'{name} is recording audio…'**
  String chatRecordingOne(String name);

  /// No description provided for @chatRecordingMany.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 person is recording audio…} other{{count} people are recording audio…}}'**
  String chatRecordingMany(int count);

  /// No description provided for @presenceOnline.
  ///
  /// In en, this message translates to:
  /// **'online'**
  String get presenceOnline;

  /// No description provided for @presenceLastSeenToday.
  ///
  /// In en, this message translates to:
  /// **'last seen today at {time}'**
  String presenceLastSeenToday(String time);

  /// No description provided for @presenceLastSeenYesterday.
  ///
  /// In en, this message translates to:
  /// **'last seen yesterday at {time}'**
  String presenceLastSeenYesterday(String time);

  /// No description provided for @presenceLastSeenOn.
  ///
  /// In en, this message translates to:
  /// **'last seen {date}'**
  String presenceLastSeenOn(String date);

  /// No description provided for @editMessageAction.
  ///
  /// In en, this message translates to:
  /// **'Edit'**
  String get editMessageAction;

  /// No description provided for @editingMessageBanner.
  ///
  /// In en, this message translates to:
  /// **'Editing message'**
  String get editingMessageBanner;

  /// No description provided for @editingMessageCancel.
  ///
  /// In en, this message translates to:
  /// **'Cancel editing'**
  String get editingMessageCancel;

  /// No description provided for @editMessageFailed.
  ///
  /// In en, this message translates to:
  /// **'Could not save the edit. The 15 minutes may have passed.'**
  String get editMessageFailed;

  /// PD-81: the long-press on Send, and the title of its date and time sheet. Staff and teachers only.
  ///
  /// In en, this message translates to:
  /// **'Send later'**
  String get scheduleSendLater;

  /// No description provided for @scheduleSendLaterHint.
  ///
  /// In en, this message translates to:
  /// **'Hold Send to send later'**
  String get scheduleSendLaterHint;

  /// PD-81: the zone the date and time are read in.
  ///
  /// In en, this message translates to:
  /// **'Cairo time'**
  String get scheduleTimeZoneNote;

  /// No description provided for @scheduleRespectQuiet.
  ///
  /// In en, this message translates to:
  /// **'Respect quiet hours (wait until they end)'**
  String get scheduleRespectQuiet;

  /// No description provided for @scheduleConfirm.
  ///
  /// In en, this message translates to:
  /// **'Schedule'**
  String get scheduleConfirm;

  /// No description provided for @scheduleDone.
  ///
  /// In en, this message translates to:
  /// **'Scheduled'**
  String get scheduleDone;

  /// PD-81: this chat's list of messages held to be sent later.
  ///
  /// In en, this message translates to:
  /// **'Scheduled messages'**
  String get scheduledListTitle;

  /// No description provided for @scheduledListEmpty.
  ///
  /// In en, this message translates to:
  /// **'No scheduled messages in this chat.'**
  String get scheduledListEmpty;

  /// No description provided for @scheduledSendNow.
  ///
  /// In en, this message translates to:
  /// **'Send now'**
  String get scheduledSendNow;

  /// No description provided for @scheduledSentNow.
  ///
  /// In en, this message translates to:
  /// **'Sent'**
  String get scheduledSentNow;

  /// No description provided for @scheduledHeldNow.
  ///
  /// In en, this message translates to:
  /// **'Held for review before it is delivered'**
  String get scheduledHeldNow;

  /// No description provided for @scheduledEdit.
  ///
  /// In en, this message translates to:
  /// **'Edit'**
  String get scheduledEdit;

  /// No description provided for @scheduledEditTitle.
  ///
  /// In en, this message translates to:
  /// **'Edit scheduled message'**
  String get scheduledEditTitle;

  /// No description provided for @scheduledMessageLabel.
  ///
  /// In en, this message translates to:
  /// **'Message'**
  String get scheduledMessageLabel;

  /// No description provided for @scheduledCancel.
  ///
  /// In en, this message translates to:
  /// **'Cancel message'**
  String get scheduledCancel;

  /// No description provided for @scheduledDismiss.
  ///
  /// In en, this message translates to:
  /// **'Dismiss'**
  String get scheduledDismiss;

  /// No description provided for @scheduledWaitsQuiet.
  ///
  /// In en, this message translates to:
  /// **'Waits for quiet hours to end'**
  String get scheduledWaitsQuiet;

  /// No description provided for @scheduledFailed.
  ///
  /// In en, this message translates to:
  /// **'Not sent: the chat or your access no longer allows sending.'**
  String get scheduledFailed;

  /// No description provided for @scheduledMissed.
  ///
  /// In en, this message translates to:
  /// **'Not sent: the time passed while the service was unavailable.'**
  String get scheduledMissed;

  /// No description provided for @scheduledAttachments.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 attachment} other{{count} attachments}}'**
  String scheduledAttachments(int count);

  /// No description provided for @scheduledWhen.
  ///
  /// In en, this message translates to:
  /// **'{when} · Cairo time'**
  String scheduledWhen(String when);

  /// The app version line at the bottom of Settings, e.g. Version 1.0.0 (5).
  ///
  /// In en, this message translates to:
  /// **'Version {version}'**
  String settingsVersionLine(String version);

  /// The small bar telling a person a newer version is in the store.
  ///
  /// In en, this message translates to:
  /// **'New Jawwid version available'**
  String get appUpdateBarText;

  /// The button (bar and full screen) that opens the app's page in the store.
  ///
  /// In en, this message translates to:
  /// **'Update'**
  String get appUpdateAction;

  /// Accessibility label of the close button on the update bar.
  ///
  /// In en, this message translates to:
  /// **'Close'**
  String get appUpdateClose;

  /// Full-screen message when the academy requires this update before the app can be used.
  ///
  /// In en, this message translates to:
  /// **'You need to update the app to continue'**
  String get appUpdateRequiredTitle;

  /// Accessibility label of the X on the hiring-stage bar (a training / probation notice at the top of the app).
  ///
  /// In en, this message translates to:
  /// **'Close'**
  String get hiringStageClose;

  /// The one button on the celebration screen shown once when a new teacher's contract is done.
  ///
  /// In en, this message translates to:
  /// **'Continue'**
  String get hiringStageContinue;

  /// PD-74: the button that closes the birthday / join-anniversary celebration.
  ///
  /// In en, this message translates to:
  /// **'Close'**
  String get occasionCelebrationClose;

  /// Settings row (teachers): the person's own birth date, used for the birthday celebration.
  ///
  /// In en, this message translates to:
  /// **'My birth date'**
  String get myBirthDateTitle;

  /// No description provided for @myBirthDateNotSet.
  ///
  /// In en, this message translates to:
  /// **'Not set'**
  String get myBirthDateNotSet;

  /// No description provided for @myBirthDateHelp.
  ///
  /// In en, this message translates to:
  /// **'Select your birth date'**
  String get myBirthDateHelp;

  /// No description provided for @myBirthDateSaved.
  ///
  /// In en, this message translates to:
  /// **'Birth date saved'**
  String get myBirthDateSaved;

  /// No description provided for @myBirthDateSaveFailed.
  ///
  /// In en, this message translates to:
  /// **'Couldn\'t save your birth date. Try again.'**
  String get myBirthDateSaveFailed;

  /// PD-97: one subject's lessons left, in a child's subscription card that has several subjects.
  ///
  /// In en, this message translates to:
  /// **'{subject}: {count, plural, =0{no lessons left} =1{1 lesson left} other{{count} lessons left}}'**
  String subscriptionSubjectLessonsLeft(String subject, int count);

  /// PD-97: a subject whose package ended; its lessons are stopped until renewal.
  ///
  /// In en, this message translates to:
  /// **'{subject}: stopped, waiting for the next package'**
  String subscriptionSubjectStopped(String subject);

  /// PD-97: a subject with no package on record.
  ///
  /// In en, this message translates to:
  /// **'{subject}: no package yet'**
  String subscriptionSubjectNone(String subject);

  /// PD-97: a lesson's status when its subject's package ended; names the subject.
  ///
  /// In en, this message translates to:
  /// **'{subject}: stopped until renewal'**
  String lessonStoppedSubject(String subject);

  /// PD-97: the subject a student's page is about, for a student with several.
  ///
  /// In en, this message translates to:
  /// **'Subject'**
  String get studentProfileSubject;

  /// Group package lock: the status of a lesson still to come when the child's package has ended. Shown to the teacher.
  ///
  /// In en, this message translates to:
  /// **'Stopped until renewal'**
  String get lessonStoppedUntilRenewal;

  /// Names a sticker where a message has no text (chat list, quoted reply).
  ///
  /// In en, this message translates to:
  /// **'Sticker'**
  String get stickerLabel;

  /// Tooltip of the sticker button beside the message box.
  ///
  /// In en, this message translates to:
  /// **'Stickers'**
  String get composerSticker;

  /// Long-press menu on a received sticker.
  ///
  /// In en, this message translates to:
  /// **'Save sticker'**
  String get stickerSaveAction;

  /// No description provided for @stickerSaved.
  ///
  /// In en, this message translates to:
  /// **'Sticker saved to My stickers'**
  String get stickerSaved;

  /// No description provided for @stickerSaveFailed.
  ///
  /// In en, this message translates to:
  /// **'Couldn\'t save the sticker. Try again.'**
  String get stickerSaveFailed;

  /// No description provided for @stickerAddFavourite.
  ///
  /// In en, this message translates to:
  /// **'Add to favourites'**
  String get stickerAddFavourite;

  /// No description provided for @stickerRemoveFavourite.
  ///
  /// In en, this message translates to:
  /// **'Remove from favourites'**
  String get stickerRemoveFavourite;

  /// No description provided for @stickerRemoveMine.
  ///
  /// In en, this message translates to:
  /// **'Remove from My stickers'**
  String get stickerRemoveMine;

  /// No description provided for @stickerActionFailed.
  ///
  /// In en, this message translates to:
  /// **'That didn\'t work. Try again.'**
  String get stickerActionFailed;

  /// No description provided for @stickerTabFavourites.
  ///
  /// In en, this message translates to:
  /// **'Favourites'**
  String get stickerTabFavourites;

  /// No description provided for @stickerTabMostUsed.
  ///
  /// In en, this message translates to:
  /// **'Most used'**
  String get stickerTabMostUsed;

  /// No description provided for @stickerTabMine.
  ///
  /// In en, this message translates to:
  /// **'My stickers'**
  String get stickerTabMine;

  /// No description provided for @stickerEmptyFavourites.
  ///
  /// In en, this message translates to:
  /// **'Press and hold any sticker, then choose “Add to favourites”.'**
  String get stickerEmptyFavourites;

  /// No description provided for @stickerEmptyMostUsed.
  ///
  /// In en, this message translates to:
  /// **'Stickers you send often appear here.'**
  String get stickerEmptyMostUsed;

  /// No description provided for @stickerEmptyMine.
  ///
  /// In en, this message translates to:
  /// **'Stickers you make or save appear here.'**
  String get stickerEmptyMine;

  /// No description provided for @stickerEmptySection.
  ///
  /// In en, this message translates to:
  /// **'No stickers here yet.'**
  String get stickerEmptySection;

  /// No description provided for @stickerLoadFailed.
  ///
  /// In en, this message translates to:
  /// **'Couldn\'t load the stickers.'**
  String get stickerLoadFailed;

  /// No description provided for @stickerRetry.
  ///
  /// In en, this message translates to:
  /// **'Try again'**
  String get stickerRetry;

  /// Button in the picker that opens create-your-own.
  ///
  /// In en, this message translates to:
  /// **'Make a sticker'**
  String get stickerCreateButton;

  /// No description provided for @stickerCreateTitle.
  ///
  /// In en, this message translates to:
  /// **'Make your sticker'**
  String get stickerCreateTitle;

  /// No description provided for @stickerFromPhoto.
  ///
  /// In en, this message translates to:
  /// **'From a photo'**
  String get stickerFromPhoto;

  /// No description provided for @stickerWordsOnly.
  ///
  /// In en, this message translates to:
  /// **'Words only'**
  String get stickerWordsOnly;

  /// A single .webp or .png chosen from the normal file picker.
  ///
  /// In en, this message translates to:
  /// **'From a file (a ready sticker)'**
  String get stickerFromFile;

  /// No description provided for @stickerChooseGallery.
  ///
  /// In en, this message translates to:
  /// **'Choose a photo'**
  String get stickerChooseGallery;

  /// No description provided for @stickerTakePhoto.
  ///
  /// In en, this message translates to:
  /// **'Take a photo'**
  String get stickerTakePhoto;

  /// No description provided for @stickerTextOptionalHint.
  ///
  /// In en, this message translates to:
  /// **'Add words to the sticker (optional)'**
  String get stickerTextOptionalHint;

  /// No description provided for @stickerWordsHint.
  ///
  /// In en, this message translates to:
  /// **'Type your words here'**
  String get stickerWordsHint;

  /// No description provided for @stickerShapeLabel.
  ///
  /// In en, this message translates to:
  /// **'Shape'**
  String get stickerShapeLabel;

  /// No description provided for @stickerFontLabel.
  ///
  /// In en, this message translates to:
  /// **'Font'**
  String get stickerFontLabel;

  /// No description provided for @stickerSendNow.
  ///
  /// In en, this message translates to:
  /// **'Send'**
  String get stickerSendNow;

  /// No description provided for @stickerMoveHint.
  ///
  /// In en, this message translates to:
  /// **'Drag the picture, or pinch to resize, if you like'**
  String get stickerMoveHint;

  /// No description provided for @stickerRemovingBackground.
  ///
  /// In en, this message translates to:
  /// **'Removing the background…'**
  String get stickerRemovingBackground;

  /// Shown when the on-device cut-out is unavailable and the rounded-corner fallback is used.
  ///
  /// In en, this message translates to:
  /// **'We couldn\'t remove the background, so we used the picture with rounded corners.'**
  String get stickerBackgroundKept;

  /// No description provided for @stickerPreparing.
  ///
  /// In en, this message translates to:
  /// **'Preparing the sticker…'**
  String get stickerPreparing;

  /// No description provided for @stickerExportFailed.
  ///
  /// In en, this message translates to:
  /// **'Couldn\'t prepare the sticker. Try another picture or shorter words.'**
  String get stickerExportFailed;

  /// No description provided for @stickerFileNotSupported.
  ///
  /// In en, this message translates to:
  /// **'Choose a WebP or PNG file.'**
  String get stickerFileNotSupported;

  /// No description provided for @stickerPickFailed.
  ///
  /// In en, this message translates to:
  /// **'Couldn\'t open that picture. Try another one.'**
  String get stickerPickFailed;

  /// No description provided for @stickerPreviewLabel.
  ///
  /// In en, this message translates to:
  /// **'Sticker preview'**
  String get stickerPreviewLabel;

  /// No description provided for @stickerSoundTitle.
  ///
  /// In en, this message translates to:
  /// **'Add a sound'**
  String get stickerSoundTitle;

  /// No description provided for @stickerSoundOptional.
  ///
  /// In en, this message translates to:
  /// **'Optional. The sound only plays when the sticker is tapped.'**
  String get stickerSoundOptional;

  /// No description provided for @stickerSoundRecord.
  ///
  /// In en, this message translates to:
  /// **'Tap to record'**
  String get stickerSoundRecord;

  /// No description provided for @stickerSoundStop.
  ///
  /// In en, this message translates to:
  /// **'Tap to stop'**
  String get stickerSoundStop;

  /// No description provided for @stickerSoundRecording.
  ///
  /// In en, this message translates to:
  /// **'Recording… {duration}'**
  String stickerSoundRecording(String duration);

  /// No description provided for @stickerSoundListen.
  ///
  /// In en, this message translates to:
  /// **'Listen'**
  String get stickerSoundListen;

  /// No description provided for @stickerSoundPause.
  ///
  /// In en, this message translates to:
  /// **'Stop'**
  String get stickerSoundPause;

  /// No description provided for @stickerSoundRedo.
  ///
  /// In en, this message translates to:
  /// **'Redo'**
  String get stickerSoundRedo;

  /// No description provided for @stickerSoundRemove.
  ///
  /// In en, this message translates to:
  /// **'Remove'**
  String get stickerSoundRemove;

  /// No description provided for @stickerSoundAdded.
  ///
  /// In en, this message translates to:
  /// **'Sound added ({duration})'**
  String stickerSoundAdded(String duration);

  /// No description provided for @stickerSoundTooShort.
  ///
  /// In en, this message translates to:
  /// **'Record at least one second.'**
  String get stickerSoundTooShort;

  /// No description provided for @stickerSoundPermission.
  ///
  /// In en, this message translates to:
  /// **'Allow microphone access in your device settings to record a sound.'**
  String get stickerSoundPermission;

  /// No description provided for @stickerSoundUnsupported.
  ///
  /// In en, this message translates to:
  /// **'This device cannot record sound.'**
  String get stickerSoundUnsupported;

  /// No description provided for @stickerSoundFailed.
  ///
  /// In en, this message translates to:
  /// **'Couldn\'t record. Please try again.'**
  String get stickerSoundFailed;

  /// No description provided for @stickerWithSound.
  ///
  /// In en, this message translates to:
  /// **'Sticker with sound, tap to listen'**
  String get stickerWithSound;

  /// No description provided for @stickerSoundStopPlaying.
  ///
  /// In en, this message translates to:
  /// **'Sticker with sound, tap to stop the sound'**
  String get stickerSoundStopPlaying;

  /// No description provided for @stickerHasSoundMark.
  ///
  /// In en, this message translates to:
  /// **'Has sound'**
  String get stickerHasSoundMark;

  /// No description provided for @stickerFromVideo.
  ///
  /// In en, this message translates to:
  /// **'Video'**
  String get stickerFromVideo;

  /// No description provided for @stickerVideoTitle.
  ///
  /// In en, this message translates to:
  /// **'Video sticker'**
  String get stickerVideoTitle;

  /// No description provided for @stickerVideoRecord.
  ///
  /// In en, this message translates to:
  /// **'Record now'**
  String get stickerVideoRecord;

  /// No description provided for @stickerVideoPickGallery.
  ///
  /// In en, this message translates to:
  /// **'Choose from device'**
  String get stickerVideoPickGallery;

  /// No description provided for @stickerVideoUpToSix.
  ///
  /// In en, this message translates to:
  /// **'A sticker is up to 6 seconds.'**
  String get stickerVideoUpToSix;

  /// No description provided for @stickerVideoTrimTitle.
  ///
  /// In en, this message translates to:
  /// **'Choose the part you like (6 seconds)'**
  String get stickerVideoTrimTitle;

  /// No description provided for @stickerVideoTrimRange.
  ///
  /// In en, this message translates to:
  /// **'From {from} to {to}'**
  String stickerVideoTrimRange(String from, String to);

  /// No description provided for @stickerVideoTrimSlider.
  ///
  /// In en, this message translates to:
  /// **'Start of the chosen part'**
  String get stickerVideoTrimSlider;

  /// No description provided for @stickerVideoWholeClip.
  ///
  /// In en, this message translates to:
  /// **'The video is short, so all of it is used.'**
  String get stickerVideoWholeClip;

  /// No description provided for @stickerVideoPreviewLabel.
  ///
  /// In en, this message translates to:
  /// **'Video sticker preview'**
  String get stickerVideoPreviewLabel;

  /// No description provided for @stickerVideoMaking.
  ///
  /// In en, this message translates to:
  /// **'Preparing the video… this can take a few seconds.'**
  String get stickerVideoMaking;

  /// No description provided for @stickerVideoFailed.
  ///
  /// In en, this message translates to:
  /// **'Couldn\'t prepare the video. Press Send to try again.'**
  String get stickerVideoFailed;

  /// No description provided for @stickerVideoTooLarge.
  ///
  /// In en, this message translates to:
  /// **'The video is too large. Choose a shorter one.'**
  String get stickerVideoTooLarge;

  /// No description provided for @stickerVideoOffline.
  ///
  /// In en, this message translates to:
  /// **'Check your internet connection, then press Send again.'**
  String get stickerVideoOffline;

  /// No description provided for @stickerVideoOpenFailed.
  ///
  /// In en, this message translates to:
  /// **'Couldn\'t open this video. Try another one.'**
  String get stickerVideoOpenFailed;

  /// No description provided for @stickerVideoChange.
  ///
  /// In en, this message translates to:
  /// **'Choose another video'**
  String get stickerVideoChange;

  /// No description provided for @stickerVideoSoundPlay.
  ///
  /// In en, this message translates to:
  /// **'Video sticker, tap to play the sound'**
  String get stickerVideoSoundPlay;

  /// No description provided for @stickerVideoSoundMute.
  ///
  /// In en, this message translates to:
  /// **'Video sticker, tap to mute the sound'**
  String get stickerVideoSoundMute;

  /// No description provided for @stickerVideoLabel.
  ///
  /// In en, this message translates to:
  /// **'Video sticker'**
  String get stickerVideoLabel;

  /// No description provided for @stickerVideoTapToPlay.
  ///
  /// In en, this message translates to:
  /// **'Tap to play the sticker'**
  String get stickerVideoTapToPlay;

  /// LR-11: the explanation's button that goes on to the system notification prompt.
  ///
  /// In en, this message translates to:
  /// **'Continue'**
  String get notificationPermissionContinue;

  /// Note mode switch: a message the family reads.
  ///
  /// In en, this message translates to:
  /// **'Message'**
  String get composerModeMessage;

  /// Note mode switch: a note only the team reads.
  ///
  /// In en, this message translates to:
  /// **'Internal note'**
  String get composerModeNote;

  /// Shown beside the note switch while writing an internal note.
  ///
  /// In en, this message translates to:
  /// **'Team only. The family never sees this.'**
  String get composerNoteStaffOnly;

  /// Hint of the message box in note mode.
  ///
  /// In en, this message translates to:
  /// **'Write a note for the team'**
  String get composerNoteHint;

  /// Label of the speak-as switch.
  ///
  /// In en, this message translates to:
  /// **'Sent under the name of'**
  String get composerSpeakAsLabel;

  /// Speak as: the own name (the default for every message).
  ///
  /// In en, this message translates to:
  /// **'Me'**
  String get composerSpeakAsSelf;

  /// Speak as: the responsible supervisor's name.
  ///
  /// In en, this message translates to:
  /// **'Supervisor {name}'**
  String composerSpeakAsSupervisor(String name);

  /// Title of the quick replies sheet and its composer button.
  ///
  /// In en, this message translates to:
  /// **'Quick replies'**
  String get quickRepliesTitle;

  /// Hint under the quick replies title.
  ///
  /// In en, this message translates to:
  /// **'Ready texts. Insert puts the text in the message box; nothing is sent.'**
  String get quickRepliesHint;

  /// Quick replies tab: the shared library.
  ///
  /// In en, this message translates to:
  /// **'Team'**
  String get quickTeam;

  /// Quick replies tab: the viewer's own.
  ///
  /// In en, this message translates to:
  /// **'Mine'**
  String get quickMine;

  /// Empty list of quick replies.
  ///
  /// In en, this message translates to:
  /// **'No quick replies here yet.'**
  String get quickNone;

  /// Typing / found nothing.
  ///
  /// In en, this message translates to:
  /// **'No quick reply starts with this.'**
  String get quickNoMatch;

  /// Quick reply action: put the text in the message box.
  ///
  /// In en, this message translates to:
  /// **'Insert'**
  String get quickInsert;

  /// Quick reply action.
  ///
  /// In en, this message translates to:
  /// **'Edit'**
  String get quickEdit;

  /// Quick reply action.
  ///
  /// In en, this message translates to:
  /// **'Delete'**
  String get quickDelete;

  /// Button that starts a new quick reply.
  ///
  /// In en, this message translates to:
  /// **'New quick reply'**
  String get quickAdd;

  /// Field label.
  ///
  /// In en, this message translates to:
  /// **'Shortcut (type / then this)'**
  String get quickShortcut;

  /// Field label.
  ///
  /// In en, this message translates to:
  /// **'Text'**
  String get quickBody;

  /// Button.
  ///
  /// In en, this message translates to:
  /// **'Save'**
  String get quickSave;

  /// Button.
  ///
  /// In en, this message translates to:
  /// **'Cancel'**
  String get quickCancel;

  /// Fallback error.
  ///
  /// In en, this message translates to:
  /// **'Could not save the quick reply.'**
  String get quickSaveFailed;

  /// Settings switch title (staff).
  ///
  /// In en, this message translates to:
  /// **'Hide my last seen'**
  String get hideLastSeenTitle;

  /// Settings switch subtitle (staff).
  ///
  /// In en, this message translates to:
  /// **'When on, nobody sees when you were last online, and you do not see theirs. Online stays visible.'**
  String get hideLastSeenHint;

  /// Tooltip of the emoji button beside the message box (web only).
  ///
  /// In en, this message translates to:
  /// **'Emoji'**
  String get composerEmoji;

  /// Accessibility label of the emoji panel.
  ///
  /// In en, this message translates to:
  /// **'Emoji picker'**
  String get emojiPickerRegion;

  /// Hint of the emoji panel's search box.
  ///
  /// In en, this message translates to:
  /// **'Search emoji'**
  String get emojiSearchHint;

  /// Emoji panel section of the emoji used last.
  ///
  /// In en, this message translates to:
  /// **'Recently used'**
  String get emojiRecent;

  /// Emoji search found nothing.
  ///
  /// In en, this message translates to:
  /// **'No emoji by that name'**
  String get emojiNoMatch;

  /// Emoji panel while its data loads.
  ///
  /// In en, this message translates to:
  /// **'Loading…'**
  String get emojiLoading;

  /// Emoji panel when its data could not be fetched.
  ///
  /// In en, this message translates to:
  /// **'Could not load the emoji. Try again.'**
  String get emojiLoadFailed;

  /// Retry button of the emoji panel.
  ///
  /// In en, this message translates to:
  /// **'Try again'**
  String get emojiRetry;

  /// Label of the skin-tone choices of an emoji.
  ///
  /// In en, this message translates to:
  /// **'Skin tone'**
  String get emojiTones;

  /// The un-toned emoji, in the skin-tone choices.
  ///
  /// In en, this message translates to:
  /// **'Default (yellow)'**
  String get emojiDefaultTone;

  /// Emoji section name.
  ///
  /// In en, this message translates to:
  /// **'Smileys & emotion'**
  String get emojiGroupSmileys;

  /// Emoji section name.
  ///
  /// In en, this message translates to:
  /// **'People & body'**
  String get emojiGroupPeople;

  /// Emoji section name.
  ///
  /// In en, this message translates to:
  /// **'Animals & nature'**
  String get emojiGroupAnimals;

  /// Emoji section name.
  ///
  /// In en, this message translates to:
  /// **'Food & drink'**
  String get emojiGroupFood;

  /// Emoji section name.
  ///
  /// In en, this message translates to:
  /// **'Travel & places'**
  String get emojiGroupTravel;

  /// Emoji section name.
  ///
  /// In en, this message translates to:
  /// **'Activities'**
  String get emojiGroupActivities;

  /// Emoji section name.
  ///
  /// In en, this message translates to:
  /// **'Objects'**
  String get emojiGroupObjects;

  /// Emoji section name.
  ///
  /// In en, this message translates to:
  /// **'Symbols'**
  String get emojiGroupSymbols;

  /// Emoji section name.
  ///
  /// In en, this message translates to:
  /// **'Flags'**
  String get emojiGroupFlags;

  /// System line: a supervisor brought a staff member (from a department) into this student or family group.
  ///
  /// In en, this message translates to:
  /// **'{name} was added from the {department} team'**
  String systemSeatAdded(String name, String department);

  /// No description provided for @systemSeatAddedNoDepartment.
  ///
  /// In en, this message translates to:
  /// **'{name} was added'**
  String systemSeatAddedNoDepartment(String name);

  /// No description provided for @systemSeatAddedNoName.
  ///
  /// In en, this message translates to:
  /// **'A team member was added'**
  String get systemSeatAddedNoName;

  /// System line: a staff member who was added to the group left it by themselves.
  ///
  /// In en, this message translates to:
  /// **'{name} left the group'**
  String systemSeatLeftGroup(String name);

  /// No description provided for @addStaffToGroupAction.
  ///
  /// In en, this message translates to:
  /// **'Add a team member'**
  String get addStaffToGroupAction;

  /// No description provided for @addStaffToGroupPickerTitle.
  ///
  /// In en, this message translates to:
  /// **'Add a team member'**
  String get addStaffToGroupPickerTitle;

  /// No description provided for @addStaffToGroupReasonLabel.
  ///
  /// In en, this message translates to:
  /// **'Reason for adding'**
  String get addStaffToGroupReasonLabel;

  /// No description provided for @addStaffToGroupDefaultReason.
  ///
  /// In en, this message translates to:
  /// **'To handle an issue'**
  String get addStaffToGroupDefaultReason;

  /// No description provided for @addStaffToGroupConfirm.
  ///
  /// In en, this message translates to:
  /// **'Add'**
  String get addStaffToGroupConfirm;

  /// No description provided for @addStaffToGroupHint.
  ///
  /// In en, this message translates to:
  /// **'Everyone in the group will see this.'**
  String get addStaffToGroupHint;

  /// No description provided for @addedStaffSeatBar.
  ///
  /// In en, this message translates to:
  /// **'You were added to this group to handle an issue. Members can see you, and you can leave at any time.'**
  String get addedStaffSeatBar;

  /// No description provided for @leaveAddedGroupAction.
  ///
  /// In en, this message translates to:
  /// **'Leave group'**
  String get leaveAddedGroupAction;

  /// No description provided for @leaveAddedGroupConfirm.
  ///
  /// In en, this message translates to:
  /// **'Leave this group? It will disappear from your chats.'**
  String get leaveAddedGroupConfirm;

  /// 1.0.5 management tabs.
  ///
  /// In en, this message translates to:
  /// **'Management'**
  String get tabManagement;

  /// 1.0.5 management tabs.
  ///
  /// In en, this message translates to:
  /// **'Management pages are not available'**
  String get manageUnavailableTitle;

  /// 1.0.5 management tabs.
  ///
  /// In en, this message translates to:
  /// **'This build does not know where the management site is. Update the app, or use the web.'**
  String get manageUnavailableBody;

  /// PD-95: before a colleague's shared draft in the Chats list.
  ///
  /// In en, this message translates to:
  /// **'Draft from {name}:'**
  String chatDraftFromLabel(String name);

  /// PD-95: a draft that holds a photo, in the Chats list.
  ///
  /// In en, this message translates to:
  /// **'📷 Photo'**
  String get draftPhotoMark;

  /// PD-95: a draft that holds a recording.
  ///
  /// In en, this message translates to:
  /// **'🎤 Voice recording'**
  String get draftRecordingMark;

  /// PD-95: strip above the message box.
  ///
  /// In en, this message translates to:
  /// **'Draft from {name}'**
  String draftStripTitle(String name);

  /// PD-95: send a colleague's draft.
  ///
  /// In en, this message translates to:
  /// **'Send'**
  String get draftSend;

  /// PD-95: edit a colleague's draft.
  ///
  /// In en, this message translates to:
  /// **'Edit'**
  String get draftEdit;

  /// PD-95: delete a colleague's draft.
  ///
  /// In en, this message translates to:
  /// **'Delete'**
  String get draftDelete;

  /// PD-95
  ///
  /// In en, this message translates to:
  /// **'Delete this draft?'**
  String get draftDeleteConfirmTitle;

  /// PD-95
  ///
  /// In en, this message translates to:
  /// **'It will be removed for everyone.'**
  String get draftDeleteConfirmBody;

  /// PD-95
  ///
  /// In en, this message translates to:
  /// **'Edit draft'**
  String get draftEditTitle;

  /// PD-95
  ///
  /// In en, this message translates to:
  /// **'Save'**
  String get draftEditSave;

  /// PD-95
  ///
  /// In en, this message translates to:
  /// **'The draft changed. Review it and try again.'**
  String get draftStale;

  /// PD-95
  ///
  /// In en, this message translates to:
  /// **'Someone else is sending this draft right now.'**
  String get draftBusy;

  /// PD-95
  ///
  /// In en, this message translates to:
  /// **'This draft is gone.'**
  String get draftGone;

  /// PD-95
  ///
  /// In en, this message translates to:
  /// **'That didn\'t work. Try again.'**
  String get draftFailed;

  /// PD-95: in the photo preview.
  ///
  /// In en, this message translates to:
  /// **'Save as draft'**
  String get draftSaveForLater;

  /// PD-95
  ///
  /// In en, this message translates to:
  /// **'Photo in the draft'**
  String get draftPhotoLabel;

  /// PD-95
  ///
  /// In en, this message translates to:
  /// **'Recording in the draft'**
  String get draftRecordingLabel;

  /// PD-95
  ///
  /// In en, this message translates to:
  /// **'Remove from the draft'**
  String get draftRemoveMedia;

  /// PD-94: the group lesson block's label, e.g. “Fiqh, 6 students”.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =0{{name}} =1{{name}, 1 student} other{{name}, {count} students}}'**
  String groupLessonLabel(String name, int count);

  /// PD-94: how many students.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =0{No students} =1{1 student} other{{count} students}}'**
  String groupStudentCount(int count);

  /// PD-94: legend entry of the group lesson block.
  ///
  /// In en, this message translates to:
  /// **'Group / course (one lesson, several students)'**
  String get calendarLegendGroup;

  /// PD-94
  ///
  /// In en, this message translates to:
  /// **'Group lesson report'**
  String get groupReportTitle;

  /// PD-94
  ///
  /// In en, this message translates to:
  /// **'One report goes to all the group\'s parents.'**
  String get groupReportOneForAll;

  /// PD-94
  ///
  /// In en, this message translates to:
  /// **'Attendance'**
  String get groupAttendanceHeader;

  /// PD-94
  ///
  /// In en, this message translates to:
  /// **'Everyone is present. Untick whoever was absent.'**
  String get groupAttendanceHint;

  /// PD-94
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =0{Everyone present} =1{1 absent} other{{count} absent}}'**
  String groupAbsentCount(int count);

  /// PD-94
  ///
  /// In en, this message translates to:
  /// **'An absent student\'s lesson is counted, with no make-up.'**
  String get groupAbsentCounted;

  /// PD-94
  ///
  /// In en, this message translates to:
  /// **'What was covered'**
  String get groupCoveredLabel;

  /// PD-94
  ///
  /// In en, this message translates to:
  /// **'Homework'**
  String get groupHomeworkLabel;

  /// PD-94
  ///
  /// In en, this message translates to:
  /// **'Private note (only this student\'s parent sees it)'**
  String get groupPrivateNoteLabel;

  /// PD-94
  ///
  /// In en, this message translates to:
  /// **'Private note'**
  String get groupPrivateNoteToggle;

  /// PD-94
  ///
  /// In en, this message translates to:
  /// **'Send the group report'**
  String get groupReportSubmit;

  /// PD-94
  ///
  /// In en, this message translates to:
  /// **'Couldn\'t load the students. Please try again.'**
  String get groupStudentsLoadFailed;

  /// PD-94
  ///
  /// In en, this message translates to:
  /// **'Group lesson'**
  String get groupLessonSheetTitle;

  /// PD-94
  ///
  /// In en, this message translates to:
  /// **'{name}: attended'**
  String groupMyChildPresent(String name);

  /// PD-94
  ///
  /// In en, this message translates to:
  /// **'{name}: absent'**
  String groupMyChildAbsent(String name);

  /// PD-94
  ///
  /// In en, this message translates to:
  /// **'Teacher\'s note about {name}'**
  String groupTeacherNoteFor(String name);

  /// No description provided for @tabHome.
  ///
  /// In en, this message translates to:
  /// **'Home'**
  String get tabHome;

  /// No description provided for @tabPayroll.
  ///
  /// In en, this message translates to:
  /// **'Payroll'**
  String get tabPayroll;

  /// No description provided for @tabAcademy.
  ///
  /// In en, this message translates to:
  /// **'Academy'**
  String get tabAcademy;

  /// No description provided for @tabOperations.
  ///
  /// In en, this message translates to:
  /// **'Operations'**
  String get tabOperations;

  /// No description provided for @tabSales.
  ///
  /// In en, this message translates to:
  /// **'Sales'**
  String get tabSales;

  /// No description provided for @tabTeachers.
  ///
  /// In en, this message translates to:
  /// **'Teachers'**
  String get tabTeachers;

  /// No description provided for @tabMyStudents.
  ///
  /// In en, this message translates to:
  /// **'My students'**
  String get tabMyStudents;

  /// No description provided for @tabMyTasks.
  ///
  /// In en, this message translates to:
  /// **'My tasks'**
  String get tabMyTasks;

  /// No description provided for @manageSoonTitle.
  ///
  /// In en, this message translates to:
  /// **'Coming soon'**
  String get manageSoonTitle;

  /// No description provided for @manageSoonBody.
  ///
  /// In en, this message translates to:
  /// **'This page is being prepared and will arrive soon.'**
  String get manageSoonBody;

  /// No description provided for @newChatTooltip.
  ///
  /// In en, this message translates to:
  /// **'New chat'**
  String get newChatTooltip;

  /// No description provided for @newChatDirect.
  ///
  /// In en, this message translates to:
  /// **'Chat with a person'**
  String get newChatDirect;

  /// No description provided for @newChatDirectHint.
  ///
  /// In en, this message translates to:
  /// **'A one-to-one chat with a teacher, a colleague or a parent. Type part of a name to find a parent.'**
  String get newChatDirectHint;

  /// No description provided for @newChatDirectSearch.
  ///
  /// In en, this message translates to:
  /// **'Search by name'**
  String get newChatDirectSearch;

  /// No description provided for @newChatDirectNone.
  ///
  /// In en, this message translates to:
  /// **'Nobody matches that name.'**
  String get newChatDirectNone;

  /// No description provided for @newChatKindTeacher.
  ///
  /// In en, this message translates to:
  /// **'Teacher'**
  String get newChatKindTeacher;

  /// No description provided for @newChatKindStaff.
  ///
  /// In en, this message translates to:
  /// **'Colleague'**
  String get newChatKindStaff;

  /// No description provided for @newChatKindParent.
  ///
  /// In en, this message translates to:
  /// **'Parent'**
  String get newChatKindParent;

  /// No description provided for @newChatFamilyGroup.
  ///
  /// In en, this message translates to:
  /// **'New family group'**
  String get newChatFamilyGroup;

  /// No description provided for @newChatFamilyHint.
  ///
  /// In en, this message translates to:
  /// **'A group about one or more children of one family who share a supervisor, with the parents and those children\'s teachers you choose.'**
  String get newChatFamilyHint;

  /// No description provided for @newChatFamilyPick.
  ///
  /// In en, this message translates to:
  /// **'Family'**
  String get newChatFamilyPick;

  /// No description provided for @newChatFamilyChildren.
  ///
  /// In en, this message translates to:
  /// **'Children'**
  String get newChatFamilyChildren;

  /// No description provided for @newChatFamilyParents.
  ///
  /// In en, this message translates to:
  /// **'Parents'**
  String get newChatFamilyParents;

  /// No description provided for @newChatFamilyTeachers.
  ///
  /// In en, this message translates to:
  /// **'Teachers'**
  String get newChatFamilyTeachers;

  /// No description provided for @newChatFamilyTitle.
  ///
  /// In en, this message translates to:
  /// **'Group name (optional)'**
  String get newChatFamilyTitle;

  /// No description provided for @newChatFamilyOtherSupervisor.
  ///
  /// In en, this message translates to:
  /// **'Different supervisor — separate group'**
  String get newChatFamilyOtherSupervisor;

  /// No description provided for @newChatFamilyNone.
  ///
  /// In en, this message translates to:
  /// **'No children in your charge to make a group about.'**
  String get newChatFamilyNone;

  /// No description provided for @newChatFamilyNoParents.
  ///
  /// In en, this message translates to:
  /// **'No parent of this family may message.'**
  String get newChatFamilyNoParents;

  /// No description provided for @newChatFamilyNoTeachers.
  ///
  /// In en, this message translates to:
  /// **'No active teacher for the chosen children.'**
  String get newChatFamilyNoTeachers;

  /// No description provided for @newChatFamilyPickChild.
  ///
  /// In en, this message translates to:
  /// **'Choose at least one child.'**
  String get newChatFamilyPickChild;

  /// No description provided for @newChatFamilyCreate.
  ///
  /// In en, this message translates to:
  /// **'Create group'**
  String get newChatFamilyCreate;

  /// No description provided for @newChatFamilyPickTitle.
  ///
  /// In en, this message translates to:
  /// **'Choose a family'**
  String get newChatFamilyPickTitle;

  /// No description provided for @newChatJoinGroup.
  ///
  /// In en, this message translates to:
  /// **'Join a group'**
  String get newChatJoinGroup;

  /// No description provided for @newChatJoinHint.
  ///
  /// In en, this message translates to:
  /// **'Groups of your teachers\' students. Members see that you joined.'**
  String get newChatJoinHint;

  /// No description provided for @newChatJoinSearch.
  ///
  /// In en, this message translates to:
  /// **'Search by student or teacher'**
  String get newChatJoinSearch;

  /// No description provided for @newChatJoinEmpty.
  ///
  /// In en, this message translates to:
  /// **'No groups of your teachers. Ask the Teachers Manager.'**
  String get newChatJoinEmpty;

  /// No description provided for @newChatJoinAction.
  ///
  /// In en, this message translates to:
  /// **'Join'**
  String get newChatJoinAction;

  /// No description provided for @newChatJoinOpen.
  ///
  /// In en, this message translates to:
  /// **'Open'**
  String get newChatJoinOpen;

  /// No description provided for @newChatJoinJoined.
  ///
  /// In en, this message translates to:
  /// **'Joined'**
  String get newChatJoinJoined;

  /// No description provided for @newChatJoinMember.
  ///
  /// In en, this message translates to:
  /// **'Member'**
  String get newChatJoinMember;

  /// No description provided for @newChatJoinTeacher.
  ///
  /// In en, this message translates to:
  /// **'Teacher: {name}'**
  String newChatJoinTeacher(String name);

  /// No description provided for @supervisionSeatBar.
  ///
  /// In en, this message translates to:
  /// **'You joined this chat to support. Members can see you.'**
  String get supervisionSeatBar;

  /// No description provided for @supervisionSeatLeave.
  ///
  /// In en, this message translates to:
  /// **'Leave'**
  String get supervisionSeatLeave;

  /// No description provided for @familyGroupRenameLabel.
  ///
  /// In en, this message translates to:
  /// **'Group name'**
  String get familyGroupRenameLabel;

  /// No description provided for @familyGroupRenameAction.
  ///
  /// In en, this message translates to:
  /// **'Rename'**
  String get familyGroupRenameAction;

  /// No description provided for @ciActionFailed.
  ///
  /// In en, this message translates to:
  /// **'The action could not be completed. Try again.'**
  String get ciActionFailed;

  /// No description provided for @ciTabFamily.
  ///
  /// In en, this message translates to:
  /// **'Family'**
  String get ciTabFamily;

  /// No description provided for @ciTabConversation.
  ///
  /// In en, this message translates to:
  /// **'Conversation'**
  String get ciTabConversation;

  /// No description provided for @ciFamilyMoney.
  ///
  /// In en, this message translates to:
  /// **'Money'**
  String get ciFamilyMoney;

  /// No description provided for @ciDueNow.
  ///
  /// In en, this message translates to:
  /// **'Due now'**
  String get ciDueNow;

  /// No description provided for @ciNothingDue.
  ///
  /// In en, this message translates to:
  /// **'Nothing due'**
  String get ciNothingDue;

  /// No description provided for @ciOverdue.
  ///
  /// In en, this message translates to:
  /// **'{amount} overdue'**
  String ciOverdue(String amount);

  /// No description provided for @ciDaysLate.
  ///
  /// In en, this message translates to:
  /// **'{days, plural, =1{1 day late} other{{days} days late}}'**
  String ciDaysLate(int days);

  /// No description provided for @ciNextDue.
  ///
  /// In en, this message translates to:
  /// **'Next due {date}'**
  String ciNextDue(String date);

  /// No description provided for @ciLastPayment.
  ///
  /// In en, this message translates to:
  /// **'Last payment'**
  String get ciLastPayment;

  /// No description provided for @ciOpenRequest.
  ///
  /// In en, this message translates to:
  /// **'Open request'**
  String get ciOpenRequest;

  /// No description provided for @ciPackage.
  ///
  /// In en, this message translates to:
  /// **'Package'**
  String get ciPackage;

  /// No description provided for @ciPlanMonths.
  ///
  /// In en, this message translates to:
  /// **'{months, plural, =1{1 month} other{{months} months}}'**
  String ciPlanMonths(int months);

  /// No description provided for @ciPlanNone.
  ///
  /// In en, this message translates to:
  /// **'Not set'**
  String get ciPlanNone;

  /// No description provided for @ciPlan.
  ///
  /// In en, this message translates to:
  /// **'Plan'**
  String get ciPlan;

  /// No description provided for @ciRecordPayment.
  ///
  /// In en, this message translates to:
  /// **'Record a payment'**
  String get ciRecordPayment;

  /// No description provided for @ciRequestPayment.
  ///
  /// In en, this message translates to:
  /// **'Request a payment'**
  String get ciRequestPayment;

  /// No description provided for @ciChildren.
  ///
  /// In en, this message translates to:
  /// **'Children'**
  String get ciChildren;

  /// No description provided for @ciParent.
  ///
  /// In en, this message translates to:
  /// **'Parent'**
  String get ciParent;

  /// No description provided for @ciNextLesson.
  ///
  /// In en, this message translates to:
  /// **'Next lesson {when}'**
  String ciNextLesson(String when);

  /// No description provided for @ciMethodBank.
  ///
  /// In en, this message translates to:
  /// **'Bank transfer'**
  String get ciMethodBank;

  /// No description provided for @ciMethodCard.
  ///
  /// In en, this message translates to:
  /// **'Card'**
  String get ciMethodCard;

  /// No description provided for @ciMethodCash.
  ///
  /// In en, this message translates to:
  /// **'Cash'**
  String get ciMethodCash;

  /// No description provided for @ciMethodInvoice.
  ///
  /// In en, this message translates to:
  /// **'Invoice'**
  String get ciMethodInvoice;

  /// No description provided for @ciRecordTitle.
  ///
  /// In en, this message translates to:
  /// **'Record a payment'**
  String get ciRecordTitle;

  /// No description provided for @ciRecordHint.
  ///
  /// In en, this message translates to:
  /// **'Record a bank transfer the family made. The server checks it and keeps it once, even if you send it twice.'**
  String get ciRecordHint;

  /// No description provided for @ciTowards.
  ///
  /// In en, this message translates to:
  /// **'Towards'**
  String get ciTowards;

  /// No description provided for @ciTowardsNothing.
  ///
  /// In en, this message translates to:
  /// **'Nothing in particular'**
  String get ciTowardsNothing;

  /// No description provided for @ciTowardsRequest.
  ///
  /// In en, this message translates to:
  /// **'Request: {label} ({remaining} left)'**
  String ciTowardsRequest(String label, String remaining);

  /// No description provided for @ciTowardsInstalment.
  ///
  /// In en, this message translates to:
  /// **'Instalment: {label} ({remaining} left)'**
  String ciTowardsInstalment(String label, String remaining);

  /// No description provided for @ciAmount.
  ///
  /// In en, this message translates to:
  /// **'Amount'**
  String get ciAmount;

  /// No description provided for @ciAmountInvalid.
  ///
  /// In en, this message translates to:
  /// **'Enter an amount with at most the currency\'s decimals.'**
  String get ciAmountInvalid;

  /// No description provided for @ciCurrency.
  ///
  /// In en, this message translates to:
  /// **'Currency'**
  String get ciCurrency;

  /// No description provided for @ciPaidOn.
  ///
  /// In en, this message translates to:
  /// **'Paid on'**
  String get ciPaidOn;

  /// No description provided for @ciChild.
  ///
  /// In en, this message translates to:
  /// **'Child'**
  String get ciChild;

  /// No description provided for @ciNoChild.
  ///
  /// In en, this message translates to:
  /// **'No particular child'**
  String get ciNoChild;

  /// No description provided for @ciReference.
  ///
  /// In en, this message translates to:
  /// **'Reference (optional)'**
  String get ciReference;

  /// No description provided for @ciSaving.
  ///
  /// In en, this message translates to:
  /// **'Saving…'**
  String get ciSaving;

  /// No description provided for @ciRecordSave.
  ///
  /// In en, this message translates to:
  /// **'Record'**
  String get ciRecordSave;

  /// No description provided for @ciRequestTitle.
  ///
  /// In en, this message translates to:
  /// **'Request a payment'**
  String get ciRequestTitle;

  /// No description provided for @ciRequestHint.
  ///
  /// In en, this message translates to:
  /// **'Creates a payment link for the family. The link shows once it is made, and can be copied.'**
  String get ciRequestHint;

  /// No description provided for @ciPurpose.
  ///
  /// In en, this message translates to:
  /// **'Purpose'**
  String get ciPurpose;

  /// No description provided for @ciPurposeSubscription.
  ///
  /// In en, this message translates to:
  /// **'Subscription'**
  String get ciPurposeSubscription;

  /// No description provided for @ciPurposeRenewal.
  ///
  /// In en, this message translates to:
  /// **'Renewal'**
  String get ciPurposeRenewal;

  /// No description provided for @ciPurposeInstalment.
  ///
  /// In en, this message translates to:
  /// **'Instalment'**
  String get ciPurposeInstalment;

  /// No description provided for @ciPurposeBalance.
  ///
  /// In en, this message translates to:
  /// **'Balance'**
  String get ciPurposeBalance;

  /// No description provided for @ciPurposeOther.
  ///
  /// In en, this message translates to:
  /// **'Other'**
  String get ciPurposeOther;

  /// No description provided for @ciLabel.
  ///
  /// In en, this message translates to:
  /// **'Label'**
  String get ciLabel;

  /// No description provided for @ciLabelHint.
  ///
  /// In en, this message translates to:
  /// **'What the family sees next to the amount.'**
  String get ciLabelHint;

  /// No description provided for @ciRequired.
  ///
  /// In en, this message translates to:
  /// **'Required.'**
  String get ciRequired;

  /// No description provided for @ciLessonsIncluded.
  ///
  /// In en, this message translates to:
  /// **'Lessons included (optional)'**
  String get ciLessonsIncluded;

  /// No description provided for @ciPeriodStart.
  ///
  /// In en, this message translates to:
  /// **'Period from'**
  String get ciPeriodStart;

  /// No description provided for @ciPeriodEnd.
  ///
  /// In en, this message translates to:
  /// **'Period to'**
  String get ciPeriodEnd;

  /// No description provided for @ciPeriodOrder.
  ///
  /// In en, this message translates to:
  /// **'The end must not be before the start.'**
  String get ciPeriodOrder;

  /// No description provided for @ciValidDays.
  ///
  /// In en, this message translates to:
  /// **'Link valid for (days)'**
  String get ciValidDays;

  /// No description provided for @ciDaysInvalid.
  ///
  /// In en, this message translates to:
  /// **'Enter 1 to 90 days.'**
  String get ciDaysInvalid;

  /// No description provided for @ciRequestCreate.
  ///
  /// In en, this message translates to:
  /// **'Create the link'**
  String get ciRequestCreate;

  /// No description provided for @ciRequestCreated.
  ///
  /// In en, this message translates to:
  /// **'The payment request was created.'**
  String get ciRequestCreated;

  /// No description provided for @ciCopyLink.
  ///
  /// In en, this message translates to:
  /// **'Copy the link'**
  String get ciCopyLink;

  /// No description provided for @ciLinkCopied.
  ///
  /// In en, this message translates to:
  /// **'Link copied'**
  String get ciLinkCopied;

  /// No description provided for @ciDone.
  ///
  /// In en, this message translates to:
  /// **'Done'**
  String get ciDone;

  /// No description provided for @ciMembers.
  ///
  /// In en, this message translates to:
  /// **'Members'**
  String get ciMembers;

  /// No description provided for @ciRoleParent.
  ///
  /// In en, this message translates to:
  /// **'Parent'**
  String get ciRoleParent;

  /// No description provided for @ciRoleTeacher.
  ///
  /// In en, this message translates to:
  /// **'Teacher'**
  String get ciRoleTeacher;

  /// No description provided for @ciRoleStaff.
  ///
  /// In en, this message translates to:
  /// **'Staff'**
  String get ciRoleStaff;

  /// No description provided for @ciNotifications.
  ///
  /// In en, this message translates to:
  /// **'This chat for me'**
  String get ciNotifications;

  /// No description provided for @ciListNotLoaded.
  ///
  /// In en, this message translates to:
  /// **'Open the chat list once to change mute, pin and archive.'**
  String get ciListNotLoaded;

  /// No description provided for @ciPin.
  ///
  /// In en, this message translates to:
  /// **'Pin'**
  String get ciPin;

  /// No description provided for @ciUnpin.
  ///
  /// In en, this message translates to:
  /// **'Unpin'**
  String get ciUnpin;

  /// No description provided for @ciArchive.
  ///
  /// In en, this message translates to:
  /// **'Archive'**
  String get ciArchive;

  /// No description provided for @ciUnarchive.
  ///
  /// In en, this message translates to:
  /// **'Unarchive'**
  String get ciUnarchive;

  /// No description provided for @ciGroupDetails.
  ///
  /// In en, this message translates to:
  /// **'Group details'**
  String get ciGroupDetails;

  /// No description provided for @ciGroupDetailsHint.
  ///
  /// In en, this message translates to:
  /// **'Photo, adding a member, each child\'s card'**
  String get ciGroupDetailsHint;

  /// No description provided for @ciLessonsTitle.
  ///
  /// In en, this message translates to:
  /// **'Package and lessons'**
  String get ciLessonsTitle;

  /// No description provided for @ciNoPackage.
  ///
  /// In en, this message translates to:
  /// **'No package'**
  String get ciNoPackage;

  /// No description provided for @ciPackageLeft.
  ///
  /// In en, this message translates to:
  /// **'{left} of {total, plural, =1{1 lesson} other{{total} lessons}} left'**
  String ciPackageLeft(String left, int total);

  /// No description provided for @ciPackageFinished.
  ///
  /// In en, this message translates to:
  /// **'The package is finished ({total, plural, =1{1 lesson} other{{total} lessons}})'**
  String ciPackageFinished(int total);

  /// No description provided for @ciPackageEnds.
  ///
  /// In en, this message translates to:
  /// **'Ends {date}'**
  String ciPackageEnds(String date);

  /// No description provided for @ciApologies.
  ///
  /// In en, this message translates to:
  /// **'Apologies this month: {used} of {allowance}'**
  String ciApologies(String used, String allowance);

  /// No description provided for @ciPausedUntil.
  ///
  /// In en, this message translates to:
  /// **'Paused until {date}'**
  String ciPausedUntil(String date);

  /// No description provided for @ciPausedNoReturn.
  ///
  /// In en, this message translates to:
  /// **'Paused since {date}'**
  String ciPausedNoReturn(String date);

  /// No description provided for @ciPause.
  ///
  /// In en, this message translates to:
  /// **'Pause the package'**
  String get ciPause;

  /// No description provided for @ciPauseTitle.
  ///
  /// In en, this message translates to:
  /// **'Pause the package'**
  String get ciPauseTitle;

  /// No description provided for @ciPauseHint.
  ///
  /// In en, this message translates to:
  /// **'The lessons in this range are paused and the package\'s last day moves by the same days.'**
  String get ciPauseHint;

  /// No description provided for @ciPauseReason.
  ///
  /// In en, this message translates to:
  /// **'Reason'**
  String get ciPauseReason;

  /// No description provided for @ciPauseFrom.
  ///
  /// In en, this message translates to:
  /// **'From'**
  String get ciPauseFrom;

  /// No description provided for @ciPauseUntil.
  ///
  /// In en, this message translates to:
  /// **'Back on'**
  String get ciPauseUntil;

  /// No description provided for @ciPauseSave.
  ///
  /// In en, this message translates to:
  /// **'Pause'**
  String get ciPauseSave;

  /// No description provided for @ciPauseDatesInvalid.
  ///
  /// In en, this message translates to:
  /// **'Choose a return date after the start date.'**
  String get ciPauseDatesInvalid;

  /// No description provided for @ciPauseMove.
  ///
  /// In en, this message translates to:
  /// **'Move the return date'**
  String get ciPauseMove;

  /// No description provided for @ciPauseEnd.
  ///
  /// In en, this message translates to:
  /// **'End the pause now'**
  String get ciPauseEnd;

  /// No description provided for @ciPauseExams.
  ///
  /// In en, this message translates to:
  /// **'Exams'**
  String get ciPauseExams;

  /// No description provided for @ciPauseTeacherEmergency.
  ///
  /// In en, this message translates to:
  /// **'Teacher emergency'**
  String get ciPauseTeacherEmergency;

  /// No description provided for @ciPauseTravel.
  ///
  /// In en, this message translates to:
  /// **'Travel'**
  String get ciPauseTravel;

  /// No description provided for @ciPauseHealth.
  ///
  /// In en, this message translates to:
  /// **'Health'**
  String get ciPauseHealth;

  /// No description provided for @ciPauseHoliday.
  ///
  /// In en, this message translates to:
  /// **'Holiday'**
  String get ciPauseHoliday;

  /// No description provided for @ciPauseOther.
  ///
  /// In en, this message translates to:
  /// **'Other'**
  String get ciPauseOther;

  /// No description provided for @ciNote.
  ///
  /// In en, this message translates to:
  /// **'Note (optional)'**
  String get ciNote;

  /// No description provided for @ciLessonActions.
  ///
  /// In en, this message translates to:
  /// **'Lesson actions'**
  String get ciLessonActions;

  /// No description provided for @ciLengthChange.
  ///
  /// In en, this message translates to:
  /// **'Change the lesson length'**
  String get ciLengthChange;

  /// No description provided for @ciLengthUndo.
  ///
  /// In en, this message translates to:
  /// **'Undo the length change'**
  String get ciLengthUndo;

  /// No description provided for @ciLengthNow.
  ///
  /// In en, this message translates to:
  /// **'{minutes, plural, =1{The lesson is 1 minute now.} other{The lesson is {minutes} minutes now.}}'**
  String ciLengthNow(int minutes);

  /// No description provided for @ciLengthMerge.
  ///
  /// In en, this message translates to:
  /// **'Merge with the next lesson'**
  String get ciLengthMerge;

  /// No description provided for @ciLengthExtend.
  ///
  /// In en, this message translates to:
  /// **'Extend the time'**
  String get ciLengthExtend;

  /// No description provided for @ciLengthMinutes.
  ///
  /// In en, this message translates to:
  /// **'New length (minutes)'**
  String get ciLengthMinutes;

  /// No description provided for @ciMinutesInvalid.
  ///
  /// In en, this message translates to:
  /// **'Enter a whole number of minutes from {min} to {max}, different from now.'**
  String ciMinutesInvalid(String min, String max);

  /// No description provided for @ciScopeThis.
  ///
  /// In en, this message translates to:
  /// **'This lesson only'**
  String get ciScopeThis;

  /// No description provided for @ciScopeRest.
  ///
  /// In en, this message translates to:
  /// **'All the remaining lessons in the package'**
  String get ciScopeRest;

  /// No description provided for @ciLengthConfirm.
  ///
  /// In en, this message translates to:
  /// **'Change the length'**
  String get ciLengthConfirm;

  /// No description provided for @ciCountAction.
  ///
  /// In en, this message translates to:
  /// **'Count this lesson'**
  String get ciCountAction;

  /// No description provided for @ciNotCountAction.
  ///
  /// In en, this message translates to:
  /// **'Do not count this lesson'**
  String get ciNotCountAction;

  /// No description provided for @ciRewriteAction.
  ///
  /// In en, this message translates to:
  /// **'Change how this lesson counts'**
  String get ciRewriteAction;

  /// No description provided for @ciReason.
  ///
  /// In en, this message translates to:
  /// **'Reason'**
  String get ciReason;

  /// No description provided for @ciReasonRequired.
  ///
  /// In en, this message translates to:
  /// **'Choose a reason (and write a note where it is needed).'**
  String get ciReasonRequired;

  /// No description provided for @ciSave.
  ///
  /// In en, this message translates to:
  /// **'Save'**
  String get ciSave;

  /// No description provided for @ciStateUpcoming.
  ///
  /// In en, this message translates to:
  /// **'Upcoming'**
  String get ciStateUpcoming;

  /// No description provided for @ciStateWaitingReport.
  ///
  /// In en, this message translates to:
  /// **'Waiting for the report'**
  String get ciStateWaitingReport;

  /// No description provided for @ciStateCounted.
  ///
  /// In en, this message translates to:
  /// **'Counted'**
  String get ciStateCounted;

  /// No description provided for @ciStateNotCounted.
  ///
  /// In en, this message translates to:
  /// **'Not counted'**
  String get ciStateNotCounted;

  /// No description provided for @ciStateReturned.
  ///
  /// In en, this message translates to:
  /// **'Returned to the package'**
  String get ciStateReturned;

  /// No description provided for @ciStateMakeupOwed.
  ///
  /// In en, this message translates to:
  /// **'Make-up owed'**
  String get ciStateMakeupOwed;

  /// No description provided for @ciStateMadeUp.
  ///
  /// In en, this message translates to:
  /// **'Made up'**
  String get ciStateMadeUp;

  /// No description provided for @ciStatePaused.
  ///
  /// In en, this message translates to:
  /// **'Paused'**
  String get ciStatePaused;

  /// No description provided for @ciStateMoved.
  ///
  /// In en, this message translates to:
  /// **'Moved'**
  String get ciStateMoved;

  /// No description provided for @ciStateCancelled.
  ///
  /// In en, this message translates to:
  /// **'Cancelled'**
  String get ciStateCancelled;

  /// No description provided for @ciStateVoided.
  ///
  /// In en, this message translates to:
  /// **'Voided'**
  String get ciStateVoided;

  /// No description provided for @ciTimesSection.
  ///
  /// In en, this message translates to:
  /// **'Lesson times'**
  String get ciTimesSection;

  /// No description provided for @ciTimesChange.
  ///
  /// In en, this message translates to:
  /// **'Change lesson times'**
  String get ciTimesChange;

  /// No description provided for @ciTimesTitle.
  ///
  /// In en, this message translates to:
  /// **'Change lesson times: {name}'**
  String ciTimesTitle(String name);

  /// No description provided for @ciTimesHint.
  ///
  /// In en, this message translates to:
  /// **'Tick what changes. Only lessons still to come move; finished lessons and reports stay as they are. Everything ticked is saved together, or nothing is.'**
  String get ciTimesHint;

  /// No description provided for @ciTimesNothing.
  ///
  /// In en, this message translates to:
  /// **'Tick at least one subject to change.'**
  String get ciTimesNothing;

  /// No description provided for @ciTimesClash.
  ///
  /// In en, this message translates to:
  /// **'{a} at {timeA} clashes with {b} at {timeB}: a student cannot have two lessons at once.'**
  String ciTimesClash(String a, String timeA, String b, String timeB);

  /// No description provided for @ciTimesFrom.
  ///
  /// In en, this message translates to:
  /// **'From'**
  String get ciTimesFrom;

  /// No description provided for @ciTimesFromNow.
  ///
  /// In en, this message translates to:
  /// **'From now'**
  String get ciTimesFromNow;

  /// No description provided for @ciMainSubject.
  ///
  /// In en, this message translates to:
  /// **'Main subject'**
  String get ciMainSubject;

  /// No description provided for @ciWeekday.
  ///
  /// In en, this message translates to:
  /// **'Day'**
  String get ciWeekday;

  /// No description provided for @ciTime.
  ///
  /// In en, this message translates to:
  /// **'Time'**
  String get ciTime;

  /// No description provided for @ciAddTime.
  ///
  /// In en, this message translates to:
  /// **'Add a time'**
  String get ciAddTime;

  /// No description provided for @ciRemoveTime.
  ///
  /// In en, this message translates to:
  /// **'Remove this time'**
  String get ciRemoveTime;

  /// No description provided for @ciDurationMinutes.
  ///
  /// In en, this message translates to:
  /// **'Lesson length (minutes)'**
  String get ciDurationMinutes;

  /// No description provided for @ciDurationInvalid.
  ///
  /// In en, this message translates to:
  /// **'Enter 15 to 240 minutes.'**
  String get ciDurationInvalid;

  /// No description provided for @ciTimesIncomplete.
  ///
  /// In en, this message translates to:
  /// **'Every time needs a day and an hour.'**
  String get ciTimesIncomplete;

  /// No description provided for @ciTimesDone.
  ///
  /// In en, this message translates to:
  /// **'The times were changed everywhere: the schedule, the family, the teacher and the next reports.'**
  String get ciTimesDone;

  /// No description provided for @ciTeacherSection.
  ///
  /// In en, this message translates to:
  /// **'Teacher'**
  String get ciTeacherSection;

  /// No description provided for @ciChangeTeacher.
  ///
  /// In en, this message translates to:
  /// **'Change the teacher'**
  String get ciChangeTeacher;

  /// No description provided for @ciTeacherTitle.
  ///
  /// In en, this message translates to:
  /// **'Change the teacher: {name}'**
  String ciTeacherTitle(String name);

  /// No description provided for @ciTeacherHint.
  ///
  /// In en, this message translates to:
  /// **'Every child taught by the outgoing teacher moves together, in one step. The group, its members, messages and files stay.'**
  String get ciTeacherHint;

  /// No description provided for @ciNewTeacher.
  ///
  /// In en, this message translates to:
  /// **'New teacher'**
  String get ciNewTeacher;

  /// No description provided for @ciTeacherInactive.
  ///
  /// In en, this message translates to:
  /// **'Not active'**
  String get ciTeacherInactive;

  /// No description provided for @ciTeacherSuspended.
  ///
  /// In en, this message translates to:
  /// **'Suspended until {date}'**
  String ciTeacherSuspended(String date);

  /// No description provided for @ciTeacherOnLeave.
  ///
  /// In en, this message translates to:
  /// **'On leave until {date}'**
  String ciTeacherOnLeave(String date);

  /// No description provided for @ciTeacherLocked.
  ///
  /// In en, this message translates to:
  /// **'These children are locked for payment, so nothing can be moved now.'**
  String get ciTeacherLocked;

  /// No description provided for @ciWhichReplaced.
  ///
  /// In en, this message translates to:
  /// **'Which teacher is replaced'**
  String get ciWhichReplaced;

  /// No description provided for @ciWhichReplacedHint.
  ///
  /// In en, this message translates to:
  /// **'The group has more than one teacher: choose one.'**
  String get ciWhichReplacedHint;

  /// No description provided for @ciNoTeacher.
  ///
  /// In en, this message translates to:
  /// **'No teacher'**
  String get ciNoTeacher;

  /// No description provided for @ciFutureLessons.
  ///
  /// In en, this message translates to:
  /// **'{n, plural, =1{1 lesson to come} other{{n} lessons to come}}'**
  String ciFutureLessons(int n);

  /// No description provided for @ciSlotFree.
  ///
  /// In en, this message translates to:
  /// **'free'**
  String get ciSlotFree;

  /// No description provided for @ciSlotBusy.
  ///
  /// In en, this message translates to:
  /// **'busy with the new teacher'**
  String get ciSlotBusy;

  /// No description provided for @ciChangeTime.
  ///
  /// In en, this message translates to:
  /// **'Change'**
  String get ciChangeTime;

  /// No description provided for @ciPickReplacement.
  ///
  /// In en, this message translates to:
  /// **'Pick a replacement time'**
  String get ciPickReplacement;

  /// No description provided for @ciResolveBusy.
  ///
  /// In en, this message translates to:
  /// **'Replace every busy time with one of the new teacher\'s free times.'**
  String get ciResolveBusy;

  /// No description provided for @ciChooseNewTeacher.
  ///
  /// In en, this message translates to:
  /// **'Choose the new teacher.'**
  String get ciChooseNewTeacher;

  /// No description provided for @ciHandoverNote.
  ///
  /// In en, this message translates to:
  /// **'Handover note (optional)'**
  String get ciHandoverNote;

  /// No description provided for @ciConfirmChange.
  ///
  /// In en, this message translates to:
  /// **'Confirm the change'**
  String get ciConfirmChange;

  /// No description provided for @ciTeacherDone.
  ///
  /// In en, this message translates to:
  /// **'The teacher was changed for the group.'**
  String get ciTeacherDone;

  /// No description provided for @ciReasonFamilyRequest.
  ///
  /// In en, this message translates to:
  /// **'The family asked'**
  String get ciReasonFamilyRequest;

  /// No description provided for @ciReasonTeacherRequest.
  ///
  /// In en, this message translates to:
  /// **'The teacher asked'**
  String get ciReasonTeacherRequest;

  /// No description provided for @ciReasonScheduleFit.
  ///
  /// In en, this message translates to:
  /// **'Better times'**
  String get ciReasonScheduleFit;

  /// No description provided for @ciReasonLevelFit.
  ///
  /// In en, this message translates to:
  /// **'Better level fit'**
  String get ciReasonLevelFit;

  /// No description provided for @ciReasonQuality.
  ///
  /// In en, this message translates to:
  /// **'Quality'**
  String get ciReasonQuality;

  /// No description provided for @ciReasonTeacherLeaving.
  ///
  /// In en, this message translates to:
  /// **'The teacher is leaving'**
  String get ciReasonTeacherLeaving;

  /// No description provided for @ciReasonOther.
  ///
  /// In en, this message translates to:
  /// **'Other'**
  String get ciReasonOther;

  /// No description provided for @ciSupervisorSection.
  ///
  /// In en, this message translates to:
  /// **'Supervisor'**
  String get ciSupervisorSection;

  /// No description provided for @ciChangeSupervisor.
  ///
  /// In en, this message translates to:
  /// **'Change the supervisor'**
  String get ciChangeSupervisor;

  /// No description provided for @ciSupervisorTitle.
  ///
  /// In en, this message translates to:
  /// **'Change the supervisor: {name}'**
  String ciSupervisorTitle(String name);

  /// No description provided for @ciSupervisorHint.
  ///
  /// In en, this message translates to:
  /// **'The same chat stays, with every member, message and file. Every child of the group moves to the new supervisor.'**
  String get ciSupervisorHint;

  /// No description provided for @ciCurrentSupervisor.
  ///
  /// In en, this message translates to:
  /// **'Current supervisor: {name}'**
  String ciCurrentSupervisor(String name);

  /// No description provided for @ciAssignTo.
  ///
  /// In en, this message translates to:
  /// **'Hand over to'**
  String get ciAssignTo;

  /// No description provided for @ciLearnerCount.
  ///
  /// In en, this message translates to:
  /// **'{n, plural, =1{1 student} other{{n} students}}'**
  String ciLearnerCount(int n);

  /// No description provided for @ciSupervisorMoved.
  ///
  /// In en, this message translates to:
  /// **'{names} moved to {supervisor}.'**
  String ciSupervisorMoved(String names, String supervisor);

  /// No description provided for @ciSupervisorUnchanged.
  ///
  /// In en, this message translates to:
  /// **'Nothing changed: the group already has this supervisor.'**
  String get ciSupervisorUnchanged;

  /// No description provided for @reactionsWhoAction.
  ///
  /// In en, this message translates to:
  /// **'Who reacted'**
  String get reactionsWhoAction;

  /// No description provided for @reactionsWhoYou.
  ///
  /// In en, this message translates to:
  /// **'You'**
  String get reactionsWhoYou;

  /// No description provided for @reactionsWhoUnknown.
  ///
  /// In en, this message translates to:
  /// **'Someone'**
  String get reactionsWhoUnknown;

  /// No description provided for @mentionBannerLead.
  ///
  /// In en, this message translates to:
  /// **'Mentioned by'**
  String get mentionBannerLead;

  /// No description provided for @mentionJoinAction.
  ///
  /// In en, this message translates to:
  /// **'Join'**
  String get mentionJoinAction;

  /// No description provided for @mentionStepInAction.
  ///
  /// In en, this message translates to:
  /// **'Step in'**
  String get mentionStepInAction;

  /// No description provided for @mentionDismissAction.
  ///
  /// In en, this message translates to:
  /// **'Not for me'**
  String get mentionDismissAction;

  /// No description provided for @mentionJoinHint.
  ///
  /// In en, this message translates to:
  /// **'Join to reply here; the family sees you join.'**
  String get mentionJoinHint;

  /// No description provided for @mentionStepInHint.
  ///
  /// In en, this message translates to:
  /// **'Step in to reply; the family sees it.'**
  String get mentionStepInHint;

  /// No description provided for @chatHeaderMembers.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 member} other{{count} members}}'**
  String chatHeaderMembers(int count);

  /// No description provided for @chatHeaderLate.
  ///
  /// In en, this message translates to:
  /// **'{amount} late'**
  String chatHeaderLate(String amount);

  /// No description provided for @chatHeaderDue.
  ///
  /// In en, this message translates to:
  /// **'{amount} due'**
  String chatHeaderDue(String amount);

  /// No description provided for @packageExtrasLeft.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 exceptional lesson left for {name}} other{{count} exceptional lessons left for {name}}}'**
  String packageExtrasLeft(int count, String name);

  /// No description provided for @caseEscalatedBy.
  ///
  /// In en, this message translates to:
  /// **'{name} escalated a case to this department.'**
  String caseEscalatedBy(String name);

  /// No description provided for @caseEscalatedOwner.
  ///
  /// In en, this message translates to:
  /// **'Owner: {name}.'**
  String caseEscalatedOwner(String name);

  /// No description provided for @exportChatAction.
  ///
  /// In en, this message translates to:
  /// **'Export chat'**
  String get exportChatAction;

  /// No description provided for @exportChatBody.
  ///
  /// In en, this message translates to:
  /// **'Downloads a .zip with the whole conversation as text plus its photos, files and voice notes, including internal notes. It contains family and children\'s data, so keep it somewhere safe.'**
  String get exportChatBody;

  /// No description provided for @exportChatLogged.
  ///
  /// In en, this message translates to:
  /// **'Every export is recorded in the audit log under your name.'**
  String get exportChatLogged;

  /// No description provided for @exportChatConfirm.
  ///
  /// In en, this message translates to:
  /// **'Save the .zip'**
  String get exportChatConfirm;

  /// No description provided for @exportChatWorking.
  ///
  /// In en, this message translates to:
  /// **'Preparing…'**
  String get exportChatWorking;

  /// No description provided for @exportChatDone.
  ///
  /// In en, this message translates to:
  /// **'Export saved'**
  String get exportChatDone;

  /// No description provided for @exportChatFailed.
  ///
  /// In en, this message translates to:
  /// **'The export couldn\'t be made. Try again.'**
  String get exportChatFailed;

  /// No description provided for @fullRecordAction.
  ///
  /// In en, this message translates to:
  /// **'Full record'**
  String get fullRecordAction;

  /// No description provided for @fullRecordTitle.
  ///
  /// In en, this message translates to:
  /// **'Full record of the conversation'**
  String get fullRecordTitle;

  /// No description provided for @fullRecordHint.
  ///
  /// In en, this message translates to:
  /// **'Super admin only: every message as stored, including rejected ones, ones deleted only by their owner, and internal notes.'**
  String get fullRecordHint;

  /// No description provided for @fullRecordLatest.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{Showing the latest message.} other{Showing the latest {count} messages.}}'**
  String fullRecordLatest(int count);

  /// No description provided for @fullRecordEmpty.
  ///
  /// In en, this message translates to:
  /// **'No messages in this conversation yet.'**
  String get fullRecordEmpty;

  /// No description provided for @fullRecordUnknownAuthor.
  ///
  /// In en, this message translates to:
  /// **'Unknown sender'**
  String get fullRecordUnknownAuthor;

  /// No description provided for @fullRecordDeleted.
  ///
  /// In en, this message translates to:
  /// **'This message was deleted.'**
  String get fullRecordDeleted;

  /// No description provided for @fullRecordAwaiting.
  ///
  /// In en, this message translates to:
  /// **'Awaiting approval'**
  String get fullRecordAwaiting;

  /// No description provided for @fullRecordRejected.
  ///
  /// In en, this message translates to:
  /// **'Rejected'**
  String get fullRecordRejected;

  /// No description provided for @fullRecordKindFamily.
  ///
  /// In en, this message translates to:
  /// **'Family'**
  String get fullRecordKindFamily;

  /// No description provided for @fullRecordKindStaff.
  ///
  /// In en, this message translates to:
  /// **'Staff'**
  String get fullRecordKindStaff;

  /// No description provided for @fullRecordKindTeacher.
  ///
  /// In en, this message translates to:
  /// **'Teacher'**
  String get fullRecordKindTeacher;

  /// No description provided for @fullRecordKindSystem.
  ///
  /// In en, this message translates to:
  /// **'System'**
  String get fullRecordKindSystem;

  /// No description provided for @fullRecordAttachments.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 attachment} other{{count} attachments}}'**
  String fullRecordAttachments(int count);

  /// No description provided for @sentByForYou.
  ///
  /// In en, this message translates to:
  /// **'Sent by {name} for you'**
  String sentByForYou(String name);

  /// No description provided for @sentByYouCovering.
  ///
  /// In en, this message translates to:
  /// **'You, covering for {supervisor}'**
  String sentByYouCovering(String supervisor);

  /// No description provided for @sentByCoveringNoSupervisor.
  ///
  /// In en, this message translates to:
  /// **'{name}, covering'**
  String sentByCoveringNoSupervisor(String name);

  /// No description provided for @forwardMaxMessages.
  ///
  /// In en, this message translates to:
  /// **'You can forward at most 30 messages at once.'**
  String get forwardMaxMessages;

  /// No description provided for @deleteForEveryoneRefused.
  ///
  /// In en, this message translates to:
  /// **'You may not delete this message for everyone.'**
  String get deleteForEveryoneRefused;

  /// No description provided for @pfTitle.
  ///
  /// In en, this message translates to:
  /// **'Family file'**
  String get pfTitle;

  /// No description provided for @pfOpen.
  ///
  /// In en, this message translates to:
  /// **'Open the family file'**
  String get pfOpen;

  /// No description provided for @pfTabOverview.
  ///
  /// In en, this message translates to:
  /// **'Overview'**
  String get pfTabOverview;

  /// No description provided for @pfTabMoney.
  ///
  /// In en, this message translates to:
  /// **'Money'**
  String get pfTabMoney;

  /// No description provided for @pfTabChildren.
  ///
  /// In en, this message translates to:
  /// **'Children'**
  String get pfTabChildren;

  /// No description provided for @pfContact.
  ///
  /// In en, this message translates to:
  /// **'Contact'**
  String get pfContact;

  /// No description provided for @pfPhone.
  ///
  /// In en, this message translates to:
  /// **'Phone'**
  String get pfPhone;

  /// No description provided for @pfEmail.
  ///
  /// In en, this message translates to:
  /// **'E-mail'**
  String get pfEmail;

  /// No description provided for @pfLocation.
  ///
  /// In en, this message translates to:
  /// **'Location'**
  String get pfLocation;

  /// No description provided for @pfOldRegion.
  ///
  /// In en, this message translates to:
  /// **'Old note on region'**
  String get pfOldRegion;

  /// No description provided for @pfNoteTitle.
  ///
  /// In en, this message translates to:
  /// **'Internal note'**
  String get pfNoteTitle;

  /// No description provided for @pfNoteHint.
  ///
  /// In en, this message translates to:
  /// **'For staff only. The parent never sees it.'**
  String get pfNoteHint;

  /// No description provided for @pfNotSet.
  ///
  /// In en, this message translates to:
  /// **'Not set'**
  String get pfNotSet;

  /// No description provided for @pfEdit.
  ///
  /// In en, this message translates to:
  /// **'Edit'**
  String get pfEdit;

  /// No description provided for @pfEditContact.
  ///
  /// In en, this message translates to:
  /// **'Edit contact'**
  String get pfEditContact;

  /// No description provided for @pfEditNote.
  ///
  /// In en, this message translates to:
  /// **'Edit the note'**
  String get pfEditNote;

  /// No description provided for @pfName.
  ///
  /// In en, this message translates to:
  /// **'Name'**
  String get pfName;

  /// No description provided for @pfSave.
  ///
  /// In en, this message translates to:
  /// **'Save'**
  String get pfSave;

  /// No description provided for @pfInactive.
  ///
  /// In en, this message translates to:
  /// **'Inactive'**
  String get pfInactive;

  /// No description provided for @pfNoChildren.
  ///
  /// In en, this message translates to:
  /// **'No children in this family.'**
  String get pfNoChildren;

  /// No description provided for @pfOpenInstalments.
  ///
  /// In en, this message translates to:
  /// **'Open instalments'**
  String get pfOpenInstalments;

  /// No description provided for @pfMoneyNone.
  ///
  /// In en, this message translates to:
  /// **'Nothing is owed.'**
  String get pfMoneyNone;

  /// No description provided for @pfStaffOnly.
  ///
  /// In en, this message translates to:
  /// **'Staff only'**
  String get pfStaffOnly;

  /// No description provided for @lrOpen.
  ///
  /// In en, this message translates to:
  /// **'Lesson record'**
  String get lrOpen;

  /// No description provided for @lrTitle.
  ///
  /// In en, this message translates to:
  /// **'Lesson record'**
  String get lrTitle;

  /// No description provided for @lrTitleFor.
  ///
  /// In en, this message translates to:
  /// **'Lesson record — {name}'**
  String lrTitleFor(String name);

  /// No description provided for @lrUnavailable.
  ///
  /// In en, this message translates to:
  /// **'You cannot open this lesson\'s record.'**
  String get lrUnavailable;

  /// No description provided for @lrLesson.
  ///
  /// In en, this message translates to:
  /// **'Lesson'**
  String get lrLesson;

  /// No description provided for @lrOutcome.
  ///
  /// In en, this message translates to:
  /// **'Outcome'**
  String get lrOutcome;

  /// No description provided for @lrNoOutcome.
  ///
  /// In en, this message translates to:
  /// **'No outcome yet'**
  String get lrNoOutcome;

  /// No description provided for @lrExcuseReason.
  ///
  /// In en, this message translates to:
  /// **'Reason'**
  String get lrExcuseReason;

  /// No description provided for @lrNoteStaffTeacher.
  ///
  /// In en, this message translates to:
  /// **'Note (staff and the teacher only)'**
  String get lrNoteStaffTeacher;

  /// No description provided for @lrReasonStaffTeacher.
  ///
  /// In en, this message translates to:
  /// **'Reason (staff and the teacher only)'**
  String get lrReasonStaffTeacher;

  /// No description provided for @lrReportHeading.
  ///
  /// In en, this message translates to:
  /// **'Report'**
  String get lrReportHeading;

  /// No description provided for @lrVersion.
  ///
  /// In en, this message translates to:
  /// **'Version {n}'**
  String lrVersion(String n);

  /// No description provided for @lrDeletedReport.
  ///
  /// In en, this message translates to:
  /// **'This report was deleted.'**
  String get lrDeletedReport;

  /// No description provided for @lrCorrect.
  ///
  /// In en, this message translates to:
  /// **'Correct outcome'**
  String get lrCorrect;

  /// No description provided for @lrCorrectTo.
  ///
  /// In en, this message translates to:
  /// **'Correct to'**
  String get lrCorrectTo;

  /// No description provided for @lrCorrectHint.
  ///
  /// In en, this message translates to:
  /// **'The previous outcome, the new one, your reason and the time are kept. The statistics follow automatically.'**
  String get lrCorrectHint;

  /// No description provided for @lrChoose.
  ///
  /// In en, this message translates to:
  /// **'Choose…'**
  String get lrChoose;

  /// No description provided for @lrRequestCorrection.
  ///
  /// In en, this message translates to:
  /// **'Request correction'**
  String get lrRequestCorrection;

  /// No description provided for @lrRequestReport.
  ///
  /// In en, this message translates to:
  /// **'Ask for the report'**
  String get lrRequestReport;

  /// No description provided for @lrRequestHint.
  ///
  /// In en, this message translates to:
  /// **'The teacher gets your reason in their supervision chat and edits the report themselves. Every version is kept.'**
  String get lrRequestHint;

  /// No description provided for @lrRequestReason.
  ///
  /// In en, this message translates to:
  /// **'What needs correcting'**
  String get lrRequestReason;

  /// No description provided for @lrRequested.
  ///
  /// In en, this message translates to:
  /// **'Request sent to the teacher.'**
  String get lrRequested;

  /// No description provided for @lrDeleteReport.
  ///
  /// In en, this message translates to:
  /// **'Delete report'**
  String get lrDeleteReport;

  /// No description provided for @lrDeleteHow.
  ///
  /// In en, this message translates to:
  /// **'After deleting'**
  String get lrDeleteHow;

  /// No description provided for @lrResend.
  ///
  /// In en, this message translates to:
  /// **'Resend a corrected version'**
  String get lrResend;

  /// No description provided for @lrResendHint.
  ///
  /// In en, this message translates to:
  /// **'The old card leaves the chat and the corrected one is posted. The lesson is still counted once.'**
  String get lrResendHint;

  /// No description provided for @lrLeaveUnsent.
  ///
  /// In en, this message translates to:
  /// **'Leave it unsent'**
  String get lrLeaveUnsent;

  /// No description provided for @lrLeaveUnsentHint.
  ///
  /// In en, this message translates to:
  /// **'The card leaves the chat and this lesson is removed from every statistic. This cannot be undone.'**
  String get lrLeaveUnsentHint;

  /// No description provided for @lrHistory.
  ///
  /// In en, this message translates to:
  /// **'History'**
  String get lrHistory;

  /// No description provided for @lrNoHistory.
  ///
  /// In en, this message translates to:
  /// **'No changes recorded.'**
  String get lrNoHistory;

  /// No description provided for @lrHistoryCount.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 change} other{{count} changes}}'**
  String lrHistoryCount(int count);

  /// No description provided for @lrReasonInternal.
  ///
  /// In en, this message translates to:
  /// **'Reason (staff only)'**
  String get lrReasonInternal;

  /// No description provided for @lrRequired.
  ///
  /// In en, this message translates to:
  /// **'Required'**
  String get lrRequired;

  /// No description provided for @lrSave.
  ///
  /// In en, this message translates to:
  /// **'Save'**
  String get lrSave;

  /// No description provided for @lrSaving.
  ///
  /// In en, this message translates to:
  /// **'Saving…'**
  String get lrSaving;

  /// No description provided for @lrBack.
  ///
  /// In en, this message translates to:
  /// **'Back'**
  String get lrBack;

  /// No description provided for @lrCorrectionSaved.
  ///
  /// In en, this message translates to:
  /// **'Outcome corrected.'**
  String get lrCorrectionSaved;

  /// No description provided for @lrReportDeletedDone.
  ///
  /// In en, this message translates to:
  /// **'Report deleted.'**
  String get lrReportDeletedDone;

  /// No description provided for @lrOutcomeHeld.
  ///
  /// In en, this message translates to:
  /// **'Student attended'**
  String get lrOutcomeHeld;

  /// No description provided for @lrOutcomeStudentNoShow.
  ///
  /// In en, this message translates to:
  /// **'Student did not attend'**
  String get lrOutcomeStudentNoShow;

  /// No description provided for @lrOutcomeStudentApology.
  ///
  /// In en, this message translates to:
  /// **'Student excuse'**
  String get lrOutcomeStudentApology;

  /// No description provided for @lrOutcomeTeacherApology.
  ///
  /// In en, this message translates to:
  /// **'Teacher excuse'**
  String get lrOutcomeTeacherApology;

  /// No description provided for @lrOutcomeTeacherNoShow.
  ///
  /// In en, this message translates to:
  /// **'Teacher absent'**
  String get lrOutcomeTeacherNoShow;

  /// No description provided for @lrOutcomeAdminCancelled.
  ///
  /// In en, this message translates to:
  /// **'Cancelled'**
  String get lrOutcomeAdminCancelled;

  /// No description provided for @lrOutcomeRescheduled.
  ///
  /// In en, this message translates to:
  /// **'Moved'**
  String get lrOutcomeRescheduled;

  /// No description provided for @lrOutcomeSuspended.
  ///
  /// In en, this message translates to:
  /// **'Paused'**
  String get lrOutcomeSuspended;

  /// No description provided for @lrOutcomeVoided.
  ///
  /// In en, this message translates to:
  /// **'Removed from the record'**
  String get lrOutcomeVoided;

  /// No description provided for @lrTimingBefore.
  ///
  /// In en, this message translates to:
  /// **'Before the lesson started'**
  String get lrTimingBefore;

  /// No description provided for @lrTimingAfter.
  ///
  /// In en, this message translates to:
  /// **'After the lesson started'**
  String get lrTimingAfter;

  /// No description provided for @lrRevEdit.
  ///
  /// In en, this message translates to:
  /// **'Report edited'**
  String get lrRevEdit;

  /// No description provided for @lrRevDelete.
  ///
  /// In en, this message translates to:
  /// **'Report deleted'**
  String get lrRevDelete;

  /// No description provided for @lrRevResend.
  ///
  /// In en, this message translates to:
  /// **'Report deleted and resent'**
  String get lrRevResend;

  /// No description provided for @lrRevRestore.
  ///
  /// In en, this message translates to:
  /// **'Report restored'**
  String get lrRevRestore;

  /// No description provided for @pfEditLocation.
  ///
  /// In en, this message translates to:
  /// **'Edit location'**
  String get pfEditLocation;

  /// No description provided for @pfCountry.
  ///
  /// In en, this message translates to:
  /// **'Country'**
  String get pfCountry;

  /// No description provided for @pfSubdivision.
  ///
  /// In en, this message translates to:
  /// **'Region'**
  String get pfSubdivision;

  /// No description provided for @pfPickCountry.
  ///
  /// In en, this message translates to:
  /// **'Choose a country'**
  String get pfPickCountry;

  /// No description provided for @pfPickSubdivision.
  ///
  /// In en, this message translates to:
  /// **'Choose'**
  String get pfPickSubdivision;

  /// No description provided for @pfNone.
  ///
  /// In en, this message translates to:
  /// **'None'**
  String get pfNone;

  /// No description provided for @pfOwnership.
  ///
  /// In en, this message translates to:
  /// **'Sign-in and ownership'**
  String get pfOwnership;

  /// No description provided for @pfSignIn.
  ///
  /// In en, this message translates to:
  /// **'Sign-in'**
  String get pfSignIn;

  /// No description provided for @pfHasSignIn.
  ///
  /// In en, this message translates to:
  /// **'Has a sign-in e-mail'**
  String get pfHasSignIn;

  /// No description provided for @pfNoSignIn.
  ///
  /// In en, this message translates to:
  /// **'No sign-in e-mail'**
  String get pfNoSignIn;

  /// No description provided for @pfSetSignIn.
  ///
  /// In en, this message translates to:
  /// **'Set sign-in e-mail'**
  String get pfSetSignIn;

  /// No description provided for @pfSupervisor.
  ///
  /// In en, this message translates to:
  /// **'Operations supervisor'**
  String get pfSupervisor;

  /// No description provided for @pfSalesOwner.
  ///
  /// In en, this message translates to:
  /// **'Sales owner'**
  String get pfSalesOwner;

  /// No description provided for @pfNeedsSupervisor.
  ///
  /// In en, this message translates to:
  /// **'Waiting for a supervisor'**
  String get pfNeedsSupervisor;

  /// No description provided for @pfSuggestedName.
  ///
  /// In en, this message translates to:
  /// **'Suggested: {name}'**
  String pfSuggestedName(String name);

  /// No description provided for @pfChoose.
  ///
  /// In en, this message translates to:
  /// **'Choose'**
  String get pfChoose;

  /// No description provided for @pfSuggest.
  ///
  /// In en, this message translates to:
  /// **'Suggest'**
  String get pfSuggest;

  /// No description provided for @pfChangeOwner.
  ///
  /// In en, this message translates to:
  /// **'Change owner'**
  String get pfChangeOwner;

  /// No description provided for @pfReason.
  ///
  /// In en, this message translates to:
  /// **'Reason'**
  String get pfReason;

  /// No description provided for @pfReasonRequired.
  ///
  /// In en, this message translates to:
  /// **'Write a reason.'**
  String get pfReasonRequired;

  /// No description provided for @pfTabHistory.
  ///
  /// In en, this message translates to:
  /// **'History'**
  String get pfTabHistory;

  /// No description provided for @pfHistoryTitle.
  ///
  /// In en, this message translates to:
  /// **'Family history'**
  String get pfHistoryTitle;

  /// No description provided for @pfHistoryEmpty.
  ///
  /// In en, this message translates to:
  /// **'Nothing recorded yet.'**
  String get pfHistoryEmpty;

  /// No description provided for @pfSystem.
  ///
  /// In en, this message translates to:
  /// **'The system'**
  String get pfSystem;

  /// No description provided for @pfFeedbackTitle.
  ///
  /// In en, this message translates to:
  /// **'What the family sent about teachers'**
  String get pfFeedbackTitle;

  /// No description provided for @pfFeedbackEmpty.
  ///
  /// In en, this message translates to:
  /// **'Nothing sent by this family.'**
  String get pfFeedbackEmpty;

  /// No description provided for @pfPraise.
  ///
  /// In en, this message translates to:
  /// **'Praise'**
  String get pfPraise;

  /// No description provided for @pfSuggestion.
  ///
  /// In en, this message translates to:
  /// **'Suggestion'**
  String get pfSuggestion;

  /// No description provided for @pfComplaint.
  ///
  /// In en, this message translates to:
  /// **'Complaint'**
  String get pfComplaint;

  /// No description provided for @pfChat.
  ///
  /// In en, this message translates to:
  /// **'Chat'**
  String get pfChat;

  /// No description provided for @pfCall.
  ///
  /// In en, this message translates to:
  /// **'Call'**
  String get pfCall;

  /// No description provided for @pfBillingTerms.
  ///
  /// In en, this message translates to:
  /// **'Payment terms'**
  String get pfBillingTerms;

  /// No description provided for @pfEditTerms.
  ///
  /// In en, this message translates to:
  /// **'Edit payment terms'**
  String get pfEditTerms;

  /// No description provided for @pfPlan.
  ///
  /// In en, this message translates to:
  /// **'Subscription'**
  String get pfPlan;

  /// No description provided for @pfMethod.
  ///
  /// In en, this message translates to:
  /// **'Usual method'**
  String get pfMethod;

  /// No description provided for @pfCurrency.
  ///
  /// In en, this message translates to:
  /// **'Currency'**
  String get pfCurrency;

  /// No description provided for @pfInstalments.
  ///
  /// In en, this message translates to:
  /// **'Instalments'**
  String get pfInstalments;

  /// No description provided for @pfInstalmentsCount.
  ///
  /// In en, this message translates to:
  /// **'{n, plural, =0{No instalments} =1{1 instalment} other{{n} instalments}}'**
  String pfInstalmentsCount(int n);

  /// No description provided for @pfRequests.
  ///
  /// In en, this message translates to:
  /// **'Payment requests'**
  String get pfRequests;

  /// No description provided for @pfReceived.
  ///
  /// In en, this message translates to:
  /// **'Payments received'**
  String get pfReceived;

  /// No description provided for @pfInvoices.
  ///
  /// In en, this message translates to:
  /// **'Invoices'**
  String get pfInvoices;

  /// No description provided for @pfReceipts.
  ///
  /// In en, this message translates to:
  /// **'Receipts from the family'**
  String get pfReceipts;

  /// No description provided for @pfNothingHere.
  ///
  /// In en, this message translates to:
  /// **'Nothing here.'**
  String get pfNothingHere;

  /// No description provided for @pfPaymentLink.
  ///
  /// In en, this message translates to:
  /// **'Payment link'**
  String get pfPaymentLink;

  /// No description provided for @pfCreateLink.
  ///
  /// In en, this message translates to:
  /// **'Create link'**
  String get pfCreateLink;

  /// No description provided for @pfExpiresDays.
  ///
  /// In en, this message translates to:
  /// **'Expires in (days)'**
  String get pfExpiresDays;

  /// No description provided for @pfInvalidDays.
  ///
  /// In en, this message translates to:
  /// **'Enter 1 to 90 days.'**
  String get pfInvalidDays;

  /// No description provided for @pfVoid.
  ///
  /// In en, this message translates to:
  /// **'Void'**
  String get pfVoid;

  /// No description provided for @pfVoidInstalment.
  ///
  /// In en, this message translates to:
  /// **'Void this instalment'**
  String get pfVoidInstalment;

  /// No description provided for @pfVoidPayment.
  ///
  /// In en, this message translates to:
  /// **'Void this payment'**
  String get pfVoidPayment;

  /// No description provided for @pfCancelRequest.
  ///
  /// In en, this message translates to:
  /// **'Cancel this request'**
  String get pfCancelRequest;

  /// No description provided for @pfConfirm.
  ///
  /// In en, this message translates to:
  /// **'Confirm'**
  String get pfConfirm;

  /// No description provided for @pfRefund.
  ///
  /// In en, this message translates to:
  /// **'Refund'**
  String get pfRefund;

  /// No description provided for @pfRefundAmount.
  ///
  /// In en, this message translates to:
  /// **'Amount to refund'**
  String get pfRefundAmount;

  /// No description provided for @pfRefundTooMuch.
  ///
  /// In en, this message translates to:
  /// **'More than can be refunded.'**
  String get pfRefundTooMuch;

  /// No description provided for @pfInvalidAmount.
  ///
  /// In en, this message translates to:
  /// **'Enter a valid amount.'**
  String get pfInvalidAmount;

  /// No description provided for @pfRefunded.
  ///
  /// In en, this message translates to:
  /// **'Refunded {amount}'**
  String pfRefunded(String amount);

  /// No description provided for @pfPaidOn.
  ///
  /// In en, this message translates to:
  /// **'Paid on'**
  String get pfPaidOn;

  /// No description provided for @pfReference.
  ///
  /// In en, this message translates to:
  /// **'Reference'**
  String get pfReference;

  /// No description provided for @pfRecordInstalment.
  ///
  /// In en, this message translates to:
  /// **'Record payment'**
  String get pfRecordInstalment;

  /// No description provided for @pfInstalmentMethod.
  ///
  /// In en, this message translates to:
  /// **'Paid by'**
  String get pfInstalmentMethod;

  /// No description provided for @pfStatusOverdue.
  ///
  /// In en, this message translates to:
  /// **'Late'**
  String get pfStatusOverdue;

  /// No description provided for @pfStatusDue.
  ///
  /// In en, this message translates to:
  /// **'Due'**
  String get pfStatusDue;

  /// No description provided for @pfStatusUpcoming.
  ///
  /// In en, this message translates to:
  /// **'Upcoming'**
  String get pfStatusUpcoming;

  /// No description provided for @pfStatusPaid.
  ///
  /// In en, this message translates to:
  /// **'Paid'**
  String get pfStatusPaid;

  /// No description provided for @pfStatusVoided.
  ///
  /// In en, this message translates to:
  /// **'Voided'**
  String get pfStatusVoided;

  /// No description provided for @pfStatusOpen.
  ///
  /// In en, this message translates to:
  /// **'Open'**
  String get pfStatusOpen;

  /// No description provided for @pfStatusCancelled.
  ///
  /// In en, this message translates to:
  /// **'Cancelled'**
  String get pfStatusCancelled;

  /// No description provided for @pfStatusExpired.
  ///
  /// In en, this message translates to:
  /// **'Expired'**
  String get pfStatusExpired;

  /// No description provided for @pfStatusPending.
  ///
  /// In en, this message translates to:
  /// **'Waiting for review'**
  String get pfStatusPending;

  /// No description provided for @pfStatusApproved.
  ///
  /// In en, this message translates to:
  /// **'Approved'**
  String get pfStatusApproved;

  /// No description provided for @pfStatusRejected.
  ///
  /// In en, this message translates to:
  /// **'Rejected'**
  String get pfStatusRejected;

  /// No description provided for @pfDueOn.
  ///
  /// In en, this message translates to:
  /// **'Due {date}'**
  String pfDueOn(String date);

  /// No description provided for @pfLinkReady.
  ///
  /// In en, this message translates to:
  /// **'The link'**
  String get pfLinkReady;

  /// No description provided for @pfDone.
  ///
  /// In en, this message translates to:
  /// **'Done'**
  String get pfDone;

  /// No description provided for @pfHistEntered.
  ///
  /// In en, this message translates to:
  /// **'Entered the family'**
  String get pfHistEntered;

  /// No description provided for @pfHistChildren.
  ///
  /// In en, this message translates to:
  /// **'Added children'**
  String get pfHistChildren;

  /// No description provided for @pfHistOwnerSet.
  ///
  /// In en, this message translates to:
  /// **'Set the Sales owner'**
  String get pfHistOwnerSet;

  /// No description provided for @pfHistOwnerChanged.
  ///
  /// In en, this message translates to:
  /// **'Changed the Sales owner'**
  String get pfHistOwnerChanged;

  /// No description provided for @pfHistSuggested.
  ///
  /// In en, this message translates to:
  /// **'Suggested an Operations supervisor'**
  String get pfHistSuggested;

  /// No description provided for @pfHistSupervisorSet.
  ///
  /// In en, this message translates to:
  /// **'Chose the Operations supervisor'**
  String get pfHistSupervisorSet;

  /// No description provided for @pfHistPlaced.
  ///
  /// In en, this message translates to:
  /// **'Placed a child on a supervisor'**
  String get pfHistPlaced;

  /// No description provided for @pfHistImported.
  ///
  /// In en, this message translates to:
  /// **'Supervisor brought in by an import'**
  String get pfHistImported;

  /// No description provided for @pfHistEnrolled.
  ///
  /// In en, this message translates to:
  /// **'Enrolled from a trial'**
  String get pfHistEnrolled;

  /// No description provided for @pfHistCarried.
  ///
  /// In en, this message translates to:
  /// **'Carried over the package'**
  String get pfHistCarried;

  /// No description provided for @pfHistPackageVoided.
  ///
  /// In en, this message translates to:
  /// **'Removed a package'**
  String get pfHistPackageVoided;

  /// No description provided for @pfHistSignInSet.
  ///
  /// In en, this message translates to:
  /// **'Set the sign-in e-mail'**
  String get pfHistSignInSet;

  /// No description provided for @pfSignInLogin.
  ///
  /// In en, this message translates to:
  /// **'Sign-in e-mail'**
  String get pfSignInLogin;

  /// No description provided for @pfAddInstalments.
  ///
  /// In en, this message translates to:
  /// **'Add instalments'**
  String get pfAddInstalments;

  /// No description provided for @pfEqualMode.
  ///
  /// In en, this message translates to:
  /// **'Equal instalments'**
  String get pfEqualMode;

  /// No description provided for @pfCustomMode.
  ///
  /// In en, this message translates to:
  /// **'Custom schedule'**
  String get pfCustomMode;

  /// No description provided for @pfLabel.
  ///
  /// In en, this message translates to:
  /// **'Label'**
  String get pfLabel;

  /// No description provided for @pfAmountEach.
  ///
  /// In en, this message translates to:
  /// **'Amount of each instalment'**
  String get pfAmountEach;

  /// No description provided for @pfFirstDue.
  ///
  /// In en, this message translates to:
  /// **'First due date'**
  String get pfFirstDue;

  /// No description provided for @pfCountN.
  ///
  /// In en, this message translates to:
  /// **'Number of instalments'**
  String get pfCountN;

  /// No description provided for @pfEveryMonths.
  ///
  /// In en, this message translates to:
  /// **'Every (months)'**
  String get pfEveryMonths;

  /// No description provided for @pfRowAmount.
  ///
  /// In en, this message translates to:
  /// **'Amount {n}'**
  String pfRowAmount(int n);

  /// No description provided for @pfRowDue.
  ///
  /// In en, this message translates to:
  /// **'Due date {n}'**
  String pfRowDue(int n);

  /// No description provided for @pfAddRow.
  ///
  /// In en, this message translates to:
  /// **'Add a row'**
  String get pfAddRow;

  /// No description provided for @pfRemoveRow.
  ///
  /// In en, this message translates to:
  /// **'Remove row'**
  String get pfRemoveRow;

  /// No description provided for @pfScheduleTotal.
  ///
  /// In en, this message translates to:
  /// **'Total: {amount}'**
  String pfScheduleTotal(String amount);

  /// No description provided for @pfWholeFamily.
  ///
  /// In en, this message translates to:
  /// **'The whole family'**
  String get pfWholeFamily;

  /// No description provided for @pfChild.
  ///
  /// In en, this message translates to:
  /// **'Child'**
  String get pfChild;

  /// No description provided for @pfLessonsIncluded.
  ///
  /// In en, this message translates to:
  /// **'Lessons in the package'**
  String get pfLessonsIncluded;

  /// No description provided for @pfLessonsPlan.
  ///
  /// In en, this message translates to:
  /// **'Package length'**
  String get pfLessonsPlan;

  /// No description provided for @pfRequired.
  ///
  /// In en, this message translates to:
  /// **'Required.'**
  String get pfRequired;

  /// No description provided for @pfCreate.
  ///
  /// In en, this message translates to:
  /// **'Create'**
  String get pfCreate;

  /// No description provided for @pfInvalidLessons.
  ///
  /// In en, this message translates to:
  /// **'A whole number from 1 to 1000.'**
  String get pfInvalidLessons;

  /// No description provided for @pfDownload.
  ///
  /// In en, this message translates to:
  /// **'Download'**
  String get pfDownload;

  /// No description provided for @pfOpenFile.
  ///
  /// In en, this message translates to:
  /// **'Open the file'**
  String get pfOpenFile;

  /// No description provided for @pfReviewReceipts.
  ///
  /// In en, this message translates to:
  /// **'Review in Payments'**
  String get pfReviewReceipts;

  /// No description provided for @pfAttention.
  ///
  /// In en, this message translates to:
  /// **'Needs attention now'**
  String get pfAttention;

  /// No description provided for @pfCalm.
  ///
  /// In en, this message translates to:
  /// **'Nothing is waiting on this family.'**
  String get pfCalm;

  /// No description provided for @pfComingUp.
  ///
  /// In en, this message translates to:
  /// **'Coming up'**
  String get pfComingUp;

  /// No description provided for @pfAllInstalments.
  ///
  /// In en, this message translates to:
  /// **'All instalments'**
  String get pfAllInstalments;

  /// No description provided for @pfOpenRequest.
  ///
  /// In en, this message translates to:
  /// **'Open request'**
  String get pfOpenRequest;

  /// No description provided for @pfLateDays.
  ///
  /// In en, this message translates to:
  /// **'{n, plural, =1{1 day late} other{{n} days late}}'**
  String pfLateDays(int n);

  /// No description provided for @pfSendLink.
  ///
  /// In en, this message translates to:
  /// **'Send a payment link'**
  String get pfSendLink;

  /// No description provided for @pfCalloutLateOne.
  ///
  /// In en, this message translates to:
  /// **'{amount} overdue on one instalment.'**
  String pfCalloutLateOne(String amount);

  /// No description provided for @pfCalloutLate.
  ///
  /// In en, this message translates to:
  /// **'{amount} overdue across {n} instalments.'**
  String pfCalloutLate(String amount, int n);

  /// No description provided for @pfCalloutOldest.
  ///
  /// In en, this message translates to:
  /// **'The oldest, {label}, is {late}.'**
  String pfCalloutOldest(String label, String late);

  /// No description provided for @pfCalloutLocked.
  ///
  /// In en, this message translates to:
  /// **'The subscription is locked: lessons stop until the family pays.'**
  String get pfCalloutLocked;

  /// No description provided for @pfCalloutGrace.
  ///
  /// In en, this message translates to:
  /// **'The subscription is in its grace period.'**
  String get pfCalloutGrace;

  /// No description provided for @pfCalloutGraceBody.
  ///
  /// In en, this message translates to:
  /// **'Lessons stop when it ends unless the family pays.'**
  String get pfCalloutGraceBody;

  /// No description provided for @pfCalloutReceipt.
  ///
  /// In en, this message translates to:
  /// **'A receipt the family uploaded waits to be checked.'**
  String get pfCalloutReceipt;

  /// No description provided for @pfCalloutReceipts.
  ///
  /// In en, this message translates to:
  /// **'{n} receipts the family uploaded wait to be checked.'**
  String pfCalloutReceipts(int n);

  /// No description provided for @pfCalloutNoSupervisor.
  ///
  /// In en, this message translates to:
  /// **'No Operations supervisor follows this family yet.'**
  String get pfCalloutNoSupervisor;

  /// No description provided for @pfAssignSupervisor.
  ///
  /// In en, this message translates to:
  /// **'Assign a supervisor'**
  String get pfAssignSupervisor;

  /// No description provided for @pfHlOutstanding.
  ///
  /// In en, this message translates to:
  /// **'Outstanding'**
  String get pfHlOutstanding;

  /// No description provided for @pfHlNothingDue.
  ///
  /// In en, this message translates to:
  /// **'Nothing due'**
  String get pfHlNothingDue;

  /// No description provided for @pfHlNextInstalment.
  ///
  /// In en, this message translates to:
  /// **'Next instalment'**
  String get pfHlNextInstalment;

  /// No description provided for @pfHlNone.
  ///
  /// In en, this message translates to:
  /// **'None scheduled'**
  String get pfHlNone;

  /// No description provided for @pfHlLastContact.
  ///
  /// In en, this message translates to:
  /// **'Last contact'**
  String get pfHlLastContact;

  /// No description provided for @pfHlNoChat.
  ///
  /// In en, this message translates to:
  /// **'No chat yet'**
  String get pfHlNoChat;

  /// No description provided for @pfHlOpenRequests.
  ///
  /// In en, this message translates to:
  /// **'Open requests'**
  String get pfHlOpenRequests;

  /// No description provided for @pfHlSignedIn.
  ///
  /// In en, this message translates to:
  /// **'E-mail set'**
  String get pfHlSignedIn;

  /// No description provided for @pfHlNoSignIn.
  ///
  /// In en, this message translates to:
  /// **'Not set up'**
  String get pfHlNoSignIn;

  /// No description provided for @pfOverdueOf.
  ///
  /// In en, this message translates to:
  /// **'Overdue {amount}'**
  String pfOverdueOf(String amount);

  /// No description provided for @pfLessonsUsed.
  ///
  /// In en, this message translates to:
  /// **'{used} of {lessons}'**
  String pfLessonsUsed(String lessons, String used);

  /// No description provided for @pfLessonsLeft.
  ///
  /// In en, this message translates to:
  /// **'{n} left'**
  String pfLessonsLeft(int n);

  /// No description provided for @pfStateOpen.
  ///
  /// In en, this message translates to:
  /// **'Active'**
  String get pfStateOpen;

  /// No description provided for @pfStateGrace.
  ///
  /// In en, this message translates to:
  /// **'Grace period'**
  String get pfStateGrace;

  /// No description provided for @pfStateLocked.
  ///
  /// In en, this message translates to:
  /// **'Locked subscription'**
  String get pfStateLocked;

  /// No description provided for @pfEditDates.
  ///
  /// In en, this message translates to:
  /// **'Birth and joining dates'**
  String get pfEditDates;

  /// No description provided for @pfBirthDate.
  ///
  /// In en, this message translates to:
  /// **'Birth date'**
  String get pfBirthDate;

  /// No description provided for @pfJoinedOn.
  ///
  /// In en, this message translates to:
  /// **'Joined on'**
  String get pfJoinedOn;

  /// No description provided for @pfPickDate.
  ///
  /// In en, this message translates to:
  /// **'Choose a date'**
  String get pfPickDate;

  /// No description provided for @pfClearDate.
  ///
  /// In en, this message translates to:
  /// **'Clear'**
  String get pfClearDate;

  /// No description provided for @pfTimeZone.
  ///
  /// In en, this message translates to:
  /// **'Time zone'**
  String get pfTimeZone;

  /// No description provided for @pfZoneEstimate.
  ///
  /// In en, this message translates to:
  /// **'≈ {city} time (from location)'**
  String pfZoneEstimate(String city);

  /// No description provided for @pfZoneHint.
  ///
  /// In en, this message translates to:
  /// **'Location: {country} · App clock: {city}'**
  String pfZoneHint(String city, String country);

  /// No description provided for @pfAddChild.
  ///
  /// In en, this message translates to:
  /// **'Add child'**
  String get pfAddChild;

  /// No description provided for @pfChildName.
  ///
  /// In en, this message translates to:
  /// **'Child\'s name'**
  String get pfChildName;

  /// No description provided for @pfTeacher.
  ///
  /// In en, this message translates to:
  /// **'Teacher'**
  String get pfTeacher;

  /// No description provided for @pfNoTeacher.
  ///
  /// In en, this message translates to:
  /// **'No teacher yet'**
  String get pfNoTeacher;

  /// No description provided for @pfAge.
  ///
  /// In en, this message translates to:
  /// **'Age'**
  String get pfAge;

  /// No description provided for @pfOrigin.
  ///
  /// In en, this message translates to:
  /// **'Arab or not'**
  String get pfOrigin;

  /// No description provided for @pfOriginArab.
  ///
  /// In en, this message translates to:
  /// **'Arab'**
  String get pfOriginArab;

  /// No description provided for @pfOriginNonArab.
  ///
  /// In en, this message translates to:
  /// **'Non-Arab'**
  String get pfOriginNonArab;

  /// No description provided for @pfCourse.
  ///
  /// In en, this message translates to:
  /// **'Course'**
  String get pfCourse;

  /// No description provided for @pfSchedule.
  ///
  /// In en, this message translates to:
  /// **'Weekly times'**
  String get pfSchedule;

  /// No description provided for @pfAddTime.
  ///
  /// In en, this message translates to:
  /// **'Add a time'**
  String get pfAddTime;

  /// No description provided for @pfWeekday.
  ///
  /// In en, this message translates to:
  /// **'Day'**
  String get pfWeekday;

  /// No description provided for @pfTimeOfDay.
  ///
  /// In en, this message translates to:
  /// **'Time'**
  String get pfTimeOfDay;

  /// No description provided for @pfDuration.
  ///
  /// In en, this message translates to:
  /// **'Lesson length (minutes)'**
  String get pfDuration;

  /// No description provided for @pfCarried.
  ///
  /// In en, this message translates to:
  /// **'Package carried over'**
  String get pfCarried;

  /// No description provided for @pfCarriedTotal.
  ///
  /// In en, this message translates to:
  /// **'Total lessons'**
  String get pfCarriedTotal;

  /// No description provided for @pfCarriedDone.
  ///
  /// In en, this message translates to:
  /// **'Completed lessons'**
  String get pfCarriedDone;

  /// No description provided for @pfConfirmTwin.
  ///
  /// In en, this message translates to:
  /// **'It is another child with the same name'**
  String get pfConfirmTwin;

  /// No description provided for @pfConfirmOver.
  ///
  /// In en, this message translates to:
  /// **'Confirm completed lessons above the package'**
  String get pfConfirmOver;

  /// No description provided for @pfAddedDone.
  ///
  /// In en, this message translates to:
  /// **'Added.'**
  String get pfAddedDone;

  /// No description provided for @pfNeedsSupervisorHint.
  ///
  /// In en, this message translates to:
  /// **'A supervisor still needs to be chosen for this family.'**
  String get pfNeedsSupervisorHint;

  /// No description provided for @pfTimesNotSet.
  ///
  /// In en, this message translates to:
  /// **'Some times could not be set'**
  String get pfTimesNotSet;

  /// No description provided for @pfValid.
  ///
  /// In en, this message translates to:
  /// **'Enter a valid date.'**
  String get pfValid;

  /// PD-82 payroll (المرتبات) for management: prTitleNotAvailable
  ///
  /// In en, this message translates to:
  /// **'Payroll is not available to you.'**
  String get prTitleNotAvailable;

  /// PD-82 payroll (المرتبات) for management: prNotAvailableBody
  ///
  /// In en, this message translates to:
  /// **'Payroll is not open for this account. Nothing is shown here.'**
  String get prNotAvailableBody;

  /// PD-82 payroll (المرتبات) for management: prMonth
  ///
  /// In en, this message translates to:
  /// **'Month'**
  String get prMonth;

  /// PD-82 payroll (المرتبات) for management: prMonthPrev
  ///
  /// In en, this message translates to:
  /// **'Previous month'**
  String get prMonthPrev;

  /// PD-82 payroll (المرتبات) for management: prMonthNext
  ///
  /// In en, this message translates to:
  /// **'Next month'**
  String get prMonthNext;

  /// PD-82 payroll (المرتبات) for management: prDepts
  ///
  /// In en, this message translates to:
  /// **'Departments'**
  String get prDepts;

  /// PD-82 payroll (المرتبات) for management: prDeptTeaching
  ///
  /// In en, this message translates to:
  /// **'Teachers'**
  String get prDeptTeaching;

  /// PD-82 payroll (المرتبات) for management: prDeptSales
  ///
  /// In en, this message translates to:
  /// **'Sales'**
  String get prDeptSales;

  /// PD-82 payroll (المرتبات) for management: prDeptOperations
  ///
  /// In en, this message translates to:
  /// **'Operations'**
  String get prDeptOperations;

  /// PD-82 payroll (المرتبات) for management: prDeptSupervision
  ///
  /// In en, this message translates to:
  /// **'Teachers supervision'**
  String get prDeptSupervision;

  /// PD-82 payroll (المرتبات) for management: prDeptMarketing
  ///
  /// In en, this message translates to:
  /// **'Marketing'**
  String get prDeptMarketing;

  /// PD-82 payroll (المرتبات) for management: prViews
  ///
  /// In en, this message translates to:
  /// **'View'**
  String get prViews;

  /// PD-82 payroll (المرتبات) for management: prViewSlips
  ///
  /// In en, this message translates to:
  /// **'Payslips'**
  String get prViewSlips;

  /// PD-82 payroll (المرتبات) for management: prViewSummary
  ///
  /// In en, this message translates to:
  /// **'Summary'**
  String get prViewSummary;

  /// PD-82 payroll (المرتبات) for management: prDraft
  ///
  /// In en, this message translates to:
  /// **'Draft'**
  String get prDraft;

  /// PD-82 payroll (المرتبات) for management: prSubmittedStatus
  ///
  /// In en, this message translates to:
  /// **'With the owner'**
  String get prSubmittedStatus;

  /// PD-82 payroll (المرتبات) for management: prApprovedStatus
  ///
  /// In en, this message translates to:
  /// **'Approved'**
  String get prApprovedStatus;

  /// PD-82 payroll (المرتبات) for management: prPaidStatus
  ///
  /// In en, this message translates to:
  /// **'Paid'**
  String get prPaidStatus;

  /// PD-82 payroll (المرتبات) for management: prCounts
  ///
  /// In en, this message translates to:
  /// **'Draft {draft} · With the owner {submitted} · Approved {approved} · Paid {paid}'**
  String prCounts(String draft, String submitted, String approved, String paid);

  /// PD-82 payroll (المرتبات) for management: prLocked
  ///
  /// In en, this message translates to:
  /// **'This month is locked: nothing changes.'**
  String get prLocked;

  /// PD-82 payroll (المرتبات) for management: prEmpty
  ///
  /// In en, this message translates to:
  /// **'Nobody is set up in this department yet.'**
  String get prEmpty;

  /// PD-82 payroll (المرتبات) for management: prEmptyWeb
  ///
  /// In en, this message translates to:
  /// **'People are added to payroll on the web.'**
  String get prEmptyWeb;

  /// PD-82 payroll (المرتبات) for management: prNet
  ///
  /// In en, this message translates to:
  /// **'Net'**
  String get prNet;

  /// PD-82 payroll (المرتبات) for management: prBlocked
  ///
  /// In en, this message translates to:
  /// **'Needs setup'**
  String get prBlocked;

  /// PD-82 payroll (المرتبات) for management: prFormer
  ///
  /// In en, this message translates to:
  /// **'Deleted account'**
  String get prFormer;

  /// PD-82 payroll (المرتبات) for management: prOpenSlip
  ///
  /// In en, this message translates to:
  /// **'Open the payslip: {name}'**
  String prOpenSlip(String name);

  /// PD-82 payroll (المرتبات) for management: prSentLists
  ///
  /// In en, this message translates to:
  /// **'Sent or not yet'**
  String get prSentLists;

  /// PD-82 payroll (المرتبات) for management: prNotSent
  ///
  /// In en, this message translates to:
  /// **'Not sent'**
  String get prNotSent;

  /// PD-82 payroll (المرتبات) for management: prSent
  ///
  /// In en, this message translates to:
  /// **'Sent'**
  String get prSent;

  /// PD-82 payroll (المرتبات) for management: prSentEmpty
  ///
  /// In en, this message translates to:
  /// **'No payslip has been sent for this month yet.'**
  String get prSentEmpty;

  /// PD-82 payroll (المرتبات) for management: prAllSentEmpty
  ///
  /// In en, this message translates to:
  /// **'Every payslip of this month has been sent.'**
  String get prAllSentEmpty;

  /// PD-82 payroll (المرتبات) for management: prTeacherTypes
  ///
  /// In en, this message translates to:
  /// **'Teacher type'**
  String get prTeacherTypes;

  /// PD-82 payroll (المرتبات) for management: prTypeHourly
  ///
  /// In en, this message translates to:
  /// **'Hourly'**
  String get prTypeHourly;

  /// PD-82 payroll (المرتبات) for management: prTypePart
  ///
  /// In en, this message translates to:
  /// **'Part-time'**
  String get prTypePart;

  /// PD-82 payroll (المرتبات) for management: prTypeFull
  ///
  /// In en, this message translates to:
  /// **'Full-time'**
  String get prTypeFull;

  /// PD-82 payroll (المرتبات) for management: prTypeSetup
  ///
  /// In en, this message translates to:
  /// **'Needs setup'**
  String get prTypeSetup;

  /// PD-82 payroll (المرتبات) for management: prEmptyFilter
  ///
  /// In en, this message translates to:
  /// **'Nobody here.'**
  String get prEmptyFilter;

  /// PD-82 payroll (المرتبات) for management: prLoadFailed
  ///
  /// In en, this message translates to:
  /// **'Could not load payroll.'**
  String get prLoadFailed;

  /// PD-82 payroll (المرتبات) for management: prSubTitle
  ///
  /// In en, this message translates to:
  /// **'Hand-over to the owner'**
  String get prSubTitle;

  /// PD-82 payroll (المرتبات) for management: prSubOpen
  ///
  /// In en, this message translates to:
  /// **'Entering'**
  String get prSubOpen;

  /// PD-82 payroll (المرتبات) for management: prSubSubmitted
  ///
  /// In en, this message translates to:
  /// **'Submitted, waiting for the owner'**
  String get prSubSubmitted;

  /// PD-82 payroll (المرتبات) for management: prSubApproved
  ///
  /// In en, this message translates to:
  /// **'Approved by the owner'**
  String get prSubApproved;

  /// PD-82 payroll (المرتبات) for management: prSubmitToOwner
  ///
  /// In en, this message translates to:
  /// **'Submit to the owner'**
  String get prSubmitToOwner;

  /// PD-82 payroll (المرتبات) for management: prSubmitHint
  ///
  /// In en, this message translates to:
  /// **'Enter every KPI, bonus, deduction and advance first. After you submit, the lines are locked until the owner approves or you take it back.'**
  String get prSubmitHint;

  /// PD-82 payroll (المرتبات) for management: prWithdraw
  ///
  /// In en, this message translates to:
  /// **'Take it back'**
  String get prWithdraw;

  /// PD-82 payroll (المرتبات) for management: prSubmittedNote
  ///
  /// In en, this message translates to:
  /// **'Sent to the owner. The lines are locked; take it back to change them.'**
  String get prSubmittedNote;

  /// PD-82 payroll (المرتبات) for management: prSubmittedOwnerNote
  ///
  /// In en, this message translates to:
  /// **'Submitted by {name}. Approve the department, or return it.'**
  String prSubmittedOwnerNote(String name);

  /// PD-82 payroll (المرتبات) for management: prApproveDept
  ///
  /// In en, this message translates to:
  /// **'Approve the department'**
  String get prApproveDept;

  /// PD-82 payroll (المرتبات) for management: prDeptApproved
  ///
  /// In en, this message translates to:
  /// **'{n, plural, =1{1 payslip approved.} other{{n} payslips approved.}}'**
  String prDeptApproved(int n);

  /// PD-82 payroll (المرتبات) for management: prDeptSkipped
  ///
  /// In en, this message translates to:
  /// **'Not approved (fix, then approve one by one): {names}'**
  String prDeptSkipped(String names);

  /// PD-82 payroll (المرتبات) for management: prReturnDept
  ///
  /// In en, this message translates to:
  /// **'Return the department'**
  String get prReturnDept;

  /// PD-82 payroll (المرتبات) for management: prReturnSlip
  ///
  /// In en, this message translates to:
  /// **'Return this person'**
  String get prReturnSlip;

  /// PD-82 payroll (المرتبات) for management: prReturnDeptTitle
  ///
  /// In en, this message translates to:
  /// **'Return the department to its manager'**
  String get prReturnDeptTitle;

  /// PD-82 payroll (المرتبات) for management: prReturnSlipTitle
  ///
  /// In en, this message translates to:
  /// **'Return this payslip to the manager'**
  String get prReturnSlipTitle;

  /// PD-82 payroll (المرتبات) for management: prReturnLabel
  ///
  /// In en, this message translates to:
  /// **'Note for the manager (they will read it)'**
  String get prReturnLabel;

  /// PD-82 payroll (المرتبات) for management: prReturnConfirm
  ///
  /// In en, this message translates to:
  /// **'Return'**
  String get prReturnConfirm;

  /// PD-82 payroll (المرتبات) for management: prReturnedBanner
  ///
  /// In en, this message translates to:
  /// **'The owner returned this: {note}'**
  String prReturnedBanner(String note);

  /// PD-82 payroll (المرتبات) for management: prReturnedHint
  ///
  /// In en, this message translates to:
  /// **'Fix it and press “إرسال للمالك” again.'**
  String get prReturnedHint;

  /// PD-82 payroll (المرتبات) for management: prSlipTitle
  ///
  /// In en, this message translates to:
  /// **'Payslip'**
  String get prSlipTitle;

  /// PD-82 payroll (المرتبات) for management: prLines
  ///
  /// In en, this message translates to:
  /// **'Payslip lines'**
  String get prLines;

  /// PD-82 payroll (المرتبات) for management: prEarnings
  ///
  /// In en, this message translates to:
  /// **'Total earnings'**
  String get prEarnings;

  /// PD-82 payroll (المرتبات) for management: prDeductionsTotal
  ///
  /// In en, this message translates to:
  /// **'Total deductions'**
  String get prDeductionsTotal;

  /// PD-82 payroll (المرتبات) for management: prNetPay
  ///
  /// In en, this message translates to:
  /// **'Net pay'**
  String get prNetPay;

  /// PD-82 payroll (المرتبات) for management: prUsdNet
  ///
  /// In en, this message translates to:
  /// **'About {usd} at the rate of {rate}'**
  String prUsdNet(String usd, String rate);

  /// PD-82 payroll (المرتبات) for management: prRateLine
  ///
  /// In en, this message translates to:
  /// **'1 USD = {rate} EGP · {date} · {source}'**
  String prRateLine(String rate, String date, String source);

  /// PD-82 payroll (المرتبات) for management: prRateFrozen
  ///
  /// In en, this message translates to:
  /// **'1 USD = {rate} EGP, saved with the submission'**
  String prRateFrozen(String rate);

  /// PD-82 payroll (المرتبات) for management: prSrcAuto
  ///
  /// In en, this message translates to:
  /// **'automatic'**
  String get prSrcAuto;

  /// PD-82 payroll (المرتبات) for management: prSrcManual
  ///
  /// In en, this message translates to:
  /// **'set by the owner'**
  String get prSrcManual;

  /// PD-82 payroll (المرتبات) for management: prSrcFixed
  ///
  /// In en, this message translates to:
  /// **'fixed'**
  String get prSrcFixed;

  /// PD-82 payroll (المرتبات) for management: prApprovedOn
  ///
  /// In en, this message translates to:
  /// **'Approved {date}'**
  String prApprovedOn(String date);

  /// PD-82 payroll (المرتبات) for management: prPaidOn
  ///
  /// In en, this message translates to:
  /// **'Paid {date}'**
  String prPaidOn(String date);

  /// PD-82 payroll (المرتبات) for management: prFrozen
  ///
  /// In en, this message translates to:
  /// **'Approved: the numbers are frozen.'**
  String get prFrozen;

  /// PD-82 payroll (المرتبات) for management: prHistory
  ///
  /// In en, this message translates to:
  /// **'Approval history'**
  String get prHistory;

  /// PD-82 payroll (المرتبات) for management: prHistoryLine
  ///
  /// In en, this message translates to:
  /// **'{name}: {reason}'**
  String prHistoryLine(String name, String reason);

  /// PD-82 payroll (المرتبات) for management: prNoBase
  ///
  /// In en, this message translates to:
  /// **'No salary is set for this person yet.'**
  String get prNoBase;

  /// PD-82 payroll (المرتبات) for management: prNoRate
  ///
  /// In en, this message translates to:
  /// **'No exchange rate is known for this month.'**
  String get prNoRate;

  /// PD-82 payroll (المرتبات) for management: prTimeMissing
  ///
  /// In en, this message translates to:
  /// **'Choose full-time or part-time in the pay settings (on the web).'**
  String get prTimeMissing;

  /// PD-82 payroll (المرتبات) for management: prNegativeNet
  ///
  /// In en, this message translates to:
  /// **'The deductions are more than the earnings.'**
  String get prNegativeNet;

  /// PD-82 payroll (المرتبات) for management: prWarnNoReport
  ///
  /// In en, this message translates to:
  /// **'{n, plural, =1{1 lesson has no written report: it is not paid.} other{{n} lessons have no written report: they are not paid.}}'**
  String prWarnNoReport(int n);

  /// PD-82 payroll (المرتبات) for management: prWarnRateNotSet
  ///
  /// In en, this message translates to:
  /// **'{n, plural, =1{1 paid subscription earns a bonus but its rate is not set: it counts as 0.} other{{n} paid subscriptions earn a bonus but its rate is not set: they count as 0.}}'**
  String prWarnRateNotSet(int n);

  /// PD-82 payroll (المرتبات) for management: prWarnUnpriced
  ///
  /// In en, this message translates to:
  /// **'{n, plural, =1{1 decided deduction has no amount in the pay settings: it is not counted.} other{{n} decided deductions have no amount in the pay settings: they are not counted.}}'**
  String prWarnUnpriced(int n);

  /// PD-82 payroll (المرتبات) for management: prLineBase
  ///
  /// In en, this message translates to:
  /// **'Fixed salary'**
  String get prLineBase;

  /// PD-82 payroll (المرتبات) for management: prLineBaseCalc
  ///
  /// In en, this message translates to:
  /// **'The same every month, whatever the number of lessons'**
  String get prLineBaseCalc;

  /// PD-82 payroll (المرتبات) for management: prLineBaseOriginal
  ///
  /// In en, this message translates to:
  /// **'File salary {original}, paid in EGP'**
  String prLineBaseOriginal(String original);

  /// PD-82 payroll (المرتبات) for management: prLineHours
  ///
  /// In en, this message translates to:
  /// **'Lessons with a written report'**
  String get prLineHours;

  /// PD-82 payroll (المرتبات) for management: prLineHoursCalc
  ///
  /// In en, this message translates to:
  /// **'{rate} per hour × {hours} hours ({lessons, plural, =1{1 lesson} other{{lessons} lessons}}{trials})'**
  String prLineHoursCalc(String rate, String hours, int lessons, String trials);

  /// PD-82 payroll (المرتبات) for management: prHoursTrials
  ///
  /// In en, this message translates to:
  /// **'{n, plural, =1{, 1 subscribed trial} other{, {n} subscribed trials}}'**
  String prHoursTrials(int n);

  /// PD-82 payroll (المرتبات) for management: prLineGroupHours
  ///
  /// In en, this message translates to:
  /// **'Group hours'**
  String get prLineGroupHours;

  /// PD-82 payroll (المرتبات) for management: prGroupHoursCalc
  ///
  /// In en, this message translates to:
  /// **'{rate} per hour × {hours} hours ({lessons, plural, =1{1 group lesson} other{{lessons} group lessons}}{trials}), paid once per lesson'**
  String prGroupHoursCalc(
    String rate,
    String hours,
    int lessons,
    String trials,
  );

  /// PD-82 payroll (المرتبات) for management: prGroupHoursMixed
  ///
  /// In en, this message translates to:
  /// **'Each group at its own rate × {hours} hours ({lessons, plural, =1{1 group lesson} other{{lessons} group lessons}}{trials}), paid once per lesson'**
  String prGroupHoursMixed(String hours, int lessons, String trials);

  /// PD-82 payroll (المرتبات) for management: prTierHours
  ///
  /// In en, this message translates to:
  /// **'Hours by number of students'**
  String get prTierHours;

  /// PD-82 payroll (المرتبات) for management: prTierReason
  ///
  /// In en, this message translates to:
  /// **'{students, plural, =1{1 student} other{{students} students}}, {price} an hour'**
  String prTierReason(int students, String price);

  /// PD-82 payroll (المرتبات) for management: prTierReasonHours
  ///
  /// In en, this message translates to:
  /// **'{reason} · {hours} h · {lessons, plural, =1{1 lesson} other{{lessons} lessons}}'**
  String prTierReasonHours(String reason, String hours, int lessons);

  /// PD-82 payroll (المرتبات) for management: prLineKpi
  ///
  /// In en, this message translates to:
  /// **'KPI bonus'**
  String get prLineKpi;

  /// PD-82 payroll (المرتبات) for management: prKpiFull
  ///
  /// In en, this message translates to:
  /// **'Full-time'**
  String get prKpiFull;

  /// PD-82 payroll (المرتبات) for management: prKpiPart
  ///
  /// In en, this message translates to:
  /// **'Part-time'**
  String get prKpiPart;

  /// PD-82 payroll (المرتبات) for management: prKpiHourly
  ///
  /// In en, this message translates to:
  /// **'{rate} per hour × {hours} hours'**
  String prKpiHourly(String rate, String hours);

  /// PD-82 payroll (المرتبات) for management: prNameRequest
  ///
  /// In en, this message translates to:
  /// **'Requested by name'**
  String get prNameRequest;

  /// PD-82 payroll (المرتبات) for management: prNameRequestCalc
  ///
  /// In en, this message translates to:
  /// **'{rate} × {lessons, plural, =1{1 lesson} other{{lessons} lessons}}'**
  String prNameRequestCalc(String rate, int lessons);

  /// PD-82 payroll (المرتبات) for management: prSalesCommission
  ///
  /// In en, this message translates to:
  /// **'Sales commission (new paid subscribers)'**
  String get prSalesCommission;

  /// PD-82 payroll (المرتبات) for management: prRenewal3m
  ///
  /// In en, this message translates to:
  /// **'Renewals, 3 months'**
  String get prRenewal3m;

  /// PD-82 payroll (المرتبات) for management: prRenewal6m
  ///
  /// In en, this message translates to:
  /// **'Renewals, 6 months'**
  String get prRenewal6m;

  /// PD-82 payroll (المرتبات) for management: prCrossSell
  ///
  /// In en, this message translates to:
  /// **'Cross-sale of another course'**
  String get prCrossSell;

  /// PD-82 payroll (المرتبات) for management: prAwardCalcUsd
  ///
  /// In en, this message translates to:
  /// **'{times} × {rate} (USD {usd})'**
  String prAwardCalcUsd(String times, String rate, String usd);

  /// PD-82 payroll (المرتبات) for management: prAwardUnset
  ///
  /// In en, this message translates to:
  /// **'Counted {times}, rate not set: 0'**
  String prAwardUnset(String times);

  /// PD-82 payroll (المرتبات) for management: prBonus
  ///
  /// In en, this message translates to:
  /// **'Bonus'**
  String get prBonus;

  /// PD-82 payroll (المرتبات) for management: prDeduction
  ///
  /// In en, this message translates to:
  /// **'Deduction'**
  String get prDeduction;

  /// PD-82 payroll (المرتبات) for management: prFromDiscipline
  ///
  /// In en, this message translates to:
  /// **'From lateness & apologies'**
  String get prFromDiscipline;

  /// PD-82 payroll (المرتبات) for management: prFromFile
  ///
  /// In en, this message translates to:
  /// **'From the teacher file'**
  String get prFromFile;

  /// PD-82 payroll (المرتبات) for management: prLineAdvance
  ///
  /// In en, this message translates to:
  /// **'Advance installment'**
  String get prLineAdvance;

  /// PD-82 payroll (المرتبات) for management: prAdvanceSummary
  ///
  /// In en, this message translates to:
  /// **'Advance {amount}, taken {taken}, remaining {remaining}'**
  String prAdvanceSummary(String amount, String taken, String remaining);

  /// PD-82 payroll (المرتبات) for management: prItemCalc
  ///
  /// In en, this message translates to:
  /// **'{times} × {unit}{conv}'**
  String prItemCalc(String times, String unit, String conv);

  /// PD-82 payroll (المرتبات) for management: prConvTo
  ///
  /// In en, this message translates to:
  /// **' = {egp}'**
  String prConvTo(String egp);

  /// PD-82 payroll (المرتبات) for management: prOriginalAmount
  ///
  /// In en, this message translates to:
  /// **'{original} = {egp}'**
  String prOriginalAmount(String original, String egp);

  /// PD-82 payroll (المرتبات) for management: prKpiAdded
  ///
  /// In en, this message translates to:
  /// **'KPIs were added'**
  String get prKpiAdded;

  /// PD-82 payroll (المرتبات) for management: prGrantAdded
  ///
  /// In en, this message translates to:
  /// **'A grant was added'**
  String get prGrantAdded;

  /// PD-82 payroll (المرتبات) for management: prInputs
  ///
  /// In en, this message translates to:
  /// **'Inputs'**
  String get prInputs;

  /// PD-82 payroll (المرتبات) for management: prKpiHit
  ///
  /// In en, this message translates to:
  /// **'KPI achieved this month'**
  String get prKpiHit;

  /// PD-82 payroll (المرتبات) for management: prKpiHint
  ///
  /// In en, this message translates to:
  /// **'No absence, lateness or apology, all reports written, no complaint.'**
  String get prKpiHint;

  /// PD-82 payroll (المرتبات) for management: prCountsTitle
  ///
  /// In en, this message translates to:
  /// **'This month’s items'**
  String get prCountsTitle;

  /// PD-82 payroll (المرتبات) for management: prCountsHint
  ///
  /// In en, this message translates to:
  /// **'Type how many times each item applies. The system works out the amount and converts it to EGP.'**
  String get prCountsHint;

  /// PD-82 payroll (المرتبات) for management: prCountsEmpty
  ///
  /// In en, this message translates to:
  /// **'This department has no items yet. Items are set up on the web.'**
  String get prCountsEmpty;

  /// PD-82 payroll (المرتبات) for management: prPerUnit
  ///
  /// In en, this message translates to:
  /// **'{amount} per unit'**
  String prPerUnit(String amount);

  /// PD-82 payroll (المرتبات) for management: prCountOf
  ///
  /// In en, this message translates to:
  /// **'Count: {name}'**
  String prCountOf(String name);

  /// PD-82 payroll (المرتبات) for management: prCountMore
  ///
  /// In en, this message translates to:
  /// **'One more: {name}'**
  String prCountMore(String name);

  /// PD-82 payroll (المرتبات) for management: prCountLess
  ///
  /// In en, this message translates to:
  /// **'One less: {name}'**
  String prCountLess(String name);

  /// PD-82 payroll (المرتبات) for management: prAddLineStaff
  ///
  /// In en, this message translates to:
  /// **'A line for this person only'**
  String get prAddLineStaff;

  /// PD-82 payroll (المرتبات) for management: prAddLineTitle
  ///
  /// In en, this message translates to:
  /// **'A line for {name} only'**
  String prAddLineTitle(String name);

  /// PD-82 payroll (المرتبات) for management: prAddBonus
  ///
  /// In en, this message translates to:
  /// **'Add a bonus'**
  String get prAddBonus;

  /// PD-82 payroll (المرتبات) for management: prAddDeduction
  ///
  /// In en, this message translates to:
  /// **'Add a deduction'**
  String get prAddDeduction;

  /// PD-82 payroll (المرتبات) for management: prLineName
  ///
  /// In en, this message translates to:
  /// **'Name of the line'**
  String get prLineName;

  /// PD-82 payroll (المرتبات) for management: prLineKind
  ///
  /// In en, this message translates to:
  /// **'Type'**
  String get prLineKind;

  /// PD-82 payroll (المرتبات) for management: prKindKpi
  ///
  /// In en, this message translates to:
  /// **'KPI'**
  String get prKindKpi;

  /// PD-82 payroll (المرتبات) for management: prAmount
  ///
  /// In en, this message translates to:
  /// **'Amount'**
  String get prAmount;

  /// PD-82 payroll (المرتبات) for management: prCurrency
  ///
  /// In en, this message translates to:
  /// **'Currency'**
  String get prCurrency;

  /// PD-82 payroll (المرتبات) for management: prReason
  ///
  /// In en, this message translates to:
  /// **'Reason'**
  String get prReason;

  /// PD-82 payroll (المرتبات) for management: prAmountBad
  ///
  /// In en, this message translates to:
  /// **'Type an amount above zero with at most two decimals.'**
  String get prAmountBad;

  /// PD-82 payroll (المرتبات) for management: prRemoveLine
  ///
  /// In en, this message translates to:
  /// **'Remove: {name}'**
  String prRemoveLine(String name);

  /// PD-82 payroll (المرتبات) for management: prSave
  ///
  /// In en, this message translates to:
  /// **'Save'**
  String get prSave;

  /// PD-82 payroll (المرتبات) for management: prApprove
  ///
  /// In en, this message translates to:
  /// **'Approve'**
  String get prApprove;

  /// PD-82 payroll (المرتبات) for management: prMarkPaid
  ///
  /// In en, this message translates to:
  /// **'Mark as paid'**
  String get prMarkPaid;

  /// PD-82 payroll (المرتبات) for management: prUnapprove
  ///
  /// In en, this message translates to:
  /// **'Take the approval back'**
  String get prUnapprove;

  /// PD-82 payroll (المرتبات) for management: prUnapproveHint
  ///
  /// In en, this message translates to:
  /// **'The payslip goes back to a draft and the reason is kept in its history.'**
  String get prUnapproveHint;

  /// PD-82 payroll (المرتبات) for management: prSendWebHint
  ///
  /// In en, this message translates to:
  /// **'Sending the payslip to the person as an image is done on the web.'**
  String get prSendWebHint;

  /// PD-82 payroll (المرتبات) for management: prStatsLabel
  ///
  /// In en, this message translates to:
  /// **'This month’s lessons'**
  String get prStatsLabel;

  /// PD-82 payroll (المرتبات) for management: prStLessons
  ///
  /// In en, this message translates to:
  /// **'Lessons with reports'**
  String get prStLessons;

  /// PD-82 payroll (المرتبات) for management: prStHours
  ///
  /// In en, this message translates to:
  /// **'Hours'**
  String get prStHours;

  /// PD-82 payroll (المرتبات) for management: prStTrialYes
  ///
  /// In en, this message translates to:
  /// **'Trials subscribed'**
  String get prStTrialYes;

  /// PD-82 payroll (المرتبات) for management: prStTrialNo
  ///
  /// In en, this message translates to:
  /// **'Trials not subscribed'**
  String get prStTrialNo;

  /// PD-82 payroll (المرتبات) for management: prStAbsences
  ///
  /// In en, this message translates to:
  /// **'Absences'**
  String get prStAbsences;

  /// PD-82 payroll (المرتبات) for management: prStLateness
  ///
  /// In en, this message translates to:
  /// **'Lateness'**
  String get prStLateness;

  /// PD-82 payroll (المرتبات) for management: prStApologies
  ///
  /// In en, this message translates to:
  /// **'Apologies'**
  String get prStApologies;

  /// PD-82 payroll (المرتبات) for management: prStDeductions
  ///
  /// In en, this message translates to:
  /// **'Discipline deductions'**
  String get prStDeductions;

  /// PD-82 payroll (المرتبات) for management: prStUnpriced
  ///
  /// In en, this message translates to:
  /// **'{n, plural, =1{1 decided deduction has no amount yet, so it is not in this pay.} other{{n} decided deductions have no amount yet, so they are not in this pay.}}'**
  String prStUnpriced(int n);

  /// PD-82 payroll (المرتبات) for management: prActivityTitle
  ///
  /// In en, this message translates to:
  /// **'Who changed what'**
  String get prActivityTitle;

  /// PD-82 payroll (المرتبات) for management: prActCount
  ///
  /// In en, this message translates to:
  /// **'{name} set “{item}” from {from} to {to}'**
  String prActCount(String name, String item, String from, String to);

  /// PD-82 payroll (المرتبات) for management: prActLineAdded
  ///
  /// In en, this message translates to:
  /// **'{name} added a line: {line} ({amount})'**
  String prActLineAdded(String name, String line, String amount);

  /// PD-82 payroll (المرتبات) for management: prActLineRemoved
  ///
  /// In en, this message translates to:
  /// **'{name} removed a line: {line}'**
  String prActLineRemoved(String name, String line);

  /// PD-82 payroll (المرتبات) for management: prActBase
  ///
  /// In en, this message translates to:
  /// **'{name} changed the base salary from {from} to {to}'**
  String prActBase(String name, String from, String to);

  /// PD-82 payroll (المرتبات) for management: prActKpi
  ///
  /// In en, this message translates to:
  /// **'{name} changed the KPI tick'**
  String prActKpi(String name);

  /// PD-82 payroll (المرتبات) for management: prActSubmitted
  ///
  /// In en, this message translates to:
  /// **'{name} sent the department to the owner'**
  String prActSubmitted(String name);

  /// PD-82 payroll (المرتبات) for management: prActResubmitted
  ///
  /// In en, this message translates to:
  /// **'{name} sent it to the owner again'**
  String prActResubmitted(String name);

  /// PD-82 payroll (المرتبات) for management: prActWithdrawn
  ///
  /// In en, this message translates to:
  /// **'{name} took the department back'**
  String prActWithdrawn(String name);

  /// PD-82 payroll (المرتبات) for management: prActReturnedDept
  ///
  /// In en, this message translates to:
  /// **'{name} returned the department: {note}'**
  String prActReturnedDept(String name, String note);

  /// PD-82 payroll (المرتبات) for management: prActReturned
  ///
  /// In en, this message translates to:
  /// **'{name} returned this payslip: {note}'**
  String prActReturned(String name, String note);

  /// PD-82 payroll (المرتبات) for management: prActApproved
  ///
  /// In en, this message translates to:
  /// **'{name} approved it'**
  String prActApproved(String name);

  /// PD-82 payroll (المرتبات) for management: prActUnapproved
  ///
  /// In en, this message translates to:
  /// **'{name} took the approval back: {reason}'**
  String prActUnapproved(String name, String reason);

  /// PD-82 payroll (المرتبات) for management: prActPaid
  ///
  /// In en, this message translates to:
  /// **'{name} marked it paid'**
  String prActPaid(String name);

  /// PD-82 payroll (المرتبات) for management: prActItem
  ///
  /// In en, this message translates to:
  /// **'{name} changed the department items'**
  String prActItem(String name);

  /// PD-82 payroll (المرتبات) for management: prActOther
  ///
  /// In en, this message translates to:
  /// **'{name} changed something'**
  String prActOther(String name);

  /// PD-82 payroll (المرتبات) for management: prAdvTitle
  ///
  /// In en, this message translates to:
  /// **'Advances'**
  String get prAdvTitle;

  /// PD-82 payroll (المرتبات) for management: prAdvHint
  ///
  /// In en, this message translates to:
  /// **'An advance has an amount and a monthly installment. The installment is taken from each month’s payslip when it is approved.'**
  String get prAdvHint;

  /// PD-82 payroll (المرتبات) for management: prAdvEmpty
  ///
  /// In en, this message translates to:
  /// **'No advances.'**
  String get prAdvEmpty;

  /// PD-82 payroll (المرتبات) for management: prAdvAdd
  ///
  /// In en, this message translates to:
  /// **'Add an advance'**
  String get prAdvAdd;

  /// PD-82 payroll (المرتبات) for management: prAdvAmount
  ///
  /// In en, this message translates to:
  /// **'Advance amount'**
  String get prAdvAmount;

  /// PD-82 payroll (المرتبات) for management: prAdvInstallmentEgp
  ///
  /// In en, this message translates to:
  /// **'Monthly installment (EGP)'**
  String get prAdvInstallmentEgp;

  /// PD-82 payroll (المرتبات) for management: prAdvStartMonth
  ///
  /// In en, this message translates to:
  /// **'First month to take it (YYYY-MM)'**
  String get prAdvStartMonth;

  /// PD-82 payroll (المرتبات) for management: prAdvNote
  ///
  /// In en, this message translates to:
  /// **'Note'**
  String get prAdvNote;

  /// PD-82 payroll (المرتبات) for management: prAdvTotal
  ///
  /// In en, this message translates to:
  /// **'Still owed in advances'**
  String get prAdvTotal;

  /// PD-82 payroll (المرتبات) for management: prAdvPaidOff
  ///
  /// In en, this message translates to:
  /// **'Paid off'**
  String get prAdvPaidOff;

  /// PD-82 payroll (المرتبات) for management: prAdvInstallmentLine
  ///
  /// In en, this message translates to:
  /// **'Installment {amount} a month from {month}'**
  String prAdvInstallmentLine(String amount, String month);

  /// PD-82 payroll (المرتبات) for management: prAdvTakenIn
  ///
  /// In en, this message translates to:
  /// **'Taken in {month}: {amount}'**
  String prAdvTakenIn(String month, String amount);

  /// PD-82 payroll (المرتبات) for management: prAdvChangeInstallment
  ///
  /// In en, this message translates to:
  /// **'Change installment'**
  String get prAdvChangeInstallment;

  /// PD-82 payroll (المرتبات) for management: prAdvNeedsSalary
  ///
  /// In en, this message translates to:
  /// **'Record the employee’s salary first: an advance is taken from the payslip.'**
  String get prAdvNeedsSalary;

  /// PD-82 payroll (المرتبات) for management: prAdvDelete
  ///
  /// In en, this message translates to:
  /// **'Delete the advance'**
  String get prAdvDelete;

  /// PD-82 payroll (المرتبات) for management: prAdvAmountHint
  ///
  /// In en, this message translates to:
  /// **'Numbers with up to two decimals. The installment is not more than the advance.'**
  String get prAdvAmountHint;

  /// PD-82 payroll (المرتبات) for management: prAdvMonthBad
  ///
  /// In en, this message translates to:
  /// **'Type the month as YYYY-MM.'**
  String get prAdvMonthBad;

  /// PD-82 payroll (المرتبات) for management: prAcademyTitle
  ///
  /// In en, this message translates to:
  /// **'Academy payroll'**
  String get prAcademyTitle;

  /// PD-82 payroll (المرتبات) for management: prPeople
  ///
  /// In en, this message translates to:
  /// **'People'**
  String get prPeople;

  /// PD-82 payroll (المرتبات) for management: prTotalPayroll
  ///
  /// In en, this message translates to:
  /// **'Total payroll'**
  String get prTotalPayroll;

  /// PD-82 payroll (المرتبات) for management: prDeptTotal
  ///
  /// In en, this message translates to:
  /// **'Department payroll'**
  String get prDeptTotal;

  /// PD-82 payroll (المرتبات) for management: prBaseTotal
  ///
  /// In en, this message translates to:
  /// **'Base salaries'**
  String get prBaseTotal;

  /// PD-82 payroll (المرتبات) for management: prItemsTotal
  ///
  /// In en, this message translates to:
  /// **'Items and extra lines'**
  String get prItemsTotal;

  /// PD-82 payroll (المرتبات) for management: prOtherTotal
  ///
  /// In en, this message translates to:
  /// **'Other (awards, advances…)'**
  String get prOtherTotal;

  /// PD-82 payroll (المرتبات) for management: prItemsTitle
  ///
  /// In en, this message translates to:
  /// **'Items this month'**
  String get prItemsTitle;

  /// PD-82 payroll (المرتبات) for management: prItemsEmpty
  ///
  /// In en, this message translates to:
  /// **'This department has no items yet.'**
  String get prItemsEmpty;

  /// PD-82 payroll (المرتبات) for management: prCountWord
  ///
  /// In en, this message translates to:
  /// **'Count'**
  String get prCountWord;

  /// PD-82 payroll (المرتبات) for management: prAmountEgp
  ///
  /// In en, this message translates to:
  /// **'Amount (EGP)'**
  String get prAmountEgp;

  /// PD-82 payroll (المرتبات) for management: prAdhoc
  ///
  /// In en, this message translates to:
  /// **'One-person line'**
  String get prAdhoc;

  /// PD-82 payroll (المرتبات) for management: prHoursTitle
  ///
  /// In en, this message translates to:
  /// **'Teaching hours'**
  String get prHoursTitle;

  /// PD-82 payroll (المرتبات) for management: prHoursTaught
  ///
  /// In en, this message translates to:
  /// **'Hours taught'**
  String get prHoursTaught;

  /// PD-82 payroll (المرتبات) for management: prHoursPaid
  ///
  /// In en, this message translates to:
  /// **'Hours paid (lessons with a report)'**
  String get prHoursPaid;

  /// PD-82 payroll (المرتبات) for management: prAdvOutstanding
  ///
  /// In en, this message translates to:
  /// **'Advances still owed'**
  String get prAdvOutstanding;

  /// PD-82 payroll (المرتبات) for management: prAdvDeducted
  ///
  /// In en, this message translates to:
  /// **'Advances taken this month'**
  String get prAdvDeducted;

  /// PD-82 payroll (المرتبات) for management: prNoRateWarn
  ///
  /// In en, this message translates to:
  /// **'{n, plural, =1{1 payslip is left out of the total: no exchange rate.} other{{n} payslips are left out of the total: no exchange rate.}}'**
  String prNoRateWarn(int n);

  /// PD-82 payroll (المرتبات) for management: prByDept
  ///
  /// In en, this message translates to:
  /// **'By department'**
  String get prByDept;

  /// PD-82 payroll (المرتبات) for management: prHoursUnit
  ///
  /// In en, this message translates to:
  /// **'h'**
  String get prHoursUnit;

  /// No description provided for @mgTaskTplLessonReport.
  ///
  /// In en, this message translates to:
  /// **'Write the lesson report: {learner}, {when}'**
  String mgTaskTplLessonReport(String learner, String when);

  /// No description provided for @mgTaskTplReportCorrection.
  ///
  /// In en, this message translates to:
  /// **'Correct the lesson report: {learner}, {when}'**
  String mgTaskTplReportCorrection(String learner, String when);

  /// No description provided for @mgTaskTplLessonRuling.
  ///
  /// In en, this message translates to:
  /// **'Rule on a lesson: {learner}, {when}'**
  String mgTaskTplLessonRuling(String learner, String when);

  /// No description provided for @mgTaskTplLeaveDecision.
  ///
  /// In en, this message translates to:
  /// **'Decide on leave: {teacher}, {first} to {last}'**
  String mgTaskTplLeaveDecision(String teacher, String first, String last);

  /// No description provided for @mgTaskTplViolationDecision.
  ///
  /// In en, this message translates to:
  /// **'Decide on a violation: {teacher}'**
  String mgTaskTplViolationDecision(String teacher);

  /// No description provided for @mgTaskTplCase.
  ///
  /// In en, this message translates to:
  /// **'Escalation: {title}'**
  String mgTaskTplCase(String title);

  /// No description provided for @mgTaskTplInstalment.
  ///
  /// In en, this message translates to:
  /// **'Instalment due: {family}, {label}, {amount}'**
  String mgTaskTplInstalment(String family, String label, String amount);

  /// No description provided for @mgTaskTplPackageLow.
  ///
  /// In en, this message translates to:
  /// **'Lessons running out: {learner}, {balance} left'**
  String mgTaskTplPackageLow(String learner, String balance);

  /// No description provided for @mgTaskTplRenewalRequest.
  ///
  /// In en, this message translates to:
  /// **'Renewal requested: {learner}'**
  String mgTaskTplRenewalRequest(String learner);

  /// No description provided for @mgTaskTplReceiptReview.
  ///
  /// In en, this message translates to:
  /// **'Review a transfer receipt: {family}, {amount}'**
  String mgTaskTplReceiptReview(String family, String amount);

  /// No description provided for @mgTaskTplCheckoutFailed.
  ///
  /// In en, this message translates to:
  /// **'Card payment failed: {family}, {label}, {amount}'**
  String mgTaskTplCheckoutFailed(String family, String label, String amount);

  /// No description provided for @mgTaskTplFamilyUnsupervised.
  ///
  /// In en, this message translates to:
  /// **'Choose an Operations supervisor: {family}, {count} waiting'**
  String mgTaskTplFamilyUnsupervised(String family, String count);

  /// No description provided for @mgTaskTplTeacherSetup.
  ///
  /// In en, this message translates to:
  /// **'Finish setting up {teacher}: {count} left'**
  String mgTaskTplTeacherSetup(String teacher, String count);

  /// No description provided for @mgTaskTplNewStudentAssign.
  ///
  /// In en, this message translates to:
  /// **'Assign the new family: {prospect}, trial {when}'**
  String mgTaskTplNewStudentAssign(String prospect, String when);

  /// No description provided for @mgTaskTplNewStudentGroup.
  ///
  /// In en, this message translates to:
  /// **'Open the family group: {family}'**
  String mgTaskTplNewStudentGroup(String family);

  /// No description provided for @mgTaskTplTeacherUnsupervised.
  ///
  /// In en, this message translates to:
  /// **'Choose a supervisor for {teacher}'**
  String mgTaskTplTeacherUnsupervised(String teacher);

  /// No description provided for @mgTaskTplTrialAttendance.
  ///
  /// In en, this message translates to:
  /// **'Record attendance: {prospect}, trial {when}'**
  String mgTaskTplTrialAttendance(String prospect, String when);

  /// No description provided for @mgTaskTplTrialOutcome.
  ///
  /// In en, this message translates to:
  /// **'Record the trial outcome: {prospect}, trial {when}'**
  String mgTaskTplTrialOutcome(String prospect, String when);

  /// No description provided for @mgTaskTplCertificateAccept.
  ///
  /// In en, this message translates to:
  /// **'Decide on a suggested certificate: {name}'**
  String mgTaskTplCertificateAccept(String name);

  /// No description provided for @mgTaskTplCertificateDesign.
  ///
  /// In en, this message translates to:
  /// **'Design the certificate: {name}'**
  String mgTaskTplCertificateDesign(String name);

  /// No description provided for @mgTaskTplCertificateResubmit.
  ///
  /// In en, this message translates to:
  /// **'Revise the certificate request: {name}'**
  String mgTaskTplCertificateResubmit(String name);

  /// No description provided for @mgTaskTplCertificateReview.
  ///
  /// In en, this message translates to:
  /// **'Review the certificate design: {name}'**
  String mgTaskTplCertificateReview(String name);

  /// No description provided for @mgTaskTplCertificateSend.
  ///
  /// In en, this message translates to:
  /// **'Send the certificate: {name}'**
  String mgTaskTplCertificateSend(String name);

  /// No description provided for @mgTaskTplComplaint.
  ///
  /// In en, this message translates to:
  /// **'Resolve a complaint about {teacher}'**
  String mgTaskTplComplaint(String teacher);

  /// No description provided for @mgTaskTplFeedback.
  ///
  /// In en, this message translates to:
  /// **'Answer a parent about {teacher}: {learner}'**
  String mgTaskTplFeedback(String teacher, String learner);

  /// No description provided for @mgTaskTplScheduleChange.
  ///
  /// In en, this message translates to:
  /// **'Decide on new lesson times: {learner}'**
  String mgTaskTplScheduleChange(String learner);

  /// No description provided for @mgTaskTplMakeupOwed.
  ///
  /// In en, this message translates to:
  /// **'Make sure a lesson is made up: {learner}, {when}'**
  String mgTaskTplMakeupOwed(String learner, String when);

  /// No description provided for @mgTaskTplFamilyWithoutAccount.
  ///
  /// In en, this message translates to:
  /// **'A family has nobody who can sign in: {family}, {count} children'**
  String mgTaskTplFamilyWithoutAccount(String family, String count);

  /// No description provided for @mgTaskTplTeacherAccountDeleted.
  ///
  /// In en, this message translates to:
  /// **'A teacher deleted their account: record their departure'**
  String get mgTaskTplTeacherAccountDeleted;

  /// No description provided for @mgTaskTplTeacherDeletionRequest.
  ///
  /// In en, this message translates to:
  /// **'Close the lessons and payroll of {teacher}, who asked to delete their account'**
  String mgTaskTplTeacherDeletionRequest(String teacher);

  /// No description provided for @mgTaskTplLearnerNeedsTeacher.
  ///
  /// In en, this message translates to:
  /// **'Find a new teacher for {learner}: their teacher’s account was deleted ({count} lessons ahead to move or cancel)'**
  String mgTaskTplLearnerNeedsTeacher(String learner, String count);

  /// No description provided for @mgTaskTplErasedTeacherPayroll.
  ///
  /// In en, this message translates to:
  /// **'Payroll still open for a deleted teacher: pay what is owed (their bank details are deleted once it is settled)'**
  String get mgTaskTplErasedTeacherPayroll;

  /// No description provided for @mgTaskTplGroupAdminAbsent.
  ///
  /// In en, this message translates to:
  /// **'Add an admin to the group: {group} (the teacher and parents cannot write until then)'**
  String mgTaskTplGroupAdminAbsent(String group);

  /// No description provided for @mgTaskTplContactShieldHold.
  ///
  /// In en, this message translates to:
  /// **'A held message needs your decision'**
  String get mgTaskTplContactShieldHold;

  /// No description provided for @mgHomeDecisionsTitle.
  ///
  /// In en, this message translates to:
  /// **'Waiting for your decision'**
  String get mgHomeDecisionsTitle;

  /// No description provided for @mgHomeDecisionsEmpty.
  ///
  /// In en, this message translates to:
  /// **'Nothing is waiting for your decision.'**
  String get mgHomeDecisionsEmpty;

  /// No description provided for @mgHomePayroll.
  ///
  /// In en, this message translates to:
  /// **'Payroll sent for your approval'**
  String get mgHomePayroll;

  /// No description provided for @mgHomeHiring.
  ///
  /// In en, this message translates to:
  /// **'New staff at the last step'**
  String get mgHomeHiring;

  /// No description provided for @mgHomeUnmanaged.
  ///
  /// In en, this message translates to:
  /// **'Tasks only you can move'**
  String get mgHomeUnmanaged;

  /// No description provided for @mgHomeDecisionTasks.
  ///
  /// In en, this message translates to:
  /// **'Tasks waiting for a decision'**
  String get mgHomeDecisionTasks;

  /// No description provided for @mgHomeFamiliesTitle.
  ///
  /// In en, this message translates to:
  /// **'Families waiting for a reply'**
  String get mgHomeFamiliesTitle;

  /// No description provided for @mgHomeAll.
  ///
  /// In en, this message translates to:
  /// **'All'**
  String get mgHomeAll;

  /// No description provided for @mgHomeFamiliesEmpty.
  ///
  /// In en, this message translates to:
  /// **'No family is waiting for a reply.'**
  String get mgHomeFamiliesEmpty;

  /// No description provided for @mgHomeNoSupervisor.
  ///
  /// In en, this message translates to:
  /// **'No supervisor'**
  String get mgHomeNoSupervisor;

  /// No description provided for @mgHomeOldest.
  ///
  /// In en, this message translates to:
  /// **'Oldest: {wait}'**
  String mgHomeOldest(String wait);

  /// No description provided for @mgHomeTodayTitle.
  ///
  /// In en, this message translates to:
  /// **'Today'**
  String get mgHomeTodayTitle;

  /// No description provided for @mgHomeTileLessons.
  ///
  /// In en, this message translates to:
  /// **'Lessons today'**
  String get mgHomeTileLessons;

  /// No description provided for @mgHomeTileNoResult.
  ///
  /// In en, this message translates to:
  /// **'Lessons without a result'**
  String get mgHomeTileNoResult;

  /// No description provided for @mgHomeTileTeacherAbsent.
  ///
  /// In en, this message translates to:
  /// **'Teachers absent'**
  String get mgHomeTileTeacherAbsent;

  /// No description provided for @mgHomeTileOverdue.
  ///
  /// In en, this message translates to:
  /// **'Overdue instalments'**
  String get mgHomeTileOverdue;

  /// No description provided for @mgHomeTileReceipts.
  ///
  /// In en, this message translates to:
  /// **'Receipts waiting'**
  String get mgHomeTileReceipts;

  /// No description provided for @mgHomeTileUnsupervised.
  ///
  /// In en, this message translates to:
  /// **'Students without a supervisor'**
  String get mgHomeTileUnsupervised;

  /// No description provided for @mgHomeTileCount.
  ///
  /// In en, this message translates to:
  /// **'{label}: {count}'**
  String mgHomeTileCount(String label, String count);

  /// No description provided for @mgHomeLoadFailed.
  ///
  /// In en, this message translates to:
  /// **'Couldn\'t load this part. Try again.'**
  String get mgHomeLoadFailed;

  /// No description provided for @mgHomeWebBanner.
  ///
  /// In en, this message translates to:
  /// **'Temporary page. The app\'s own screen for this is coming.'**
  String get mgHomeWebBanner;

  /// No description provided for @mgTasksTitleDecisions.
  ///
  /// In en, this message translates to:
  /// **'Decisions'**
  String get mgTasksTitleDecisions;

  /// No description provided for @mgTasksTitleUnmanaged.
  ///
  /// In en, this message translates to:
  /// **'Only you can move'**
  String get mgTasksTitleUnmanaged;

  /// No description provided for @mgTasksTitleOverdue.
  ///
  /// In en, this message translates to:
  /// **'Overdue tasks'**
  String get mgTasksTitleOverdue;

  /// No description provided for @mgTasksTitleTeam.
  ///
  /// In en, this message translates to:
  /// **'Team tasks'**
  String get mgTasksTitleTeam;

  /// No description provided for @mgTasksTitleAll.
  ///
  /// In en, this message translates to:
  /// **'All tasks'**
  String get mgTasksTitleAll;

  /// No description provided for @mgTasksDecisionsRow.
  ///
  /// In en, this message translates to:
  /// **'Waiting for your decision'**
  String get mgTasksDecisionsRow;

  /// No description provided for @mgTasksOverdueRow.
  ///
  /// In en, this message translates to:
  /// **'Overdue'**
  String get mgTasksOverdueRow;

  /// No description provided for @mgTasksMineTitle.
  ///
  /// In en, this message translates to:
  /// **'My tasks with due dates'**
  String get mgTasksMineTitle;

  /// No description provided for @mgTasksMineEmpty.
  ///
  /// In en, this message translates to:
  /// **'You have no open tasks.'**
  String get mgTasksMineEmpty;

  /// No description provided for @mgTasksListEmpty.
  ///
  /// In en, this message translates to:
  /// **'No tasks here.'**
  String get mgTasksListEmpty;

  /// No description provided for @mgTasksMore.
  ///
  /// In en, this message translates to:
  /// **'There are more tasks than this list shows.'**
  String get mgTasksMore;

  /// No description provided for @mgTaskAssignedTo.
  ///
  /// In en, this message translates to:
  /// **'Assigned to {name}'**
  String mgTaskAssignedTo(String name);

  /// No description provided for @mgTaskUnmanagedFlag.
  ///
  /// In en, this message translates to:
  /// **'Only you can move this'**
  String get mgTaskUnmanagedFlag;

  /// No description provided for @mgTaskGoneFlag.
  ///
  /// In en, this message translates to:
  /// **'Its person has left'**
  String get mgTaskGoneFlag;

  /// No description provided for @mgTaskReturn.
  ///
  /// In en, this message translates to:
  /// **'Return with instructions'**
  String get mgTaskReturn;

  /// No description provided for @mgTaskRemove.
  ///
  /// In en, this message translates to:
  /// **'Remove'**
  String get mgTaskRemove;

  /// No description provided for @mgTaskReassign.
  ///
  /// In en, this message translates to:
  /// **'Hand on to someone else'**
  String get mgTaskReassign;

  /// No description provided for @mgTaskInstructionsLabel.
  ///
  /// In en, this message translates to:
  /// **'Instructions'**
  String get mgTaskInstructionsLabel;

  /// No description provided for @mgTaskReasonLabel.
  ///
  /// In en, this message translates to:
  /// **'Reason'**
  String get mgTaskReasonLabel;

  /// No description provided for @mgTaskChoosePerson.
  ///
  /// In en, this message translates to:
  /// **'Choose who takes it'**
  String get mgTaskChoosePerson;

  /// No description provided for @mgTaskDepartmentOf.
  ///
  /// In en, this message translates to:
  /// **'Department: {name}'**
  String mgTaskDepartmentOf(String name);

  /// No description provided for @mgTaskNobody.
  ///
  /// In en, this message translates to:
  /// **'Nobody can take it right now.'**
  String get mgTaskNobody;

  /// No description provided for @mgTaskReturned.
  ///
  /// In en, this message translates to:
  /// **'Returned.'**
  String get mgTaskReturned;

  /// No description provided for @mgTaskRemoved.
  ///
  /// In en, this message translates to:
  /// **'Removed.'**
  String get mgTaskRemoved;

  /// No description provided for @mgTaskHandedOn.
  ///
  /// In en, this message translates to:
  /// **'Handed on.'**
  String get mgTaskHandedOn;

  /// No description provided for @mgTaskNoActions.
  ///
  /// In en, this message translates to:
  /// **'Nothing can be done with this task from here.'**
  String get mgTaskNoActions;

  /// No description provided for @deptTempMark.
  ///
  /// In en, this message translates to:
  /// **'Temporary'**
  String get deptTempMark;

  /// No description provided for @deptGroupPeople.
  ///
  /// In en, this message translates to:
  /// **'People'**
  String get deptGroupPeople;

  /// No description provided for @deptGroupWork.
  ///
  /// In en, this message translates to:
  /// **'Work'**
  String get deptGroupWork;

  /// No description provided for @deptGroupMoney.
  ///
  /// In en, this message translates to:
  /// **'Money'**
  String get deptGroupMoney;

  /// No description provided for @deptEntryTeam.
  ///
  /// In en, this message translates to:
  /// **'Team and backups'**
  String get deptEntryTeam;

  /// No description provided for @deptEntryTeamSub.
  ///
  /// In en, this message translates to:
  /// **'Supervisors, their students and their backups'**
  String get deptEntryTeamSub;

  /// No description provided for @deptEntryNewStudents.
  ///
  /// In en, this message translates to:
  /// **'New students'**
  String get deptEntryNewStudents;

  /// No description provided for @deptEntryNewStudentsSub.
  ///
  /// In en, this message translates to:
  /// **'Families Sales signed up, and who takes them'**
  String get deptEntryNewStudentsSub;

  /// No description provided for @deptEntryFamilyPayments.
  ///
  /// In en, this message translates to:
  /// **'Family payments'**
  String get deptEntryFamilyPayments;

  /// No description provided for @deptEntryFamilyPaymentsSub.
  ///
  /// In en, this message translates to:
  /// **'Find a family, its instalments, record a payment'**
  String get deptEntryFamilyPaymentsSub;

  /// No description provided for @deptEntrySupervisorMonth.
  ///
  /// In en, this message translates to:
  /// **'Supervisors\' results'**
  String get deptEntrySupervisorMonth;

  /// No description provided for @deptEntrySupervisorMonthSub.
  ///
  /// In en, this message translates to:
  /// **'This month, for your supervisors'**
  String get deptEntrySupervisorMonthSub;

  /// No description provided for @deptEntryStaffApplicants.
  ///
  /// In en, this message translates to:
  /// **'Staff applicants'**
  String get deptEntryStaffApplicants;

  /// No description provided for @deptEntryStaffApplicantsSub.
  ///
  /// In en, this message translates to:
  /// **'Applicants for your department'**
  String get deptEntryStaffApplicantsSub;

  /// No description provided for @deptEntryLeads.
  ///
  /// In en, this message translates to:
  /// **'Leads'**
  String get deptEntryLeads;

  /// No description provided for @deptEntryLeadsSub.
  ///
  /// In en, this message translates to:
  /// **'Every lead by stage, and who to follow up today'**
  String get deptEntryLeadsSub;

  /// No description provided for @deptEntryTrials.
  ///
  /// In en, this message translates to:
  /// **'Trials'**
  String get deptEntryTrials;

  /// No description provided for @deptEntryTrialsSub.
  ///
  /// In en, this message translates to:
  /// **'Booked, waiting for a result, and done'**
  String get deptEntryTrialsSub;

  /// No description provided for @deptEntryTeacherFiles.
  ///
  /// In en, this message translates to:
  /// **'Teacher files'**
  String get deptEntryTeacherFiles;

  /// No description provided for @deptEntryTeacherFilesSub.
  ///
  /// In en, this message translates to:
  /// **'Every teacher, their students and open complaints'**
  String get deptEntryTeacherFilesSub;

  /// No description provided for @deptEntryTeacherRecords.
  ///
  /// In en, this message translates to:
  /// **'Teacher records'**
  String get deptEntryTeacherRecords;

  /// No description provided for @deptEntryTeacherRecordsSub.
  ///
  /// In en, this message translates to:
  /// **'Attendance, complaints and leave'**
  String get deptEntryTeacherRecordsSub;

  /// No description provided for @deptEntryTeacherSupervision.
  ///
  /// In en, this message translates to:
  /// **'Teacher follow-up'**
  String get deptEntryTeacherSupervision;

  /// No description provided for @deptEntryTeacherSupervisionSub.
  ///
  /// In en, this message translates to:
  /// **'Your teachers\' queues'**
  String get deptEntryTeacherSupervisionSub;

  /// No description provided for @deptEntryNewTeachers.
  ///
  /// In en, this message translates to:
  /// **'New teachers'**
  String get deptEntryNewTeachers;

  /// No description provided for @deptEntryNewTeachersSub.
  ///
  /// In en, this message translates to:
  /// **'Applicants, interviews and training'**
  String get deptEntryNewTeachersSub;

  /// No description provided for @deptEntryTeachersPay.
  ///
  /// In en, this message translates to:
  /// **'Teachers\' pay'**
  String get deptEntryTeachersPay;

  /// No description provided for @deptEntryTeachersPaySub.
  ///
  /// In en, this message translates to:
  /// **'Opens in Payroll'**
  String get deptEntryTeachersPaySub;

  /// No description provided for @deptTeamTitle.
  ///
  /// In en, this message translates to:
  /// **'Team and backups'**
  String get deptTeamTitle;

  /// No description provided for @deptTeamEmpty.
  ///
  /// In en, this message translates to:
  /// **'No team to show.'**
  String get deptTeamEmpty;

  /// No description provided for @deptTeamManager.
  ///
  /// In en, this message translates to:
  /// **'Manager: {name}'**
  String deptTeamManager(String name);

  /// No description provided for @deptTeamNoManager.
  ///
  /// In en, this message translates to:
  /// **'No manager assigned'**
  String get deptTeamNoManager;

  /// No description provided for @deptTeamSupervisors.
  ///
  /// In en, this message translates to:
  /// **'Supervisors'**
  String get deptTeamSupervisors;

  /// No description provided for @deptTeamBackups.
  ///
  /// In en, this message translates to:
  /// **'Backups'**
  String get deptTeamBackups;

  /// No description provided for @deptTeamBackupPosition.
  ///
  /// In en, this message translates to:
  /// **'Backup supervisor'**
  String get deptTeamBackupPosition;

  /// No description provided for @deptTeamInactive.
  ///
  /// In en, this message translates to:
  /// **'Not active'**
  String get deptTeamInactive;

  /// No description provided for @deptTeamNoBackups.
  ///
  /// In en, this message translates to:
  /// **'No backup links.'**
  String get deptTeamNoBackups;

  /// No description provided for @deptTeamCovers.
  ///
  /// In en, this message translates to:
  /// **'{backup} covers {primary}'**
  String deptTeamCovers(String backup, String primary);

  /// No description provided for @deptTeamUntil.
  ///
  /// In en, this message translates to:
  /// **'until {date}'**
  String deptTeamUntil(String date);

  /// No description provided for @deptBackupDormant.
  ///
  /// In en, this message translates to:
  /// **'Dormant'**
  String get deptBackupDormant;

  /// No description provided for @deptBackupActive.
  ///
  /// In en, this message translates to:
  /// **'Active'**
  String get deptBackupActive;

  /// No description provided for @deptBackupExpired.
  ///
  /// In en, this message translates to:
  /// **'Expired'**
  String get deptBackupExpired;

  /// No description provided for @deptBackupDeactivated.
  ///
  /// In en, this message translates to:
  /// **'Deactivated'**
  String get deptBackupDeactivated;

  /// No description provided for @deptBackupEnded.
  ///
  /// In en, this message translates to:
  /// **'Ended'**
  String get deptBackupEnded;

  /// No description provided for @deptStudentsCount.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =0{No students} =1{1 student} other{{count} students}}'**
  String deptStudentsCount(int count);

  /// No description provided for @deptNsTitle.
  ///
  /// In en, this message translates to:
  /// **'New students'**
  String get deptNsTitle;

  /// No description provided for @deptNsEmpty.
  ///
  /// In en, this message translates to:
  /// **'No new students right now.'**
  String get deptNsEmpty;

  /// No description provided for @deptNsUnassigned.
  ///
  /// In en, this message translates to:
  /// **'No supervisor yet'**
  String get deptNsUnassigned;

  /// No description provided for @deptNsSupervisor.
  ///
  /// In en, this message translates to:
  /// **'Supervisor: {name}'**
  String deptNsSupervisor(String name);

  /// No description provided for @deptNsChildren.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =0{No children} =1{1 child} other{{count} children}}'**
  String deptNsChildren(int count);

  /// No description provided for @deptNsRecordedBy.
  ///
  /// In en, this message translates to:
  /// **'Signed up by {name}'**
  String deptNsRecordedBy(String name);

  /// No description provided for @deptNsParent.
  ///
  /// In en, this message translates to:
  /// **'Parent'**
  String get deptNsParent;

  /// No description provided for @deptNsCall.
  ///
  /// In en, this message translates to:
  /// **'Call'**
  String get deptNsCall;

  /// No description provided for @deptNsTeacher.
  ///
  /// In en, this message translates to:
  /// **'Teacher: {name}'**
  String deptNsTeacher(String name);

  /// No description provided for @deptNsSubjects.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 subject} other{{count} subjects}}'**
  String deptNsSubjects(int count);

  /// No description provided for @deptNsSignupNotStarted.
  ///
  /// In en, this message translates to:
  /// **'Parent has not started signing up'**
  String get deptNsSignupNotStarted;

  /// No description provided for @deptNsSignupCode.
  ///
  /// In en, this message translates to:
  /// **'A sign-up code is waiting for the parent'**
  String get deptNsSignupCode;

  /// No description provided for @deptNsSignupDone.
  ///
  /// In en, this message translates to:
  /// **'Parent has signed up'**
  String get deptNsSignupDone;

  /// No description provided for @deptNsOpenGroup.
  ///
  /// In en, this message translates to:
  /// **'Open the family group'**
  String get deptNsOpenGroup;

  /// No description provided for @deptNsAssign.
  ///
  /// In en, this message translates to:
  /// **'Assign a supervisor (Admin Web, temporary)'**
  String get deptNsAssign;

  /// No description provided for @deptLeadsTitle.
  ///
  /// In en, this message translates to:
  /// **'Leads'**
  String get deptLeadsTitle;

  /// No description provided for @deptLeadsSearch.
  ///
  /// In en, this message translates to:
  /// **'Search leads'**
  String get deptLeadsSearch;

  /// No description provided for @deptLeadsAll.
  ///
  /// In en, this message translates to:
  /// **'All'**
  String get deptLeadsAll;

  /// No description provided for @deptLeadsDue.
  ///
  /// In en, this message translates to:
  /// **'Follow-up due'**
  String get deptLeadsDue;

  /// No description provided for @deptLeadsEmpty.
  ///
  /// In en, this message translates to:
  /// **'No leads here.'**
  String get deptLeadsEmpty;

  /// No description provided for @deptLeadsTruncated.
  ///
  /// In en, this message translates to:
  /// **'Showing the first 50. Search to narrow them.'**
  String get deptLeadsTruncated;

  /// No description provided for @deptStageNew_lead.
  ///
  /// In en, this message translates to:
  /// **'New lead'**
  String get deptStageNew_lead;

  /// No description provided for @deptStageContacted.
  ///
  /// In en, this message translates to:
  /// **'Contacted'**
  String get deptStageContacted;

  /// No description provided for @deptStageTrial_booked.
  ///
  /// In en, this message translates to:
  /// **'Trial booked'**
  String get deptStageTrial_booked;

  /// No description provided for @deptStageTrial_completed.
  ///
  /// In en, this message translates to:
  /// **'Trial completed'**
  String get deptStageTrial_completed;

  /// No description provided for @deptStageConverted.
  ///
  /// In en, this message translates to:
  /// **'Converted'**
  String get deptStageConverted;

  /// No description provided for @deptStageLost.
  ///
  /// In en, this message translates to:
  /// **'Lost'**
  String get deptStageLost;

  /// No description provided for @deptLeadOwner.
  ///
  /// In en, this message translates to:
  /// **'Owner: {name}'**
  String deptLeadOwner(String name);

  /// No description provided for @deptLeadFollowUp.
  ///
  /// In en, this message translates to:
  /// **'Follow-up: {date}'**
  String deptLeadFollowUp(String date);

  /// No description provided for @deptLeadLastContact.
  ///
  /// In en, this message translates to:
  /// **'Last contact: {date}'**
  String deptLeadLastContact(String date);

  /// No description provided for @deptLeadNote.
  ///
  /// In en, this message translates to:
  /// **'Note'**
  String get deptLeadNote;

  /// No description provided for @deptLeadTrial.
  ///
  /// In en, this message translates to:
  /// **'Trial: {when}'**
  String deptLeadTrial(String when);

  /// No description provided for @deptLeadPhone.
  ///
  /// In en, this message translates to:
  /// **'Phone'**
  String get deptLeadPhone;

  /// No description provided for @deptLeadWhatsapp.
  ///
  /// In en, this message translates to:
  /// **'WhatsApp'**
  String get deptLeadWhatsapp;

  /// No description provided for @deptLeadEmail.
  ///
  /// In en, this message translates to:
  /// **'Email'**
  String get deptLeadEmail;

  /// No description provided for @deptLeadMarkContacted.
  ///
  /// In en, this message translates to:
  /// **'I contacted them'**
  String get deptLeadMarkContacted;

  /// No description provided for @deptLeadContactedDone.
  ///
  /// In en, this message translates to:
  /// **'Saved.'**
  String get deptLeadContactedDone;

  /// No description provided for @deptLeadConvert.
  ///
  /// In en, this message translates to:
  /// **'Turn into a family'**
  String get deptLeadConvert;

  /// No description provided for @deptLeadConvertIntake.
  ///
  /// In en, this message translates to:
  /// **'Operations must enter the family first.'**
  String get deptLeadConvertIntake;

  /// No description provided for @deptLeadConvertAwaiting.
  ///
  /// In en, this message translates to:
  /// **'Subscribed after the trial; waiting for Operations to enrol the family.'**
  String get deptLeadConvertAwaiting;

  /// No description provided for @deptLeadOpenFamily.
  ///
  /// In en, this message translates to:
  /// **'Open the family'**
  String get deptLeadOpenFamily;

  /// No description provided for @deptLeadNoContact.
  ///
  /// In en, this message translates to:
  /// **'No contact details saved.'**
  String get deptLeadNoContact;

  /// No description provided for @deptTrialsTitle.
  ///
  /// In en, this message translates to:
  /// **'Trials'**
  String get deptTrialsTitle;

  /// No description provided for @deptTrialsEmpty.
  ///
  /// In en, this message translates to:
  /// **'No trials in this period.'**
  String get deptTrialsEmpty;

  /// No description provided for @deptTrialUpcoming.
  ///
  /// In en, this message translates to:
  /// **'Upcoming'**
  String get deptTrialUpcoming;

  /// No description provided for @deptTrialAwaiting.
  ///
  /// In en, this message translates to:
  /// **'Needs an outcome'**
  String get deptTrialAwaiting;

  /// No description provided for @deptTrialNoShow.
  ///
  /// In en, this message translates to:
  /// **'Did not attend'**
  String get deptTrialNoShow;

  /// No description provided for @deptTrialSubscribed.
  ///
  /// In en, this message translates to:
  /// **'Subscribed'**
  String get deptTrialSubscribed;

  /// No description provided for @deptTrialNotSubscribed.
  ///
  /// In en, this message translates to:
  /// **'Did not subscribe'**
  String get deptTrialNotSubscribed;

  /// No description provided for @deptTrialCancelled.
  ///
  /// In en, this message translates to:
  /// **'Did not take place'**
  String get deptTrialCancelled;

  /// No description provided for @deptTrialWith.
  ///
  /// In en, this message translates to:
  /// **'With {teacher}'**
  String deptTrialWith(String teacher);

  /// No description provided for @deptTrialDuration.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 minute} other{{count} minutes}}'**
  String deptTrialDuration(int count);

  /// No description provided for @deptTrialCovered.
  ///
  /// In en, this message translates to:
  /// **'Covered: {text}'**
  String deptTrialCovered(String text);

  /// No description provided for @deptTrialOpenSchedule.
  ///
  /// In en, this message translates to:
  /// **'Open the schedule'**
  String get deptTrialOpenSchedule;

  /// No description provided for @deptTrialOpenWeb.
  ///
  /// In en, this message translates to:
  /// **'Record or change it (Admin Web, temporary)'**
  String get deptTrialOpenWeb;

  /// No description provided for @deptTfTitle.
  ///
  /// In en, this message translates to:
  /// **'Teacher files'**
  String get deptTfTitle;

  /// No description provided for @deptTfEmpty.
  ///
  /// In en, this message translates to:
  /// **'No teachers to show.'**
  String get deptTfEmpty;

  /// No description provided for @deptTfInactive.
  ///
  /// In en, this message translates to:
  /// **'Not active'**
  String get deptTfInactive;

  /// No description provided for @deptTfComplaints.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =0{No open complaints} =1{1 open complaint} other{{count} open complaints}}'**
  String deptTfComplaints(int count);

  /// No description provided for @deptTfSetup.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =0{Set-up complete} =1{1 set-up step missing} other{{count} set-up steps missing}}'**
  String deptTfSetup(int count);

  /// No description provided for @deptTfAwayLeave.
  ///
  /// In en, this message translates to:
  /// **'On leave until {date}'**
  String deptTfAwayLeave(String date);

  /// No description provided for @deptTfAwaySuspended.
  ///
  /// In en, this message translates to:
  /// **'Suspended until {date}'**
  String deptTfAwaySuspended(String date);

  /// No description provided for @deptTfAwayDayOff.
  ///
  /// In en, this message translates to:
  /// **'Day off until {date}'**
  String deptTfAwayDayOff(String date);

  /// No description provided for @deptTfOpenFile.
  ///
  /// In en, this message translates to:
  /// **'Open the full file (Admin Web, temporary)'**
  String get deptTfOpenFile;

  /// No description provided for @deptTfOpenRecords.
  ///
  /// In en, this message translates to:
  /// **'Attendance and complaints (Admin Web, temporary)'**
  String get deptTfOpenRecords;

  /// No description provided for @deptTfOpenPay.
  ///
  /// In en, this message translates to:
  /// **'Pay is in Payroll'**
  String get deptTfOpenPay;

  /// No description provided for @deptTfOpenSchedule.
  ///
  /// In en, this message translates to:
  /// **'Open the schedule'**
  String get deptTfOpenSchedule;

  /// No description provided for @deptWebTitle.
  ///
  /// In en, this message translates to:
  /// **'Temporary page'**
  String get deptWebTitle;

  /// No description provided for @mgsTitle.
  ///
  /// In en, this message translates to:
  /// **'Schedule'**
  String get mgsTitle;

  /// No description provided for @mgsRange.
  ///
  /// In en, this message translates to:
  /// **'Choose a date'**
  String get mgsRange;

  /// No description provided for @mgsToday.
  ///
  /// In en, this message translates to:
  /// **'Today'**
  String get mgsToday;

  /// No description provided for @mgsPrevious.
  ///
  /// In en, this message translates to:
  /// **'Previous'**
  String get mgsPrevious;

  /// No description provided for @mgsNext.
  ///
  /// In en, this message translates to:
  /// **'Next'**
  String get mgsNext;

  /// No description provided for @mgsDate.
  ///
  /// In en, this message translates to:
  /// **'Date'**
  String get mgsDate;

  /// No description provided for @mgsViewLabel.
  ///
  /// In en, this message translates to:
  /// **'View'**
  String get mgsViewLabel;

  /// No description provided for @mgsTeacher.
  ///
  /// In en, this message translates to:
  /// **'Teacher'**
  String get mgsTeacher;

  /// No description provided for @mgsNoTeachers.
  ///
  /// In en, this message translates to:
  /// **'No teacher matches these filters.'**
  String get mgsNoTeachers;

  /// No description provided for @mgsNoTeachersHint.
  ///
  /// In en, this message translates to:
  /// **'Clear a filter to see the others.'**
  String get mgsNoTeachersHint;

  /// No description provided for @mgsFilters.
  ///
  /// In en, this message translates to:
  /// **'Filters'**
  String get mgsFilters;

  /// No description provided for @mgsMoreFilters.
  ///
  /// In en, this message translates to:
  /// **'More filters'**
  String get mgsMoreFilters;

  /// No description provided for @mgsWeekStartsOn.
  ///
  /// In en, this message translates to:
  /// **'Week starts on'**
  String get mgsWeekStartsOn;

  /// No description provided for @mgsClearAll.
  ///
  /// In en, this message translates to:
  /// **'Clear all'**
  String get mgsClearAll;

  /// No description provided for @mgsSearch.
  ///
  /// In en, this message translates to:
  /// **'Search'**
  String get mgsSearch;

  /// No description provided for @mgsNoOptions.
  ///
  /// In en, this message translates to:
  /// **'Nothing to choose'**
  String get mgsNoOptions;

  /// No description provided for @mgsFTeacher.
  ///
  /// In en, this message translates to:
  /// **'Teacher'**
  String get mgsFTeacher;

  /// No description provided for @mgsFCategory.
  ///
  /// In en, this message translates to:
  /// **'Category'**
  String get mgsFCategory;

  /// No description provided for @mgsFSupervisor.
  ///
  /// In en, this message translates to:
  /// **'Supervisor'**
  String get mgsFSupervisor;

  /// No description provided for @mgsFStudent.
  ///
  /// In en, this message translates to:
  /// **'Student'**
  String get mgsFStudent;

  /// No description provided for @mgsFStatus.
  ///
  /// In en, this message translates to:
  /// **'Status'**
  String get mgsFStatus;

  /// No description provided for @mgsFKind.
  ///
  /// In en, this message translates to:
  /// **'Lesson type'**
  String get mgsFKind;

  /// No description provided for @mgsFDays.
  ///
  /// In en, this message translates to:
  /// **'Days'**
  String get mgsFDays;

  /// No description provided for @mgsFHours.
  ///
  /// In en, this message translates to:
  /// **'Hours'**
  String get mgsFHours;

  /// No description provided for @mgsFUtilization.
  ///
  /// In en, this message translates to:
  /// **'Shift used'**
  String get mgsFUtilization;

  /// No description provided for @mgsFEmpty.
  ///
  /// In en, this message translates to:
  /// **'Empty time'**
  String get mgsFEmpty;

  /// No description provided for @mgsNoSupervisor.
  ///
  /// In en, this message translates to:
  /// **'No supervisor'**
  String get mgsNoSupervisor;

  /// No description provided for @mgsFrom.
  ///
  /// In en, this message translates to:
  /// **'From'**
  String get mgsFrom;

  /// No description provided for @mgsTo.
  ///
  /// In en, this message translates to:
  /// **'To'**
  String get mgsTo;

  /// No description provided for @mgsAny.
  ///
  /// In en, this message translates to:
  /// **'Any'**
  String get mgsAny;

  /// No description provided for @mgsEmptyAtLeast.
  ///
  /// In en, this message translates to:
  /// **'At least {h} h empty'**
  String mgsEmptyAtLeast(String h);

  /// No description provided for @mgsOnlyMatching.
  ///
  /// In en, this message translates to:
  /// **'Only teachers with matching lessons'**
  String get mgsOnlyMatching;

  /// No description provided for @mgsLt50.
  ///
  /// In en, this message translates to:
  /// **'Under 50%'**
  String get mgsLt50;

  /// No description provided for @mgsTo80.
  ///
  /// In en, this message translates to:
  /// **'50–80%'**
  String get mgsTo80;

  /// No description provided for @mgsGte80.
  ///
  /// In en, this message translates to:
  /// **'80% or more'**
  String get mgsGte80;

  /// No description provided for @mgsMineDefault.
  ///
  /// In en, this message translates to:
  /// **'Showing your students. Clear the supervisor filter to see everyone\'s.'**
  String get mgsMineDefault;

  /// No description provided for @mgsStatsLabel.
  ///
  /// In en, this message translates to:
  /// **'Figures for this view'**
  String get mgsStatsLabel;

  /// No description provided for @mgsTeachingHours.
  ///
  /// In en, this message translates to:
  /// **'Booked hours'**
  String get mgsTeachingHours;

  /// No description provided for @mgsHeldSoFar.
  ///
  /// In en, this message translates to:
  /// **'{h} held'**
  String mgsHeldSoFar(String h);

  /// No description provided for @mgsStudents.
  ///
  /// In en, this message translates to:
  /// **'Students'**
  String get mgsStudents;

  /// No description provided for @mgsStudentsHint.
  ///
  /// In en, this message translates to:
  /// **'+{trial} trial · {paused} paused'**
  String mgsStudentsHint(String trial, String paused);

  /// No description provided for @mgsTrialCount.
  ///
  /// In en, this message translates to:
  /// **'+{n} trial'**
  String mgsTrialCount(String n);

  /// No description provided for @mgsPausedCount.
  ///
  /// In en, this message translates to:
  /// **'{n} paused'**
  String mgsPausedCount(String n);

  /// No description provided for @mgsUtilization.
  ///
  /// In en, this message translates to:
  /// **'Shift used'**
  String get mgsUtilization;

  /// No description provided for @mgsUtilizationHint.
  ///
  /// In en, this message translates to:
  /// **'{booked} of {base} shift hours'**
  String mgsUtilizationHint(String booked, String base);

  /// No description provided for @mgsEmptyHours.
  ///
  /// In en, this message translates to:
  /// **'Empty in shift'**
  String get mgsEmptyHours;

  /// No description provided for @mgsOutsideHours.
  ///
  /// In en, this message translates to:
  /// **'Outside the shift'**
  String get mgsOutsideHours;

  /// No description provided for @mgsLeaveHours.
  ///
  /// In en, this message translates to:
  /// **'Leave'**
  String get mgsLeaveHours;

  /// No description provided for @mgsPausedHours.
  ///
  /// In en, this message translates to:
  /// **'Paused'**
  String get mgsPausedHours;

  /// No description provided for @mgsFreeHours.
  ///
  /// In en, this message translates to:
  /// **'Free (hourly)'**
  String get mgsFreeHours;

  /// No description provided for @mgsCapacityNote.
  ///
  /// In en, this message translates to:
  /// **'Shift, empty and leave count every lesson of the teachers shown; booked hours and students count only the matching lessons.'**
  String get mgsCapacityNote;

  /// No description provided for @mgsByTeacher.
  ///
  /// In en, this message translates to:
  /// **'Figures by teacher'**
  String get mgsByTeacher;

  /// No description provided for @mgsHoursPeriod.
  ///
  /// In en, this message translates to:
  /// **'Period'**
  String get mgsHoursPeriod;

  /// No description provided for @mgsColTotal.
  ///
  /// In en, this message translates to:
  /// **'All teachers'**
  String get mgsColTotal;

  /// No description provided for @mgsColShift.
  ///
  /// In en, this message translates to:
  /// **'Shift'**
  String get mgsColShift;

  /// No description provided for @mgsColBooked.
  ///
  /// In en, this message translates to:
  /// **'Booked'**
  String get mgsColBooked;

  /// No description provided for @mgsColUsed.
  ///
  /// In en, this message translates to:
  /// **'Used'**
  String get mgsColUsed;

  /// No description provided for @mgsColRemaining.
  ///
  /// In en, this message translates to:
  /// **'Empty'**
  String get mgsColRemaining;

  /// No description provided for @mgsColOutside.
  ///
  /// In en, this message translates to:
  /// **'Outside'**
  String get mgsColOutside;

  /// No description provided for @mgsColLeave.
  ///
  /// In en, this message translates to:
  /// **'Leave'**
  String get mgsColLeave;

  /// No description provided for @mgsHours.
  ///
  /// In en, this message translates to:
  /// **'{h} h'**
  String mgsHours(String h);

  /// No description provided for @mgsDash.
  ///
  /// In en, this message translates to:
  /// **'—'**
  String get mgsDash;

  /// No description provided for @mgsViewStudents.
  ///
  /// In en, this message translates to:
  /// **'Students'**
  String get mgsViewStudents;

  /// No description provided for @mgsSearchPlaceholder.
  ///
  /// In en, this message translates to:
  /// **'Search teacher, student or family'**
  String get mgsSearchPlaceholder;

  /// No description provided for @mgsSearchTeacher.
  ///
  /// In en, this message translates to:
  /// **'Teacher'**
  String get mgsSearchTeacher;

  /// No description provided for @mgsSearchStudent.
  ///
  /// In en, this message translates to:
  /// **'Student'**
  String get mgsSearchStudent;

  /// No description provided for @mgsSearchFamily.
  ///
  /// In en, this message translates to:
  /// **'Family'**
  String get mgsSearchFamily;

  /// No description provided for @mgsSearchNone.
  ///
  /// In en, this message translates to:
  /// **'No match'**
  String get mgsSearchNone;

  /// No description provided for @mgsSavedViews.
  ///
  /// In en, this message translates to:
  /// **'Saved filters'**
  String get mgsSavedViews;

  /// No description provided for @mgsSavedViewsHint.
  ///
  /// In en, this message translates to:
  /// **'Save the current filter under a name and come back to it in one tap.'**
  String get mgsSavedViewsHint;

  /// No description provided for @mgsShowAllN.
  ///
  /// In en, this message translates to:
  /// **'Show all {n}'**
  String mgsShowAllN(String n);

  /// No description provided for @mgsWeekDays.
  ///
  /// In en, this message translates to:
  /// **'Days of the week'**
  String get mgsWeekDays;

  /// No description provided for @mgsShowFewer.
  ///
  /// In en, this message translates to:
  /// **'Show fewer'**
  String get mgsShowFewer;

  /// No description provided for @mgsViewAll.
  ///
  /// In en, this message translates to:
  /// **'Everyone, today'**
  String get mgsViewAll;

  /// No description provided for @mgsViewMine.
  ///
  /// In en, this message translates to:
  /// **'My students today'**
  String get mgsViewMine;

  /// No description provided for @mgsViewSave.
  ///
  /// In en, this message translates to:
  /// **'Save filter'**
  String get mgsViewSave;

  /// No description provided for @mgsViewDelete.
  ///
  /// In en, this message translates to:
  /// **'Delete saved filter'**
  String get mgsViewDelete;

  /// No description provided for @mgsViewNamePlaceholder.
  ///
  /// In en, this message translates to:
  /// **'Name this filter'**
  String get mgsViewNamePlaceholder;

  /// No description provided for @mgsFiltersButton.
  ///
  /// In en, this message translates to:
  /// **'Filters'**
  String get mgsFiltersButton;

  /// No description provided for @mgsDone.
  ///
  /// In en, this message translates to:
  /// **'Done'**
  String get mgsDone;

  /// No description provided for @mgsGroupLesson.
  ///
  /// In en, this message translates to:
  /// **'Group lesson'**
  String get mgsGroupLesson;

  /// No description provided for @mgsLegendGroup.
  ///
  /// In en, this message translates to:
  /// **'Group or course lesson (one block for all its students)'**
  String get mgsLegendGroup;

  /// No description provided for @mgsStudentClash.
  ///
  /// In en, this message translates to:
  /// **'A student of this group has another lesson at the same time.'**
  String get mgsStudentClash;

  /// No description provided for @mgsAvailableSlot.
  ///
  /// In en, this message translates to:
  /// **'Available, no student'**
  String get mgsAvailableSlot;

  /// No description provided for @mgsOnLeave.
  ///
  /// In en, this message translates to:
  /// **'On leave'**
  String get mgsOnLeave;

  /// No description provided for @mgsNoLessonsDay.
  ///
  /// In en, this message translates to:
  /// **'No lessons'**
  String get mgsNoLessonsDay;

  /// No description provided for @mgsDayTotals.
  ///
  /// In en, this message translates to:
  /// **'Lessons: {lessons}, empty: {empty}'**
  String mgsDayTotals(String lessons, String empty);

  /// No description provided for @mgsAllTeachers.
  ///
  /// In en, this message translates to:
  /// **'All teachers'**
  String get mgsAllTeachers;

  /// No description provided for @mgsLegend.
  ///
  /// In en, this message translates to:
  /// **'Legend'**
  String get mgsLegend;

  /// No description provided for @mgsLegendButton.
  ///
  /// In en, this message translates to:
  /// **'What the shapes mean'**
  String get mgsLegendButton;

  /// No description provided for @mgsLegendLessons.
  ///
  /// In en, this message translates to:
  /// **'Lessons'**
  String get mgsLegendLessons;

  /// No description provided for @mgsLegendLane.
  ///
  /// In en, this message translates to:
  /// **'A teacher\'s day'**
  String get mgsLegendLane;

  /// No description provided for @mgsScheduled.
  ///
  /// In en, this message translates to:
  /// **'Booked'**
  String get mgsScheduled;

  /// No description provided for @mgsPastLesson.
  ///
  /// In en, this message translates to:
  /// **'Already over'**
  String get mgsPastLesson;

  /// No description provided for @mgsNotHappening.
  ///
  /// In en, this message translates to:
  /// **'Moved away or called off'**
  String get mgsNotHappening;

  /// No description provided for @mgsClash.
  ///
  /// In en, this message translates to:
  /// **'Two lessons at once'**
  String get mgsClash;

  /// No description provided for @mgsNeedsSubstitute.
  ///
  /// In en, this message translates to:
  /// **'Teacher on leave: needs a substitute'**
  String get mgsNeedsSubstitute;

  /// No description provided for @mgsNowLine.
  ///
  /// In en, this message translates to:
  /// **'Now'**
  String get mgsNowLine;

  /// No description provided for @mgsSupervisorsLegend.
  ///
  /// In en, this message translates to:
  /// **'Supervisors'**
  String get mgsSupervisorsLegend;

  /// No description provided for @mgsSupervisorsFilter.
  ///
  /// In en, this message translates to:
  /// **'Supervisors'**
  String get mgsSupervisorsFilter;

  /// No description provided for @mgsSupervisorsHint.
  ///
  /// In en, this message translates to:
  /// **'Choose one to show only their students.'**
  String get mgsSupervisorsHint;

  /// No description provided for @mgsOffHours.
  ///
  /// In en, this message translates to:
  /// **'Outside working hours (no lessons expected)'**
  String get mgsOffHours;

  /// No description provided for @mgsHourlyBooked.
  ///
  /// In en, this message translates to:
  /// **'{h} h booked'**
  String mgsHourlyBooked(String h);

  /// No description provided for @mgsBookedOf.
  ///
  /// In en, this message translates to:
  /// **'{booked} of {base} h'**
  String mgsBookedOf(String booked, String base);

  /// No description provided for @mgsStatusLegend.
  ///
  /// In en, this message translates to:
  /// **'Status'**
  String get mgsStatusLegend;

  /// No description provided for @mgsNoColor.
  ///
  /// In en, this message translates to:
  /// **'No color yet'**
  String get mgsNoColor;

  /// No description provided for @mgsEmptySlot.
  ///
  /// In en, this message translates to:
  /// **'Available time without a student'**
  String get mgsEmptySlot;

  /// No description provided for @mgsOutsideShift.
  ///
  /// In en, this message translates to:
  /// **'Outside working hours'**
  String get mgsOutsideShift;

  /// No description provided for @mgsShiftBand.
  ///
  /// In en, this message translates to:
  /// **'Shift'**
  String get mgsShiftBand;

  /// No description provided for @mgsWorkBand.
  ///
  /// In en, this message translates to:
  /// **'Working hours'**
  String get mgsWorkBand;

  /// No description provided for @mgsLeaveBand.
  ///
  /// In en, this message translates to:
  /// **'Leave'**
  String get mgsLeaveBand;

  /// No description provided for @mgsOtherBooking.
  ///
  /// In en, this message translates to:
  /// **'Other booking'**
  String get mgsOtherBooking;

  /// No description provided for @mgsBooked.
  ///
  /// In en, this message translates to:
  /// **'Booked'**
  String get mgsBooked;

  /// No description provided for @mgsOutsideMark.
  ///
  /// In en, this message translates to:
  /// **'outside working hours'**
  String get mgsOutsideMark;

  /// No description provided for @mgsLessonTitle.
  ///
  /// In en, this message translates to:
  /// **'Lesson'**
  String get mgsLessonTitle;

  /// No description provided for @mgsWhen.
  ///
  /// In en, this message translates to:
  /// **'When'**
  String get mgsWhen;

  /// No description provided for @mgsStudent.
  ///
  /// In en, this message translates to:
  /// **'Student'**
  String get mgsStudent;

  /// No description provided for @mgsStatus.
  ///
  /// In en, this message translates to:
  /// **'Status'**
  String get mgsStatus;

  /// No description provided for @mgsOutcome.
  ///
  /// In en, this message translates to:
  /// **'Outcome'**
  String get mgsOutcome;

  /// No description provided for @mgsOpenStudent.
  ///
  /// In en, this message translates to:
  /// **'Open student profile'**
  String get mgsOpenStudent;

  /// No description provided for @mgsAnonymousLesson.
  ///
  /// In en, this message translates to:
  /// **'Another supervisor\'s student'**
  String get mgsAnonymousLesson;

  /// No description provided for @mgsMovedHere.
  ///
  /// In en, this message translates to:
  /// **'Moved to this time'**
  String get mgsMovedHere;

  /// No description provided for @mgsPaymentHold.
  ///
  /// In en, this message translates to:
  /// **'Suspended until the family pays'**
  String get mgsPaymentHold;

  /// No description provided for @mgsClose.
  ///
  /// In en, this message translates to:
  /// **'Close'**
  String get mgsClose;

  /// No description provided for @mgsMoveThisLesson.
  ///
  /// In en, this message translates to:
  /// **'Move this lesson only'**
  String get mgsMoveThisLesson;

  /// No description provided for @mgsChangeWeekly.
  ///
  /// In en, this message translates to:
  /// **'Change weekly times from now on'**
  String get mgsChangeWeekly;

  /// No description provided for @mgsReturning.
  ///
  /// In en, this message translates to:
  /// **'Returning'**
  String get mgsReturning;

  /// No description provided for @mgsReturningNote.
  ///
  /// In en, this message translates to:
  /// **'First lesson after the pause'**
  String get mgsReturningNote;

  /// No description provided for @mgsFreeWord.
  ///
  /// In en, this message translates to:
  /// **'Free'**
  String get mgsFreeWord;

  /// No description provided for @mgsFreeOf.
  ///
  /// In en, this message translates to:
  /// **'Free {h}'**
  String mgsFreeOf(String h);

  /// No description provided for @mgsNoHoursWarn.
  ///
  /// In en, this message translates to:
  /// **'No working hours set: free time can\'t be shown until they are'**
  String get mgsNoHoursWarn;

  /// No description provided for @mgsLegendFree.
  ///
  /// In en, this message translates to:
  /// **'Free time inside working hours'**
  String get mgsLegendFree;

  /// No description provided for @mgsLegendClash.
  ///
  /// In en, this message translates to:
  /// **'Clash (two lessons at once)'**
  String get mgsLegendClash;

  /// No description provided for @mgsLegendSubstitute.
  ///
  /// In en, this message translates to:
  /// **'Needs a substitute teacher'**
  String get mgsLegendSubstitute;

  /// No description provided for @mgsLegendPaused.
  ///
  /// In en, this message translates to:
  /// **'Paused student (back date on it)'**
  String get mgsLegendPaused;

  /// No description provided for @mgsLegendReturning.
  ///
  /// In en, this message translates to:
  /// **'Returning: first lesson after a pause'**
  String get mgsLegendReturning;

  /// No description provided for @mgsLegendTrial.
  ///
  /// In en, this message translates to:
  /// **'Trial lesson (dashed edge)'**
  String get mgsLegendTrial;

  /// No description provided for @mgsLegendMakeup.
  ///
  /// In en, this message translates to:
  /// **'Make-up lesson'**
  String get mgsLegendMakeup;

  /// No description provided for @mgsLegendSupervisorFill.
  ///
  /// In en, this message translates to:
  /// **'Filled with its supervisor\'s colour'**
  String get mgsLegendSupervisorFill;

  /// No description provided for @mgsPauseStudent.
  ///
  /// In en, this message translates to:
  /// **'Pause student'**
  String get mgsPauseStudent;

  /// No description provided for @mgsMoveTrial.
  ///
  /// In en, this message translates to:
  /// **'Move trial'**
  String get mgsMoveTrial;

  /// No description provided for @mgsCancelTrial.
  ///
  /// In en, this message translates to:
  /// **'Cancel trial'**
  String get mgsCancelTrial;

  /// No description provided for @mgsCancelTrialFor.
  ///
  /// In en, this message translates to:
  /// **'Cancel the trial — {name}'**
  String mgsCancelTrialFor(String name);

  /// No description provided for @mgsCancelTrialReason.
  ///
  /// In en, this message translates to:
  /// **'Reason'**
  String get mgsCancelTrialReason;

  /// No description provided for @mgsCancelTrialSubmit.
  ///
  /// In en, this message translates to:
  /// **'Cancel the trial'**
  String get mgsCancelTrialSubmit;

  /// No description provided for @mgsReadOnlyNote.
  ///
  /// In en, this message translates to:
  /// **'You can view this lesson. Changes belong to the student\'s supervisor and the Teachers department.'**
  String get mgsReadOnlyNote;

  /// No description provided for @mgsPauseStudentFor.
  ///
  /// In en, this message translates to:
  /// **'Pause student: {name}'**
  String mgsPauseStudentFor(String name);

  /// No description provided for @mgsPauseFromDate.
  ///
  /// In en, this message translates to:
  /// **'From date'**
  String get mgsPauseFromDate;

  /// No description provided for @mgsPauseReturnDate.
  ///
  /// In en, this message translates to:
  /// **'Return date (first day back)'**
  String get mgsPauseReturnDate;

  /// No description provided for @mgsPauseNoteOptional.
  ///
  /// In en, this message translates to:
  /// **'Note (optional)'**
  String get mgsPauseNoteOptional;

  /// No description provided for @mgsPauseReasonLabel.
  ///
  /// In en, this message translates to:
  /// **'Reason'**
  String get mgsPauseReasonLabel;

  /// No description provided for @mgsPauseHint.
  ///
  /// In en, this message translates to:
  /// **'Lessons from the start date up to the return date are paused. The first lesson on or after the return date is marked Returning.'**
  String get mgsPauseHint;

  /// No description provided for @mgsPauseSubmit.
  ///
  /// In en, this message translates to:
  /// **'Pause'**
  String get mgsPauseSubmit;

  /// No description provided for @mgsReturnNow.
  ///
  /// In en, this message translates to:
  /// **'Return now'**
  String get mgsReturnNow;

  /// No description provided for @mgsReturnNowFor.
  ///
  /// In en, this message translates to:
  /// **'Return now: {name}'**
  String mgsReturnNowFor(String name);

  /// No description provided for @mgsReturnNowHint.
  ///
  /// In en, this message translates to:
  /// **'The pause ends today and the paused lessons from today on are put back. This is recorded in the audit log.'**
  String get mgsReturnNowHint;

  /// No description provided for @mgsReturnNowSubmit.
  ///
  /// In en, this message translates to:
  /// **'Return now'**
  String get mgsReturnNowSubmit;

  /// No description provided for @mgsBackOn.
  ///
  /// In en, this message translates to:
  /// **'Back {date}'**
  String mgsBackOn(String date);

  /// No description provided for @mgsPausedNow.
  ///
  /// In en, this message translates to:
  /// **'Paused until {date}'**
  String mgsPausedNow(String date);

  /// No description provided for @mgsPausedUntil.
  ///
  /// In en, this message translates to:
  /// **'Paused until {date}'**
  String mgsPausedUntil(String date);

  /// No description provided for @mgsPausedNoReturn.
  ///
  /// In en, this message translates to:
  /// **'Paused'**
  String get mgsPausedNoReturn;

  /// No description provided for @mgsPauseLabel.
  ///
  /// In en, this message translates to:
  /// **'Pause'**
  String get mgsPauseLabel;

  /// No description provided for @mgsPauseNote.
  ///
  /// In en, this message translates to:
  /// **'Pause note'**
  String get mgsPauseNote;

  /// No description provided for @mgsFindButton.
  ///
  /// In en, this message translates to:
  /// **'Find free teacher'**
  String get mgsFindButton;

  /// No description provided for @mgsFindTitle.
  ///
  /// In en, this message translates to:
  /// **'Find a free teacher'**
  String get mgsFindTitle;

  /// No description provided for @mgsFindDays.
  ///
  /// In en, this message translates to:
  /// **'Days'**
  String get mgsFindDays;

  /// No description provided for @mgsFindStart.
  ///
  /// In en, this message translates to:
  /// **'Start time'**
  String get mgsFindStart;

  /// No description provided for @mgsFindLength.
  ///
  /// In en, this message translates to:
  /// **'Lesson length (minutes)'**
  String get mgsFindLength;

  /// No description provided for @mgsFindMinutes.
  ///
  /// In en, this message translates to:
  /// **'{n} min'**
  String mgsFindMinutes(String n);

  /// No description provided for @mgsFindGo.
  ///
  /// In en, this message translates to:
  /// **'Find teachers'**
  String get mgsFindGo;

  /// No description provided for @mgsFindAll.
  ///
  /// In en, this message translates to:
  /// **'Free on all the chosen days'**
  String get mgsFindAll;

  /// No description provided for @mgsFindSome.
  ///
  /// In en, this message translates to:
  /// **'Free on some of the days'**
  String get mgsFindSome;

  /// No description provided for @mgsFindNone.
  ///
  /// In en, this message translates to:
  /// **'No teacher is free at that time on any of those days.'**
  String get mgsFindNone;

  /// No description provided for @mgsFindNoneAll.
  ///
  /// In en, this message translates to:
  /// **'No teacher is free on all the days.'**
  String get mgsFindNoneAll;

  /// No description provided for @mgsFindLeave.
  ///
  /// In en, this message translates to:
  /// **'On leave: {days}'**
  String mgsFindLeave(String days);

  /// No description provided for @mgsFindBusy.
  ///
  /// In en, this message translates to:
  /// **'Not free: {days}'**
  String mgsFindBusy(String days);

  /// No description provided for @mgsFindMost.
  ///
  /// In en, this message translates to:
  /// **'free {n} of {total} times'**
  String mgsFindMost(String n, String total);

  /// No description provided for @mgsFindOpen.
  ///
  /// In en, this message translates to:
  /// **'Open calendar'**
  String get mgsFindOpen;

  /// No description provided for @mgsFindWindow.
  ///
  /// In en, this message translates to:
  /// **'Every week for the next {weeks} weeks, from {from}. Free means inside working hours with no lesson or pause over the time; leave is only noted.'**
  String mgsFindWindow(String weeks, String from);

  /// No description provided for @mgsOpenDesk.
  ///
  /// In en, this message translates to:
  /// **'Open Teachers\' schedules'**
  String get mgsOpenDesk;

  /// No description provided for @mgsOpenLesson.
  ///
  /// In en, this message translates to:
  /// **'Open the lesson'**
  String get mgsOpenLesson;

  /// No description provided for @mgsReviewLesson.
  ///
  /// In en, this message translates to:
  /// **'Review the lesson'**
  String get mgsReviewLesson;

  /// No description provided for @mgsReviewLessons.
  ///
  /// In en, this message translates to:
  /// **'Review the lessons'**
  String get mgsReviewLessons;

  /// No description provided for @mgsChangeTeacher.
  ///
  /// In en, this message translates to:
  /// **'Open Teachers\' schedules'**
  String get mgsChangeTeacher;

  /// No description provided for @mgsChangeTeacherHint.
  ///
  /// In en, this message translates to:
  /// **'In the Teachers\' schedules desk, where a student\'s teacher is changed'**
  String get mgsChangeTeacherHint;

  /// No description provided for @mgsOpenWeek.
  ///
  /// In en, this message translates to:
  /// **'Open this week'**
  String get mgsOpenWeek;

  /// No description provided for @mgsWithoutTeacher.
  ///
  /// In en, this message translates to:
  /// **'{n} without a teacher'**
  String mgsWithoutTeacher(String n);

  /// No description provided for @mgsOutsideDays.
  ///
  /// In en, this message translates to:
  /// **'After hours, {n} days'**
  String mgsOutsideDays(String n);

  /// No description provided for @mgsNoColorLesson.
  ///
  /// In en, this message translates to:
  /// **'Booked, supervisor has no colour'**
  String get mgsNoColorLesson;

  /// No description provided for @mgsHeatLess.
  ///
  /// In en, this message translates to:
  /// **'Less free time'**
  String get mgsHeatLess;

  /// No description provided for @mgsHeatMore.
  ///
  /// In en, this message translates to:
  /// **'More free time'**
  String get mgsHeatMore;

  /// No description provided for @mgsShowOnGrid.
  ///
  /// In en, this message translates to:
  /// **'Show on the schedule'**
  String get mgsShowOnGrid;

  /// No description provided for @mgsAttnTitle.
  ///
  /// In en, this message translates to:
  /// **'Needs your attention'**
  String get mgsAttnTitle;

  /// No description provided for @mgsAttnNone.
  ///
  /// In en, this message translates to:
  /// **'Nothing needs you here'**
  String get mgsAttnNone;

  /// No description provided for @mgsAttnNoneHint.
  ///
  /// In en, this message translates to:
  /// **'Two lessons at once, a teacher on leave with lessons, a lesson suspended for payment or booked outside working hours will appear here.'**
  String get mgsAttnNoneHint;

  /// No description provided for @mgsAttnFold.
  ///
  /// In en, this message translates to:
  /// **'Hide what needs attention'**
  String get mgsAttnFold;

  /// No description provided for @mgsAttnOpen.
  ///
  /// In en, this message translates to:
  /// **'Show what needs attention'**
  String get mgsAttnOpen;

  /// No description provided for @mgsAttnConflict.
  ///
  /// In en, this message translates to:
  /// **'{teacher} has two lessons at {time}: {a} and {b}.'**
  String mgsAttnConflict(String teacher, String time, String a, String b);

  /// No description provided for @mgsAttnConflictMany.
  ///
  /// In en, this message translates to:
  /// **'{teacher} has {n} lessons at once from {time}.'**
  String mgsAttnConflictMany(String teacher, String n, String time);

  /// No description provided for @mgsAttnStudentClash.
  ///
  /// In en, this message translates to:
  /// **'A student of {group} (with {teacher}, {time}) has another lesson at the same time.'**
  String mgsAttnStudentClash(String group, String teacher, String time);

  /// No description provided for @mgsAttnAbsent.
  ///
  /// In en, this message translates to:
  /// **'{teacher} is on leave with {n} that need a substitute, the first at {time}.'**
  String mgsAttnAbsent(String teacher, String n, String time);

  /// No description provided for @mgsAttnPayment.
  ///
  /// In en, this message translates to:
  /// **'The lesson of {student} with {teacher} at {time} is suspended until the family pays.'**
  String mgsAttnPayment(String student, String teacher, String time);

  /// No description provided for @mgsAttnConflictAt.
  ///
  /// In en, this message translates to:
  /// **'{teacher} has two lessons at {time}, one with another supervisor\'s student.'**
  String mgsAttnConflictAt(String teacher, String time);

  /// No description provided for @mgsAttnMonth.
  ///
  /// In en, this message translates to:
  /// **'Open a week or a day to see clashes, teachers on leave with lessons and payment holds.'**
  String get mgsAttnMonth;

  /// No description provided for @mgsEarlier.
  ///
  /// In en, this message translates to:
  /// **'Earlier hours'**
  String get mgsEarlier;

  /// No description provided for @mgsLater.
  ///
  /// In en, this message translates to:
  /// **'Later hours'**
  String get mgsLater;

  /// No description provided for @mgsPastLessons.
  ///
  /// In en, this message translates to:
  /// **'Show {n} already over'**
  String mgsPastLessons(String n);

  /// No description provided for @mgsAttnOutside.
  ///
  /// In en, this message translates to:
  /// **'{teacher} has {n} outside working hours, the first at {time}.'**
  String mgsAttnOutside(String teacher, String n, String time);

  /// No description provided for @mgsAttnOutsideOne.
  ///
  /// In en, this message translates to:
  /// **'{teacher} has a lesson outside working hours at {time}.'**
  String mgsAttnOutsideOne(String teacher, String time);

  /// No description provided for @mgsAttnAbsentOne.
  ///
  /// In en, this message translates to:
  /// **'{teacher} is on leave with a lesson at {time} that needs a substitute.'**
  String mgsAttnAbsentOne(String teacher, String time);

  /// No description provided for @mgsOfHours.
  ///
  /// In en, this message translates to:
  /// **'/ {base} h'**
  String mgsOfHours(String base);

  /// No description provided for @mgsNoWorkingHours.
  ///
  /// In en, this message translates to:
  /// **'No working hours'**
  String get mgsNoWorkingHours;

  /// No description provided for @mgsMarkConflict.
  ///
  /// In en, this message translates to:
  /// **'Clash'**
  String get mgsMarkConflict;

  /// No description provided for @mgsMarkAbsent.
  ///
  /// In en, this message translates to:
  /// **'Leave'**
  String get mgsMarkAbsent;

  /// No description provided for @mgsMarkPayment.
  ///
  /// In en, this message translates to:
  /// **'On hold'**
  String get mgsMarkPayment;

  /// No description provided for @mgsMarkOutside.
  ///
  /// In en, this message translates to:
  /// **'After hours'**
  String get mgsMarkOutside;

  /// No description provided for @mgsTodayMark.
  ///
  /// In en, this message translates to:
  /// **'Today'**
  String get mgsTodayMark;

  /// No description provided for @mgsBoardLabel.
  ///
  /// In en, this message translates to:
  /// **'Day board: teachers by time'**
  String get mgsBoardLabel;

  /// No description provided for @mgsBoardTools.
  ///
  /// In en, this message translates to:
  /// **'Board tools'**
  String get mgsBoardTools;

  /// No description provided for @mgsBoardCorner.
  ///
  /// In en, this message translates to:
  /// **'Teacher'**
  String get mgsBoardCorner;

  /// No description provided for @mgsStudentsBoardLabel.
  ///
  /// In en, this message translates to:
  /// **'Students board: students by time'**
  String get mgsStudentsBoardLabel;

  /// No description provided for @mgsStudentsBoardCorner.
  ///
  /// In en, this message translates to:
  /// **'Student'**
  String get mgsStudentsBoardCorner;

  /// No description provided for @mgsNoStudents.
  ///
  /// In en, this message translates to:
  /// **'No student matches these filters.'**
  String get mgsNoStudents;

  /// No description provided for @mgsStudentLessonWith.
  ///
  /// In en, this message translates to:
  /// **'{name} with {teacher}'**
  String mgsStudentLessonWith(String name, String teacher);

  /// No description provided for @mgsBoardCount.
  ///
  /// In en, this message translates to:
  /// **'Lessons'**
  String get mgsBoardCount;

  /// No description provided for @mgsBoardCountAt.
  ///
  /// In en, this message translates to:
  /// **'Lessons at {time}: {n}'**
  String mgsBoardCountAt(String time, String n);

  /// No description provided for @mgsBoardCountNone.
  ///
  /// In en, this message translates to:
  /// **'No lessons at {time}'**
  String mgsBoardCountNone(String time);

  /// No description provided for @mgsBoardCountTitle.
  ///
  /// In en, this message translates to:
  /// **'Lessons at {time}'**
  String mgsBoardCountTitle(String time);

  /// No description provided for @mgsHideEmpty.
  ///
  /// In en, this message translates to:
  /// **'Hide teachers with no lessons'**
  String get mgsHideEmpty;

  /// No description provided for @mgsHideEmptyShort.
  ///
  /// In en, this message translates to:
  /// **'Hide empty'**
  String get mgsHideEmptyShort;

  /// No description provided for @mgsZoom.
  ///
  /// In en, this message translates to:
  /// **'Zoom'**
  String get mgsZoom;

  /// No description provided for @mgsZoomCompact.
  ///
  /// In en, this message translates to:
  /// **'Compact'**
  String get mgsZoomCompact;

  /// No description provided for @mgsZoomDetailed.
  ///
  /// In en, this message translates to:
  /// **'Detailed'**
  String get mgsZoomDetailed;

  /// No description provided for @mgsDaySummary.
  ///
  /// In en, this message translates to:
  /// **'Day summary'**
  String get mgsDaySummary;

  /// No description provided for @mgsSummaryTitleDay.
  ///
  /// In en, this message translates to:
  /// **'Day summary'**
  String get mgsSummaryTitleDay;

  /// No description provided for @mgsSummaryTitleRange.
  ///
  /// In en, this message translates to:
  /// **'Summary of the range'**
  String get mgsSummaryTitleRange;

  /// No description provided for @mgsSumLessons.
  ///
  /// In en, this message translates to:
  /// **'Lessons'**
  String get mgsSumLessons;

  /// No description provided for @mgsSumHours.
  ///
  /// In en, this message translates to:
  /// **'Scheduled hours'**
  String get mgsSumHours;

  /// No description provided for @mgsSumDelivered.
  ///
  /// In en, this message translates to:
  /// **'Hours actually given'**
  String get mgsSumDelivered;

  /// No description provided for @mgsSumDeliveredHint.
  ///
  /// In en, this message translates to:
  /// **'Scheduled hours less apologies, absences and cancellations.'**
  String get mgsSumDeliveredHint;

  /// No description provided for @mgsSumHoursUnit.
  ///
  /// In en, this message translates to:
  /// **'{n} h'**
  String mgsSumHoursUnit(String n);

  /// No description provided for @mgsSumStates.
  ///
  /// In en, this message translates to:
  /// **'Lessons by state'**
  String get mgsSumStates;

  /// No description provided for @mgsSumStateActive.
  ///
  /// In en, this message translates to:
  /// **'Scheduled'**
  String get mgsSumStateActive;

  /// No description provided for @mgsSumMakeup.
  ///
  /// In en, this message translates to:
  /// **'of them make-up'**
  String get mgsSumMakeup;

  /// No description provided for @mgsSumHeldBack.
  ///
  /// In en, this message translates to:
  /// **'Paused or moved away, not counted above: {n}'**
  String mgsSumHeldBack(String n);

  /// No description provided for @mgsSumSupervisors.
  ///
  /// In en, this message translates to:
  /// **'By supervisor'**
  String get mgsSumSupervisors;

  /// No description provided for @mgsSumTeachers.
  ///
  /// In en, this message translates to:
  /// **'By teacher'**
  String get mgsSumTeachers;

  /// No description provided for @mgsSumNoSupervisor.
  ///
  /// In en, this message translates to:
  /// **'No supervisor'**
  String get mgsSumNoSupervisor;

  /// No description provided for @mgsSumShowAll.
  ///
  /// In en, this message translates to:
  /// **'Show all ({n})'**
  String mgsSumShowAll(String n);

  /// No description provided for @mgsSumShowLess.
  ///
  /// In en, this message translates to:
  /// **'Show fewer'**
  String get mgsSumShowLess;

  /// No description provided for @mgsSumBusiestFirst.
  ///
  /// In en, this message translates to:
  /// **'Busiest first'**
  String get mgsSumBusiestFirst;

  /// No description provided for @mgsSumMore.
  ///
  /// In en, this message translates to:
  /// **'Also today'**
  String get mgsSumMore;

  /// No description provided for @mgsSumPeak.
  ///
  /// In en, this message translates to:
  /// **'Busiest half hour'**
  String get mgsSumPeak;

  /// No description provided for @mgsSumPeakValue.
  ///
  /// In en, this message translates to:
  /// **'{time}, {n} at once'**
  String mgsSumPeakValue(String time, String n);

  /// No description provided for @mgsSumWorking.
  ///
  /// In en, this message translates to:
  /// **'Teachers working'**
  String get mgsSumWorking;

  /// No description provided for @mgsSumWorkingValue.
  ///
  /// In en, this message translates to:
  /// **'{n} working, {idle} with no lesson'**
  String mgsSumWorkingValue(String n, String idle);

  /// No description provided for @mgsSumPassed.
  ///
  /// In en, this message translates to:
  /// **'Lessons so far'**
  String get mgsSumPassed;

  /// No description provided for @mgsSumPassedValue.
  ///
  /// In en, this message translates to:
  /// **'{done} over, {left} still to come'**
  String mgsSumPassedValue(String done, String left);

  /// No description provided for @mgsSumEmpty.
  ///
  /// In en, this message translates to:
  /// **'No lessons in this view.'**
  String get mgsSumEmpty;

  /// No description provided for @mgsSumScope.
  ///
  /// In en, this message translates to:
  /// **'Follows the day and the filters on the page.'**
  String get mgsSumScope;

  /// No description provided for @mgsZoneLabel.
  ///
  /// In en, this message translates to:
  /// **'Time zone'**
  String get mgsZoneLabel;

  /// No description provided for @mgsZoneDisplayOnly.
  ///
  /// In en, this message translates to:
  /// **'Display only: lessons do not move'**
  String get mgsZoneDisplayOnly;

  /// No description provided for @mgsNowAt.
  ///
  /// In en, this message translates to:
  /// **'Now, {time}'**
  String mgsNowAt(String time);

  /// No description provided for @mgsAtCairo.
  ///
  /// In en, this message translates to:
  /// **'Cairo time'**
  String get mgsAtCairo;

  /// No description provided for @mgsInZone.
  ///
  /// In en, this message translates to:
  /// **'In {zone}'**
  String mgsInZone(String zone);

  /// No description provided for @mgsDayStrip.
  ///
  /// In en, this message translates to:
  /// **'Days of the week'**
  String get mgsDayStrip;

  /// No description provided for @mgsViewDay.
  ///
  /// In en, this message translates to:
  /// **'Day'**
  String get mgsViewDay;

  /// No description provided for @mgsViewWeek.
  ///
  /// In en, this message translates to:
  /// **'Week'**
  String get mgsViewWeek;

  /// No description provided for @mgsViewMonth.
  ///
  /// In en, this message translates to:
  /// **'Month'**
  String get mgsViewMonth;

  /// No description provided for @mgsGroupFullShift.
  ///
  /// In en, this message translates to:
  /// **'Full-time'**
  String get mgsGroupFullShift;

  /// No description provided for @mgsGroupPartShift.
  ///
  /// In en, this message translates to:
  /// **'Part-time'**
  String get mgsGroupPartShift;

  /// No description provided for @mgsGroupHourly.
  ///
  /// In en, this message translates to:
  /// **'Hourly'**
  String get mgsGroupHourly;

  /// No description provided for @mgsGroupUnset.
  ///
  /// In en, this message translates to:
  /// **'No working hours set'**
  String get mgsGroupUnset;

  /// No description provided for @mgsCategoryFullShift.
  ///
  /// In en, this message translates to:
  /// **'Full shift'**
  String get mgsCategoryFullShift;

  /// No description provided for @mgsCategoryPartShift.
  ///
  /// In en, this message translates to:
  /// **'Part shift'**
  String get mgsCategoryPartShift;

  /// No description provided for @mgsCategoryHourly.
  ///
  /// In en, this message translates to:
  /// **'Hourly'**
  String get mgsCategoryHourly;

  /// No description provided for @mgsCategoryUnset.
  ///
  /// In en, this message translates to:
  /// **'Not set'**
  String get mgsCategoryUnset;

  /// No description provided for @mgsStatusActive.
  ///
  /// In en, this message translates to:
  /// **'Active'**
  String get mgsStatusActive;

  /// No description provided for @mgsStatusTrial.
  ///
  /// In en, this message translates to:
  /// **'Trial'**
  String get mgsStatusTrial;

  /// No description provided for @mgsStatusPaused.
  ///
  /// In en, this message translates to:
  /// **'Temporarily paused'**
  String get mgsStatusPaused;

  /// No description provided for @mgsStatusMoved.
  ///
  /// In en, this message translates to:
  /// **'Moved away'**
  String get mgsStatusMoved;

  /// No description provided for @mgsKindRegular.
  ///
  /// In en, this message translates to:
  /// **'Regular'**
  String get mgsKindRegular;

  /// No description provided for @mgsKindMakeup.
  ///
  /// In en, this message translates to:
  /// **'Make-up'**
  String get mgsKindMakeup;

  /// No description provided for @mgsKindTrial.
  ///
  /// In en, this message translates to:
  /// **'Trial'**
  String get mgsKindTrial;

  /// No description provided for @mgsKindGroup.
  ///
  /// In en, this message translates to:
  /// **'Group lesson'**
  String get mgsKindGroup;

  /// No description provided for @mgsOutcomeHeld.
  ///
  /// In en, this message translates to:
  /// **'Held'**
  String get mgsOutcomeHeld;

  /// No description provided for @mgsOutcomeStudentApology.
  ///
  /// In en, this message translates to:
  /// **'Student apologised'**
  String get mgsOutcomeStudentApology;

  /// No description provided for @mgsOutcomeTeacherApology.
  ///
  /// In en, this message translates to:
  /// **'Teacher apologised'**
  String get mgsOutcomeTeacherApology;

  /// No description provided for @mgsOutcomeStudentNoShow.
  ///
  /// In en, this message translates to:
  /// **'Student absent'**
  String get mgsOutcomeStudentNoShow;

  /// No description provided for @mgsOutcomeTeacherNoShow.
  ///
  /// In en, this message translates to:
  /// **'Teacher absent'**
  String get mgsOutcomeTeacherNoShow;

  /// No description provided for @mgsOutcomeAdminCancelled.
  ///
  /// In en, this message translates to:
  /// **'Cancelled'**
  String get mgsOutcomeAdminCancelled;

  /// No description provided for @mgsOutcomeRescheduled.
  ///
  /// In en, this message translates to:
  /// **'Moved'**
  String get mgsOutcomeRescheduled;

  /// No description provided for @mgsOutcomeSuspended.
  ///
  /// In en, this message translates to:
  /// **'Paused'**
  String get mgsOutcomeSuspended;

  /// No description provided for @mgsWeekdayD6.
  ///
  /// In en, this message translates to:
  /// **'Saturday'**
  String get mgsWeekdayD6;

  /// No description provided for @mgsWeekdayD7.
  ///
  /// In en, this message translates to:
  /// **'Sunday'**
  String get mgsWeekdayD7;

  /// No description provided for @mgsWeekdayD1.
  ///
  /// In en, this message translates to:
  /// **'Monday'**
  String get mgsWeekdayD1;

  /// No description provided for @mgsWeekdayD2.
  ///
  /// In en, this message translates to:
  /// **'Tuesday'**
  String get mgsWeekdayD2;

  /// No description provided for @mgsWeekdayD3.
  ///
  /// In en, this message translates to:
  /// **'Wednesday'**
  String get mgsWeekdayD3;

  /// No description provided for @mgsWeekdayD4.
  ///
  /// In en, this message translates to:
  /// **'Thursday'**
  String get mgsWeekdayD4;

  /// No description provided for @mgsWeekdayD5.
  ///
  /// In en, this message translates to:
  /// **'Friday'**
  String get mgsWeekdayD5;

  /// No description provided for @mgsWeekdayShortD6.
  ///
  /// In en, this message translates to:
  /// **'Sat'**
  String get mgsWeekdayShortD6;

  /// No description provided for @mgsWeekdayShortD7.
  ///
  /// In en, this message translates to:
  /// **'Sun'**
  String get mgsWeekdayShortD7;

  /// No description provided for @mgsWeekdayShortD1.
  ///
  /// In en, this message translates to:
  /// **'Mon'**
  String get mgsWeekdayShortD1;

  /// No description provided for @mgsWeekdayShortD2.
  ///
  /// In en, this message translates to:
  /// **'Tue'**
  String get mgsWeekdayShortD2;

  /// No description provided for @mgsWeekdayShortD3.
  ///
  /// In en, this message translates to:
  /// **'Wed'**
  String get mgsWeekdayShortD3;

  /// No description provided for @mgsWeekdayShortD4.
  ///
  /// In en, this message translates to:
  /// **'Thu'**
  String get mgsWeekdayShortD4;

  /// No description provided for @mgsWeekdayShortD5.
  ///
  /// In en, this message translates to:
  /// **'Fri'**
  String get mgsWeekdayShortD5;

  /// No description provided for @mgsZoneCairo.
  ///
  /// In en, this message translates to:
  /// **'Cairo'**
  String get mgsZoneCairo;

  /// No description provided for @mgsZoneDubai.
  ///
  /// In en, this message translates to:
  /// **'UAE'**
  String get mgsZoneDubai;

  /// No description provided for @mgsZoneRiyadh.
  ///
  /// In en, this message translates to:
  /// **'Saudi Arabia'**
  String get mgsZoneRiyadh;

  /// No description provided for @mgsZoneQatar.
  ///
  /// In en, this message translates to:
  /// **'Qatar'**
  String get mgsZoneQatar;

  /// No description provided for @mgsZoneLondon.
  ///
  /// In en, this message translates to:
  /// **'UK'**
  String get mgsZoneLondon;

  /// No description provided for @mgsZoneNewYork.
  ///
  /// In en, this message translates to:
  /// **'US Eastern'**
  String get mgsZoneNewYork;

  /// No description provided for @mgsZoneChicago.
  ///
  /// In en, this message translates to:
  /// **'US Central'**
  String get mgsZoneChicago;

  /// No description provided for @mgsZoneLosAngeles.
  ///
  /// In en, this message translates to:
  /// **'US Pacific'**
  String get mgsZoneLosAngeles;

  /// No description provided for @mgsLessonsCount.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 lesson} other{{count} lessons}}'**
  String mgsLessonsCount(int count);

  /// No description provided for @mgsStudentsCount.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 student} other{{count} students}}'**
  String mgsStudentsCount(int count);

  /// No description provided for @mgaMove.
  ///
  /// In en, this message translates to:
  /// **'Move this lesson only'**
  String get mgaMove;

  /// No description provided for @mgaMoveTitle.
  ///
  /// In en, this message translates to:
  /// **'Move: {name}'**
  String mgaMoveTitle(String name);

  /// No description provided for @mgaMoveHint.
  ///
  /// In en, this message translates to:
  /// **'Only this lesson moves; weekly times stay. It is not an apology and counts against nobody.'**
  String get mgaMoveHint;

  /// No description provided for @mgaMoveSave.
  ///
  /// In en, this message translates to:
  /// **'Move the lesson'**
  String get mgaMoveSave;

  /// No description provided for @mgaMoveSummary.
  ///
  /// In en, this message translates to:
  /// **'{from} → {to}'**
  String mgaMoveSummary(String from, String to);

  /// No description provided for @mgaChooseTime.
  ///
  /// In en, this message translates to:
  /// **'Choose a free time.'**
  String get mgaChooseTime;

  /// No description provided for @mgaJustTaken.
  ///
  /// In en, this message translates to:
  /// **'That time was just taken. The free times were refreshed: pick another.'**
  String get mgaJustTaken;

  /// No description provided for @mgaLeaveDayNote.
  ///
  /// In en, this message translates to:
  /// **'The teacher is on leave this day.'**
  String get mgaLeaveDayNote;

  /// No description provided for @mgaRefusalStarted.
  ///
  /// In en, this message translates to:
  /// **'This lesson has started; it can no longer be moved.'**
  String get mgaRefusalStarted;

  /// No description provided for @mgaRefusalNotMovable.
  ///
  /// In en, this message translates to:
  /// **'This lesson cannot be moved (it is closed, cancelled or already moved).'**
  String get mgaRefusalNotMovable;

  /// No description provided for @mgaRefusalFamilyMoved.
  ///
  /// In en, this message translates to:
  /// **'The family has already moved this lesson once.'**
  String get mgaRefusalFamilyMoved;

  /// No description provided for @mgaRefusalFamilyLimit.
  ///
  /// In en, this message translates to:
  /// **'The family has used this month\'s moves.'**
  String get mgaRefusalFamilyLimit;

  /// No description provided for @mgaRefusalTooLate.
  ///
  /// In en, this message translates to:
  /// **'Too close to the start to move.'**
  String get mgaRefusalTooLate;

  /// No description provided for @mgaCancelLesson.
  ///
  /// In en, this message translates to:
  /// **'Cancel lesson'**
  String get mgaCancelLesson;

  /// No description provided for @mgaCancelTitle.
  ///
  /// In en, this message translates to:
  /// **'Cancel the lesson: {name}'**
  String mgaCancelTitle(String name);

  /// No description provided for @mgaCancelSubmit.
  ///
  /// In en, this message translates to:
  /// **'Cancel the lesson'**
  String get mgaCancelSubmit;

  /// No description provided for @mgaReason.
  ///
  /// In en, this message translates to:
  /// **'Reason'**
  String get mgaReason;

  /// No description provided for @mgaReasonRequired.
  ///
  /// In en, this message translates to:
  /// **'Write the reason.'**
  String get mgaReasonRequired;

  /// No description provided for @mgaTeacherAbsent.
  ///
  /// In en, this message translates to:
  /// **'Teacher absent'**
  String get mgaTeacherAbsent;

  /// No description provided for @mgaTeacherAbsentTitle.
  ///
  /// In en, this message translates to:
  /// **'Teacher absent: {name}'**
  String mgaTeacherAbsentTitle(String name);

  /// No description provided for @mgaTeacherAbsentSubmit.
  ///
  /// In en, this message translates to:
  /// **'Record the teacher\'s absence'**
  String get mgaTeacherAbsentSubmit;

  /// No description provided for @mgaNote.
  ///
  /// In en, this message translates to:
  /// **'Note'**
  String get mgaNote;

  /// No description provided for @mgaNoteRequired.
  ///
  /// In en, this message translates to:
  /// **'Write a note.'**
  String get mgaNoteRequired;

  /// No description provided for @mgaMakeup.
  ///
  /// In en, this message translates to:
  /// **'Book the make-up lesson'**
  String get mgaMakeup;

  /// No description provided for @mgaDaysOff.
  ///
  /// In en, this message translates to:
  /// **'Teacher\'s leave'**
  String get mgaDaysOff;

  /// No description provided for @mgaDaysOffTitle.
  ///
  /// In en, this message translates to:
  /// **'Leave: {name}'**
  String mgaDaysOffTitle(String name);

  /// No description provided for @mgaDaysOffNone.
  ///
  /// In en, this message translates to:
  /// **'No days off are recorded.'**
  String get mgaDaysOffNone;

  /// No description provided for @mgaAddDayOff.
  ///
  /// In en, this message translates to:
  /// **'Add a day off'**
  String get mgaAddDayOff;

  /// No description provided for @mgaDayOffDay.
  ///
  /// In en, this message translates to:
  /// **'Day'**
  String get mgaDayOffDay;

  /// No description provided for @mgaDayOffReason.
  ///
  /// In en, this message translates to:
  /// **'Reason (optional)'**
  String get mgaDayOffReason;

  /// No description provided for @mgaDayOffReturn.
  ///
  /// In en, this message translates to:
  /// **'Return to work'**
  String get mgaDayOffReturn;

  /// No description provided for @mgaPauseStudent.
  ///
  /// In en, this message translates to:
  /// **'Pause student'**
  String get mgaPauseStudent;

  /// No description provided for @mgaReturnNow.
  ///
  /// In en, this message translates to:
  /// **'Return now'**
  String get mgaReturnNow;

  /// No description provided for @mgaReturnNowTitle.
  ///
  /// In en, this message translates to:
  /// **'Return now: {name}'**
  String mgaReturnNowTitle(String name);

  /// No description provided for @mgaReturnNowHint.
  ///
  /// In en, this message translates to:
  /// **'The pause ends today and the paused lessons from today on are put back. This is recorded in the audit log.'**
  String get mgaReturnNowHint;

  /// No description provided for @mgaMoveTrial.
  ///
  /// In en, this message translates to:
  /// **'Move trial'**
  String get mgaMoveTrial;

  /// No description provided for @mgaCancelTrial.
  ///
  /// In en, this message translates to:
  /// **'Cancel trial'**
  String get mgaCancelTrial;

  /// No description provided for @mgaCancelTrialTitle.
  ///
  /// In en, this message translates to:
  /// **'Cancel the trial: {name}'**
  String mgaCancelTrialTitle(String name);

  /// No description provided for @mgaCancelTrialSubmit.
  ///
  /// In en, this message translates to:
  /// **'Cancel the trial'**
  String get mgaCancelTrialSubmit;

  /// No description provided for @mgaEditTrialTitle.
  ///
  /// In en, this message translates to:
  /// **'Move the trial: {name}'**
  String mgaEditTrialTitle(String name);

  /// No description provided for @mgaNowBooked.
  ///
  /// In en, this message translates to:
  /// **'Now booked for {when}'**
  String mgaNowBooked(String when);

  /// No description provided for @mgaBookTrial.
  ///
  /// In en, this message translates to:
  /// **'Book a trial'**
  String get mgaBookTrial;

  /// No description provided for @mgaStudentName.
  ///
  /// In en, this message translates to:
  /// **'Student name'**
  String get mgaStudentName;

  /// No description provided for @mgaStudentLevel.
  ///
  /// In en, this message translates to:
  /// **'Level (optional)'**
  String get mgaStudentLevel;

  /// No description provided for @mgaAddStudent.
  ///
  /// In en, this message translates to:
  /// **'Add another student'**
  String get mgaAddStudent;

  /// No description provided for @mgaRemoveStudent.
  ///
  /// In en, this message translates to:
  /// **'Remove'**
  String get mgaRemoveStudent;

  /// No description provided for @mgaTeacher.
  ///
  /// In en, this message translates to:
  /// **'Teacher'**
  String get mgaTeacher;

  /// No description provided for @mgaLength.
  ///
  /// In en, this message translates to:
  /// **'Length (minutes)'**
  String get mgaLength;

  /// No description provided for @mgaLengthHint.
  ///
  /// In en, this message translates to:
  /// **'From 15 to 120 minutes.'**
  String get mgaLengthHint;

  /// No description provided for @mgaMissingStudent.
  ///
  /// In en, this message translates to:
  /// **'Write the student\'s name.'**
  String get mgaMissingStudent;

  /// No description provided for @mgaMissingTeacher.
  ///
  /// In en, this message translates to:
  /// **'Choose the teacher.'**
  String get mgaMissingTeacher;

  /// No description provided for @mgaMissingLength.
  ///
  /// In en, this message translates to:
  /// **'Enter a length from 15 to 120 minutes.'**
  String get mgaMissingLength;

  /// No description provided for @mgaBook.
  ///
  /// In en, this message translates to:
  /// **'Book'**
  String get mgaBook;

  /// No description provided for @mgaOtherTime.
  ///
  /// In en, this message translates to:
  /// **'Another time'**
  String get mgaOtherTime;

  /// No description provided for @mgaGroupStudents.
  ///
  /// In en, this message translates to:
  /// **'Students in this lesson'**
  String get mgaGroupStudents;

  /// No description provided for @mgaPresent.
  ///
  /// In en, this message translates to:
  /// **'Present'**
  String get mgaPresent;

  /// No description provided for @mgaAbsent.
  ///
  /// In en, this message translates to:
  /// **'Absent'**
  String get mgaAbsent;

  /// No description provided for @mgaStudentsHidden.
  ///
  /// In en, this message translates to:
  /// **'The list of students is not available to you.'**
  String get mgaStudentsHidden;

  /// No description provided for @mgaPostpone.
  ///
  /// In en, this message translates to:
  /// **'Postpone for the whole group'**
  String get mgaPostpone;

  /// No description provided for @mgaPostponeHint.
  ///
  /// In en, this message translates to:
  /// **'Nobody loses a lesson.'**
  String get mgaPostponeHint;

  /// No description provided for @mgaSubstitute.
  ///
  /// In en, this message translates to:
  /// **'Substitute teacher'**
  String get mgaSubstitute;

  /// No description provided for @mgaSubstitutePick.
  ///
  /// In en, this message translates to:
  /// **'Substitute teacher for this lesson'**
  String get mgaSubstitutePick;

  /// No description provided for @mgaSubstituteConfirm.
  ///
  /// In en, this message translates to:
  /// **'Set the substitute'**
  String get mgaSubstituteConfirm;

  /// No description provided for @mgaSubstituteSuggested.
  ///
  /// In en, this message translates to:
  /// **'Suggested: the subject\'s fixed substitute.'**
  String get mgaSubstituteSuggested;

  /// No description provided for @mgaSaving.
  ///
  /// In en, this message translates to:
  /// **'Saving…'**
  String get mgaSaving;

  /// No description provided for @mgaClose.
  ///
  /// In en, this message translates to:
  /// **'Close'**
  String get mgaClose;

  /// No description provided for @mgaNoTeachersToPick.
  ///
  /// In en, this message translates to:
  /// **'No teachers to choose from.'**
  String get mgaNoTeachersToPick;

  /// No description provided for @smTitle.
  ///
  /// In en, this message translates to:
  /// **'Student'**
  String get smTitle;

  /// No description provided for @smStudentsTitle.
  ///
  /// In en, this message translates to:
  /// **'Students'**
  String get smStudentsTitle;

  /// No description provided for @smTabOverview.
  ///
  /// In en, this message translates to:
  /// **'Overview'**
  String get smTabOverview;

  /// No description provided for @smTabSubscription.
  ///
  /// In en, this message translates to:
  /// **'Subscription'**
  String get smTabSubscription;

  /// No description provided for @smTabSchedule.
  ///
  /// In en, this message translates to:
  /// **'Weekly times'**
  String get smTabSchedule;

  /// No description provided for @smTabFamily.
  ///
  /// In en, this message translates to:
  /// **'Family'**
  String get smTabFamily;

  /// No description provided for @smLineIn.
  ///
  /// In en, this message translates to:
  /// **'Student in the {family} family'**
  String smLineIn(String family);

  /// No description provided for @smTaughtBy.
  ///
  /// In en, this message translates to:
  /// **'taught by {name}'**
  String smTaughtBy(String name);

  /// No description provided for @smNoTeacherYet.
  ///
  /// In en, this message translates to:
  /// **'No teacher yet'**
  String get smNoTeacherYet;

  /// No description provided for @smNoSchedule.
  ///
  /// In en, this message translates to:
  /// **'No regular times yet'**
  String get smNoSchedule;

  /// No description provided for @smNextLesson.
  ///
  /// In en, this message translates to:
  /// **'Next lesson'**
  String get smNextLesson;

  /// No description provided for @smLessonsLeft.
  ///
  /// In en, this message translates to:
  /// **'Lessons left'**
  String get smLessonsLeft;

  /// No description provided for @smLessonsBought.
  ///
  /// In en, this message translates to:
  /// **'Lessons bought'**
  String get smLessonsBought;

  /// No description provided for @smLessonsUsed.
  ///
  /// In en, this message translates to:
  /// **'Lessons used'**
  String get smLessonsUsed;

  /// No description provided for @smCalloutLocked.
  ///
  /// In en, this message translates to:
  /// **'Subscription locked'**
  String get smCalloutLocked;

  /// No description provided for @smCalloutGrace.
  ///
  /// In en, this message translates to:
  /// **'Lessons on grace'**
  String get smCalloutGrace;

  /// No description provided for @smSeeSubscription.
  ///
  /// In en, this message translates to:
  /// **'See the subscription'**
  String get smSeeSubscription;

  /// No description provided for @smSeeSchedule.
  ///
  /// In en, this message translates to:
  /// **'See the weekly times'**
  String get smSeeSchedule;

  /// No description provided for @smAttention.
  ///
  /// In en, this message translates to:
  /// **'Needs attention'**
  String get smAttention;

  /// No description provided for @smCalm.
  ///
  /// In en, this message translates to:
  /// **'Nothing waits on this student.'**
  String get smCalm;

  /// No description provided for @smInfo.
  ///
  /// In en, this message translates to:
  /// **'About the student'**
  String get smInfo;

  /// No description provided for @smBirthDate.
  ///
  /// In en, this message translates to:
  /// **'Date of birth'**
  String get smBirthDate;

  /// No description provided for @smJoinedOn.
  ///
  /// In en, this message translates to:
  /// **'Joined Jawwid'**
  String get smJoinedOn;

  /// No description provided for @smJoinedNote.
  ///
  /// In en, this message translates to:
  /// **'Nobody has entered the joining day.'**
  String get smJoinedNote;

  /// No description provided for @smParents.
  ///
  /// In en, this message translates to:
  /// **'Parents'**
  String get smParents;

  /// No description provided for @smParentsHint.
  ///
  /// In en, this message translates to:
  /// **'Each opens the family file, which decides by its own rule.'**
  String get smParentsHint;

  /// No description provided for @smReasonBalance.
  ///
  /// In en, this message translates to:
  /// **'The lessons bought are used up'**
  String get smReasonBalance;

  /// No description provided for @smReasonOverdue.
  ///
  /// In en, this message translates to:
  /// **'An instalment is overdue'**
  String get smReasonOverdue;

  /// No description provided for @smOverdueRow.
  ///
  /// In en, this message translates to:
  /// **'{label}, due {day}'**
  String smOverdueRow(String label, String day);

  /// No description provided for @smGraceLeft.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 grace lesson left} other{{count} grace lessons left}}'**
  String smGraceLeft(int count);

  /// No description provided for @smLedger.
  ///
  /// In en, this message translates to:
  /// **'Subscriptions'**
  String get smLedger;

  /// No description provided for @smExceptions.
  ///
  /// In en, this message translates to:
  /// **'Exceptions'**
  String get smExceptions;

  /// No description provided for @smVoided.
  ///
  /// In en, this message translates to:
  /// **'Voided'**
  String get smVoided;

  /// No description provided for @smActiveNow.
  ///
  /// In en, this message translates to:
  /// **'In force'**
  String get smActiveNow;

  /// No description provided for @smSubLessons.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 lesson} other{{count} lessons}}'**
  String smSubLessons(int count);

  /// No description provided for @smStartsOn.
  ///
  /// In en, this message translates to:
  /// **'from {day}'**
  String smStartsOn(String day);

  /// No description provided for @smUntil.
  ///
  /// In en, this message translates to:
  /// **'until {day}'**
  String smUntil(String day);

  /// No description provided for @smNotEnforced.
  ///
  /// In en, this message translates to:
  /// **'The lock is not enforced yet; the state is shown for information.'**
  String get smNotEnforced;

  /// No description provided for @smOnHold.
  ///
  /// In en, this message translates to:
  /// **'Lessons are on hold.'**
  String get smOnHold;

  /// No description provided for @smNoSubscription.
  ///
  /// In en, this message translates to:
  /// **'The server sends no subscription for this student to you.'**
  String get smNoSubscription;

  /// No description provided for @smTimesWaiting.
  ///
  /// In en, this message translates to:
  /// **'Times asked for at registration, not yet regular'**
  String get smTimesWaiting;

  /// No description provided for @smFamilyClock.
  ///
  /// In en, this message translates to:
  /// **'Family: {time}'**
  String smFamilyClock(String time);

  /// No description provided for @smNextOn.
  ///
  /// In en, this message translates to:
  /// **'next: {when}'**
  String smNextOn(String when);

  /// No description provided for @smSearch.
  ///
  /// In en, this message translates to:
  /// **'Search by student or family name'**
  String get smSearch;

  /// No description provided for @smAll.
  ///
  /// In en, this message translates to:
  /// **'All'**
  String get smAll;

  /// No description provided for @smActive.
  ///
  /// In en, this message translates to:
  /// **'Active'**
  String get smActive;

  /// No description provided for @smPaused.
  ///
  /// In en, this message translates to:
  /// **'Paused'**
  String get smPaused;

  /// No description provided for @smStopped.
  ///
  /// In en, this message translates to:
  /// **'Stopped for good'**
  String get smStopped;

  /// No description provided for @smStatus.
  ///
  /// In en, this message translates to:
  /// **'Status'**
  String get smStatus;

  /// No description provided for @smTeacherFilter.
  ///
  /// In en, this message translates to:
  /// **'Teacher'**
  String get smTeacherFilter;

  /// No description provided for @smAllTeachers.
  ///
  /// In en, this message translates to:
  /// **'All teachers'**
  String get smAllTeachers;

  /// No description provided for @smNoTeacherFilter.
  ///
  /// In en, this message translates to:
  /// **'No teacher yet'**
  String get smNoTeacherFilter;

  /// No description provided for @smSupervisorFilter.
  ///
  /// In en, this message translates to:
  /// **'Supervisor'**
  String get smSupervisorFilter;

  /// No description provided for @smAllSupervisors.
  ///
  /// In en, this message translates to:
  /// **'All supervisors'**
  String get smAllSupervisors;

  /// No description provided for @smNoSupervisor.
  ///
  /// In en, this message translates to:
  /// **'No supervisor'**
  String get smNoSupervisor;

  /// No description provided for @smNoTeacher.
  ///
  /// In en, this message translates to:
  /// **'No teacher'**
  String get smNoTeacher;

  /// No description provided for @smBackOn.
  ///
  /// In en, this message translates to:
  /// **'back {day}'**
  String smBackOn(String day);

  /// No description provided for @smNone.
  ///
  /// In en, this message translates to:
  /// **'No students match.'**
  String get smNone;

  /// No description provided for @smNoneHint.
  ///
  /// In en, this message translates to:
  /// **'Clear the search or a filter to widen the list.'**
  String get smNoneHint;

  /// No description provided for @smTotal.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 student} other{{count} students}}'**
  String smTotal(int count);

  /// No description provided for @smWeekly.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 weekly time} other{{count} weekly times}}'**
  String smWeekly(int count);

  /// No description provided for @smNoWeekly.
  ///
  /// In en, this message translates to:
  /// **'No weekly times yet'**
  String get smNoWeekly;

  /// No description provided for @smLoadMore.
  ///
  /// In en, this message translates to:
  /// **'Show more'**
  String get smLoadMore;

  /// No description provided for @smFilters.
  ///
  /// In en, this message translates to:
  /// **'Filters'**
  String get smFilters;

  /// No description provided for @smChangeTeacher.
  ///
  /// In en, this message translates to:
  /// **'Change teacher'**
  String get smChangeTeacher;

  /// No description provided for @smPause.
  ///
  /// In en, this message translates to:
  /// **'Pause student'**
  String get smPause;

  /// No description provided for @smReturnNow.
  ///
  /// In en, this message translates to:
  /// **'Return now'**
  String get smReturnNow;

  /// No description provided for @smPausedNow.
  ///
  /// In en, this message translates to:
  /// **'Paused until {date}'**
  String smPausedNow(String date);

  /// No description provided for @smReturnTitle.
  ///
  /// In en, this message translates to:
  /// **'Return now: {name}'**
  String smReturnTitle(String name);

  /// No description provided for @smReturnHint.
  ///
  /// In en, this message translates to:
  /// **'The pause ends today and the lessons resume.'**
  String get smReturnHint;

  /// No description provided for @smEditDates.
  ///
  /// In en, this message translates to:
  /// **'Edit dates'**
  String get smEditDates;

  /// No description provided for @smClear.
  ///
  /// In en, this message translates to:
  /// **'Clear'**
  String get smClear;

  /// No description provided for @smJoinedFuture.
  ///
  /// In en, this message translates to:
  /// **'The joining day cannot be in the future.'**
  String get smJoinedFuture;

  /// No description provided for @smBirthFuture.
  ///
  /// In en, this message translates to:
  /// **'The date of birth cannot be in the future.'**
  String get smBirthFuture;

  /// No description provided for @smSave.
  ///
  /// In en, this message translates to:
  /// **'Save'**
  String get smSave;

  /// No description provided for @smSaving.
  ///
  /// In en, this message translates to:
  /// **'Saving…'**
  String get smSaving;

  /// No description provided for @smConfirm.
  ///
  /// In en, this message translates to:
  /// **'Confirm'**
  String get smConfirm;

  /// No description provided for @smRequired.
  ///
  /// In en, this message translates to:
  /// **'Required.'**
  String get smRequired;

  /// No description provided for @smReason.
  ///
  /// In en, this message translates to:
  /// **'Reason'**
  String get smReason;

  /// No description provided for @smLessons.
  ///
  /// In en, this message translates to:
  /// **'Lessons'**
  String get smLessons;

  /// No description provided for @smInvalidLessons.
  ///
  /// In en, this message translates to:
  /// **'A whole number from 1 to 1000.'**
  String get smInvalidLessons;

  /// No description provided for @smPlanMonths.
  ///
  /// In en, this message translates to:
  /// **'Plan (months)'**
  String get smPlanMonths;

  /// No description provided for @smStartsOnField.
  ///
  /// In en, this message translates to:
  /// **'Starts on'**
  String get smStartsOnField;

  /// No description provided for @smAddSubscription.
  ///
  /// In en, this message translates to:
  /// **'Add subscription'**
  String get smAddSubscription;

  /// No description provided for @smAddSubscriptionHint.
  ///
  /// In en, this message translates to:
  /// **'For lessons with no payment behind them. The server checks the date window.'**
  String get smAddSubscriptionHint;

  /// No description provided for @smVoid.
  ///
  /// In en, this message translates to:
  /// **'Void'**
  String get smVoid;

  /// No description provided for @smVoidTitle.
  ///
  /// In en, this message translates to:
  /// **'Void this subscription'**
  String get smVoidTitle;

  /// No description provided for @smGrantException.
  ///
  /// In en, this message translates to:
  /// **'Grant exception'**
  String get smGrantException;

  /// No description provided for @smRevoke.
  ///
  /// In en, this message translates to:
  /// **'Revoke'**
  String get smRevoke;

  /// No description provided for @smRevokeTitle.
  ///
  /// In en, this message translates to:
  /// **'Revoke this exception'**
  String get smRevokeTitle;

  /// No description provided for @smKindLabel.
  ///
  /// In en, this message translates to:
  /// **'Lets the student go on past'**
  String get smKindLabel;

  /// No description provided for @smKindBalance.
  ///
  /// In en, this message translates to:
  /// **'Lessons used up'**
  String get smKindBalance;

  /// No description provided for @smKindOverdue.
  ///
  /// In en, this message translates to:
  /// **'An overdue instalment'**
  String get smKindOverdue;

  /// No description provided for @smKindBoth.
  ///
  /// In en, this message translates to:
  /// **'Both'**
  String get smKindBoth;

  /// No description provided for @smValidUntil.
  ///
  /// In en, this message translates to:
  /// **'Valid until'**
  String get smValidUntil;

  /// No description provided for @smExtraLessons.
  ///
  /// In en, this message translates to:
  /// **'Grant exceptional lessons'**
  String get smExtraLessons;

  /// No description provided for @smExtraLessonsInvalid.
  ///
  /// In en, this message translates to:
  /// **'A whole number from 1 to 100.'**
  String get smExtraLessonsInvalid;

  /// No description provided for @smNoLedger.
  ///
  /// In en, this message translates to:
  /// **'No subscription recorded yet.'**
  String get smNoLedger;

  /// No description provided for @smNoExceptions.
  ///
  /// In en, this message translates to:
  /// **'No exceptions.'**
  String get smNoExceptions;

  /// No description provided for @smRevoked.
  ///
  /// In en, this message translates to:
  /// **'Revoked'**
  String get smRevoked;

  /// No description provided for @smEnded.
  ///
  /// In en, this message translates to:
  /// **'Ended'**
  String get smEnded;

  /// No description provided for @smBy.
  ///
  /// In en, this message translates to:
  /// **'by {name}'**
  String smBy(String name);

  /// No description provided for @smPlanOf.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 month} other{{count} months}}'**
  String smPlanOf(int count);

  /// No description provided for @smSubjects.
  ///
  /// In en, this message translates to:
  /// **'Subjects'**
  String get smSubjects;

  /// No description provided for @smPrimary.
  ///
  /// In en, this message translates to:
  /// **'Main'**
  String get smPrimary;

  /// No description provided for @smPkgOpen.
  ///
  /// In en, this message translates to:
  /// **'Package open'**
  String get smPkgOpen;

  /// No description provided for @smPkgClosed.
  ///
  /// In en, this message translates to:
  /// **'Package finished'**
  String get smPkgClosed;

  /// No description provided for @smPkgNone.
  ///
  /// In en, this message translates to:
  /// **'No package'**
  String get smPkgNone;

  /// No description provided for @smSubjectTeacher.
  ///
  /// In en, this message translates to:
  /// **'Teacher'**
  String get smSubjectTeacher;

  /// No description provided for @smSubjectPackage.
  ///
  /// In en, this message translates to:
  /// **'Package'**
  String get smSubjectPackage;

  /// No description provided for @smPackageCounter.
  ///
  /// In en, this message translates to:
  /// **'{used} of {included}, {left} left'**
  String smPackageCounter(String used, String included, String left);

  /// No description provided for @smExtrasLeft.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 exceptional lesson left} other{{count} exceptional lessons left}}'**
  String smExtrasLeft(int count);

  /// No description provided for @smAddPackage.
  ///
  /// In en, this message translates to:
  /// **'Add package'**
  String get smAddPackage;

  /// No description provided for @smSubjectChange.
  ///
  /// In en, this message translates to:
  /// **'Change teacher or supervisor'**
  String get smSubjectChange;

  /// No description provided for @smSetTimes.
  ///
  /// In en, this message translates to:
  /// **'Set the times'**
  String get smSetTimes;

  /// No description provided for @smSubjectNoTimesYet.
  ///
  /// In en, this message translates to:
  /// **'This subject has no weekly times yet. Add them with the package.'**
  String get smSubjectNoTimesYet;

  /// No description provided for @smSubjectTimes.
  ///
  /// In en, this message translates to:
  /// **'Weekly times'**
  String get smSubjectTimes;

  /// No description provided for @smSubjectTimesHint.
  ///
  /// In en, this message translates to:
  /// **'The lessons, the group and the teacher\'s reports follow these days and hours. A package is not saved without at least one.'**
  String get smSubjectTimesHint;

  /// No description provided for @smAddSubject.
  ///
  /// In en, this message translates to:
  /// **'Add a subject'**
  String get smAddSubject;

  /// No description provided for @smAddSubjectHint.
  ///
  /// In en, this message translates to:
  /// **'A subject has its own course, teacher, package and lessons. No commission is made on an added subject.'**
  String get smAddSubjectHint;

  /// No description provided for @smSubjectCourse.
  ///
  /// In en, this message translates to:
  /// **'Course'**
  String get smSubjectCourse;

  /// No description provided for @smChoose.
  ///
  /// In en, this message translates to:
  /// **'Choose…'**
  String get smChoose;

  /// No description provided for @smSubjectSameChat.
  ///
  /// In en, this message translates to:
  /// **'Use the student\'s current chat (same teacher)'**
  String get smSubjectSameChat;

  /// No description provided for @smSubjectSameChatHint.
  ///
  /// In en, this message translates to:
  /// **'Only for the student\'s own teacher. Otherwise the subject gets its own chat.'**
  String get smSubjectSameChatHint;

  /// No description provided for @smNoCourse.
  ///
  /// In en, this message translates to:
  /// **'No course'**
  String get smNoCourse;

  /// No description provided for @smCarriedTitle.
  ///
  /// In en, this message translates to:
  /// **'Current package'**
  String get smCarriedTitle;

  /// No description provided for @smCarriedTotal.
  ///
  /// In en, this message translates to:
  /// **'Total lessons'**
  String get smCarriedTotal;

  /// No description provided for @smCarriedCompleted.
  ///
  /// In en, this message translates to:
  /// **'Completed lessons'**
  String get smCarriedCompleted;

  /// No description provided for @smCarriedRemaining.
  ///
  /// In en, this message translates to:
  /// **'Remaining'**
  String get smCarriedRemaining;

  /// No description provided for @smPackageActive.
  ///
  /// In en, this message translates to:
  /// **'Active'**
  String get smPackageActive;

  /// No description provided for @smPackageUsedUp.
  ///
  /// In en, this message translates to:
  /// **'Used up'**
  String get smPackageUsedUp;

  /// No description provided for @smEnteredBy.
  ///
  /// In en, this message translates to:
  /// **'Entered by {name}'**
  String smEnteredBy(String name);

  /// No description provided for @smEnterPackage.
  ///
  /// In en, this message translates to:
  /// **'Enter the package'**
  String get smEnterPackage;

  /// No description provided for @smCorrect.
  ///
  /// In en, this message translates to:
  /// **'Correct'**
  String get smCorrect;

  /// No description provided for @smCorrectTitle.
  ///
  /// In en, this message translates to:
  /// **'Correct the package'**
  String get smCorrectTitle;

  /// No description provided for @smCorrectHint.
  ///
  /// In en, this message translates to:
  /// **'The entered package is removed with a reason; then enter it again.'**
  String get smCorrectHint;

  /// No description provided for @smRemove.
  ///
  /// In en, this message translates to:
  /// **'Remove'**
  String get smRemove;

  /// No description provided for @smNoPackage.
  ///
  /// In en, this message translates to:
  /// **'No package entered'**
  String get smNoPackage;

  /// No description provided for @smOverConfirm.
  ///
  /// In en, this message translates to:
  /// **'Confirm completed lessons above the total'**
  String get smOverConfirm;

  /// No description provided for @smWalkPosition.
  ///
  /// In en, this message translates to:
  /// **'{at} of {of}'**
  String smWalkPosition(String at, String of);

  /// No description provided for @smWalkPrev.
  ///
  /// In en, this message translates to:
  /// **'Previous student'**
  String get smWalkPrev;

  /// No description provided for @smWalkNext.
  ///
  /// In en, this message translates to:
  /// **'Next student'**
  String get smWalkNext;

  /// Payments desk tab: the bank-transfer receipts parents reported.
  ///
  /// In en, this message translates to:
  /// **'Receipts'**
  String get pdTabReceipts;

  /// Payments desk tab: the instalments that are late or due.
  ///
  /// In en, this message translates to:
  /// **'Instalments'**
  String get pdTabInstalments;

  /// Payments desk tab: find a family.
  ///
  /// In en, this message translates to:
  /// **'Families'**
  String get pdTabFamilies;

  /// Empty receipts list.
  ///
  /// In en, this message translates to:
  /// **'No receipts are waiting.'**
  String get pdReceiptsEmpty;

  /// Empty list of approved or rejected receipts.
  ///
  /// In en, this message translates to:
  /// **'Nothing here yet.'**
  String get pdReceiptsEmptyDecided;

  /// Empty instalments list.
  ///
  /// In en, this message translates to:
  /// **'No instalments in this list.'**
  String get pdInstalmentsEmpty;

  /// Shown when the server says this viewer may not approve or reject.
  ///
  /// In en, this message translates to:
  /// **'Only payment recorders decide receipts.'**
  String get pdDecideOnly;

  /// Approve a receipt.
  ///
  /// In en, this message translates to:
  /// **'Approve'**
  String get pdApprove;

  /// Reject a receipt.
  ///
  /// In en, this message translates to:
  /// **'Reject'**
  String get pdReject;

  /// Receipt detail heading.
  ///
  /// In en, this message translates to:
  /// **'Amount the parent says they sent'**
  String get pdAmountSent;

  /// Receipt detail: the transfer day.
  ///
  /// In en, this message translates to:
  /// **'Transferred on {date}'**
  String pdTransferredOn(String date);

  /// Receipt detail label.
  ///
  /// In en, this message translates to:
  /// **'Paying for'**
  String get pdForWhat;

  /// Receipt detail label.
  ///
  /// In en, this message translates to:
  /// **'Sent'**
  String get pdUploadedAt;

  /// Receipt detail: who uploaded it.
  ///
  /// In en, this message translates to:
  /// **'By {name}'**
  String pdUploadedBy(String name);

  /// Receipt detail: who decided.
  ///
  /// In en, this message translates to:
  /// **'{status} by {name}'**
  String pdReviewedBy(String status, String name);

  /// Receipt detail: the parent note.
  ///
  /// In en, this message translates to:
  /// **'The parent wrote'**
  String get pdNote;

  /// Receipt row.
  ///
  /// In en, this message translates to:
  /// **'Has a note'**
  String get pdHasNote;

  /// Receipt detail label.
  ///
  /// In en, this message translates to:
  /// **'Reason given'**
  String get pdRejectReason;

  /// Opens the receipt image or PDF.
  ///
  /// In en, this message translates to:
  /// **'Open the receipt file'**
  String get pdOpenFile;

  /// Receipt file failed.
  ///
  /// In en, this message translates to:
  /// **'The file could not be opened.'**
  String get pdFileFailed;

  /// Opens the family billing page from a receipt or instalment.
  ///
  /// In en, this message translates to:
  /// **'Open the family payments'**
  String get pdOpenFamily;

  /// Approve sheet title.
  ///
  /// In en, this message translates to:
  /// **'Approve {label}'**
  String pdApproveTitle(String label);

  /// Approve sheet hint.
  ///
  /// In en, this message translates to:
  /// **'Approving records the payment on the family. Change the amount or the day only if the money arrived differently.'**
  String get pdApproveHint;

  /// Approve sheet field.
  ///
  /// In en, this message translates to:
  /// **'Amount received (optional)'**
  String get pdCorrectedAmount;

  /// Approve sheet validation.
  ///
  /// In en, this message translates to:
  /// **'Write a valid amount.'**
  String get pdInvalidAmount;

  /// Approve sheet field.
  ///
  /// In en, this message translates to:
  /// **'Arrived on'**
  String get pdPaidOn;

  /// Reject sheet title.
  ///
  /// In en, this message translates to:
  /// **'Reject {label}'**
  String pdRejectTitle(String label);

  /// Reject sheet hint.
  ///
  /// In en, this message translates to:
  /// **'The parent reads this reason.'**
  String get pdRejectHint;

  /// Snackbar.
  ///
  /// In en, this message translates to:
  /// **'The receipt was approved.'**
  String get pdApprovedDone;

  /// Snackbar.
  ///
  /// In en, this message translates to:
  /// **'The receipt was rejected.'**
  String get pdRejectedDone;

  /// Instalments filter: the viewer is responsible.
  ///
  /// In en, this message translates to:
  /// **'Mine'**
  String get pdFilterMine;

  /// Instalments filter.
  ///
  /// In en, this message translates to:
  /// **'All'**
  String get pdFilterAll;

  /// Instalments filter: nobody responsible.
  ///
  /// In en, this message translates to:
  /// **'No supervisor'**
  String get pdFilterNone;

  /// Instalment row.
  ///
  /// In en, this message translates to:
  /// **'Due {date}'**
  String pdDueOn(String date);

  /// Instalment row: how late.
  ///
  /// In en, this message translates to:
  /// **'{days, plural, =1{1 day late} other{{days} days late}}'**
  String pdDaysLate(int days);

  /// Instalment row: the responsible supervisor.
  ///
  /// In en, this message translates to:
  /// **'Supervisor: {name}'**
  String pdSupervisorLine(String name);

  /// A filter chip with its count.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, other{{label} ({count})}}'**
  String pdFilterCount(String label, int count);

  /// No description provided for @apNewTeachersTitle.
  ///
  /// In en, this message translates to:
  /// **'New teachers'**
  String get apNewTeachersTitle;

  /// No description provided for @apNewStaffTitle.
  ///
  /// In en, this message translates to:
  /// **'New staff'**
  String get apNewStaffTitle;

  /// No description provided for @apSearchHint.
  ///
  /// In en, this message translates to:
  /// **'Search by name, e-mail or phone'**
  String get apSearchHint;

  /// No description provided for @apFilterAll.
  ///
  /// In en, this message translates to:
  /// **'All'**
  String get apFilterAll;

  /// No description provided for @apEmpty.
  ///
  /// In en, this message translates to:
  /// **'No applicants here.'**
  String get apEmpty;

  /// No description provided for @apNotAvailableTitle.
  ///
  /// In en, this message translates to:
  /// **'Not available'**
  String get apNotAvailableTitle;

  /// No description provided for @apNotAvailableBody.
  ///
  /// In en, this message translates to:
  /// **'This account does not see applicants.'**
  String get apNotAvailableBody;

  /// No description provided for @apStageReceived.
  ///
  /// In en, this message translates to:
  /// **'Waiting for review'**
  String get apStageReceived;

  /// No description provided for @apStagePracticalTask.
  ///
  /// In en, this message translates to:
  /// **'Practical task'**
  String get apStagePracticalTask;

  /// No description provided for @apStageFirstInterview.
  ///
  /// In en, this message translates to:
  /// **'First interview'**
  String get apStageFirstInterview;

  /// No description provided for @apStageSecondInterview.
  ///
  /// In en, this message translates to:
  /// **'Second interview'**
  String get apStageSecondInterview;

  /// No description provided for @apStageTraining.
  ///
  /// In en, this message translates to:
  /// **'In training'**
  String get apStageTraining;

  /// No description provided for @apStageManagementMeeting.
  ///
  /// In en, this message translates to:
  /// **'Management meeting'**
  String get apStageManagementMeeting;

  /// No description provided for @apStageProbation.
  ///
  /// In en, this message translates to:
  /// **'On probation'**
  String get apStageProbation;

  /// No description provided for @apStageContract.
  ///
  /// In en, this message translates to:
  /// **'Contract'**
  String get apStageContract;

  /// No description provided for @apStageRejected.
  ///
  /// In en, this message translates to:
  /// **'Not accepted'**
  String get apStageRejected;

  /// No description provided for @apAppliedOn.
  ///
  /// In en, this message translates to:
  /// **'Applied {date}'**
  String apAppliedOn(String date);

  /// No description provided for @apInterviewOn.
  ///
  /// In en, this message translates to:
  /// **'Interview: {when}'**
  String apInterviewOn(String when);

  /// No description provided for @apSectionActions.
  ///
  /// In en, this message translates to:
  /// **'Next step'**
  String get apSectionActions;

  /// No description provided for @apSectionContact.
  ///
  /// In en, this message translates to:
  /// **'Contact'**
  String get apSectionContact;

  /// No description provided for @apSectionForm.
  ///
  /// In en, this message translates to:
  /// **'Application form'**
  String get apSectionForm;

  /// No description provided for @apSectionVideo.
  ///
  /// In en, this message translates to:
  /// **'Video and recordings'**
  String get apSectionVideo;

  /// No description provided for @apSectionTask.
  ///
  /// In en, this message translates to:
  /// **'Practical task'**
  String get apSectionTask;

  /// No description provided for @apSectionEvaluation.
  ///
  /// In en, this message translates to:
  /// **'Opinion and training evaluation'**
  String get apSectionEvaluation;

  /// No description provided for @apSectionMeeting.
  ///
  /// In en, this message translates to:
  /// **'Management meeting'**
  String get apSectionMeeting;

  /// No description provided for @apSectionNotes.
  ///
  /// In en, this message translates to:
  /// **'Internal notes'**
  String get apSectionNotes;

  /// No description provided for @apSectionHistory.
  ///
  /// In en, this message translates to:
  /// **'History'**
  String get apSectionHistory;

  /// No description provided for @apNoActions.
  ///
  /// In en, this message translates to:
  /// **'Nothing for you to do at this stage.'**
  String get apNoActions;

  /// No description provided for @apMoveTitle.
  ///
  /// In en, this message translates to:
  /// **'Move to: {stage}'**
  String apMoveTitle(String stage);

  /// No description provided for @apRejectTitle.
  ///
  /// In en, this message translates to:
  /// **'Reject application'**
  String get apRejectTitle;

  /// No description provided for @apConfirmMove.
  ///
  /// In en, this message translates to:
  /// **'Move'**
  String get apConfirmMove;

  /// No description provided for @apConfirmReject.
  ///
  /// In en, this message translates to:
  /// **'Reject'**
  String get apConfirmReject;

  /// No description provided for @apInterviewDate.
  ///
  /// In en, this message translates to:
  /// **'Interview date and time'**
  String get apInterviewDate;

  /// No description provided for @apPickDate.
  ///
  /// In en, this message translates to:
  /// **'Choose the day'**
  String get apPickDate;

  /// No description provided for @apPickTime.
  ///
  /// In en, this message translates to:
  /// **'Choose the time'**
  String get apPickTime;

  /// No description provided for @apTimeZone.
  ///
  /// In en, this message translates to:
  /// **'Time zone'**
  String get apTimeZone;

  /// No description provided for @apZoneCairo.
  ///
  /// In en, this message translates to:
  /// **'Cairo'**
  String get apZoneCairo;

  /// No description provided for @apZoneRiyadh.
  ///
  /// In en, this message translates to:
  /// **'Riyadh'**
  String get apZoneRiyadh;

  /// No description provided for @apZoneDubai.
  ///
  /// In en, this message translates to:
  /// **'Dubai'**
  String get apZoneDubai;

  /// No description provided for @apZoneKuwait.
  ///
  /// In en, this message translates to:
  /// **'Kuwait'**
  String get apZoneKuwait;

  /// No description provided for @apZoneDoha.
  ///
  /// In en, this message translates to:
  /// **'Doha'**
  String get apZoneDoha;

  /// No description provided for @apZoneLondon.
  ///
  /// In en, this message translates to:
  /// **'London'**
  String get apZoneLondon;

  /// No description provided for @apMeetingLink.
  ///
  /// In en, this message translates to:
  /// **'Meeting link (optional)'**
  String get apMeetingLink;

  /// No description provided for @apNeedDate.
  ///
  /// In en, this message translates to:
  /// **'Choose the interview day and time first.'**
  String get apNeedDate;

  /// No description provided for @apVisibleReason.
  ///
  /// In en, this message translates to:
  /// **'Reason shown to the applicant (optional)'**
  String get apVisibleReason;

  /// No description provided for @apInternalReason.
  ///
  /// In en, this message translates to:
  /// **'Internal reason, management only (optional)'**
  String get apInternalReason;

  /// No description provided for @apDisableQuestion.
  ///
  /// In en, this message translates to:
  /// **'Also disable the account this applicant already has?'**
  String get apDisableQuestion;

  /// No description provided for @apDisableYes.
  ///
  /// In en, this message translates to:
  /// **'Yes, disable it'**
  String get apDisableYes;

  /// No description provided for @apDisableNo.
  ///
  /// In en, this message translates to:
  /// **'No, keep it'**
  String get apDisableNo;

  /// No description provided for @apNeedDisableChoice.
  ///
  /// In en, this message translates to:
  /// **'Choose whether to disable the account.'**
  String get apNeedDisableChoice;

  /// No description provided for @apSendByEmail.
  ///
  /// In en, this message translates to:
  /// **'Send the stage message by e-mail'**
  String get apSendByEmail;

  /// No description provided for @apMailOff.
  ///
  /// In en, this message translates to:
  /// **'E-mail sending is not set up. Send the message by WhatsApp.'**
  String get apMailOff;

  /// No description provided for @apWillCreateAccount.
  ///
  /// In en, this message translates to:
  /// **'An account is made for this applicant in this step.'**
  String get apWillCreateAccount;

  /// No description provided for @apTaskDue.
  ///
  /// In en, this message translates to:
  /// **'Deadline for the practical task'**
  String get apTaskDue;

  /// No description provided for @apNeedTaskDue.
  ///
  /// In en, this message translates to:
  /// **'Choose the deadline for the practical task.'**
  String get apNeedTaskDue;

  /// No description provided for @apTasksWillSend.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =0{No task is saved for this job. Add it on the web.} =1{1 saved task will be sent.} other{{count} saved tasks will be sent.}}'**
  String apTasksWillSend(int count);

  /// No description provided for @apMoved.
  ///
  /// In en, this message translates to:
  /// **'Moved to: {stage}'**
  String apMoved(String stage);

  /// No description provided for @apEmailSent.
  ///
  /// In en, this message translates to:
  /// **'The e-mail was sent.'**
  String get apEmailSent;

  /// No description provided for @apEmailNotSent.
  ///
  /// In en, this message translates to:
  /// **'The e-mail was not sent. Use WhatsApp.'**
  String get apEmailNotSent;

  /// No description provided for @apChangeInterview.
  ///
  /// In en, this message translates to:
  /// **'Change the interview time'**
  String get apChangeInterview;

  /// No description provided for @apInterviewSaved.
  ///
  /// In en, this message translates to:
  /// **'The interview time was saved.'**
  String get apInterviewSaved;

  /// No description provided for @apFileOpen.
  ///
  /// In en, this message translates to:
  /// **'Open'**
  String get apFileOpen;

  /// No description provided for @apFileFailed.
  ///
  /// In en, this message translates to:
  /// **'Could not open the file.'**
  String get apFileFailed;

  /// No description provided for @apLinkOpen.
  ///
  /// In en, this message translates to:
  /// **'Open link'**
  String get apLinkOpen;

  /// No description provided for @apYes.
  ///
  /// In en, this message translates to:
  /// **'Yes'**
  String get apYes;

  /// No description provided for @apNo.
  ///
  /// In en, this message translates to:
  /// **'No'**
  String get apNo;

  /// No description provided for @apNoAnswer.
  ///
  /// In en, this message translates to:
  /// **'No answer'**
  String get apNoAnswer;

  /// No description provided for @apNothingHere.
  ///
  /// In en, this message translates to:
  /// **'Nothing here.'**
  String get apNothingHere;

  /// No description provided for @apNoteHint.
  ///
  /// In en, this message translates to:
  /// **'Internal note (the applicant never sees it)'**
  String get apNoteHint;

  /// No description provided for @apAddNote.
  ///
  /// In en, this message translates to:
  /// **'Add note'**
  String get apAddNote;

  /// No description provided for @apNoNotes.
  ///
  /// In en, this message translates to:
  /// **'No notes yet.'**
  String get apNoNotes;

  /// No description provided for @apOpinion.
  ///
  /// In en, this message translates to:
  /// **'Manager\'s opinion'**
  String get apOpinion;

  /// No description provided for @apTrainingRating.
  ///
  /// In en, this message translates to:
  /// **'Training rating'**
  String get apTrainingRating;

  /// No description provided for @apRatingOutOf.
  ///
  /// In en, this message translates to:
  /// **'{n} of 5'**
  String apRatingOutOf(String n);

  /// No description provided for @apTrainingNote.
  ///
  /// In en, this message translates to:
  /// **'Training note'**
  String get apTrainingNote;

  /// No description provided for @apEvaluationHint.
  ///
  /// In en, this message translates to:
  /// **'The super admin reads these before the management meeting.'**
  String get apEvaluationHint;

  /// No description provided for @apMeetingHeldBy.
  ///
  /// In en, this message translates to:
  /// **'Held by: {name}'**
  String apMeetingHeldBy(String name);

  /// No description provided for @apMeetingOwner.
  ///
  /// In en, this message translates to:
  /// **'the super admin'**
  String get apMeetingOwner;

  /// No description provided for @apMeetingAssign.
  ///
  /// In en, this message translates to:
  /// **'Hand the meeting to someone else'**
  String get apMeetingAssign;

  /// No description provided for @apMeetingNote.
  ///
  /// In en, this message translates to:
  /// **'Meeting note'**
  String get apMeetingNote;

  /// No description provided for @apTaskDueAt.
  ///
  /// In en, this message translates to:
  /// **'Deadline: {when}'**
  String apTaskDueAt(String when);

  /// No description provided for @apTaskNotYet.
  ///
  /// In en, this message translates to:
  /// **'Not submitted yet.'**
  String get apTaskNotYet;

  /// No description provided for @apTaskSubmitted.
  ///
  /// In en, this message translates to:
  /// **'Submitted {when}'**
  String apTaskSubmitted(String when);

  /// No description provided for @apTaskLate.
  ///
  /// In en, this message translates to:
  /// **'after the deadline'**
  String get apTaskLate;

  /// No description provided for @apTaskEdited.
  ///
  /// In en, this message translates to:
  /// **'Edited for this applicant'**
  String get apTaskEdited;

  /// No description provided for @apRejectedVisible.
  ///
  /// In en, this message translates to:
  /// **'Reason shown to the applicant'**
  String get apRejectedVisible;

  /// No description provided for @apRejectedInternal.
  ///
  /// In en, this message translates to:
  /// **'Internal reason (management only)'**
  String get apRejectedInternal;

  /// No description provided for @apHistoryMoved.
  ///
  /// In en, this message translates to:
  /// **'From {from} to {to}'**
  String apHistoryMoved(String from, String to);

  /// No description provided for @apBy.
  ///
  /// In en, this message translates to:
  /// **'by {name}'**
  String apBy(String name);

  /// No description provided for @apWhatsapp.
  ///
  /// In en, this message translates to:
  /// **'WhatsApp'**
  String get apWhatsapp;

  /// No description provided for @apEmail.
  ///
  /// In en, this message translates to:
  /// **'E-mail'**
  String get apEmail;

  /// No description provided for @apCountry.
  ///
  /// In en, this message translates to:
  /// **'Country'**
  String get apCountry;

  /// No description provided for @apMeetingLinkOpen.
  ///
  /// In en, this message translates to:
  /// **'Open the meeting link'**
  String get apMeetingLinkOpen;

  /// No description provided for @apLoadFailed.
  ///
  /// In en, this message translates to:
  /// **'Could not load. Try again.'**
  String get apLoadFailed;

  /// No description provided for @apFirstLoginTitle.
  ///
  /// In en, this message translates to:
  /// **'New teacher\'s sign-in details'**
  String get apFirstLoginTitle;

  /// No description provided for @apFirstLoginHint.
  ///
  /// In en, this message translates to:
  /// **'Give these to the teacher now. The code is shown only once.'**
  String get apFirstLoginHint;

  /// No description provided for @apSignInLabel.
  ///
  /// In en, this message translates to:
  /// **'Username'**
  String get apSignInLabel;

  /// No description provided for @apCodeLabel.
  ///
  /// In en, this message translates to:
  /// **'First-login code'**
  String get apCodeLabel;

  /// No description provided for @apCodeValidUntil.
  ///
  /// In en, this message translates to:
  /// **'Valid until {when}'**
  String apCodeValidUntil(String when);

  /// No description provided for @apCodeEmailed.
  ///
  /// In en, this message translates to:
  /// **'It was also sent by e-mail.'**
  String get apCodeEmailed;

  /// No description provided for @apCodeNotEmailed.
  ///
  /// In en, this message translates to:
  /// **'It was not sent by e-mail.'**
  String get apCodeNotEmailed;

  /// No description provided for @apCodeAlreadyIssued.
  ///
  /// In en, this message translates to:
  /// **'A code was already issued. Ask the Teachers manager if it is lost.'**
  String get apCodeAlreadyIssued;

  /// No description provided for @apCodeAskManager.
  ///
  /// In en, this message translates to:
  /// **'The code is not shown to you. Ask the Teachers manager if it did not arrive by e-mail.'**
  String get apCodeAskManager;

  /// No description provided for @apDone.
  ///
  /// In en, this message translates to:
  /// **'Done'**
  String get apDone;

  /// Academy tab / supervisor month (management): acPeople
  ///
  /// In en, this message translates to:
  /// **'People and departments'**
  String get acPeople;

  /// Academy tab / supervisor month (management): acPeopleBody
  ///
  /// In en, this message translates to:
  /// **'Staff, teachers and the departments'**
  String get acPeopleBody;

  /// Academy tab / supervisor month (management): acSupervisorMonthBody
  ///
  /// In en, this message translates to:
  /// **'Money and students for each supervisor'**
  String get acSupervisorMonthBody;

  /// Academy tab / supervisor month (management): acNewTeachers
  ///
  /// In en, this message translates to:
  /// **'New teachers'**
  String get acNewTeachers;

  /// Academy tab / supervisor month (management): acNewTeachersBody
  ///
  /// In en, this message translates to:
  /// **'Applicants for teaching'**
  String get acNewTeachersBody;

  /// Academy tab / supervisor month (management): acNewStaff
  ///
  /// In en, this message translates to:
  /// **'New staff'**
  String get acNewStaff;

  /// Academy tab / supervisor month (management): acNewStaffBody
  ///
  /// In en, this message translates to:
  /// **'Applicants for staff jobs'**
  String get acNewStaffBody;

  /// Academy tab / supervisor month (management): acFinance
  ///
  /// In en, this message translates to:
  /// **'Finance'**
  String get acFinance;

  /// Academy tab / supervisor month (management): acMoneyIn
  ///
  /// In en, this message translates to:
  /// **'Money in'**
  String get acMoneyIn;

  /// Academy tab / supervisor month (management): acExpenses
  ///
  /// In en, this message translates to:
  /// **'Total expenses'**
  String get acExpenses;

  /// Academy tab / supervisor month (management): acMonthResult
  ///
  /// In en, this message translates to:
  /// **'Month result'**
  String get acMonthResult;

  /// Academy tab / supervisor month (management): acMoneyInCount
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 payment} other{{count} payments}}'**
  String acMoneyInCount(int count);

  /// Academy tab / supervisor month (management): acExpensesCount
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 expense} other{{count} expenses}}'**
  String acExpensesCount(int count);

  /// Academy tab / supervisor month (management): acWebOnlyNote
  ///
  /// In en, this message translates to:
  /// **'Recording expenses and closing the month are done on the web.'**
  String get acWebOnlyNote;

  /// Academy tab / supervisor month (management): acBooksNotStarted
  ///
  /// In en, this message translates to:
  /// **'The books have not started yet, so this month has no figures.'**
  String get acBooksNotStarted;

  /// Academy tab / supervisor month (management): acBeforeBooks
  ///
  /// In en, this message translates to:
  /// **'This month is before the books started, so it has no figures.'**
  String get acBeforeBooks;

  /// Academy tab / supervisor month (management): acLocked
  ///
  /// In en, this message translates to:
  /// **'Month closed'**
  String get acLocked;

  /// Academy tab / supervisor month (management): acProfit
  ///
  /// In en, this message translates to:
  /// **'Surplus'**
  String get acProfit;

  /// Academy tab / supervisor month (management): acLoss
  ///
  /// In en, this message translates to:
  /// **'Loss'**
  String get acLoss;

  /// Academy tab / supervisor month (management): acResult
  ///
  /// In en, this message translates to:
  /// **'Result (in minus out)'**
  String get acResult;

  /// Academy tab / supervisor month (management): acByDepartment
  ///
  /// In en, this message translates to:
  /// **'By department'**
  String get acByDepartment;

  /// Academy tab / supervisor month (management): acTotal
  ///
  /// In en, this message translates to:
  /// **'Total'**
  String get acTotal;

  /// Academy tab / supervisor month (management): acSalaries
  ///
  /// In en, this message translates to:
  /// **'Salaries'**
  String get acSalaries;

  /// Academy tab / supervisor month (management): acAds
  ///
  /// In en, this message translates to:
  /// **'Ads'**
  String get acAds;

  /// Academy tab / supervisor month (management): acTools
  ///
  /// In en, this message translates to:
  /// **'Tools'**
  String get acTools;

  /// Academy tab / supervisor month (management): acOtherExpenses
  ///
  /// In en, this message translates to:
  /// **'Other expenses'**
  String get acOtherExpenses;

  /// Academy tab / supervisor month (management): acSales
  ///
  /// In en, this message translates to:
  /// **'Sales'**
  String get acSales;

  /// Academy tab / supervisor month (management): acOperations
  ///
  /// In en, this message translates to:
  /// **'Operations'**
  String get acOperations;

  /// Academy tab / supervisor month (management): acCostPerStudent
  ///
  /// In en, this message translates to:
  /// **'Cost of a new student'**
  String get acCostPerStudent;

  /// Academy tab / supervisor month (management): acNoNewStudents
  ///
  /// In en, this message translates to:
  /// **'No new students this month'**
  String get acNoNewStudents;

  /// Academy tab / supervisor month (management): acNoRows
  ///
  /// In en, this message translates to:
  /// **'Nothing recorded in this month.'**
  String get acNoRows;

  /// Academy tab / supervisor month (management): acVoided
  ///
  /// In en, this message translates to:
  /// **'Voided'**
  String get acVoided;

  /// Academy tab / supervisor month (management): acReversed
  ///
  /// In en, this message translates to:
  /// **'Reversed'**
  String get acReversed;

  /// Academy tab / supervisor month (management): acMethodCard
  ///
  /// In en, this message translates to:
  /// **'Card'**
  String get acMethodCard;

  /// Academy tab / supervisor month (management): acMethodBank
  ///
  /// In en, this message translates to:
  /// **'Bank transfer'**
  String get acMethodBank;

  /// Academy tab / supervisor month (management): acMethodCash
  ///
  /// In en, this message translates to:
  /// **'Cash'**
  String get acMethodCash;

  /// Academy tab / supervisor month (management): acMethodInvoice
  ///
  /// In en, this message translates to:
  /// **'Invoice'**
  String get acMethodInvoice;

  /// Academy tab / supervisor month (management): acKindAds
  ///
  /// In en, this message translates to:
  /// **'Ads'**
  String get acKindAds;

  /// Academy tab / supervisor month (management): acKindReversal
  ///
  /// In en, this message translates to:
  /// **'Reversal'**
  String get acKindReversal;

  /// Academy tab / supervisor month (management): acFinanceFailed
  ///
  /// In en, this message translates to:
  /// **'Could not load this figure.'**
  String get acFinanceFailed;

  /// Academy tab / supervisor month (management): svmTitle
  ///
  /// In en, this message translates to:
  /// **'Supervisor month'**
  String get svmTitle;

  /// Academy tab / supervisor month (management): svmIntro
  ///
  /// In en, this message translates to:
  /// **'Money and students per supervisor, for one month. Numbers only: payroll, commission and bonuses are not changed here.'**
  String get svmIntro;

  /// Academy tab / supervisor month (management): svmUnavailable
  ///
  /// In en, this message translates to:
  /// **'The supervisor month is not available to you.'**
  String get svmUnavailable;

  /// Academy tab / supervisor month (management): svmTotalAll
  ///
  /// In en, this message translates to:
  /// **'Total of all supervisors'**
  String get svmTotalAll;

  /// Academy tab / supervisor month (management): svmTotalEgp
  ///
  /// In en, this message translates to:
  /// **'Total (EGP)'**
  String get svmTotalEgp;

  /// Academy tab / supervisor month (management): svmAsPaid
  ///
  /// In en, this message translates to:
  /// **'As paid'**
  String get svmAsPaid;

  /// Academy tab / supervisor month (management): svmRateLabel
  ///
  /// In en, this message translates to:
  /// **'Dollar rate of the month'**
  String get svmRateLabel;

  /// Academy tab / supervisor month (management): svmRateValue
  ///
  /// In en, this message translates to:
  /// **'1 USD = {rate} EGP'**
  String svmRateValue(String rate);

  /// Academy tab / supervisor month (management): svmNoRate
  ///
  /// In en, this message translates to:
  /// **'No dollar rate for this month yet: the total in EGP cannot be shown, so each currency is shown as paid.'**
  String get svmNoRate;

  /// Academy tab / supervisor month (management): svmEmpty
  ///
  /// In en, this message translates to:
  /// **'No supervisor has money or students in this month.'**
  String get svmEmpty;

  /// Academy tab / supervisor month (management): svmNew
  ///
  /// In en, this message translates to:
  /// **'New'**
  String get svmNew;

  /// Academy tab / supervisor month (management): svmRenewal
  ///
  /// In en, this message translates to:
  /// **'Renewal'**
  String get svmRenewal;

  /// Academy tab / supervisor month (management): svmReturning
  ///
  /// In en, this message translates to:
  /// **'Returning'**
  String get svmReturning;

  /// Academy tab / supervisor month (management): svmAdded
  ///
  /// In en, this message translates to:
  /// **'Added subject'**
  String get svmAdded;

  /// Academy tab / supervisor month (management): svmOpenSupervisor
  ///
  /// In en, this message translates to:
  /// **'Open {name}'**
  String svmOpenSupervisor(String name);

  /// Academy tab / supervisor month (management): svmFamilies
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 family} other{{count} families}}'**
  String svmFamilies(int count);

  /// Academy tab / supervisor month (management): svmStudents
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 student} other{{count} students}}'**
  String svmStudents(int count);

  /// Academy tab / supervisor month (management): svmStudentLabel
  ///
  /// In en, this message translates to:
  /// **'Student'**
  String get svmStudentLabel;

  /// Academy tab / supervisor month (management): svmByType
  ///
  /// In en, this message translates to:
  /// **'By type'**
  String get svmByType;

  /// Academy tab / supervisor month (management): svmType
  ///
  /// In en, this message translates to:
  /// **'Type'**
  String get svmType;

  /// Academy tab / supervisor month (management): svmMoney
  ///
  /// In en, this message translates to:
  /// **'Money'**
  String get svmMoney;

  /// Academy tab / supervisor month (management): svmBySubject
  ///
  /// In en, this message translates to:
  /// **'By subject and length'**
  String get svmBySubject;

  /// Academy tab / supervisor month (management): svmSubject
  ///
  /// In en, this message translates to:
  /// **'Subject'**
  String get svmSubject;

  /// Academy tab / supervisor month (management): svmUnknownSubject
  ///
  /// In en, this message translates to:
  /// **'Not set'**
  String get svmUnknownSubject;

  /// Academy tab / supervisor month (management): svmLength
  ///
  /// In en, this message translates to:
  /// **'Length'**
  String get svmLength;

  /// Academy tab / supervisor month (management): svmM1
  ///
  /// In en, this message translates to:
  /// **'1 month'**
  String get svmM1;

  /// Academy tab / supervisor month (management): svmM2
  ///
  /// In en, this message translates to:
  /// **'2 months'**
  String get svmM2;

  /// Academy tab / supervisor month (management): svmM3
  ///
  /// In en, this message translates to:
  /// **'3 months'**
  String get svmM3;

  /// Academy tab / supervisor month (management): svmM6
  ///
  /// In en, this message translates to:
  /// **'6 months'**
  String get svmM6;

  /// Academy tab / supervisor month (management): svmM12
  ///
  /// In en, this message translates to:
  /// **'A year'**
  String get svmM12;

  /// Academy tab / supervisor month (management): svmMOther
  ///
  /// In en, this message translates to:
  /// **'Other'**
  String get svmMOther;

  /// Academy tab / supervisor month (management): svmLessonsCount
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 lesson} other{{count} lessons}}'**
  String svmLessonsCount(int count);

  /// Academy tab / supervisor month (management): svmInstalments
  ///
  /// In en, this message translates to:
  /// **'Instalments'**
  String get svmInstalments;

  /// Academy tab / supervisor month (management): svmCollected
  ///
  /// In en, this message translates to:
  /// **'Collected this month (part of the total)'**
  String get svmCollected;

  /// Academy tab / supervisor month (management): svmOverdue
  ///
  /// In en, this message translates to:
  /// **'Overdue (due and not collected)'**
  String get svmOverdue;

  /// Academy tab / supervisor month (management): svmDueOn
  ///
  /// In en, this message translates to:
  /// **'Due on {date}'**
  String svmDueOn(String date);

  /// Academy tab / supervisor month (management): svmNothingOverdue
  ///
  /// In en, this message translates to:
  /// **'Nothing is overdue.'**
  String get svmNothingOverdue;

  /// Academy tab / supervisor month (management): svmAddedSection
  ///
  /// In en, this message translates to:
  /// **'Added subjects'**
  String get svmAddedSection;

  /// Academy tab / supervisor month (management): svmCommission
  ///
  /// In en, this message translates to:
  /// **'With commission'**
  String get svmCommission;

  /// Academy tab / supervisor month (management): svmNoCommission
  ///
  /// In en, this message translates to:
  /// **'Without commission'**
  String get svmNoCommission;

  /// Academy tab / supervisor month (management): svmCommissionUnknown
  ///
  /// In en, this message translates to:
  /// **'Length not recorded'**
  String get svmCommissionUnknown;

  /// Academy tab / supervisor month (management): svmEveryStudent
  ///
  /// In en, this message translates to:
  /// **'Every student, by name'**
  String get svmEveryStudent;

  /// Academy tab / supervisor month (management): svmFromEarlier
  ///
  /// In en, this message translates to:
  /// **'Instalment of an earlier month'**
  String get svmFromEarlier;

  /// Academy tab / supervisor month (management): svmInstalmentTag
  ///
  /// In en, this message translates to:
  /// **'Instalment'**
  String get svmInstalmentTag;

  /// Academy tab / supervisor month (management): svmUndecided
  ///
  /// In en, this message translates to:
  /// **'Needs a decision'**
  String get svmUndecided;

  /// Academy tab / supervisor month (management): svmUndecidedNote
  ///
  /// In en, this message translates to:
  /// **'Money nobody can be credited with for certain. It is in the page total, and it is never guessed.'**
  String get svmUndecidedNote;

  /// Academy tab / supervisor month (management): svmReasonNoSupervisor
  ///
  /// In en, this message translates to:
  /// **'No supervisor was recorded with it'**
  String get svmReasonNoSupervisor;

  /// Academy tab / supervisor month (management): svmReasonNewOrMoved
  ///
  /// In en, this message translates to:
  /// **'Cannot tell if new or moved from the old system'**
  String get svmReasonNewOrMoved;

  /// Academy tab / supervisor month (management): svmReasonStripe
  ///
  /// In en, this message translates to:
  /// **'A card charge with no student behind it'**
  String get svmReasonStripe;

  /// Academy tab / supervisor month (management): svmRecordedSupervisor
  ///
  /// In en, this message translates to:
  /// **'Recorded supervisor: {name}'**
  String svmRecordedSupervisor(String name);

  /// Academy tab / supervisor month (management): acNotAvailable
  ///
  /// In en, this message translates to:
  /// **'This is not available to you.'**
  String get acNotAvailable;

  /// No description provided for @mgsHeaderFold.
  ///
  /// In en, this message translates to:
  /// **'Hide the schedule controls'**
  String get mgsHeaderFold;

  /// No description provided for @mgsHeaderOpen.
  ///
  /// In en, this message translates to:
  /// **'Show the schedule controls'**
  String get mgsHeaderOpen;

  /// No description provided for @mgsSearchClear.
  ///
  /// In en, this message translates to:
  /// **'Clear the search'**
  String get mgsSearchClear;
}

class _L10nDelegate extends LocalizationsDelegate<L10n> {
  const _L10nDelegate();

  @override
  Future<L10n> load(Locale locale) {
    return SynchronousFuture<L10n>(lookupL10n(locale));
  }

  @override
  bool isSupported(Locale locale) =>
      <String>['ar', 'en'].contains(locale.languageCode);

  @override
  bool shouldReload(_L10nDelegate old) => false;
}

L10n lookupL10n(Locale locale) {
  // Lookup logic when only language code is specified.
  switch (locale.languageCode) {
    case 'ar':
      return L10nAr();
    case 'en':
      return L10nEn();
  }

  throw FlutterError(
    'L10n.delegate failed to load unsupported locale "$locale". This is likely '
    'an issue with the localizations generation tool. Please file an issue '
    'on GitHub with a reproducible sample app and the gen-l10n configuration '
    'that was used.',
  );
}
