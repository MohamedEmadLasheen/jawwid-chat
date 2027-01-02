// ignore: unused_import
import 'package:intl/intl.dart' as intl;

import 'app_localizations.dart';

// ignore_for_file: type=lint

/// The translations for English (`en`).
class L10nEn extends L10n {
  L10nEn([String locale = 'en']) : super(locale);

  @override
  String get appName => 'Jawwid';

  @override
  String get signInTitle => 'Sign in to Jawwid';

  @override
  String get signInSubtitle =>
      'Your account is created by Jawwid. There is no public sign-up.';

  @override
  String get usernameLabel => 'Username';

  @override
  String get passwordLabel => 'Password';

  @override
  String get signInAction => 'Sign in';

  @override
  String get signInFailedCredentials =>
      'That username or password is not correct.';

  @override
  String get signInFailedDisabled =>
      'This account is no longer active. Please contact Jawwid.';

  @override
  String get signInFailedLocked =>
      'Too many attempts. Try again in a few minutes.';

  @override
  String get signInFailedRoleUnsupported =>
      'This account cannot sign in to the Jawwid app. Staff accounts use the Jawwid console.';

  @override
  String get sessionExpiredTitle => 'You have been signed out';

  @override
  String get sessionExpiredBody => 'Your session ended. Please sign in again.';

  @override
  String get sessionUnreachableBody =>
      'Couldn\'t reach Jawwid to open your session. You\'re still signed in — check your connection and try again.';

  @override
  String get signOutAction => 'Sign out';

  @override
  String get signOutConfirm => 'Sign out of Jawwid on this device?';

  @override
  String get tabChats => 'Chats';

  @override
  String get tabCalls => 'Calls';

  @override
  String handledBy(String name) {
    return 'Handled by $name';
  }

  @override
  String get conversationsEmptyTitle => 'No conversations yet';

  @override
  String get conversationsEmptyBodyParent =>
      'When Jawwid or your child\'s group sends a message, it will appear here.';

  @override
  String get conversationsEmptyBodyTeacher =>
      'Your assigned student groups will appear here.';

  @override
  String get conversationsErrorTitle => 'Could not load your chats';

  @override
  String unreadCount(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count unread messages',
      one: '1 unread message',
    );
    return '$_temp0';
  }

  @override
  String get muteAction => 'Mute';

  @override
  String get unmuteAction => 'Unmute';

  @override
  String get archiveAction => 'Archive';

  @override
  String get markUnreadAction => 'Mark as unread';

  @override
  String get markReadAction => 'Mark as read';

  @override
  String get markedUnreadLabel => 'Marked as unread';

  @override
  String get unarchiveAction => 'Unarchive';

  @override
  String get archivedLabel => 'Archived';

  @override
  String get mutedLabel => 'Muted';

  @override
  String get composerHint => 'Message';

  @override
  String get composerSend => 'Send';

  @override
  String get composerAttach => 'Attach';

  @override
  String get composerRecord => 'Record a voice note';

  @override
  String get composerRecording => 'Recording';

  @override
  String get composerSlideToCancel => 'Slide to cancel';

  @override
  String get composerReadOnly => 'You can no longer send messages here.';

  @override
  String get composerContentNotAllowed =>
      'This message has words that are not allowed here. Please change them and send it again.';

  @override
  String get voiceRecordingInProgress => 'Recording a voice message';

  @override
  String voiceRecordingElapsed(String duration) {
    return '$duration recorded';
  }

  @override
  String get voiceStopRecording => 'Stop recording';

  @override
  String get voiceDeleteRecording => 'Delete recording';

  @override
  String get voiceReviewTitle => 'Review your voice message';

  @override
  String get voiceSendRecording => 'Send voice message';

  @override
  String get voicePlay => 'Play';

  @override
  String get voicePause => 'Pause';

  @override
  String get voiceReplay => 'Play again';

  @override
  String get voiceMessageLabel => 'Voice message';

  @override
  String voiceMessageDuration(String duration) {
    return 'Voice message, $duration';
  }

  @override
  String get voiceLoading => 'Loading audio…';

  @override
  String get voicePlaybackFailed => 'This voice message could not be played.';

  @override
  String get voiceUploading => 'Sending voice message';

  @override
  String get voicePermissionDeniedTitle => 'Microphone access is off';

  @override
  String get voicePermissionDeniedBody =>
      'Allow microphone access in your device settings to record a voice message.';

  @override
  String get voiceUnsupported => 'This device cannot record voice messages.';

  @override
  String get voiceHoldToRecord =>
      'Hold the microphone to record a voice message';

  @override
  String get voiceSlideToCancel => 'Slide to cancel';

  @override
  String get voiceTooShort => 'Hold longer to record a voice message.';

  @override
  String get voiceRecordingFailed =>
      'The recording could not be completed. Please try again.';

  @override
  String get messageStateSending => 'Sending';

  @override
  String get messageStateSent => 'Sent';

  @override
  String get messageStateDelivered => 'Delivered';

  @override
  String get messageStateRead => 'Read';

  @override
  String get messageStateFailed => 'Not sent';

  @override
  String get messageContentNotAllowed =>
      'Not sent: the caption has words that are not allowed';

  @override
  String get messageStatePendingApproval => 'Pending approval';

  @override
  String get messageStateRejected => 'Not approved';

  @override
  String messageRejectedReason(String reason) {
    return 'Not approved: $reason';
  }

  @override
  String get messageDeleted => 'This message was deleted';

  @override
  String get messageRetry => 'Retry';

  @override
  String get messageDiscard => 'Discard';

  @override
  String get messageQueuedOffline => 'Waiting for a connection';

  @override
  String get replyAction => 'Reply';

  @override
  String replyingTo(String name) {
    return 'Replying to $name';
  }

  @override
  String get reactAction => 'React';

  @override
  String get copyAction => 'Copy';

  @override
  String typingSingle(String name) {
    return '$name is typing…';
  }

  @override
  String typingMany(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count people are typing…',
      one: '$count person is typing…',
    );
    return '$_temp0';
  }

  @override
  String get loadingOlder => 'Loading earlier messages…';

  @override
  String get loadOlderFailed => 'Could not load earlier messages.';

  @override
  String get messagesEmptyTitle => 'No messages yet';

  @override
  String get messagesEmptyBody => 'Say hello to start the conversation.';

  @override
  String get groupMembersTitle => 'Members';

  @override
  String get groupMemberRoleParent => 'Parent';

  @override
  String get groupMemberRoleTeacher => 'Teacher';

  @override
  String get groupMemberRoleAdmin => 'Jawwid';

  @override
  String get groupApprovalNotice =>
      'Messages here are reviewed by Jawwid before everyone sees them.';

  @override
  String get callVoice => 'Voice call';

  @override
  String get callGroup => 'Group call';

  @override
  String get callIncoming => 'Incoming call';

  @override
  String get callConnecting => 'Connecting…';

  @override
  String get callReconnecting => 'Reconnecting…';

  @override
  String get callWaitingForReconnect =>
      'Connection lost. Waiting for them to reconnect…';

  @override
  String get callEndedConnectionLost => 'Call ended: the connection was lost';

  @override
  String get callHistoryConnectionLost => 'Connection lost';

  @override
  String get callAccept => 'Accept';

  @override
  String get callDecline => 'Decline';

  @override
  String get callEnd => 'End';

  @override
  String get callMute => 'Mute';

  @override
  String get callUnmute => 'Unmute';

  @override
  String get callSpeaker => 'Speaker';

  @override
  String get callHistoryTitle => 'Calls';

  @override
  String get callHistoryEmpty => 'No calls yet';

  @override
  String get callOutcomeAnswered => 'Answered';

  @override
  String get callOutcomeMissed => 'Missed';

  @override
  String get callOutcomeDeclined => 'Declined';

  @override
  String get callOutcomeInProgress => 'In progress';

  @override
  String callDuration(int minutes, int seconds) {
    return '${minutes}m ${seconds}s';
  }

  @override
  String get callFailedMicrophone =>
      'Jawwid needs microphone access to make calls.';

  @override
  String get callFailedNotAllowed => 'This call is not available.';

  @override
  String get callFailedOneLearnerLesson =>
      'This lesson is for one student. Every other child has their own lesson.';

  @override
  String get callFailedOneLearnerLessonStart =>
      'During a lesson, a call is for one student only.';

  @override
  String get callFailedNetwork =>
      'The call could not connect. Check your connection and try again.';

  @override
  String get callOutgoing => 'Calling…';

  @override
  String get callEnded => 'Call ended';

  @override
  String get callSendMessageInstead => 'Send a message instead';

  @override
  String get callNoAnswer => 'No answer';

  @override
  String get callMissedIncoming => 'Missed call';

  @override
  String get callAgain => 'Call again';

  @override
  String get callRecordVoice => 'Record voice message';

  @override
  String get callMessage => 'Message';

  @override
  String get callIncomingVoice => 'Incoming voice call';

  @override
  String get callAcademyName => 'Jawwid Academy';

  @override
  String get callVerifiedLabel => 'Official academy account';

  @override
  String get callVerifiedExplain =>
      'This is the official academy account, verified by the academy itself.';

  @override
  String get callRoleSupervisor => 'Supervisor';

  @override
  String get callRoleManager => 'Manager';

  @override
  String get callRoleTeacher => 'Teacher';

  @override
  String get notificationsTitle => 'Updates';

  @override
  String get notificationsEmpty => 'You are all caught up';

  @override
  String get notificationPermissionTitle => 'Turn on notifications';

  @override
  String get notificationPermissionBody =>
      'Notifications are how messages and calls from your teacher reach you in Jawwid. Tap Continue, then allow them on the next screen.';

  @override
  String get notificationPermissionAction => 'Open settings';

  @override
  String get profileTitle => 'Profile';

  @override
  String get settingsTitle => 'Settings';

  @override
  String get settingsLanguage => 'Language';

  @override
  String get settingsAppearance => 'Appearance';

  @override
  String get settingsAppearanceAuto => 'Auto';

  @override
  String get settingsAppearanceLight => 'Light';

  @override
  String get settingsAppearanceDark => 'Dark';

  @override
  String get settingsLanguageArabic => 'العربية';

  @override
  String get settingsLanguageEnglish => 'English';

  @override
  String get settingsLanguageSystem =>
      'Automatic (account language, then phone)';

  @override
  String get settingsNotifications => 'Notifications';

  @override
  String get settingsDevices => 'Devices & sessions';

  @override
  String get devicesThisDevice => 'This device';

  @override
  String devicesLastActive(String when) {
    return 'Last active $when';
  }

  @override
  String get devicesSignOutOther => 'Sign out this device';

  @override
  String devicesSignedIn(String date) {
    return 'Signed in $date';
  }

  @override
  String get devicesJustNow => 'just now';

  @override
  String devicesMinutesAgo(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count minutes ago',
      one: '1 minute ago',
    );
    return '$_temp0';
  }

  @override
  String devicesHoursAgo(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count hours ago',
      one: '1 hour ago',
    );
    return '$_temp0';
  }

  @override
  String devicesDaysAgo(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count days ago',
      one: '1 day ago',
    );
    return '$_temp0';
  }

  @override
  String get devicesNeverUsed => 'Not used since sign-in';

  @override
  String get devicesPlatformIphone => 'iPhone';

  @override
  String get devicesPlatformAndroid => 'Android phone';

  @override
  String get devicesPlatformWeb => 'Web browser';

  @override
  String get devicesPlatformUnknown => 'Unknown device';

  @override
  String devicesSignOutConfirmTitle(String device) {
    return 'Sign out $device?';
  }

  @override
  String get devicesSignOutConfirmBody =>
      'That device will need your password to sign in again.';

  @override
  String get devicesSignOutAllOthers => 'Sign out all other devices';

  @override
  String get devicesSignOutAllOthersConfirm =>
      'Sign out of every other device? Only this device stays signed in.';

  @override
  String get devicesSignedOutOne => 'Signed out of that device';

  @override
  String devicesSignedOutOthers(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'Signed out of $count devices',
      one: 'Signed out of 1 device',
      zero: 'No other devices were signed in',
    );
    return '$_temp0';
  }

  @override
  String get devicesSignOutFailed =>
      'Could not sign that device out. Try again.';

  @override
  String get devicesEmpty => 'No active sessions';

  @override
  String get appLockTitle => 'App lock';

  @override
  String appLockToggle(String platform) {
    String _temp0 = intl.Intl.selectLogic(platform, {
      'android': 'Lock with fingerprint, face (if supported) or screen lock',
      'other': 'Lock with Face ID, fingerprint or passcode',
    });
    return '$_temp0';
  }

  @override
  String get appLockRequired =>
      'Required for staff accounts: the app asks for Face ID, a fingerprint or the phone passcode when you open it.';

  @override
  String get appLockToggleSubtitle =>
      'Ask to unlock when you return to the app';

  @override
  String appLockUnavailable(String platform) {
    String _temp0 = intl.Intl.selectLogic(platform, {
      'android': 'Set up a fingerprint or a screen lock on this device to use app lock.',
      'other': 'Set up Face ID, a fingerprint or a passcode on this device to use app lock.',
    });
    return '$_temp0';
  }

  @override
  String get appLockOpenSettings => 'Open settings';

  @override
  String get appLockTimeoutLabel => 'Lock automatically';

  @override
  String get appLockTimeoutImmediately => 'Immediately';

  @override
  String get appLockTimeoutOneMinute => 'After 1 minute';

  @override
  String get appLockTimeoutFifteenMinutes => 'After 15 minutes';

  @override
  String get appLockTimeoutOneHour => 'After 1 hour';

  @override
  String get appLockReason => 'Unlock Jawwid';

  @override
  String get appLockLockedTitle => 'Jawwid is locked';

  @override
  String get appLockLockedBody => 'Unlock to see your chats.';

  @override
  String get appLockUnlockAction => 'Unlock';

  @override
  String get appLockFailed => 'Could not unlock. Try again.';

  @override
  String get appLockOfferTitle => 'Lock the app?';

  @override
  String appLockOfferBody(String platform) {
    String _temp0 = intl.Intl.selectLogic(platform, {
      'android': 'Use your fingerprint, face (if supported) or screen lock to open Jawwid, so your chats stay private if someone else picks up your phone. You can change this anytime in Settings.',
      'other': 'Use Face ID, your fingerprint or your passcode to open Jawwid, so your chats stay private if someone else picks up your phone. You can change this anytime in Settings.',
    });
    return '$_temp0';
  }

  @override
  String get appLockOfferAccept => 'Turn on';

  @override
  String get appLockOfferDecline => 'Not now';

  @override
  String get searchHint => 'Search your chats';

  @override
  String get searchEmpty => 'Nothing matched your search';

  @override
  String get retryAction => 'Try again';

  @override
  String get cancelAction => 'Cancel';

  @override
  String get okAction => 'OK';

  @override
  String get closeAction => 'Close';

  @override
  String get errorNetworkTitle => 'No connection';

  @override
  String get errorNetworkBody =>
      'Check your internet connection and try again.';

  @override
  String get errorTimeoutTitle => 'This is taking too long';

  @override
  String get errorServerTitle => 'Something went wrong';

  @override
  String get errorServerBody => 'Please try again in a moment.';

  @override
  String get errorForbiddenTitle => 'Not available';

  @override
  String get errorForbiddenBody => 'You do not have access to this.';

  @override
  String get errorNotFoundTitle => 'Not found';

  @override
  String get errorNotFoundBody => 'This is no longer available.';

  @override
  String get todayLabel => 'Today';

  @override
  String get yesterdayLabel => 'Yesterday';

  @override
  String get filterAll => 'All';

  @override
  String get filterUnread => 'Unread';

  @override
  String get filterGroups => 'Groups';

  @override
  String get filterHeld => 'Held';

  @override
  String get filterEmptyHeld => 'Nothing held';

  @override
  String get filterEmptyHeldBody =>
      'No chat has a held message waiting for a decision.';

  @override
  String get heldRowLabel => 'Held';

  @override
  String get heldPreview => 'A message is held for review';

  @override
  String get filterFavorites => 'Favourites';

  @override
  String get filterEmptyUnread => 'Nothing unread';

  @override
  String get filterEmptyUnreadBody =>
      'You have read everything. New messages will appear here.';

  @override
  String get filterEmptyGroups => 'No student groups yet';

  @override
  String get filterEmptyFavorites => 'No favourites yet';

  @override
  String get filterEmptyFavoritesBody =>
      'Press and hold a conversation to add it to your favourites.';

  @override
  String get favoriteAction => 'Add to favourites';

  @override
  String get unfavoriteAction => 'Remove from favourites';

  @override
  String get favoriteLabel => 'Favourite';

  @override
  String get searchClear => 'Clear search';

  @override
  String get searchEmptyBody => 'Search covers conversation and group names.';

  @override
  String get archivedShow => 'Show archived';

  @override
  String get archivedHide => 'Hide archived';

  @override
  String get chatArchiveTitle => 'Archive';

  @override
  String get chatArchiveOpen => 'Archive';

  @override
  String get chatArchiveDeadTitle => 'Nobody left to answer';

  @override
  String get chatArchiveDeadBody =>
      'A member left, or an account was removed or deactivated.';

  @override
  String get chatArchiveIdleTitle => 'Quiet for 30 days';

  @override
  String get chatArchiveIdleBody =>
      'Both people are still here but nobody wrote for 30 days. A new message brings the chat back to the main list.';

  @override
  String get chatArchiveEmptyTitle => 'The archive is empty';

  @override
  String get chatArchiveEmptyBody =>
      'Chats nobody can answer, and chats quiet for 30 days, will appear here.';

  @override
  String get chatArchiveErrorTitle => 'Could not load the archive';

  @override
  String get chatArchiveDeletePermanently => 'Delete permanently';

  @override
  String get chatArchiveDeleteTitle => 'Delete this chat permanently?';

  @override
  String chatArchiveDeleteBody(String title) {
    return '\"$title\" will be deleted for good. This cannot be undone, and it removes all its messages and media.';
  }

  @override
  String get chatArchiveDeleted => 'The chat was deleted permanently.';

  @override
  String get chatArchiveDeleteFailed => 'Could not delete the chat. Try again.';

  @override
  String get callHistoryEmptyBody => 'Calls you take part in will appear here.';

  @override
  String get callsUnavailableTitle => 'Calls are not available yet';

  @override
  String get callsUnavailableBody =>
      'Calling has not been switched on for this app yet. Nothing is missing from your account.';

  @override
  String get conversationActionsTitle => 'Conversation options';

  @override
  String get groupInfoTitle => 'Group info';

  @override
  String get groupLearnerLabel => 'Student';

  @override
  String get groupMemberUnresolved => 'Member';

  @override
  String get memberMessageAction => 'Message';

  @override
  String get myAccountTitle => 'My account';

  @override
  String get childrenTitle => 'Children';

  @override
  String get childGroupLabel => 'Group';

  @override
  String get childTeacherLabel => 'Teacher';

  @override
  String get childLevelLabel => 'Level';

  @override
  String get childSubscriptionLabel => 'Lesson package';

  @override
  String get childScheduleLabel => 'Schedule';

  @override
  String get childrenEmpty => 'No children are linked to your account yet.';

  @override
  String get contactInfoTitle => 'Contact information';

  @override
  String get contactInfoUnavailable =>
      'Jawwid does not hold phone numbers or email addresses in this app yet.';

  @override
  String get fieldNotAvailableYet => 'Not available yet';

  @override
  String get profileNoDirectContact =>
      'You can reach the teacher in your child\'s group.';

  @override
  String get messageActionsTitle => 'Message options';

  @override
  String get deleteAction => 'Delete';

  @override
  String get deleteForMeAction => 'Delete for me';

  @override
  String get deleteForEveryoneAction => 'Delete for everyone';

  @override
  String get deleteForMeExplainer => 'It stays visible to everyone else.';

  @override
  String get deleteForEveryoneExplainer =>
      'Removed from the conversation for everyone.';

  @override
  String get copiedConfirmation => 'Copied';

  @override
  String get openAction => 'Open';

  @override
  String get saveAction => 'Save';

  @override
  String get attachCamera => 'Camera';

  @override
  String get attachPhoto => 'Photo';

  @override
  String get attachFile => 'File';

  @override
  String get attachVideo => 'Video';

  @override
  String get attachRecordVideo => 'Record video';

  @override
  String get videoRecordPermissionDenied =>
      'Jawwid needs the camera and the microphone to record a video. You can allow them in Settings.';

  @override
  String get cancelUpload => 'Cancel sending';

  @override
  String uploadingPercent(String percent) {
    return 'Sending… $percent%';
  }

  @override
  String get attachmentPhotoLabel => 'Photo';

  @override
  String get attachmentFileLabel => 'File';

  @override
  String get attachmentVoiceLabel => 'Voice message';

  @override
  String get attachmentVideoLabel => 'Video';

  @override
  String get attachmentSendTitle => 'Send this?';

  @override
  String get attachmentTooLarge => 'That file is too large to send.';

  @override
  String get attachmentTypeNotAllowed =>
      'That kind of file can\'t be sent here.';

  @override
  String get attachmentPickFailed => 'Couldn\'t open that. Please try again.';

  @override
  String get cameraPermissionDenied =>
      'Jawwid needs permission to use the camera. You can allow it in Settings.';

  @override
  String get cameraUnavailable => 'This device has no camera available.';

  @override
  String get attachmentPermissionDenied =>
      'Jawwid needs permission to open your photos. You can allow it in Settings.';

  @override
  String get attachmentUnsupported => 'This device can\'t pick files.';

  @override
  String get attachmentUploadFailed =>
      'Unable to send the file. Please try again.';

  @override
  String get attachmentUploading => 'Sending…';

  @override
  String unreadDividerLabel(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count new messages',
      one: '1 new message',
    );
    return '$_temp0';
  }

  @override
  String get replyOriginalDeleted => 'This message was deleted';

  @override
  String get scrollToLatest => 'Jump to the latest message';

  @override
  String get replyOriginalUnavailable => 'Original message';

  @override
  String get mediaAndFilesTitle => 'Media & files';

  @override
  String get mediaPhotosTab => 'Photos';

  @override
  String get mediaFilesTab => 'Files';

  @override
  String get mediaVoiceTab => 'Voice';

  @override
  String get mediaEmpty => 'Nothing shared here yet';

  @override
  String get mediaEmptyBody =>
      'Photos, files and voice messages from this conversation appear here.';

  @override
  String get mediaLoadOlder => 'Load older';

  @override
  String get notificationsMuted => 'Notifications muted';

  @override
  String get notificationsMutedExplainer => 'You still receive messages.';

  @override
  String reactionCountSemantics(String emoji, int count) {
    return '$emoji, $count reactions';
  }

  @override
  String reactionYoursSemantics(String emoji) {
    return '$emoji, including yours';
  }

  @override
  String fileSizeKb(String size) {
    return '$size KB';
  }

  @override
  String fileSizeMb(String size) {
    return '$size MB';
  }

  @override
  String storyRingUnviewed(String label) {
    return 'Unviewed story: $label';
  }

  @override
  String storyRingViewed(String label) {
    return 'Viewed story: $label';
  }

  @override
  String get storyClose => 'Close story';

  @override
  String get storyPrevious => 'Previous story';

  @override
  String get storyNext => 'Next story';

  @override
  String get storyImageLabel => 'Story image';

  @override
  String get storyMediaFailed => 'This picture could not be loaded.';

  @override
  String get storyUnavailable => 'This story is no longer available.';

  @override
  String get storyVideoLabel => 'Story video';

  @override
  String get storyVideoFailed => 'This video could not be played.';

  @override
  String get storyVideoRetry => 'Try again';

  @override
  String get storyTextLabel => 'Story';

  @override
  String get storyVoiceLabel => 'Voice story';

  @override
  String get storyVoiceFailed => 'This voice note could not be played.';

  @override
  String get storyVoicePlay => 'Play voice story';

  @override
  String get storyVoicePause => 'Pause voice story';

  @override
  String get storyCtaWhatsApp => 'Chat on WhatsApp';

  @override
  String get storyCtaMessage => 'Send a message';

  @override
  String get storyCtaLink => 'Learn more';

  @override
  String get storyCtaFailed => 'That didn\'t open. Please try again.';

  @override
  String get storiesEmpty => 'No stories yet';

  @override
  String get storiesEmptyBody => 'Stories published to you will appear here.';

  @override
  String systemGroupCreated(String learner) {
    return 'Student Group created for $learner';
  }

  @override
  String get systemGroupCreatedNoLearner => 'Student Group created';

  @override
  String systemGroupMembersUpdated(int added, int removed) {
    return 'Group members updated (+$added / −$removed)';
  }

  @override
  String get systemGroupArchived => 'Group archived';

  @override
  String systemGroupSupervisorChanged(String name) {
    return '$name is now this group\'s supervisor';
  }

  @override
  String get systemGroupSupervisorChangedNoName =>
      'This group\'s supervisor changed';

  @override
  String systemDirectSupervisorChanged(String name) {
    return '$name is now your supervisor; the chat history is kept';
  }

  @override
  String get systemDirectSupervisorChangedNoName =>
      'Your supervisor changed; the chat history is kept';

  @override
  String get systemGroupLearnerDetached =>
      'A child of this group moved to another supervisor';

  @override
  String systemGroupLearnerAdded(String learner) {
    return '$learner joined this group';
  }

  @override
  String get systemGroupLearnerAddedNoName => 'A child joined this group';

  @override
  String systemCoverStarted(String cover, String supervisor) {
    return '$cover is covering for $supervisor';
  }

  @override
  String systemCoverExtended(String cover, String supervisor) {
    return '$cover is still covering for $supervisor';
  }

  @override
  String systemCoverEnded(String supervisor) {
    return '$supervisor is back; the cover has ended';
  }

  @override
  String get systemCoverStartedNoName => 'A backup supervisor is covering';

  @override
  String get systemCoverEndedNoName => 'The cover has ended';

  @override
  String conversationCoverLine(String cover) {
    return '$cover is covering';
  }

  @override
  String systemSeatJoined(String who) {
    return '$who joined to support';
  }

  @override
  String systemSeatSteppedIn(String who) {
    return '$who is following this chat';
  }

  @override
  String systemSeatLeft(String name) {
    return '$name left';
  }

  @override
  String systemSeatLeftIdle(String name) {
    return '$name left (no activity)';
  }

  @override
  String systemSeatWho(String name, String role) {
    return '$name ($role)';
  }

  @override
  String get systemSeatSomeone => 'A team member';

  @override
  String get systemSeatJoinedNoName => 'A team member joined';

  @override
  String get systemSeatSteppedInNoName =>
      'A team member is following this chat';

  @override
  String get systemSeatLeftNoName => 'A team member left';

  @override
  String get seatRoleTeacherSupervisor => 'teacher supervisor';

  @override
  String get seatRoleSupervisor => 'supervisor';

  @override
  String get seatRoleManager => 'manager';

  @override
  String get seatRoleAdministration => 'administration';

  @override
  String get systemUpdate => 'System update';

  @override
  String get lessonTicketsHeader => 'Lesson';

  @override
  String get ticketReport => 'Lesson report';

  @override
  String get ticketWriteReport => 'Write lesson report';

  @override
  String lessonsOtherLessons(int count) {
    return 'Other lessons ($count)';
  }

  @override
  String get lessonsOtherLessonsTitle => 'Other lessons';

  @override
  String lessonsOtherUnreported(int count) {
    return 'Other unreported lessons ($count)';
  }

  @override
  String get scheduleFilterAll => 'All';

  @override
  String scheduleFilterNeedsReport(int count) {
    return 'Needs a report ($count)';
  }

  @override
  String get scheduleNeedsReportHeader => 'Still owed a report';

  @override
  String get scheduleLessonNoActions => 'Nothing to do for this lesson now.';

  @override
  String get scheduleLessonLoadFailed =>
      'Couldn\'t load this lesson. Try again.';

  @override
  String get ticketAbsence => 'Student absent';

  @override
  String ticketLessonAt(String when) {
    return 'Lesson of $when';
  }

  @override
  String get reportCoveredLabel => 'What was covered';

  @override
  String get reportHomeworkLabel => 'Homework (optional)';

  @override
  String get reportRatingLabel => 'Rating (optional)';

  @override
  String get reportNoteLabel => 'Note (optional)';

  @override
  String get ticketAbsenceHint =>
      'No apology was received and the lesson time has passed.';

  @override
  String get ticketSubmit => 'Send';

  @override
  String get ticketSent => 'Sent';

  @override
  String get ticketFailed => 'Couldn\'t send. Please try again.';

  @override
  String get ticketNoLongerAllowed =>
      'This lesson can no longer be updated this way.';

  @override
  String get certificateAlreadySuggested =>
      'This certificate is already suggested for this child.';

  @override
  String get cardReportTitle => 'Lesson report';

  @override
  String get cardAbsenceTitle => 'Absent from the lesson';

  @override
  String get cardApologyTitle => 'Apology';

  @override
  String get cardTeacherApologyTitle => 'The teacher can\'t teach this lesson';

  @override
  String get cardCancelledTitle => 'Lesson cancelled';

  @override
  String get cardTeacherAbsentTitle =>
      'Lesson not held — the teacher was absent';

  @override
  String get cardLateApologyTitle => 'Late apology';

  @override
  String get cardRulingExcusedTitle => 'Apology accepted';

  @override
  String get cardRulingCreditedTitle => 'Recorded as an absence';

  @override
  String get cardUnderReview => 'Under review by the supervision team';

  @override
  String get cardMakeupOwed => 'A make-up lesson will be arranged.';

  @override
  String get cardCovered => 'Covered';

  @override
  String get cardHomework => 'Homework';

  @override
  String get cardRating => 'Rating';

  @override
  String get cardNote => 'Note';

  @override
  String get cardReason => 'Reason';

  @override
  String get cardMakeupLesson => 'Make-up lesson';

  @override
  String get cardMakeupInsteadOf => 'Instead of the lesson on';

  @override
  String get cardStaffReason => 'Reason (staff and the teacher only)';

  @override
  String get cardStaffNote => 'Note (staff and the teacher only)';

  @override
  String get cardFamilyDetails =>
      'Details from the family (staff and the teacher only)';

  @override
  String get excuseCategoryTravel => 'Travel';

  @override
  String get excuseCategoryIllness => 'Illness';

  @override
  String get excuseCategoryExams => 'Exams';

  @override
  String get excuseCategoryEmergency => 'An emergency';

  @override
  String get excuseCategoryOther => 'Other';

  @override
  String get ticketBookMakeup => 'Book the make-up lesson';

  @override
  String get makeupPickDay => 'Choose a day';

  @override
  String get makeupPickTime => 'Choose a time';

  @override
  String get makeupNoSlots =>
      'No free times in the next two weeks. The supervision team will arrange the make-up.';

  @override
  String get makeupBook => 'Book';

  @override
  String makeupLength(int minutes) {
    return '$minutes minutes';
  }

  @override
  String get scheduleChangeNoOptions =>
      'There are no other free times right now.';

  @override
  String get ticketLoadFailed =>
      'Couldn\'t load the free times. Please try again.';

  @override
  String get cardMakeupBookedTitle => 'Make-up lesson booked';

  @override
  String get cardMakeupResolvedTitle => 'Missed lesson resolved';

  @override
  String get cardMakeupActionSubstitute => 'A substitute teacher';

  @override
  String get cardMakeupActionCredit => 'A credit to the family';

  @override
  String get cardMakeupActionExtension => 'The package is extended';

  @override
  String get cardMakeupActionWaived => 'No make-up needed';

  @override
  String get cardScheduleRequestedTitle =>
      'Request to change the regular times';

  @override
  String get cardScheduleApprovedTitle => 'New regular times confirmed';

  @override
  String get cardScheduleRejectedTitle =>
      'The change of regular times was not approved';

  @override
  String cardEveryWeek(String when) {
    return 'Every $when';
  }

  @override
  String get tabSchedule => 'Schedule';

  @override
  String get scheduleEmpty => 'No lessons in the next two weeks.';

  @override
  String get scheduleLoadFailed => 'Couldn\'t load your schedule.';

  @override
  String get phaseUpcoming => 'Upcoming';

  @override
  String get phaseInProgress => 'In progress';

  @override
  String get phaseAwaitingClose => 'Needs report';

  @override
  String get phaseOverdue => 'Report overdue';

  @override
  String get outcomeHeld => 'Held';

  @override
  String get outcomeStudentApology => 'Student apologised';

  @override
  String get outcomeTeacherApology => 'Teacher apologised';

  @override
  String get outcomeAdminCancelled => 'Cancelled';

  @override
  String get outcomeStudentNoShow => 'Student absent';

  @override
  String get outcomeTeacherNoShow => 'Teacher absent';

  @override
  String get outcomeRescheduled => 'Moved';

  @override
  String get lessonKindMakeup => 'Make-up';

  @override
  String get cardTransferredTitle => 'New teacher';

  @override
  String cardTransferredBody(String teacher) {
    return '$teacher will teach from now on.';
  }

  @override
  String get cardHandoverTitle => 'A new student';

  @override
  String get cardHandoverFrom => 'Previous teacher';

  @override
  String get cardHandoverNote => 'Handover';

  @override
  String get cardPausedTitle => 'Lessons paused';

  @override
  String cardPausedUntil(String date) {
    return 'Until $date';
  }

  @override
  String get cardStoppedTitle => 'Lessons stopped';

  @override
  String get cardReturnSoonTitle => 'Lessons resume soon';

  @override
  String cardReturnOn(String date) {
    return 'Back on $date';
  }

  @override
  String get cardResumedTitle => 'Lessons resumed';

  @override
  String get cardBonusTitle => 'A bonus for you';

  @override
  String get progressTitle => 'This month';

  @override
  String get progressAttended => 'Attended';

  @override
  String get progressApologised => 'Apologised';

  @override
  String get progressAbsent => 'Absent';

  @override
  String progressStreak(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count lessons in a row',
      one: '1 lesson in a row',
      zero: 'No streak yet',
    );
    return '$_temp0';
  }

  @override
  String progressAllTime(int count) {
    return '$count lessons attended in total';
  }

  @override
  String progressMakeupsOwed(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count make-up lessons owed',
      one: '1 make-up lesson owed',
    );
    return '$_temp0';
  }

  @override
  String progressNext(String when) {
    return 'Next lesson: $when';
  }

  @override
  String progressLastCovered(String covered) {
    return 'Last lesson: $covered';
  }

  @override
  String get progressCertificates => 'Certificates will appear here.';

  @override
  String get progressUnavailable => 'Progress isn\'t available right now.';

  @override
  String get scheduleViewList => 'List';

  @override
  String get scheduleViewDay => 'Day';

  @override
  String get scheduleViewWeek => 'Week';

  @override
  String get scheduleViewMonth => 'Month';

  @override
  String get calendarPrevious => 'Previous';

  @override
  String get calendarNext => 'Next';

  @override
  String get calendarToday => 'Today';

  @override
  String get calendarLoadFailed => 'Couldn\'t load your schedule. Try again.';

  @override
  String calendarBooked(String hours) {
    return '$hours h of lessons';
  }

  @override
  String calendarHeld(String hours) {
    return '$hours h held';
  }

  @override
  String calendarStudents(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count students',
      one: '1 student',
      zero: 'No students',
    );
    return '$_temp0';
  }

  @override
  String calendarTrialStudents(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '+$count trial students',
      one: '+1 trial student',
    );
    return '$_temp0';
  }

  @override
  String calendarShiftUsed(String percent) {
    return '$percent of your shift booked';
  }

  @override
  String calendarEmptyInShift(String hours) {
    return '$hours h empty in your shift';
  }

  @override
  String calendarOutsideHours(String hours) {
    return '$hours h outside your shift';
  }

  @override
  String get calendarLegendEmpty => 'Available time without a student';

  @override
  String get calendarLegendOutside => 'Outside the shift';

  @override
  String get calendarLegendLeave => 'Leave';

  @override
  String get calendarLegendWork => 'Working hours';

  @override
  String get calendarStatusActive => 'Active';

  @override
  String get calendarStatusTrial => 'Trial';

  @override
  String get calendarStatusPaused => 'Temporarily paused';

  @override
  String get calendarOutsideShift => 'Outside the shift';

  @override
  String get calendarNoLessons => 'No lessons';

  @override
  String calendarDayLessons(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count lessons',
      one: '1 lesson',
      zero: 'No lessons',
    );
    return '$_temp0';
  }

  @override
  String calendarTimesIn(String zone) {
    return 'Times in $zone';
  }

  @override
  String calendarHoursShort(String hours) {
    return '$hours h';
  }

  @override
  String get workloadTitle => 'This month';

  @override
  String workloadHeld(int lessons, String hours) {
    return '$lessons lessons · $hours h';
  }

  @override
  String workloadNeedsReport(int count) {
    return '$count need a report';
  }

  @override
  String workloadOnTime(String percent) {
    return '$percent reports on time';
  }

  @override
  String get supervisionChatTitle => 'Supervision';

  @override
  String get supervisionChatSubtitle => 'Teachers department · private';

  @override
  String get supervisionTicketsHeader => 'Requests';

  @override
  String get ticketCertificate => 'Suggest a certificate';

  @override
  String get ticketLeave => 'Request leave';

  @override
  String get certificateFormTitle => 'Suggest a certificate';

  @override
  String get certificateFormHint =>
      'Sent privately to the student\'s Operations supervisor, who decides. If it is accepted, the certificate is designed and posted to the student\'s group, where you and the parents receive it.';

  @override
  String get certificateStudent => 'Student';

  @override
  String get certificateTitleField => 'Certificate';

  @override
  String get certificateTitleHint => 'e.g. Juz Amma';

  @override
  String get certificateAchievement => 'Achievement';

  @override
  String get certificateAchievedOn => 'Date achieved';

  @override
  String get certificateGrade => 'Grade (optional)';

  @override
  String get certificatePrintedName => 'Name as it should be printed';

  @override
  String get certificateNote => 'Note to the department (optional)';

  @override
  String get leaveFormTitle => 'Request leave';

  @override
  String get leaveFormHint =>
      'Sent privately to the Teachers department. Approved days are deducted from your balance.';

  @override
  String get leaveFirstDay => 'First day';

  @override
  String get leaveLastDay => 'Last day';

  @override
  String get leaveReason => 'Reason';

  @override
  String leaveDaysCount(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count days',
      one: '1 day',
    );
    return '$_temp0';
  }

  @override
  String leaveBalanceNow(String balance) {
    return 'Your balance now: $balance';
  }

  @override
  String get leaveSameYear => 'Send a separate request for each year.';

  @override
  String get leaveLastBeforeFirst => 'The last day is before the first day.';

  @override
  String get formRequired => 'Required';

  @override
  String get formSend => 'Send';

  @override
  String get myLeaveTitle => 'My leave';

  @override
  String myLeaveAllowance(String year) {
    return 'Allowance $year';
  }

  @override
  String get myLeaveUsed => 'Used';

  @override
  String get myLeaveBalance => 'Balance';

  @override
  String get myLeaveNoAllowance => 'Not set yet';

  @override
  String get myLeaveNoRequests => 'No leave requests this year.';

  @override
  String get myLeaveRequest => 'Request leave';

  @override
  String get myLeaveWithdraw => 'Withdraw';

  @override
  String get myLeaveWithdrawConfirm => 'Withdraw this leave request?';

  @override
  String get leaveStateRequested => 'Waiting';

  @override
  String get leaveStateApproved => 'Approved';

  @override
  String get leaveStateDeclined => 'Not approved';

  @override
  String get leaveStateWithdrawn => 'Withdrawn';

  @override
  String get leaveStateCancelled => 'Cancelled';

  @override
  String get cardCertificateRequestedTitle => 'Certificate suggestion';

  @override
  String get cardCertificateIssuedTitle => 'Certificate';

  @override
  String get cardCertificateDeclinedTitle =>
      'Certificate suggestion not approved';

  @override
  String get cardCertificateAcceptedTitle => 'Certificate suggestion accepted';

  @override
  String get cardCertificateAwardedTitle => 'Certificate of appreciation';

  @override
  String get cardAwardType => 'Award';

  @override
  String get cardAwardPeriod => 'Period';

  @override
  String get cardAwardThanks =>
      'Thank you for your work! The certificate is attached.';

  @override
  String get cardLeaveRequestedTitle => 'Leave request';

  @override
  String get cardLeaveApprovedTitle => 'Leave approved';

  @override
  String get cardLeaveDeclinedTitle => 'Leave not approved';

  @override
  String get cardLeaveWithdrawnTitle => 'Leave request withdrawn';

  @override
  String get cardLeaveCancelledTitle => 'Leave cancelled';

  @override
  String get cardAchievement => 'Achievement';

  @override
  String get cardGrade => 'Grade';

  @override
  String get cardDays => 'Days';

  @override
  String get cardBalance => 'Balance';

  @override
  String get cardDaysReturned => 'Days returned';

  @override
  String get cardCongratulations =>
      'Congratulations! The certificate is attached.';

  @override
  String get leaveNotAllowed =>
      'These dates can\'t be requested: they overlap another request or have already passed.';

  @override
  String get progressCertificatesTitle => 'Certificates';

  @override
  String get cardDisciplineWarningTitle => 'Warning';

  @override
  String get cardDisciplineDeduction1Title => 'First deduction';

  @override
  String get cardDisciplineDeduction2Title => 'Second deduction';

  @override
  String get cardDisciplineTemporaryTitle => 'Temporary suspension';

  @override
  String get cardDisciplinePermanentTitle => 'Permanent suspension';

  @override
  String get cardViolation => 'What happened';

  @override
  String cardViolationLate(String minutes) {
    return '$minutes minutes late';
  }

  @override
  String get cardViolationNoShow => 'Absent from the lesson';

  @override
  String get cardViolationApology => 'Apologised for the lesson';

  @override
  String get cardViolationAbsence => 'Absent';

  @override
  String get cardViolationComplaint => 'A complaint was upheld';

  @override
  String chatTeacherOnLeave(String name, String date) {
    return '$name is on leave until $date. Messages still reach them.';
  }

  @override
  String chatTeacherAway(String name, String date) {
    return '$name is away until $date. Messages still reach them.';
  }

  @override
  String cardViolationStep(String step) {
    return 'Violation $step this month';
  }

  @override
  String get cardPayrollNote => 'The amount is set in payroll.';

  @override
  String get trialGroupTitle => 'Trial lessons';

  @override
  String get trialGroupSubtitle => 'Sales · staff only';

  @override
  String get trialTicketsHeader => 'Trials';

  @override
  String get trialReportTitle => 'Trial report';

  @override
  String get trialAttended => 'Attended';

  @override
  String get trialDidNotAttend => 'Did not attend';

  @override
  String get trialCovered => 'What was covered';

  @override
  String get trialRating => 'Rating';

  @override
  String get trialNote => 'Note (optional)';

  @override
  String get cardTrialBookedTitle => 'Trial lesson booked';

  @override
  String get cardTrialCancelledTitle => 'Trial cancelled';

  @override
  String get cardTrialReportTitle => 'Trial report';

  @override
  String get cardTrialNoShowTitle =>
      'The student did not attend the trial lesson.';

  @override
  String get cardTrialSubscribedTitle => 'The student has enrolled.';

  @override
  String get cardTrialNotSubscribedTitle => 'The student did not enrol.';

  @override
  String get cardTrialLevel => 'Level';

  @override
  String get cardTrialCorrectionTitle => 'Outcome corrected';

  @override
  String get cardTrialNewOutcome => 'Now';

  @override
  String get callsSearchHint => 'Search by name';

  @override
  String get callActionStart => 'Start call';

  @override
  String get callActionNewLink => 'New call link';

  @override
  String get callActionSelectMember => 'Select a member';

  @override
  String get callActionSchedule => 'Schedule call';

  @override
  String get callsSectionUpcoming => 'Upcoming';

  @override
  String get callsSectionFavorites => 'Favourites';

  @override
  String get callsSectionRecent => 'Recent';

  @override
  String get callsUpcomingEmpty => 'No scheduled calls';

  @override
  String get callsUpcomingError => 'Upcoming calls could not be loaded.';

  @override
  String get callsFavoritesEmpty =>
      'Add a chat to your favourites to call it from here.';

  @override
  String get callsSearchNoMatch => 'Nothing matched your search';

  @override
  String get callsUnnamed => 'Unnamed chat';

  @override
  String get callBack => 'Call back';

  @override
  String get callDirectionOutgoing => 'Outgoing';

  @override
  String get callDirectionIncoming => 'Incoming';

  @override
  String callWhen(String day, String time) {
    return '$day, $time';
  }

  @override
  String get callPickerPeople => 'People';

  @override
  String get callPickerGroups => 'Groups';

  @override
  String get callPickerEmpty => 'There are no chats to choose from.';

  @override
  String get callPickerNoMatch => 'No chats match your search';

  @override
  String get callRefusedParentGroup =>
      'Only staff or the teacher can start a group call';

  @override
  String get callRefusedGeneric => 'Calls are not available in this chat';

  @override
  String get scheduledCallDefaultTitle => 'Scheduled call';

  @override
  String get scheduledCallLinkLabel => 'Call link';

  @override
  String get scheduledCallStateOpen => 'Open now';

  @override
  String get scheduledCallStateUpcoming => 'Scheduled';

  @override
  String get scheduledCallJoin => 'Join';

  @override
  String get scheduledCallCancel => 'Cancel call';

  @override
  String get scheduledCallCancelConfirmTitle => 'Cancel this call?';

  @override
  String get scheduledCallCancelConfirmBody =>
      'Everyone in the chat will see that it was cancelled.';

  @override
  String get scheduledCallKeep => 'Keep';

  @override
  String get scheduledCallCancelled => 'Call cancelled';

  @override
  String scheduledCallBy(String name) {
    return 'By $name';
  }

  @override
  String get scheduledCallJoinHint =>
      'You can join from 10 minutes before the start.';

  @override
  String get scheduledJoinNotJoinable =>
      'This call is not open to join right now';

  @override
  String get scheduledJoinWaitingForHost =>
      'The call starts when staff or the teacher join';

  @override
  String get scheduledJoinBusy => 'Finish your current call first';

  @override
  String get callScheduleDate => 'Date';

  @override
  String get callScheduleTime => 'Time';

  @override
  String get callScheduleTitleLabel => 'Title (optional)';

  @override
  String get callScheduleInPast => 'Choose a time in the future';

  @override
  String callSchedulePosted(String chat) {
    return 'Scheduled — posted in $chat';
  }

  @override
  String callLinkPosted(String chat) {
    return 'Call link posted in $chat';
  }

  @override
  String get callLinkJoinNow => 'Join now';

  @override
  String get callLinkOpenChat => 'Open chat';

  @override
  String get profilePhotoTitle => 'Profile photo';

  @override
  String get profilePhotoHint => 'Everyone you chat with sees this photo.';

  @override
  String get profilePhotoAdd => 'Add photo';

  @override
  String get profilePhotoChange => 'Change photo';

  @override
  String get profilePhotoRemove => 'Remove photo';

  @override
  String get profilePhotoSaving => 'Saving…';

  @override
  String get profilePhotoFailed => 'The photo could not be saved. Try again.';

  @override
  String get profilePhotoInvalid =>
      'Use a JPEG, PNG or WebP photo, at least 64 × 64 pixels and under 2 MB.';

  @override
  String get childrenPhotosTitle => 'Children\'s photos';

  @override
  String get childrenPhotosHint =>
      'Shown in your child\'s groups, to their teacher and supervisor.';

  @override
  String get starAction => 'Star';

  @override
  String get unstarAction => 'Unstar';

  @override
  String get pinAction => 'Pin message';

  @override
  String get unpinAction => 'Unpin message';

  @override
  String get starredMark => 'Starred';

  @override
  String get pinnedMark => 'Pinned';

  @override
  String get pinnedBannerOne => 'Pinned message';

  @override
  String pinnedBannerOf(int index, int total) {
    return 'Pinned message $index of $total';
  }

  @override
  String get starredMessagesTitle => 'Starred messages';

  @override
  String get starredMessagesEmpty =>
      'No starred messages yet. Long-press a message and choose Star.';

  @override
  String get forwardAction => 'Forward';

  @override
  String get forwardTitle => 'Forward to…';

  @override
  String get forwardEmpty => 'No chats to forward to.';

  @override
  String forwardSendTo(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'Send to $count',
      zero: 'Send',
    );
    return '$_temp0';
  }

  @override
  String get forwardMax => 'You can choose at most 10 chats.';

  @override
  String forwardDone(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'Forwarded to $count chats',
      one: 'Forwarded to 1 chat',
    );
    return '$_temp0';
  }

  @override
  String get forwardedLabel => 'Forwarded';

  @override
  String get sentBySupportLabel => 'Sent by support';

  @override
  String sentByCoveringLabel(String name, String supervisor) {
    return '$name, covering for $supervisor';
  }

  @override
  String get editedMark => 'Edited';

  @override
  String get selectAction => 'Select';

  @override
  String get moreActions => 'More';

  @override
  String selectedCount(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count selected',
      one: '1 selected',
    );
    return '$_temp0';
  }

  @override
  String get cancelSelection => 'Cancel selection';

  @override
  String get searchInChat => 'Search in chat';

  @override
  String get searchMessagesHint => 'Search messages';

  @override
  String get searchClose => 'Close search';

  @override
  String get searchOlder => 'Older match';

  @override
  String get searchNewer => 'Newer match';

  @override
  String get searchNoMatches => 'No matching messages';

  @override
  String get searchFilterAll => 'All';

  @override
  String get searchFilterMedia => 'Photos & videos';

  @override
  String get searchFilterFiles => 'Files';

  @override
  String get searchFilterVoice => 'Voice messages';

  @override
  String get searchFilterLinks => 'Links';

  @override
  String get searchPickDate => 'Jump to date';

  @override
  String get searchNoMessagesFromDate => 'No messages from that date on';

  @override
  String get searchClearDate => 'Clear date';

  @override
  String get mediaMediaTab => 'Photos & videos';

  @override
  String get mediaLinksTab => 'Links';

  @override
  String get mediaOpenInChat => 'Show in chat';

  @override
  String get searchTooShort => 'Type at least 2 characters';

  @override
  String searchPosition(int index, String total) {
    return '$index of $total';
  }

  @override
  String get searchPeopleSection => 'People';

  @override
  String get membersSearchHint => 'Search members';

  @override
  String get membersSearchNone => 'No member matches your search';

  @override
  String get searchMessagesSection => 'Messages';

  @override
  String get searchMessagesNone => 'No matching messages in your chats';

  @override
  String get chatThemeAction => 'Chat theme';

  @override
  String get chatWallpaperBadType =>
      'That is not a valid JPEG, PNG or WebP image.';

  @override
  String get chatWallpaperTooLarge => 'That image is too large (4 MB at most).';

  @override
  String get chatWallpaperBadSize =>
      'The image must be between 200 and 4096 pixels on each side.';

  @override
  String get chatWallpaperAnimated =>
      'An animated image cannot be used as a wallpaper.';

  @override
  String get chatThemeHint =>
      'Only you see this. It changes this chat\'s background on all your devices.';

  @override
  String get chatThemeDefault => 'Default';

  @override
  String get chatThemeLagoon => 'Lagoon';

  @override
  String get chatThemeSand => 'Sand';

  @override
  String get chatThemeRose => 'Rose';

  @override
  String get chatThemeSky => 'Sky';

  @override
  String get chatThemeLilac => 'Lilac';

  @override
  String get chatThemeOlive => 'Olive';

  @override
  String get chatThemeSlate => 'Slate';

  @override
  String get chatThemeDusk => 'Dusk';

  @override
  String get chatWallpaperTitle => 'Photo wallpaper';

  @override
  String get chatWallpaperChoose => 'Choose a photo';

  @override
  String get chatWallpaperReplace => 'Change photo';

  @override
  String get chatWallpaperRemove => 'Remove photo';

  @override
  String get teacherProfileTitle => 'Teacher professional profile';

  @override
  String get teacherProfileSettingsEntry => 'Professional profile';

  @override
  String get teacherProfileSettingsSubtitle => 'What families read about you';

  @override
  String get teacherProfileAboutSection => 'About';

  @override
  String get teacherProfileBioLabel => 'Bio';

  @override
  String get teacherProfileBioHint => 'A short introduction for families.';

  @override
  String get teacherProfileProfessionalSection => 'Professional information';

  @override
  String get teacherProfileSpecializationLabel => 'Specialization';

  @override
  String get teacherProfileQualificationsLabel => 'Qualifications';

  @override
  String get teacherProfileExperienceLabel => 'Experience';

  @override
  String get teacherProfileLanguagesLabel => 'Languages';

  @override
  String get teacherProfileLanguagesHint =>
      'Separate each language with a comma.';

  @override
  String get teacherProfileCertificatesSection => 'Certificates';

  @override
  String get teacherProfileCertificatesEmpty => 'No certificates yet.';

  @override
  String get teacherProfileAddCertificate => 'Add certificate';

  @override
  String get teacherProfileCertificateTitleLabel => 'Certificate title';

  @override
  String get teacherProfileCertificateIssuerLabel => 'Issuing organization';

  @override
  String get teacherProfileCertificateYearLabel => 'Year issued';

  @override
  String get teacherProfileCertificateFile => 'Choose file';

  @override
  String teacherProfileCertificateFileChosen(String name) {
    return '$name ready to upload';
  }

  @override
  String get teacherProfileCertificateUploading => 'Uploading…';

  @override
  String get teacherProfileCertificateOpen => 'Open';

  @override
  String get teacherProfileCertificateRemove => 'Remove';

  @override
  String get teacherProfileCertificateRemoveTitle => 'Remove this certificate?';

  @override
  String get teacherProfileCertificateRemoveBody =>
      'It will be removed from your profile. The file is deleted.';

  @override
  String get teacherProfileCertificatePending => 'Awaiting review';

  @override
  String get teacherProfileCertificateApproved => 'Approved';

  @override
  String get teacherProfileCertificateRejected => 'Not accepted';

  @override
  String get teacherProfileSave => 'Save';

  @override
  String get teacherProfileSaving => 'Saving…';

  @override
  String get teacherProfileSaved => 'Saved';

  @override
  String get teacherProfileEmptyTitle => 'Build your professional profile';

  @override
  String get teacherProfileEmptyBody =>
      'Tell families about your background. Your changes are saved and visible right away.';

  @override
  String get teacherProfileUnavailable =>
      'Your professional profile is not available right now.';

  @override
  String get teacherProfileCertificateTitleRequired =>
      'Give the certificate a title.';

  @override
  String get teacherProfileCertificateFileRequired => 'Choose a file first.';

  @override
  String get teacherProfileCertificateBadType => 'Choose a PDF, JPEG or PNG.';

  @override
  String get teacherProfileCertificateTooLarge =>
      'That file is larger than 10 MB.';

  @override
  String get teacherProfileCertificateEdit => 'Edit';

  @override
  String get teacherProfileCertificateEditTitle => 'Edit certificate';

  @override
  String get teacherProfileCertificateEditNote =>
      'Editing the details sends this certificate for review again. The file is not changed.';

  @override
  String get teacherProfileNameLabel => 'Your name';

  @override
  String get teacherProfileNameSave => 'Save name';

  @override
  String get teacherProfileNameSaved => 'Name saved';

  @override
  String get teacherProfileNameRequired => 'Enter your name.';

  @override
  String get teacherProfilePhotoChoose => 'Profile photo';

  @override
  String get teacherProfilePhotoReplace => 'Replace photo';

  @override
  String get teacherProfilePhotoRemove => 'Remove photo';

  @override
  String get teacherProfilePhotoRemoveTitle => 'Remove your photo?';

  @override
  String get teacherProfilePhotoRemoveBody =>
      'Your profile will show your initials instead.';

  @override
  String get teacherProfilePhotoUploading => 'Uploading photo…';

  @override
  String get teacherProfileCertificateSave => 'Save certificate';

  @override
  String get myProfileTitle => 'My profile';

  @override
  String get myProfileSettingsSubtitle => 'Your photo, name and about';

  @override
  String get profileAboutLabel => 'About';

  @override
  String get profileAboutHint => 'A little about you';

  @override
  String get profileAboutEmpty => 'Nothing added yet';

  @override
  String get profileNameLabel => 'Name';

  @override
  String get profileNameEmptyError => 'Please enter a name';

  @override
  String get profileNameTooLongError => 'That name is too long';

  @override
  String get profileAboutTooLongError => 'That is too long';

  @override
  String get profileEdit => 'Edit';

  @override
  String get profileSave => 'Save';

  @override
  String get profileCancel => 'Cancel';

  @override
  String get profileSaved => 'Saved';

  @override
  String get profileSaveFailed => 'That could not be saved. Please try again.';

  @override
  String get profilePhotoRemoveFailed =>
      'That photo could not be removed. Please try again.';

  @override
  String get profilePhotoEditLabel => 'Change your photo';

  @override
  String profileChildPhotoEditLabel(String name) {
    return 'Change $name\'s photo';
  }

  @override
  String profileChildEditTitle(String name) {
    return '$name\'s profile';
  }

  @override
  String get profileLoadFailed => 'Your profile could not be loaded.';

  @override
  String get ticketReportChoose => 'What happened in this lesson?';

  @override
  String get ticketReportAttended => 'Student attended';

  @override
  String get ticketReportNotAttended => 'Student did not attend';

  @override
  String get ticketAbsenceConfirm =>
      'The group will be told that the student did not attend this lesson.';

  @override
  String get reportLessonNumberLabel => 'Lesson number';

  @override
  String get reportTopicsLabel => 'What did the student learn?';

  @override
  String get reportDetailsLabel => 'Details (optional, short)';

  @override
  String get reportPerformanceLabel => 'Performance in this lesson';

  @override
  String get reportNextLabel => 'For the next lesson';

  @override
  String get reportHomeworkDetailsLabel => 'Homework details (optional)';

  @override
  String get reportPrivateNoteLabel => 'Private note (supervisors only)';

  @override
  String get reportNeedsCovered => 'Choose a topic or write a short line.';

  @override
  String get reportEdit => 'Edit report';

  @override
  String get reportUpdated => 'Report updated';

  @override
  String get topicNewMemorization => 'New memorization';

  @override
  String get topicRevision => 'Revision';

  @override
  String get topicRecitation => 'Recitation';

  @override
  String get topicTajweed => 'Tajweed rules';

  @override
  String get topicReading => 'Reading';

  @override
  String get topicWriting => 'Writing';

  @override
  String get topicGrammar => 'Grammar';

  @override
  String get topicVocabulary => 'Vocabulary';

  @override
  String get topicIslamicStudies => 'Islamic studies';

  @override
  String get topicAssessment => 'Test / assessment';

  @override
  String get taskMemorizeNew => 'Memorize the new part';

  @override
  String get taskRevisePrevious => 'Revise previous lessons';

  @override
  String get taskPractiseRecitation => 'Practise recitation';

  @override
  String get taskPractiseReading => 'Practise reading';

  @override
  String get taskWrittenHomework => 'Written homework';

  @override
  String get taskPrepareNext => 'Prepare the next lesson';

  @override
  String get taskNothing => 'Nothing this time';

  @override
  String get level5 => 'Excellent';

  @override
  String get level4 => 'Very good';

  @override
  String get level3 => 'Good';

  @override
  String get level2 => 'Fair';

  @override
  String get level1 => 'Needs more work';

  @override
  String get cardLessonNumber => 'Lesson no.';

  @override
  String get cardNextLesson => 'For the next lesson';

  @override
  String get cardPerformance => 'Performance';

  @override
  String get cardCorrectedTitle => 'Lesson record corrected';

  @override
  String get cardCorrectedNow => 'Now recorded as';

  @override
  String get cardExcusedAfterTitle => 'Excused after the lesson started';

  @override
  String get cardReportCorrected => 'Corrected by the supervisor';

  @override
  String get cardOutcomeHeld => 'The student attended';

  @override
  String get cardOutcomeStudentNoShow => 'The student did not attend';

  @override
  String get cardOutcomeExcusedBefore => 'Student excused before the start';

  @override
  String get cardOutcomeExcusedAfter => 'Student excused after the start';

  @override
  String get cardOutcomeTeacherApology => 'The teacher apologised';

  @override
  String get cardOutcomeTeacherNoShow => 'The teacher was absent';

  @override
  String get cardOutcomeCancelled => 'Cancelled';

  @override
  String get makeupOtherTime => 'Another agreed date and time';

  @override
  String get makeupAgreedHint =>
      'Record the make-up once you and the family have agreed on a time.';

  @override
  String makeupChosen(String when) {
    return 'Chosen: $when';
  }

  @override
  String get groupChildrenTitle => 'Children in this group';

  @override
  String groupChildAge(int age) {
    String _temp0 = intl.Intl.pluralLogic(
      age,
      locale: localeName,
      other: '$age years',
      one: '1 year',
    );
    return '$_temp0';
  }

  @override
  String get groupChildAgeLabel => 'Age';

  @override
  String get groupChildCourse => 'Course';

  @override
  String get groupChildSchedule => 'Lesson days and times';

  @override
  String get groupChildPackage => 'Package';

  @override
  String groupChildPackageLessons(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count lessons',
      one: '1 lesson',
    );
    return '$_temp0';
  }

  @override
  String get groupChildTeacher => 'Teacher';

  @override
  String get groupChildNotSet => 'Not set';

  @override
  String get groupChildNoSchedule => 'No regular times yet';

  @override
  String groupChildMinutes(int minutes) {
    String _temp0 = intl.Intl.pluralLogic(
      minutes,
      locale: localeName,
      other: '$minutes min',
      one: '1 min',
    );
    return '$_temp0';
  }

  @override
  String get signupOpen => 'First time? Set up your account';

  @override
  String get signupTitle => 'Set up your account';

  @override
  String get signupEmailIntro =>
      'Enter the e-mail address you gave the academy when you enrolled.';

  @override
  String get signupEmailLabel => 'E-mail';

  @override
  String get signupEmailInvalid => 'Enter a valid e-mail address.';

  @override
  String get signupSendCode => 'Get my code';

  @override
  String get signupCodeSent =>
      'Your supervisor will send you a 6-digit code on WhatsApp. Enter it below with the password you want.';

  @override
  String get signupCodeLabel => '6-digit code';

  @override
  String get signupPasswordLabel => 'New password (at least 4 characters)';

  @override
  String get signupPasswordConfirmLabel => 'Repeat the password';

  @override
  String get signupPasswordTooShort => 'Use at least 4 characters.';

  @override
  String get signupPasswordsDiffer => 'The passwords do not match.';

  @override
  String get signupFinish => 'Set up my account';

  @override
  String get signupCodeInvalid =>
      'The e-mail and the code do not match. Check that the e-mail is typed correctly and that you are using the code you were sent.';

  @override
  String get signupNewCode => 'Send my code again';

  @override
  String get signupTooMany => 'Too many attempts. Try again in a few minutes.';

  @override
  String get signupFailed => 'Something went wrong. Try again.';

  @override
  String get resetOpen => 'Forgot your password? I have a set-up or reset code';

  @override
  String get resetTitle => 'Set your password';

  @override
  String get resetIntro =>
      'Ask the academy for a one-time code. Then enter your login, the code and a new password of your own. Nobody else will know it.';

  @override
  String get resetUsernameLabel => 'Your login (e-mail)';

  @override
  String get resetUsernameRequired => 'Enter your login.';

  @override
  String get resetCodeLabel => '6-digit code';

  @override
  String get resetCodeInvalid =>
      'That code is not valid, has expired or was already used. Ask the academy for a new one.';

  @override
  String get resetFinish => 'Set password';

  @override
  String get recoveryOpen => 'Forgot your password?';

  @override
  String get changePasswordTitle => 'Change password';

  @override
  String get changePasswordCurrentLabel => 'Current password';

  @override
  String get changePasswordWrongCurrent => 'That is not your current password.';

  @override
  String get changePasswordCurrentRequired => 'Enter your current password.';

  @override
  String get changePasswordUnchanged =>
      'Choose a password different from your current one.';

  @override
  String get changePasswordAction => 'Change password';

  @override
  String get changePasswordDone =>
      'Password changed. You were signed out on your other devices.';

  @override
  String get recoveryTitle => 'Get back into your account';

  @override
  String get recoveryIntro =>
      'Choose what you need help with. It only takes a minute.';

  @override
  String get recoveryUnavailable =>
      'To get back into your account, ask your supervisor for a one-time reset code, then enter it here.';

  @override
  String get recoveryForgotPassword => 'I forgot my password';

  @override
  String get recoveryForgotPasswordHint =>
      'Parents: we\'ll e-mail a code to the address you sign in with.';

  @override
  String get recoveryForgotEmail => 'I forgot my e-mail';

  @override
  String get recoveryForgotEmailHint =>
      'We\'ll send a code on WhatsApp to the phone number the academy has for you.';

  @override
  String get recoveryHaveCode => 'I have a set-up or reset code';

  @override
  String get recoveryHaveCodeHint =>
      'Your supervisor gave you a one-time set-up or reset code.';

  @override
  String get recoveryStillStuck =>
      'Still stuck? Your supervisor can send you a one-time reset code.';

  @override
  String recoveryStep(int number, int total) {
    return 'Step $number of $total';
  }

  @override
  String get recoverySendCode => 'Send code';

  @override
  String get recoveryResend => 'Send a new code';

  @override
  String recoveryResendIn(int seconds) {
    return 'Send a new code in $seconds s';
  }

  @override
  String get recoveryResent =>
      'A new code is on its way. Only the newest code works.';

  @override
  String get recoveryContinue => 'Continue';

  @override
  String get recoveryChangeEmail => 'Use a different e-mail';

  @override
  String get recoveryChangePhone => 'Use a different number';

  @override
  String get recoveryCodeFormat => 'Enter the 6 digits of the code.';

  @override
  String get recoveryCodeInvalid =>
      'That code is wrong or has expired. Check it, or send a new one.';

  @override
  String get forgotPasswordTitle => 'Reset your password';

  @override
  String get forgotPasswordIntro =>
      'Parents: enter the e-mail you sign in with and we\'ll send you a 6-digit code. Teachers and staff: nothing is sent from here. Your code comes from your supervisor; go back and choose “I have a set-up or reset code”.';

  @override
  String forgotPasswordCodeSent(String email, int minutes) {
    String _temp0 = intl.Intl.pluralLogic(
      minutes,
      locale: localeName,
      other: '$minutes minutes',
      one: '1 minute',
    );
    return 'If $email is a parent account, a 6-digit code is on its way. It works for $_temp0; check your spam folder if you can\'t see it. Then choose a new password. Teachers and staff: nothing is sent from here; your code comes from your supervisor.';
  }

  @override
  String get forgotEmailTitle => 'Find your sign-in e-mail';

  @override
  String get forgotEmailIntro =>
      'Enter your phone number, the one the academy has for you. We\'ll send a 6-digit code to it on WhatsApp.';

  @override
  String get forgotEmailPhoneLabel => 'Phone number';

  @override
  String get forgotEmailPhoneHint =>
      'If your number is not Egyptian, start with + and the country code.';

  @override
  String get forgotEmailPhoneInvalid => 'Enter your phone number.';

  @override
  String forgotEmailCodeSent(int minutes) {
    String _temp0 = intl.Intl.pluralLogic(
      minutes,
      locale: localeName,
      other: '$minutes minutes',
      one: '1 minute',
    );
    return 'If this number is on file, a 6-digit code is on its way on WhatsApp. It works for $_temp0.';
  }

  @override
  String get forgotEmailFound => 'Your sign-in e-mail is:';

  @override
  String get forgotEmailFoundMany =>
      'This phone number belongs to more than one account. Choose the one you want:';

  @override
  String get forgotEmailSignIn => 'Sign in with this e-mail';

  @override
  String get forgotEmailSetPassword => 'I forgot my password too';

  @override
  String get studentProfileTitle => 'Student profile';

  @override
  String get studentProfileView => 'View profile';

  @override
  String get studentProfileTeacher => 'Assigned teacher';

  @override
  String get studentProfileSchedule => 'Class schedule';

  @override
  String studentProfileTimeZone(String zone) {
    return 'Times in $zone';
  }

  @override
  String get studentProfileNotYoursTitle =>
      'You can\'t open this student\'s profile';

  @override
  String get studentProfileNotYoursBody =>
      'Only the student\'s own teacher can see it.';

  @override
  String get myPaymentsTitle => 'Payments';

  @override
  String get myPaymentsSettingsSubtitle =>
      'Your instalments and what has been paid';

  @override
  String get billingPlanLabel => 'Plan';

  @override
  String billingPlanMonths(int months) {
    String _temp0 = intl.Intl.pluralLogic(
      months,
      locale: localeName,
      other: '$months-month plan',
      one: '1-month plan',
    );
    return '$_temp0';
  }

  @override
  String get billingNoPlan => 'No plan';

  @override
  String get billingMethodLabel => 'Payment method';

  @override
  String get billingMethodInvoice => 'Invoice';

  @override
  String get billingMethodBankTransfer => 'Bank transfer';

  @override
  String get billingNotSet => 'Not set';

  @override
  String get billingPaidTotal => 'Paid';

  @override
  String get billingOutstandingTotal => 'Outstanding';

  @override
  String get billingOverdueTotal => 'of which overdue';

  @override
  String get billingInstalmentsTitle => 'Instalments';

  @override
  String get billingStatusOverdue => 'Overdue';

  @override
  String get billingStatusDue => 'Due today';

  @override
  String get billingStatusUpcoming => 'Upcoming';

  @override
  String get billingStatusPaid => 'Paid';

  @override
  String get billingFamily => 'Family';

  @override
  String billingDueOn(String date) {
    return 'Due $date';
  }

  @override
  String billingPaidOn(String date, String method) {
    return 'Paid $date · $method';
  }

  @override
  String billingPaidOnNoMethod(String date) {
    return 'Paid $date';
  }

  @override
  String billingDaysLate(int days) {
    String _temp0 = intl.Intl.pluralLogic(
      days,
      locale: localeName,
      other: '$days days late',
      one: '1 day late',
    );
    return '$_temp0';
  }

  @override
  String billingDaysUntil(int days) {
    String _temp0 = intl.Intl.pluralLogic(
      days,
      locale: localeName,
      other: 'in $days days',
      one: 'in 1 day',
    );
    return '$_temp0';
  }

  @override
  String get billingEmptyTitle => 'No payments yet';

  @override
  String get billingEmptyBody => 'Your instalments will appear here.';

  @override
  String get billingDeniedTitle =>
      'Payments are shown to the family\'s parents';

  @override
  String get billingDeniedBody => 'If you have a question, ask the academy.';

  @override
  String get tabPayments => 'Payments';

  @override
  String get tabSubscriptions => 'Packages';

  @override
  String subscriptionMonthCount(int months) {
    String _temp0 = intl.Intl.pluralLogic(
      months,
      locale: localeName,
      other: '$months Months',
      one: '1 Month',
    );
    return '$_temp0';
  }

  @override
  String subscriptionLessonCount(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count Lessons',
      one: '1 Lesson',
    );
    return '$_temp0';
  }

  @override
  String subscriptionPlanLessons(String months, String lessons) {
    return '$months — $lessons';
  }

  @override
  String get subscriptionNone => 'No lesson package yet';

  @override
  String subscriptionLessonsLeft(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count lessons left',
      one: '1 lesson left',
      zero: 'No lessons left',
    );
    return '$_temp0';
  }

  @override
  String subscriptionGraceLeft(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count grace lessons left',
      one: '1 grace lesson left',
      zero: 'No grace lessons left',
    );
    return '$_temp0';
  }

  @override
  String get subscriptionStateOpen => 'Active';

  @override
  String get subscriptionStateGrace => 'Next package due';

  @override
  String get subscriptionStateLocked => 'Paused';

  @override
  String get subscriptionLessonsUsedUp => 'Lessons used up';

  @override
  String subscriptionOverdueSince(String label, String date) {
    return 'Instalment $label overdue since $date';
  }

  @override
  String get subscriptionRequestRenewal => 'Request the next package';

  @override
  String get subscriptionRenewalRequested => 'Next package requested';

  @override
  String get lockBannerTitle => 'New lessons are paused';

  @override
  String lockBannerChildBalance(String name) {
    return '$name: lessons used up';
  }

  @override
  String lockBannerChildOverdue(String name, String label, String date) {
    return '$name: instalment $label overdue since $date';
  }

  @override
  String lockBannerChildPaused(String name) {
    return '$name: new lessons paused';
  }

  @override
  String get lockBannerGeneric =>
      'The chat stays open, and lessons already booked go ahead.';

  @override
  String get lockBannerOpenSubscriptions => 'Go to Packages';

  @override
  String get packageClosedTitle => 'This package is finished';

  @override
  String get packageClosedRead =>
      'You can still read every message, report and card in this group. Writing opens again when the package is renewed.';

  @override
  String packageClosedCovered(String name, int count, String from, String to) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$name: $count lessons, $from to $to',
      one: '$name: 1 lesson, $from to $to',
    );
    return '$_temp0';
  }

  @override
  String packageClosedCoveredShort(String name, int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$name: $count lessons',
      one: '$name: 1 lesson',
    );
    return '$_temp0';
  }

  @override
  String get packageClosedHow =>
      'To renew, open Packages and request the next one, or tell your supervisor. The group opens again by itself as soon as the renewal is recorded.';

  @override
  String reportLessonOf(int number, int total) {
    return 'Lesson $number of $total';
  }

  @override
  String cardLessonNumberOf(int number, int total) {
    return '$number of $total';
  }

  @override
  String get outcomeSuspended => 'Suspended';

  @override
  String get outcomeSuspendedPayment => 'Suspended — payment';

  @override
  String get cardLessonsPausedTitle => 'New lessons paused';

  @override
  String get cardLessonsPausedBody =>
      'Lessons already booked go ahead, and this chat stays open.';

  @override
  String get cardSubscriptionLockedTitle => 'New lessons paused — payment';

  @override
  String get cardSubscriptionLockedHint =>
      'Lessons already booked go ahead. To book new lessons, request the next package or pay the instalment in Packages.';

  @override
  String get cardSubscriptionUnlockedTitle => 'New lessons are back on';

  @override
  String get roleSales => 'Sales';

  @override
  String get roleSuperAdmin => 'Super admin';

  @override
  String get conversationsEmptyBodySales =>
      'Trial groups and your conversations will appear here.';

  @override
  String get internalNoteLabel => 'Internal note';

  @override
  String get trialGroupNotMember => 'You are not a member of this group yet.';

  @override
  String get trialGroupJoin => 'Join this group';

  @override
  String get salesSearchHint => 'Search parents or families';

  @override
  String get salesSearchEmpty => 'No parents found';

  @override
  String get salesSearchTruncated =>
      'Showing the first results. Type more to narrow the search.';

  @override
  String salesChildrenCount(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count children',
      one: '1 child',
      zero: 'No children',
    );
    return '$_temp0';
  }

  @override
  String get salesPaymentsDenied =>
      'Payments are not available for your account.';

  @override
  String get billingCurrencyLabel => 'Currency';

  @override
  String get billingStatusVoided => 'Voided';

  @override
  String salesPaidRecordedBy(String date, String method, String name) {
    return 'Paid $date · $method · recorded by $name';
  }

  @override
  String salesVoidedBy(String name, String reason) {
    return 'Voided by $name: $reason';
  }

  @override
  String get salesOtherPaymentsTitle => 'Other payments';

  @override
  String salesRefundedAmount(String amount) {
    return 'Refunded $amount';
  }

  @override
  String salesVoidedReason(String reason) {
    return 'Voided: $reason';
  }

  @override
  String get salesRecordPayment => 'Record payment';

  @override
  String get salesVoid => 'Void';

  @override
  String get salesPaidOnLabel => 'Paid on';

  @override
  String get salesReferenceLabel => 'Reference (optional)';

  @override
  String get salesRecordSave => 'Record';

  @override
  String get salesVoidTitle => 'Void this instalment?';

  @override
  String get salesVoidFinal =>
      'Voiding is final: the instalment can no longer be paid.';

  @override
  String get salesVoidReasonLabel => 'Reason';

  @override
  String get salesVoidConfirm => 'Void instalment';

  @override
  String get salesBillingStateConflict =>
      'This instalment was already paid or voided. The list has been refreshed.';

  @override
  String get salesBillingInvalid =>
      'Check the date and the reference, then try again.';

  @override
  String get salesWriteFailed => 'Could not save. Try again.';

  @override
  String get settingsDateTime => 'Date & time';

  @override
  String settingsDateTimeSubtitle(String zone) {
    return 'Time zone: $zone';
  }

  @override
  String get timeZoneSetAutomatically => 'Set automatically';

  @override
  String get timeZoneAutomaticHint =>
      'Uses your phone\'s time zone, and changes by itself when you travel.';

  @override
  String get timeZoneLabel => 'Time zone';

  @override
  String get timeZoneUnknown => 'Not known yet';

  @override
  String get timeZoneAppliesTo =>
      'Lesson times, reminders and notifications are shown in this time zone.';

  @override
  String get timeZoneSearchHint => 'Search for a city';

  @override
  String get timeZoneNoMatch => 'No time zone matches.';

  @override
  String get timeZoneSaveFailed => 'Could not change the time zone. Try again.';

  @override
  String get billingAmountDueTitle => 'Amount due';

  @override
  String get billingPay => 'Pay';

  @override
  String billingPaidOfTotal(String paid, String total) {
    return 'Paid $paid of $total';
  }

  @override
  String billingPeriod(String start, String end) {
    return '$start – $end';
  }

  @override
  String get billingConfirmingPayment =>
      'We\'re confirming your payment. This can take a minute.';

  @override
  String get billingLiveOneToOneService =>
      'Live one-to-one Quran lessons: one teacher and one student, in real time. Lessons are not recorded.';

  @override
  String get billingPaySheetTitle => 'How would you like to pay?';

  @override
  String get billingPayByCard => 'Pay by card';

  @override
  String get billingPayByCardHint => 'Opens a secure payment page';

  @override
  String get billingBankTransferHint =>
      'Transfer the amount, then upload the receipt';

  @override
  String get billingCardFailureLead =>
      'Your last card payment did not go through:';

  @override
  String get billingCardFailureNext =>
      'Try another card, or pay by bank transfer.';

  @override
  String get billingCardFailureInsufficientFunds =>
      'your bank declined it for insufficient funds.';

  @override
  String get billingCardFailureExpiredCard => 'the card has expired.';

  @override
  String get billingCardFailureIncorrectCvc =>
      'the security code (CVC) was incorrect.';

  @override
  String get billingCardFailureIncorrectNumber =>
      'the card number was incorrect.';

  @override
  String get billingCardFailureAuthentication =>
      'your bank\'s verification (3D Secure) was not completed.';

  @override
  String get billingCardFailureProcessingError =>
      'there was an error processing the card.';

  @override
  String get billingCardFailureDeclined => 'your bank declined the card.';

  @override
  String get billingPaymentsUnavailable =>
      'Card payment isn\'t available right now. You can pay by bank transfer.';

  @override
  String get billingNoLongerOpen =>
      'This has already been paid or is no longer open. The list has been refreshed.';

  @override
  String get billingReceiptPendingNotice =>
      'A transfer receipt for this request is waiting for the academy to check. Paying by card too may charge you twice.';

  @override
  String get billingReceiptPendingCardPaused =>
      'Card payment will be available again if the academy cannot confirm the transfer.';

  @override
  String get billingCouldNotOpen => 'Couldn\'t open the page. Try again.';

  @override
  String get billingTransferAmount => 'Amount to transfer';

  @override
  String get billingBankName => 'Bank';

  @override
  String get billingAccountName => 'Account name';

  @override
  String get billingIban => 'IBAN';

  @override
  String get billingAccountNumber => 'Account number';

  @override
  String get billingSwift => 'SWIFT';

  @override
  String get billingCopy => 'Copy';

  @override
  String get billingCopied => 'Copied';

  @override
  String get billingNoBankAccount =>
      'The academy hasn\'t added its bank details yet. Ask your supervisor for them.';

  @override
  String get billingUploadReceiptTitle => 'Upload receipt';

  @override
  String get billingReceiptPhoto => 'Photo';

  @override
  String get billingReceiptCamera => 'Camera';

  @override
  String get billingReceiptPdf => 'PDF';

  @override
  String get billingReceiptFileHint =>
      'A screenshot or PDF of the transfer: JPEG, PNG, WebP or PDF, up to 10 MB.';

  @override
  String get billingReceiptAttachedPhoto => 'Photo attached';

  @override
  String get billingReceiptRemove => 'Remove';

  @override
  String billingReceiptAmountLabel(String currency) {
    return 'Amount you transferred ($currency)';
  }

  @override
  String get billingReceiptDateLabel => 'Transfer date';

  @override
  String get billingReceiptNoteLabel => 'Note (optional)';

  @override
  String get billingReceiptSend => 'Send receipt';

  @override
  String get billingReceiptSent =>
      'Receipt sent. The academy will confirm it soon.';

  @override
  String get billingReceiptNeedFile => 'Attach the receipt first.';

  @override
  String get billingReceiptBadAmount => 'Enter the amount you transferred.';

  @override
  String get billingReceiptWrongType =>
      'Use a JPEG, PNG or WebP image, or a PDF.';

  @override
  String get billingReceiptTooLarge => 'The file is larger than 10 MB.';

  @override
  String get billingReceiptPickDenied =>
      'Allow access in Settings, then try again.';

  @override
  String get billingReceiptPickFailed =>
      'Couldn\'t use that file. Try another one.';

  @override
  String get billingReceiptInvalid =>
      'Check the amount and the date, then try again.';

  @override
  String get billingReceiptsTitle => 'Transfer receipts';

  @override
  String get billingReceiptPending => 'Pending verification';

  @override
  String get billingReceiptApproved => 'Approved';

  @override
  String get billingReceiptRejected => 'Rejected';

  @override
  String billingReceiptRejectReason(String reason) {
    return 'Reason: $reason';
  }

  @override
  String billingTransferredOn(String date) {
    return 'Transferred $date';
  }

  @override
  String get billingInvoicesTitle => 'Invoices';

  @override
  String billingInvoiceIssued(String date) {
    return 'Issued $date';
  }

  @override
  String get billingInvoiceRefunded => 'Refunded';

  @override
  String get billingInvoicePartiallyRefunded => 'Partially refunded';

  @override
  String get billingInvoiceDownload => 'Download';

  @override
  String billingRefundedAmount(String amount) {
    return 'Refunded $amount';
  }

  @override
  String get billingMethodCard => 'Card';

  @override
  String get billingMethodCash => 'Cash';

  @override
  String get billingTooManyAttempts =>
      'Too many attempts. Wait a while, then try again.';

  @override
  String get billingReceiptNotAccepted =>
      'This receipt can\'t be added: the amount is already paid or closed, or other receipts are still waiting to be checked.';

  @override
  String get signInKeepSignedIn => 'Keep me signed in on this device';

  @override
  String get webPortalTitle => 'The web portal is for teachers';

  @override
  String get webPortalFamilyBody => 'Please use the Jawwid app on your phone.';

  @override
  String get webPortalStaffBody =>
      'Please use Admin Web, or the Jawwid app on your phone.';

  @override
  String get voiceNoteWebUnavailable =>
      'Voice notes can be recorded in the phone app.';

  @override
  String get materialsTitle => 'Materials';

  @override
  String get activityLoadFailed => 'This lesson couldn\'t load.';

  @override
  String get materialsEntrySubtitle =>
      'Library, practice this week and the memorization map';

  @override
  String get materialsTabLibrary => 'Library';

  @override
  String get materialsTabPractice => 'Practice this week';

  @override
  String get materialsTabOpened => 'Opened this week';

  @override
  String get materialsOpenedEmpty => 'Nothing opened yet this week';

  @override
  String get materialsOpenedWeekNote =>
      'The week runs Saturday to Friday, academy time.';

  @override
  String materialsOpenedLast(String when) {
    return 'Last opened $when';
  }

  @override
  String get materialsSubjectQuran => 'Quran';

  @override
  String get materialsSubjectArabic => 'Arabic language';

  @override
  String get materialsSubjectIslamic => 'Islamic studies';

  @override
  String get materialsStrandMemorization => 'Memorization';

  @override
  String get materialsStrandRecitation => 'Recitation';

  @override
  String get materialsStrandWordMeanings => 'Word meanings';

  @override
  String get materialsStrandTafsir => 'Tafsir';

  @override
  String get materialsKindActivity => 'Activity';

  @override
  String get materialsKindAudio => 'Audio';

  @override
  String get materialsKindVideo => 'Video';

  @override
  String get materialsKindPdf => 'PDF';

  @override
  String get materialsKindImage => 'Picture';

  @override
  String get materialsAgeAll => 'All ages';

  @override
  String materialsAgeBand(String band) {
    return 'Ages $band';
  }

  @override
  String materialsAgeForChild(String band) {
    return '$band · your child\'s age';
  }

  @override
  String get materialsLibraryEmpty =>
      'Nothing here yet for this subject and age.';

  @override
  String get materialsUnavailable => 'Materials could not be loaded.';

  @override
  String materialsAyahRange(String surah, String from, String to) {
    return 'Surah $surah, ayahs $from–$to';
  }

  @override
  String materialsWholeSurah(String surah) {
    return 'Surah $surah';
  }

  @override
  String get materialsItemGone => 'This item is no longer in the library.';

  @override
  String get materialsOpenExternally => 'Open in browser';

  @override
  String get materialsCannotOpen => 'This could not be opened on this device.';

  @override
  String get materialsPlayFailed => 'This could not be played.';

  @override
  String get reportPracticeLabel => 'Practice this week';

  @override
  String get reportPracticeAddAyahs => 'Add ayahs';

  @override
  String get reportPracticeAddItem => 'From the library';

  @override
  String get reportPracticeKeep =>
      'Practice stays as it was unless you change it.';

  @override
  String get reportSurahLabel => 'Surah';

  @override
  String get reportAyahFrom => 'From ayah';

  @override
  String get reportAyahTo => 'To ayah';

  @override
  String reportAyahInvalid(String count) {
    return 'Ayahs 1 to $count, the first not after the last.';
  }

  @override
  String get reportAdd => 'Add';

  @override
  String get reportPickerSearch => 'Search the library';

  @override
  String get reportPickerEmpty => 'No published items match.';

  @override
  String get slotsMorning => 'Morning';

  @override
  String get slotsAfternoon => 'Afternoon';

  @override
  String get slotsEvening => 'Evening';

  @override
  String slotsFreeCount(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count free times',
      one: '1 free time',
    );
    return '$_temp0';
  }

  @override
  String slotsExcept(String dates) {
    return 'except $dates';
  }

  @override
  String get slotsLocked => 'Lessons paused — payment';

  @override
  String get slotsNone => 'No free times right now.';

  @override
  String changeTimeSummary(String from, String to) {
    return '$from → $to';
  }

  @override
  String get weeklyNoCurrent => 'No weekly times yet.';

  @override
  String get childScheduleTitle => 'Schedule';

  @override
  String get childScheduleEntrySubtitle => 'Weekly times and upcoming lessons';

  @override
  String get childScheduleWeekly => 'Weekly times';

  @override
  String get childScheduleUpcoming => 'Next four weeks';

  @override
  String get childScheduleNoLessons => 'No lessons in the next four weeks.';

  @override
  String get childSchedulePending =>
      'A change of times is waiting for the supervision team.';

  @override
  String get childScheduleLoadFailed => 'Couldn\'t load the schedule.';

  @override
  String childLessonMovedFrom(String when) {
    return 'Moved from $when';
  }

  @override
  String get childLessonExcused => 'Excused';

  @override
  String get cardMovedTitle => 'Lesson moved';

  @override
  String get cardMovedByFamily => 'Moved by the family';

  @override
  String get cardMovedByTeacher => 'Moved by the teacher';

  @override
  String get cardMovedByStaff => 'Moved by the supervision team';

  @override
  String workloadMoved(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'Lessons moved: $count',
      one: 'Lessons moved: 1',
    );
    return '$_temp0';
  }

  @override
  String get filterStarred => 'Starred';

  @override
  String get mgmtFilterWaiting => 'Waiting for a reply';

  @override
  String get mgmtFilterJoined => 'Joined';

  @override
  String get mgmtFilterArchived => 'Archived';

  @override
  String get mgmtFilterArchive => 'Archive';

  @override
  String get mgmtFilterLabel => 'Chat filters';

  @override
  String get mgmtFilterEmpty => 'No chats in this view.';

  @override
  String get mgmtSupervisorTabs => 'Supervisors';

  @override
  String mgmtTabUnread(int count) {
    return '$count unread';
  }

  @override
  String get mgmtLabelFilter => 'Filter by label';

  @override
  String mgmtWaitedLabel(String age) {
    return 'Waiting for $age';
  }

  @override
  String mgmtWaitMinutes(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count minutes',
      one: '1 minute',
    );
    return '$_temp0';
  }

  @override
  String mgmtWaitHours(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count hours',
      one: '1 hour',
    );
    return '$_temp0';
  }

  @override
  String mgmtWaitDays(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count days',
      one: '1 day',
    );
    return '$_temp0';
  }

  @override
  String get mgmtRowYou => 'You';

  @override
  String get mgmtRowMentioned => 'Mentioned';

  @override
  String mgmtRowCoveringFor(String name) {
    return 'Covering for $name';
  }

  @override
  String get mgmtRowCovering => 'Covering';

  @override
  String mgmtRowListDraftFrom(String name) {
    return 'Draft from $name:';
  }

  @override
  String get mgmtActionPin => 'Pin chat';

  @override
  String get mgmtActionUnpin => 'Unpin chat';

  @override
  String get mgmtActionLabels => 'Labels…';

  @override
  String get mgmtActions => 'Chat options';

  @override
  String get mgmtActionFailed => 'Could not save. Try again.';

  @override
  String get labelsTitle => 'Labels';

  @override
  String get labelsHint =>
      'Labels are shared only as the academy shares them: your supervisor, her backup, the manager and the super admin. Families and teachers never see them.';

  @override
  String get labelsNone => 'No labels yet.';

  @override
  String get labelsNewTitle => 'New label';

  @override
  String get labelsNameLabel => 'Label name';

  @override
  String get labelsColorLabel => 'Colour';

  @override
  String labelsColorOption(String n) {
    return 'Colour $n';
  }

  @override
  String get labelsAdd => 'Add';

  @override
  String get labelsRename => 'Rename';

  @override
  String get labelsRecolor => 'Change colour';

  @override
  String get labelsDelete => 'Delete label';

  @override
  String labelsChipMore(int count) {
    return '+$count';
  }

  @override
  String get chatsOfflineBanner =>
      'Live updates are disconnected. Showing the last loaded state.';

  @override
  String handoverMine(String name) {
    return '$name holds your chats.';
  }

  @override
  String handoverHolding(String name) {
    return 'You are holding $name\'s chats.';
  }

  @override
  String get handoverTakeBack => 'Take my chats back';

  @override
  String get handoverEnd => 'End handover';

  @override
  String get handoverOpen => 'Hand over chats';

  @override
  String get handoverTitle => 'Hand over chats';

  @override
  String get handoverHint =>
      'The substitute holds every group and every private chat of this supervisor with parents. In groups she is shown as the supervisor; in private chats she writes under her own name. The supervisor keeps full access. It ends when the supervisor takes her chats back or her manager ends it.';

  @override
  String get handoverPrimary => 'Supervisor';

  @override
  String get handoverSubstitute => 'Substitute';

  @override
  String get handoverChoose => 'Choose…';

  @override
  String get handoverGo => 'Hand over';

  @override
  String get handoverNow => 'Who holds whose chats now';

  @override
  String get handoverNone => 'Nobody holds anyone\'s chats right now.';

  @override
  String get handoverNothing => 'There are no chats you can hand over.';

  @override
  String handoverLine(String sub, String primary) {
    return '$sub holds $primary\'s chats';
  }

  @override
  String coverAwayBanner(String backup) {
    return 'You\'re away. $backup is covering your families.';
  }

  @override
  String coverScheduledBanner(String backup) {
    return '$backup will cover your families.';
  }

  @override
  String coverCoveringBanner(String name) {
    return 'You\'re covering $name\'s families.';
  }

  @override
  String get coverExtend => 'Extend';

  @override
  String get coverEndNow => 'End cover now';

  @override
  String get archiveTabDead => 'Nobody left to answer';

  @override
  String get archiveTabIdle => 'Quiet for 30 days';

  @override
  String get archiveTabsLabel => 'Archive sections';

  @override
  String get archiveSectionEmpty => 'No chats in this section.';

  @override
  String get trialBadge => 'Trial';

  @override
  String get signupLocked =>
      'Too many wrong codes. Please contact your supervisor.';

  @override
  String get feedbackEntryTitle => 'Feedback about the teacher';

  @override
  String get feedbackEntrySubtitle => 'Praise, a suggestion or a complaint';

  @override
  String get feedbackShortcutPraise => 'Praise the teacher';

  @override
  String get feedbackShortcutProblem => 'Report a problem';

  @override
  String feedbackTeacherLine(String name) {
    return 'Teacher: $name';
  }

  @override
  String get feedbackHistoryTitle => 'Your earlier feedback';

  @override
  String get feedbackEmpty => 'No feedback sent yet';

  @override
  String get feedbackEmptyBody =>
      'Tell the administration what is going well, or what could be better.';

  @override
  String get feedbackNoTeacher => 'No teacher is assigned to this child yet.';

  @override
  String get feedbackNew => 'New feedback';

  @override
  String feedbackSentOn(String date) {
    return 'Sent $date';
  }

  @override
  String get feedbackStatusReceived => 'Received';

  @override
  String get feedbackStatusInReview => 'In review';

  @override
  String get feedbackStatusResolved => 'Resolved';

  @override
  String get feedbackResponseLabel => 'Reply from the administration';

  @override
  String get feedbackNewReply => 'New reply from the administration';

  @override
  String get feedbackOpenReply => 'Tap to read it';

  @override
  String get feedbackItemGone => 'This feedback is no longer available.';

  @override
  String get feedbackCategoryLabel => 'What kind of feedback is it?';

  @override
  String get feedbackCategoryPraise => 'Praise';

  @override
  String get feedbackCategorySuggestion => 'Suggestion';

  @override
  String get feedbackCategoryComplaint => 'Complaint';

  @override
  String get feedbackChooseCategory => 'Choose the kind of feedback.';

  @override
  String get feedbackBodyLabel => 'Your feedback';

  @override
  String get feedbackBodyHint =>
      'Write what happened, or what you would like to change.';

  @override
  String get feedbackBodyRequired => 'Write your feedback first.';

  @override
  String get feedbackPrivacyNote =>
      'The administration reviews every message. The teacher does not see who wrote it.';

  @override
  String get feedbackSubmit => 'Send';

  @override
  String get feedbackSent =>
      'Thank you. Your feedback has reached the administration.';

  @override
  String get feedbackLimit =>
      'You have sent a lot of feedback today. Please try again tomorrow.';

  @override
  String get feedbackNotFound =>
      'This child has no teacher to give feedback about right now.';

  @override
  String get feedbackDenied =>
      'Only a parent can send feedback about a teacher.';

  @override
  String get feedbackContentNotAllowed =>
      'Your feedback has words that are not allowed. Please change them and send it again.';

  @override
  String get feedbackFailed =>
      'Your feedback could not be sent. Please try again.';

  @override
  String get notificationsCenterTitle => 'Notifications';

  @override
  String get notificationsTabAll => 'All';

  @override
  String get notificationsTabUnread => 'Unread';

  @override
  String get notificationsTabAction => 'Requires action';

  @override
  String get notificationsTabLessons => 'Lessons';

  @override
  String get notificationsTabPayments => 'Payments';

  @override
  String get notificationsTabConversations => 'Conversations';

  @override
  String get notificationsTabAnnouncements => 'Announcements';

  @override
  String get notificationsMarkAllRead => 'Mark all as read';

  @override
  String get notificationsLoadOlder => 'Show older';

  @override
  String get notificationsActionOpenConversation => 'Open conversation';

  @override
  String get notificationsActionViewLesson => 'View lesson';

  @override
  String get notificationsActionViewPayments => 'View payments';

  @override
  String get notificationsActionOpenStories => 'View story';

  @override
  String get notificationsActionOpenCalls => 'View calls';

  @override
  String get notificationSettingsQuietHours => 'Quiet hours';

  @override
  String get notificationSettingsQuietHoursBody =>
      'Notifications wait until quiet hours end, in your own time zone. Calls and lesson-start reminders always come through.';

  @override
  String get notificationSettingsFrom => 'From';

  @override
  String get notificationSettingsUntil => 'Until';

  @override
  String get notificationSettingsUseDefault => 'Use the academy\'s default';

  @override
  String get notificationSettingsShowNames => 'Show names on the lock screen';

  @override
  String get notificationSettingsShowNamesBody =>
      'Show your child\'s name in lesson reminders and the amount in payment reminders while the phone is locked.';

  @override
  String get notificationSettingsShowNamesTeacherBody =>
      'Show the student\'s name in lesson reminders while the phone is locked.';

  @override
  String get notificationSettingsCategories => 'Push notifications';

  @override
  String get notificationSettingsCategoriesBody =>
      'Switched off, they still appear in Notifications, without an alert.';

  @override
  String get notificationSettingsLocked => 'Always on';

  @override
  String get notificationCategoryMessages => 'Messages';

  @override
  String get notificationCategoryCalls => 'Calls';

  @override
  String get notificationCategoryTasks => 'Tasks';

  @override
  String get notificationCategoryAnnouncements => 'Announcements and stories';

  @override
  String get notificationCategorySystem => 'System';

  @override
  String get mentionListLabel => 'Mention someone';

  @override
  String get mentionNoMatch => 'No one here by that name';

  @override
  String get mentionAskedToJoin => 'Asked to join';

  @override
  String get mentionRoleSupervisor => 'supervisor';

  @override
  String get mentionRoleAdmin => 'admin';

  @override
  String get mentionRoleSupervisorHint => 'The child\'s supervisor';

  @override
  String get mentionRoleAdminHint =>
      'The supervisor and the operations manager';

  @override
  String get mentionStaffManager => 'Manager';

  @override
  String get mentionStaffSupervisor => 'Supervisor';

  @override
  String get mentionStaffCoverage => 'Coverage supervisor';

  @override
  String get mentionWaiting => 'Mentioned — waiting';

  @override
  String mentionAskedBy(String name, String date) {
    return 'asked by $name, $date';
  }

  @override
  String get mentionSomeoneHere => 'someone in this chat';

  @override
  String get mentionedMark => 'You were mentioned';

  @override
  String typingOne(String name) {
    return '$name is typing…';
  }

  @override
  String typingTwo(String first, String second) {
    return '$first and $second are typing…';
  }

  @override
  String get messageInfoAction => 'Message info';

  @override
  String get messageInfoReadBy => 'Read by';

  @override
  String get messageInfoDeliveredTo => 'Delivered to';

  @override
  String get messageInfoPending => 'Not delivered yet';

  @override
  String get messageInfoNobody => 'Nobody';

  @override
  String get messageInfoFailed => 'Couldn\'t load message info';

  @override
  String get adminWebOnlyTitle => 'This account uses Admin Web';

  @override
  String get adminWebOnlyBody =>
      'Department staff accounts work in Admin Web, in a browser. Sign in there with the same e-mail and password.';

  @override
  String get adminWebOnlyAnotherAccount => 'Use another account';

  @override
  String scheduleFilterTodo(int count) {
    return 'To do ($count)';
  }

  @override
  String get todoEmpty => 'Nothing to do.';

  @override
  String get todoLoadFailed => 'Couldn\'t load your tasks. Try again.';

  @override
  String get taskLevelHigh => 'High';

  @override
  String get taskLevelMedium => 'Medium';

  @override
  String get taskLevelLow => 'Low';

  @override
  String get taskReasonOverdue => 'Overdue';

  @override
  String get taskReasonDueSoon => 'Due soon';

  @override
  String get taskReasonSource => 'Raised by its source';

  @override
  String get taskFinance => 'Finance';

  @override
  String taskTitleLessonReport(String learner, String when) {
    return 'Write the lesson report: $learner, $when';
  }

  @override
  String taskTitleReportCorrection(String learner, String when) {
    return 'Correct the lesson report: $learner, $when';
  }

  @override
  String taskTitleTrialAttendance(String prospect, String when) {
    return 'Record attendance: $prospect, trial $when';
  }

  @override
  String get taskTitleFromAcademy => 'A task from the academy';

  @override
  String taskDue(String when) {
    return 'Due $when';
  }

  @override
  String get taskNoDue => 'No due date';

  @override
  String get taskStateReturned => 'Returned with instructions';

  @override
  String get taskStateAwaiting => 'Waiting for your manager';

  @override
  String get taskStateWithdrawn => 'No longer needed';

  @override
  String taskGivenBy(String name) {
    return 'Given by $name';
  }

  @override
  String get taskInstructions => 'Instructions';

  @override
  String get taskWithdrawnNotice =>
      'The work behind this task no longer exists. Acknowledge it to clear it.';

  @override
  String get taskOpenLesson => 'Open the lesson';

  @override
  String get taskMarkDone => 'Mark done';

  @override
  String get taskAcknowledge => 'Acknowledge';

  @override
  String get taskNotMine => 'Not mine';

  @override
  String get taskNotMineHint =>
      'Say why. Your manager decides what happens next.';

  @override
  String get taskComment => 'Add a comment';

  @override
  String get taskSend => 'Send';

  @override
  String get taskActionFailed => 'Couldn\'t do that. Try again.';

  @override
  String get taskDoneSnack => 'Done.';

  @override
  String get taskNotMineSent => 'Sent to your manager.';

  @override
  String get taskCommentSent => 'Comment added.';

  @override
  String scheduleFilterTodoMore(int count) {
    return 'To do ($count+)';
  }

  @override
  String get notificationsActionOpenTask => 'Open my To do';

  @override
  String get notificationsActionOpenFeedback => 'View feedback';

  @override
  String get notificationsActionOpenTrial => 'Open the trial lesson';

  @override
  String get notificationsActionOpenPayroll => 'Open Payroll';

  @override
  String get notificationsActionOpenReceipts => 'Review receipts';

  @override
  String get notificationsActionOpenApplicant => 'Open teacher applicants';

  @override
  String get notificationsActionOpenHiring => 'Open Hiring';

  @override
  String get tabBoards => 'Boards';

  @override
  String get boardsTitle => 'Boards';

  @override
  String get boardsInUse => 'Boards';

  @override
  String get boardsDeleted => 'Deleted boards';

  @override
  String get boardsEmpty => 'No boards yet. Create one to start drawing.';

  @override
  String get boardsDeletedEmpty => 'Nothing in Deleted boards.';

  @override
  String get boardsDeletedFooter =>
      'Boards in Deleted boards are restorable for 30 days, then deleted for good within 60 days.';

  @override
  String get boardsNew => 'New board';

  @override
  String get boardsTitleLabel => 'Board name';

  @override
  String get boardsUntitled => 'Untitled board';

  @override
  String get boardsCreate => 'Create';

  @override
  String get boardsCancel => 'Cancel';

  @override
  String get boardsSave => 'Save';

  @override
  String get boardsRename => 'Rename';

  @override
  String get boardsDuplicate => 'Duplicate';

  @override
  String get boardsDelete => 'Delete';

  @override
  String get boardsRestore => 'Restore';

  @override
  String boardsPages(String count) {
    return 'Pages: $count';
  }

  @override
  String boardsUpdated(String date) {
    return 'Updated $date';
  }

  @override
  String boardsDeleteTitle(String title) {
    return 'Move «$title» to Deleted boards?';
  }

  @override
  String boardsDeleteBody(String date) {
    return 'You can restore it until $date. After that it is deleted for good.';
  }

  @override
  String boardsDeletedOnUntil(String deleted, String until) {
    return 'Deleted on $deleted · Restorable until $until';
  }

  @override
  String get boardsRestored => 'Board restored.';

  @override
  String get boardsMovedToTrash => 'Moved to Deleted boards.';

  @override
  String get boardSaved => 'Saved';

  @override
  String get boardSaving => 'Saving…';

  @override
  String get boardUnsaved => 'Not saved yet';

  @override
  String get boardConflictTitle => 'This board changed somewhere else';

  @override
  String get boardConflictBody =>
      'It was edited in another tab or device. Reload it to see that version, or keep yours as a new board.';

  @override
  String get boardConflictReload => 'Reload';

  @override
  String get boardConflictCopy => 'Keep mine as a copy';

  @override
  String boardCopyTitle(String title) {
    return '$title (copy)';
  }

  @override
  String get boardFailedLimit =>
      'This board has reached a limit: a page holds up to 512 KB, a board 50 pages, and your boards 25 MB of drawings.';

  @override
  String get boardFailedInvalid => 'This change could not be saved.';

  @override
  String get boardFailedOther => 'The board could not be saved. Try again.';

  @override
  String get boardReadOnly => 'View only';

  @override
  String get boardEditNeedsLargerScreen =>
      'Editing boards needs a laptop or tablet. You can view this board here.';

  @override
  String get boardEditBrowserUnsupported =>
      'This browser can\'t edit boards. Try the latest Chrome, Edge, Safari or Firefox.';

  @override
  String boardPageOf(String page, String count) {
    return 'Page $page of $count';
  }

  @override
  String get boardAddPage => 'Add page';

  @override
  String get boardDuplicatePage => 'Duplicate page';

  @override
  String get boardDeletePage => 'Delete page';

  @override
  String get boardMovePageEarlier => 'Move page earlier';

  @override
  String get boardMovePageLater => 'Move page later';

  @override
  String get boardLayout => 'Lines';

  @override
  String get boardBackground => 'Page colour';

  @override
  String get boardLayoutPlain => 'Plain';

  @override
  String get boardLayoutRuled => 'Ruled';

  @override
  String get boardLayoutNarrowRuled => 'Narrow ruled';

  @override
  String get boardLayoutGrid => 'Grid';

  @override
  String get boardLayoutArabicLines => 'Arabic handwriting lines';

  @override
  String get boardLayoutDotted => 'Dotted';

  @override
  String get boardBackgroundWhite => 'White';

  @override
  String get boardBackgroundCream => 'Cream';

  @override
  String get boardBackgroundGrey => 'Grey';

  @override
  String get boardBackgroundGreen => 'Blackboard green';

  @override
  String get boardBackgroundDark => 'Dark';

  @override
  String get boardToolSelect => 'Select';

  @override
  String get boardToolHand => 'Move the view';

  @override
  String get boardToolPen => 'Pen';

  @override
  String get boardToolHighlighter => 'Highlighter';

  @override
  String get boardToolEraser => 'Eraser (whole strokes)';

  @override
  String get boardToolAreaEraser => 'Eraser (area)';

  @override
  String get boardToolText => 'Text';

  @override
  String get boardToolLaser => 'Laser pointer';

  @override
  String get boardTextSmaller => 'Smaller text';

  @override
  String get boardTextBigger => 'Bigger text';

  @override
  String get boardTextBold => 'Bold';

  @override
  String get boardTextColour => 'Text colour';

  @override
  String get boardTextDone => 'Done';

  @override
  String get boardToolRect => 'Rectangle';

  @override
  String get boardToolEllipse => 'Circle';

  @override
  String get boardToolTriangle => 'Triangle';

  @override
  String get boardToolLine => 'Line';

  @override
  String get boardToolArrow => 'Arrow';

  @override
  String get boardToolStamp => 'Stamp';

  @override
  String get boardUndo => 'Undo';

  @override
  String get boardRedo => 'Redo';

  @override
  String get boardZoomIn => 'Zoom in';

  @override
  String get boardZoomOut => 'Zoom out';

  @override
  String get boardFullScreen => 'Full screen';

  @override
  String get boardExitFullScreen => 'Exit full screen';

  @override
  String get boardShowTools => 'Show tools';

  @override
  String get boardHideTools => 'Hide tools';

  @override
  String get boardPreviousPage => 'Previous page';

  @override
  String get boardNextPage => 'Next page';

  @override
  String get boardEmoji => 'Emoji';

  @override
  String get boardEmojiPick => 'Choose an emoji';

  @override
  String get boardEmojiSmileys => 'Smileys';

  @override
  String get boardEmojiAnimals => 'Animals';

  @override
  String get boardEmojiNature => 'Nature';

  @override
  String get boardEmojiFood => 'Food';

  @override
  String get boardEmojiSchool => 'School and play';

  @override
  String get boardEmojiSymbols => 'Symbols';

  @override
  String get boardWidePage => 'Wide page';

  @override
  String get boardTallPage => 'Tall page';

  @override
  String get boardZoomFit => 'Fit page';

  @override
  String get boardDeleteSelection => 'Delete selection';

  @override
  String get boardCopy => 'Copy';

  @override
  String get boardPaste => 'Paste';

  @override
  String get boardDuplicate => 'Duplicate';

  @override
  String get boardColour => 'Colour';

  @override
  String get boardThickness => 'Thickness';

  @override
  String get boardTajweed => 'Tajweed';

  @override
  String get boardTajweedMadd => 'Madd';

  @override
  String get boardTajweedGhunnah => 'Ghunnah';

  @override
  String get boardTajweedIkhfa => 'Ikhfa\'';

  @override
  String get boardTajweedIzhar => 'Izhar';

  @override
  String get boardElementUnknown => 'Not shown in this version';

  @override
  String get boardStampExcellent => 'Excellent';

  @override
  String get boardStampWellDone => 'Well done';

  @override
  String get boardMore => 'More';

  @override
  String get boardToolVerse => 'Quran verse';

  @override
  String get boardVerseSurah => 'Surah';

  @override
  String get boardVerseFrom => 'From ayah';

  @override
  String get boardVerseTo => 'To ayah';

  @override
  String boardVerseMax(String count) {
    return 'At most $count ayat at a time.';
  }

  @override
  String boardVerseSource(String source) {
    return 'Quran text: $source';
  }

  @override
  String get boardVerseInsert => 'Insert';

  @override
  String get boardVerseLoading => 'Loading the verse…';

  @override
  String get boardVerseUnavailable => 'Quran text unavailable';

  @override
  String get boardVerseChanged => 'Verse text updated, re-insert';

  @override
  String get boardToolImage => 'Image';

  @override
  String get boardImageAdding => 'Adding the image…';

  @override
  String get boardImageLoading => 'Loading the image…';

  @override
  String get boardImageUnavailable => 'Image unavailable';

  @override
  String get boardImageOff => 'Pictures on boards aren\'t switched on yet.';

  @override
  String get boardImageTooLarge =>
      'This picture is too large. Use one under 10 MB, or fewer pictures on this board.';

  @override
  String get boardImageNotImage =>
      'That file isn\'t a picture the board can show. Use a PNG, JPEG or WebP.';

  @override
  String get boardImageFailed => 'The picture couldn\'t be added. Try again.';

  @override
  String get boardExportPng => 'Export this page as a picture (PNG)';

  @override
  String get boardExportPdf => 'Export the board as a PDF';

  @override
  String get boardExporting => 'Preparing the export…';

  @override
  String get boardExportSaved => 'Exported.';

  @override
  String get boardExportOff => 'Export isn\'t switched on yet.';

  @override
  String get boardExportBusy =>
      'Many exports are being made right now. Try again in a minute.';

  @override
  String get boardExportInProgress =>
      'You already have exports being made. Wait a few minutes, then try again.';

  @override
  String get boardExportExpired =>
      'The export took too long and ran out. Export again.';

  @override
  String get boardExportTooLarge =>
      'This board is too large to export in one go.';

  @override
  String get boardExportNotHere =>
      'Export works in the browser. Open the board there to export it.';

  @override
  String get boardExportFailed => 'The export couldn\'t be made. Try again.';

  @override
  String get boardDraftStale =>
      'You have changes from an earlier visit that were not saved, on pages that have changed since. Keep yours (they replace those pages) or discard them.';

  @override
  String get boardDraftStaleKeep => 'Keep mine';

  @override
  String get boardDraftStaleDiscard => 'Discard';

  @override
  String get boardDraftNotKept =>
      'Your unsaved changes couldn\'t be kept on this device. Stay on this board until it says Saved.';

  @override
  String get boardPageFull =>
      'This page is full (512 KB). Add a new page to keep writing; nothing more is saved on this one.';

  @override
  String get boardSaveFirst =>
      'Your changes have to be saved first. Try again once the board says Saved.';

  @override
  String get pickerSearchHint => 'Type to search';

  @override
  String get pickerNoMatches => 'No matches';

  @override
  String get materialsAgeLabel => 'Age';

  @override
  String get photoLabel => 'Photo';

  @override
  String photoPositionLabel(String position, String count) {
    return 'Photo $position of $count';
  }

  @override
  String get chatDraftLabel => 'Draft:';

  @override
  String get rewardPraiseExcellent => 'Excellent';

  @override
  String get rewardPraiseWellDone => 'Well done';

  @override
  String get rewardPraiseGreat => 'Great';

  @override
  String get rewardPraiseChampion => 'Champion';

  @override
  String get rewardTrayTitle => 'Rewards';

  @override
  String get rewardTrayFor => 'For';

  @override
  String get rewardTrayEveryone => 'Everyone';

  @override
  String get rewardTrayNoLesson =>
      'Rewards count during a lesson. Now they decorate the board only.';

  @override
  String get rewardTrayStar => 'Star';

  @override
  String get rewardTrayStickers => 'Stickers';

  @override
  String get rewardTrayPraise => 'Praise';

  @override
  String get rewardTrayOwnWords => 'My own words…';

  @override
  String get rewardTrayCelebrate => 'Celebrate';

  @override
  String get rewardTrayUndo => 'Undo';

  @override
  String get rewardTraySent => 'Reward given';

  @override
  String get rewardTrayFailed =>
      'The reward was not recorded. It is still on the board.';

  @override
  String get rewardCelebrationLine => 'Your teacher is celebrating you!';

  @override
  String get rewardSoundTitle => 'Reward sounds';

  @override
  String get rewardSoundSubtitle =>
      'A short sound when a teacher rewards your child: a chime, applause or a fanfare.';

  @override
  String rewardStarLine(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'A star! $count stars this lesson',
      one: 'A star! 1 star this lesson',
    );
    return '$_temp0';
  }

  @override
  String get rewardBadgeBronze => 'Great effort';

  @override
  String get rewardBadgeSilver => 'Amazing effort';

  @override
  String get rewardBadgeGold => 'Superstar';

  @override
  String rewardToNextBadge(int count, String badge) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count more stars for $badge',
      one: '1 more star for $badge',
    );
    return '$_temp0';
  }

  @override
  String rewardBadgeEarned(String badge) {
    return 'Badge: $badge';
  }

  @override
  String rewardReportStars(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count stars',
      one: '1 star',
    );
    return '$_temp0';
  }

  @override
  String get legalPrivacyPolicy => 'Privacy policy';

  @override
  String get legalTerms => 'Terms of use';

  @override
  String get supportHelpAction => 'Help and support';

  @override
  String get supportContactAction => 'Contact support';

  @override
  String get deleteAccountTitle => 'Delete account';

  @override
  String get deleteAccountIntro =>
      'Deleting your account is final and cannot be undone.';

  @override
  String get deleteAccountGoes =>
      'Deleted now: your name and photo (you will be shown as “Deleted user”), the contact details the academy holds for you, your password and every session, and your notifications.';

  @override
  String get deleteAccountGoesOnRequest =>
      'Deleted with your account, within 30 days: your name and photo (you will be shown as “Deleted user”), the contact details the academy holds for you, your password and every session, and your notifications. Until then, your account works as usual.';

  @override
  String get deleteAccountKeptParent =>
      'Kept: payments and invoices for 7 years, the messages you sent (as “Deleted user”), and your children’s records at the academy. The staff are told so they can follow up.';

  @override
  String get deleteAccountKeptTeacher =>
      'Kept: payroll records and the messages you sent (as “Deleted user”). Your students stay with the academy, and the staff are told so they can move them.';

  @override
  String get deleteAccountPasswordLabel => 'Your password';

  @override
  String get deleteAccountAction => 'Delete my account';

  @override
  String get deleteAccountConfirm =>
      'Delete your account for good? This cannot be undone.';

  @override
  String get deleteAccountWrongPassword => 'That password is not right.';

  @override
  String get deleteAccountStaff =>
      'Staff accounts are closed by the administration.';

  @override
  String get deleteAccountFailed =>
      'The account could not be deleted. Try again.';

  @override
  String get deleteAccountDone => 'Your account has been deleted.';

  @override
  String get deleteAccountRequestIntro =>
      'You still have lessons, students or payroll open. You can request deletion now: the academy closes them, and your account is deleted within 30 days at the latest.';

  @override
  String get deleteAccountRequestAction => 'Request account deletion';

  @override
  String deleteAccountRequestConfirm(String date) {
    return 'Request deletion of your account? The academy closes your lessons and payroll, and your account is deleted by $date at the latest. You can cancel the request until then.';
  }

  @override
  String get deleteAccountRequested => 'Your deletion request is recorded.';

  @override
  String get deleteAccountRequestStatusTitle => 'Deletion requested';

  @override
  String deleteAccountRequestStatus(String requested, String deadline) {
    return 'Requested on $requested; your account will be deleted by $deadline.';
  }

  @override
  String get deleteAccountRequestCancel => 'Cancel request';

  @override
  String get deleteAccountRequestCancelConfirm =>
      'Cancel your deletion request? Your account stays as it is.';

  @override
  String get deleteAccountRequestKeep => 'Keep the request';

  @override
  String get deleteAccountRequestCancelled =>
      'Your deletion request was cancelled.';

  @override
  String get deleteAccountRequestCancelFailed =>
      'The request could not be cancelled. Try again.';

  @override
  String get locationRowTitle => 'Location';

  @override
  String get locationRowEmpty => 'Not set';

  @override
  String get locationSheetTitle => 'Where does the family live?';

  @override
  String get locationCountryLabel => 'Country';

  @override
  String locationSubdivisionError(String label) {
    return 'Choose a $label from the list';
  }

  @override
  String get locationCountryError => 'Choose a country from the list';

  @override
  String locationSuggestion(String country) {
    return 'Suggested: $country';
  }

  @override
  String get locationPromptBody =>
      'Tell us where you live. You can change it any time from your profile.';

  @override
  String get locationLater => 'Later';

  @override
  String get locationLoadFailed =>
      'The list could not be loaded. Please try again.';

  @override
  String get locationSaveConflict =>
      'We couldn\'t save this. Please contact the academy.';

  @override
  String get cardScheduledTitle => 'Lesson added';

  @override
  String cardNowAt(String when) {
    return 'Now: $when';
  }

  @override
  String cardNowHeldAt(String when) {
    return 'Held: $when';
  }

  @override
  String get cardNowCancelled => 'This lesson was cancelled';

  @override
  String get cardNowMerged => 'Merged into the previous lesson';

  @override
  String get cardNowMissed => 'This lesson did not take place';

  @override
  String get reportAction => 'Report';

  @override
  String get reportPersonAction => 'Report this person';

  @override
  String get reportMemberAction => 'Report';

  @override
  String get reportSheetTitle => 'Report';

  @override
  String get reportSheetMessageIntro =>
      'What is wrong with this message? Only our team sees your report. The person is not told.';

  @override
  String get reportSheetPersonIntro =>
      'Why are you reporting this person? Only our team sees your report. The person is not told.';

  @override
  String get reportReasonHarassment => 'Harassment or bullying';

  @override
  String get reportReasonInappropriate => 'Inappropriate or sexual content';

  @override
  String get reportReasonSpam => 'Spam or scam';

  @override
  String get reportReasonChildSafety => 'A child\'s safety';

  @override
  String get reportReasonOther => 'Something else (a note is required)';

  @override
  String get reportSheetNoteLabel => 'Note';

  @override
  String get reportNoteLabelOptional => 'Note (optional)';

  @override
  String get reportNoteHint => 'Tell us what happened, in a few words';

  @override
  String get reportNoteRequired => 'Please add a short note so we understand.';

  @override
  String get reportSubmit => 'Send report';

  @override
  String get reportSentTitle => 'Thank you';

  @override
  String get reportSentBody =>
      'We received your report and our team will look at it. You can follow it, and read our answer, in My reports.';

  @override
  String get reportAlreadyBody =>
      'You already reported this and we are still looking into it. You will see our answer in My reports.';

  @override
  String get reportDone => 'Done';

  @override
  String get reportErrorNotVisible =>
      'We can no longer find this, so it cannot be reported.';

  @override
  String get reportErrorSelf =>
      'You cannot report yourself or your own messages.';

  @override
  String get reportErrorNotReportable =>
      'This kind of message cannot be reported.';

  @override
  String get reportErrorRateLimited =>
      'You have sent several reports recently. Please try again a little later.';

  @override
  String get reportErrorTerms =>
      'Please accept the terms of use first, then you can report.';

  @override
  String get reportErrorGeneric =>
      'We could not send your report. Please try again.';

  @override
  String get myReportsTitle => 'My reports';

  @override
  String get myReportsSubtitle => 'What you reported, and our answers';

  @override
  String get myReportsEmptyTitle => 'No reports';

  @override
  String get myReportsEmptyBody =>
      'When you report a message or a person, you can follow it here.';

  @override
  String get myReportsTargetMessage => 'A message';

  @override
  String get myReportsTargetPerson => 'A person';

  @override
  String get myReportsReasonUnknown => 'Other';

  @override
  String get myReportsStatusOpen => 'Received';

  @override
  String get myReportsStatusInReview => 'Being reviewed';

  @override
  String get myReportsStatusActioned => 'Resolved';

  @override
  String get myReportsStatusDismissed => 'Closed';

  @override
  String get myReportsAnswerLabel => 'Our answer';

  @override
  String get blockAction => 'Block';

  @override
  String get unblockAction => 'Unblock';

  @override
  String get blockPersonAction => 'Block this person';

  @override
  String get unblockPersonAction => 'Unblock this person';

  @override
  String get blockPersonFallbackName => 'this person';

  @override
  String blockConfirmTitle(String name) {
    return 'Block $name?';
  }

  @override
  String get blockConfirmBody =>
      'They won\'t be able to message or call you, and you won\'t see their messages.';

  @override
  String get blockConfirmLessons =>
      'Lessons continue as usual: lesson calls, lesson cards and messages from the academy still reach you.';

  @override
  String get blockConfirmAcademy =>
      'The academy is told, so they can follow up.';

  @override
  String blockedSnack(String name) {
    return '$name is blocked.';
  }

  @override
  String unblockConfirmTitle(String name) {
    return 'Unblock $name?';
  }

  @override
  String get unblockConfirmBody =>
      'You\'ll see their messages again, and they can message and call you.';

  @override
  String unblockedSnack(String name) {
    return '$name is unblocked.';
  }

  @override
  String get blockErrorNotAllowed =>
      'This person can\'t be blocked. If you have a concern, please contact support.';

  @override
  String blockErrorNotAllowedWithEmail(String email) {
    return 'This person can\'t be blocked. If you have a concern, please contact support at $email.';
  }

  @override
  String get blockErrorNoSharedConversation =>
      'You can only block someone you share a conversation with.';

  @override
  String get blockErrorRateLimited =>
      'You\'ve blocked many people today. Please try again later.';

  @override
  String get blockErrorTerms =>
      'Please accept the terms of use first, then you can block.';

  @override
  String get blockErrorGeneric =>
      'We couldn\'t block them right now. Please try again.';

  @override
  String get unblockErrorGeneric =>
      'We couldn\'t unblock them right now. Please try again.';

  @override
  String get hiddenByBlockPlaceholder =>
      'Message hidden: you blocked this person';

  @override
  String blockedComposerNotice(String name) {
    return 'You blocked $name. Unblock to write.';
  }

  @override
  String get blockedPeopleTitle => 'Blocked people';

  @override
  String get blockedPeopleSubtitle =>
      'People you blocked; unblock them any time';

  @override
  String get blockedPeopleEmptyTitle => 'No one is blocked';

  @override
  String get blockedPeopleEmptyBody =>
      'When you block someone, they appear here and you can unblock them.';

  @override
  String blockedPeopleSince(String date) {
    return 'Blocked $date';
  }

  @override
  String get blockedPeopleLoadError =>
      'We couldn\'t load the people you blocked.';

  @override
  String get legalGateTitle => 'Before you continue';

  @override
  String get legalGateIntro =>
      'To keep using Jawwid, please read the documents below and agree to each one.';

  @override
  String get legalDocTermsTitle => 'Terms of Use';

  @override
  String get legalDocCodeOfConductTitle => 'Code of Conduct';

  @override
  String get legalDocOtherTitle => 'Legal document';

  @override
  String get legalAgreeTerms => 'I have read and agree to the Terms of Use';

  @override
  String get legalAgreeCodeOfConduct =>
      'I have read and agree to the Code of Conduct';

  @override
  String get legalAgreeOther => 'I have read and agree to this document';

  @override
  String get legalGateOpen => 'Open';

  @override
  String legalGateOpenDocument(String document) {
    return 'Open $document';
  }

  @override
  String get legalGateAgree => 'Agree';

  @override
  String get legalGateChanged =>
      'These documents have changed. Please read them and agree again.';

  @override
  String get legalGateSupportSession =>
      'A support session can\'t agree on the account holder\'s behalf. The account holder must agree themselves.';

  @override
  String get legalGateFailed =>
      'We couldn\'t save your agreement. Please try again.';

  @override
  String get legalUnavailableTitle => 'Temporarily unavailable';

  @override
  String get legalUnavailableBody =>
      'We can\'t show the terms of use right now. Please try again in a little while.';

  @override
  String get signupLegalUnavailable =>
      'Creating an account is temporarily unavailable. Please try again in a little while.';

  @override
  String get signupLegalChanged =>
      'The terms have changed. Please read them and agree again.';

  @override
  String get legalLoadFailed =>
      'We couldn\'t load the terms of use. Please try again.';

  @override
  String get billingReviewModeNotice =>
      'App Review demo account: no real payment can be made. Card opens a page that explains the live card checkout, and bank transfer shows demo details only.';

  @override
  String get billingReviewModeTransferNotice =>
      'App Review demo account: these bank details are not real. No transfer can be made and no receipt can be sent from this account.';

  @override
  String get chatUnavailable => 'That chat is no longer available.';

  @override
  String get notificationSettingsLockedWhy =>
      'Always on here: this carries things you need to act on. To silence it, use your phone\'s notification settings for Jawwid.';

  @override
  String get notificationSettingsCallsHint =>
      'Ring and missed-call notifications when Jawwid is closed. Calls still ring while the app is open.';

  @override
  String get notificationSettingsOsNote =>
      'Your phone has the last word: if notifications are off for Jawwid in your phone\'s Settings, none of these reach you, whatever is chosen here. Open Settings > Notifications > Jawwid on your phone.';

  @override
  String get signupOneScreenIntro =>
      'Enter your e-mail and the 6-digit code the academy or your supervisor sent you, then choose a password. You are signed in straight away.';

  @override
  String get signupCodeResent =>
      'If a parent code is waiting for this e-mail, it has been sent again. It is the same code and it does not expire. It reaches you by e-mail or from your supervisor. Teachers and staff: ask your supervisor for a new code.';

  @override
  String get conversationObservedTag =>
      'Read only · someone else\'s private chat';

  @override
  String get conversationObservedBanner =>
      'You are reading this private chat. It is not yours: only its two members can write in it.';

  @override
  String get messageNotMember =>
      'Not sent: only the members of this private chat can write in it';

  @override
  String get reportNoneOwed =>
      'No lesson is owed a report right now. Once a lesson has started, its report is written here (and on your Schedule).';

  @override
  String get groupChildRequestedWaiting =>
      'Requested at registration. They are confirmed as soon as a time is free with the teacher.';

  @override
  String get notificationSettingsOpenPhone =>
      'Open this app\'s notification settings on your phone';

  @override
  String get pushIssueNotificationsOff =>
      'Notifications are off for Jawwid, so messages and calls from your teacher will not arrive. Turn them on in Settings.';

  @override
  String get pushIssueCallChannelMuted =>
      'The Jawwid call ring is switched off in Settings, so calls will not ring.';

  @override
  String get pushIssueCallChannelLowered =>
      'The Jawwid call ring is turned down in Settings, so calls will arrive quietly.';

  @override
  String get pushIssueOpenSettings => 'Open settings';

  @override
  String get cardApologyRequestTitle => 'Apology request';

  @override
  String get cardApologyRequestTeacherTitle =>
      'The teacher asked to be excused';

  @override
  String get cardApologyRejectedTitle => 'Apology request not accepted';

  @override
  String get apologyRequestStatusLabel => 'Status';

  @override
  String get apologyRequestStatusPending => 'Waiting for supervision';

  @override
  String get apologyRequestStatusApproved => 'Approved';

  @override
  String get apologyRequestStatusRejected => 'Not accepted';

  @override
  String get apologyRequestApprove => 'Approve';

  @override
  String get apologyRequestReject => 'Reject';

  @override
  String get apologyRequestApproved => 'The request was approved';

  @override
  String get apologyRequestRejected => 'The request was rejected';

  @override
  String get cardCountedNoMakeup =>
      'This lesson counts toward the package and will not be made up.';

  @override
  String apologyRequestApproveWarning(String n, String max) {
    return 'Approving this makes it apology $n of $max: the lesson counts toward the package and will not be made up.';
  }

  @override
  String get reasonsLoadFailed => 'The reasons could not be loaded.';

  @override
  String get ticketAbsenceReasonOptional => 'Reason (optional)';

  @override
  String get cardApologyPositionLabel => 'Apology this month';

  @override
  String get staffGroupNew => 'New group';

  @override
  String get staffGroupNameLabel => 'Group name';

  @override
  String get staffGroupNameRequired => 'Enter a group name';

  @override
  String get staffGroupAddPeople => 'Add people';

  @override
  String get staffGroupPickerTitle => 'Choose a person';

  @override
  String get staffGroupTeachersHeading => 'Teachers';

  @override
  String get staffGroupOtherStaff => 'Other staff';

  @override
  String get staffGroupCreate => 'Create group';

  @override
  String get staffGroupNeedMembers => 'Add at least one person';

  @override
  String get staffGroupCreateFailed =>
      'The group could not be created. Try again.';

  @override
  String get staffGroupInfoTitle => 'Group info';

  @override
  String get staffGroupAdminBadge => 'Group admin';

  @override
  String get staffGroupRename => 'Rename group';

  @override
  String get staffGroupRemoveMember => 'Remove from group';

  @override
  String get staffGroupLeave => 'Leave group';

  @override
  String get staffGroupLeaveConfirm =>
      'Leave this group? You will no longer see it in your chats.';

  @override
  String get staffGroupActionFailed => 'That did not work. Try again.';

  @override
  String staffGroupMembersHeading(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count members',
      one: '1 member',
    );
    return '$_temp0';
  }

  @override
  String staffGroupRemoveConfirm(String name) {
    return 'Remove $name from this group?';
  }

  @override
  String get shieldHeldFallback =>
      'Your message is being reviewed before it is delivered';

  @override
  String get shieldRefusedFallback => 'This message was not delivered';

  @override
  String get shieldStaffHeldLabel => 'Held message: awaiting your decision';

  @override
  String get shieldActionSend => 'Send';

  @override
  String get shieldActionReject => 'Reject';

  @override
  String get shieldActionRejectWarn => 'Reject with warning';

  @override
  String get shieldStatusReleased => 'Sent';

  @override
  String get shieldStatusRejected => 'Rejected';

  @override
  String get shieldStatusRejectedWarned => 'Rejected with a warning';

  @override
  String get shieldDecideFailed =>
      'The decision could not be saved. Try again.';

  @override
  String get shieldAlreadyDecided =>
      'A colleague already decided this message.';

  @override
  String get lessonLinkCopied => 'Link copied';

  @override
  String get lessonLinkOpenFailed => 'The link could not be opened';

  @override
  String get lessonLinkOverrideAction => 'Change lesson link';

  @override
  String get lessonLinkOverrideHint => 'Lesson link';

  @override
  String get lessonLinkOverrideReset => 'Use the academy link';

  @override
  String get lessonLinkSaveFailed => 'The link could not be saved';

  @override
  String get chatRecordingBubble => 'Recording…';

  @override
  String get chatTypingBubbleLabel => 'typing…';

  @override
  String get chatTypingDirect => 'typing…';

  @override
  String get chatRecordingDirect => 'recording audio…';

  @override
  String chatRecordingOne(String name) {
    return '$name is recording audio…';
  }

  @override
  String chatRecordingMany(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count people are recording audio…',
      one: '1 person is recording audio…',
    );
    return '$_temp0';
  }

  @override
  String get presenceOnline => 'online';

  @override
  String presenceLastSeenToday(String time) {
    return 'last seen today at $time';
  }

  @override
  String presenceLastSeenYesterday(String time) {
    return 'last seen yesterday at $time';
  }

  @override
  String presenceLastSeenOn(String date) {
    return 'last seen $date';
  }

  @override
  String get editMessageAction => 'Edit';

  @override
  String get editingMessageBanner => 'Editing message';

  @override
  String get editingMessageCancel => 'Cancel editing';

  @override
  String get editMessageFailed =>
      'Could not save the edit. The 15 minutes may have passed.';

  @override
  String get scheduleSendLater => 'Send later';

  @override
  String get scheduleSendLaterHint => 'Hold Send to send later';

  @override
  String get scheduleTimeZoneNote => 'Cairo time';

  @override
  String get scheduleRespectQuiet =>
      'Respect quiet hours (wait until they end)';

  @override
  String get scheduleConfirm => 'Schedule';

  @override
  String get scheduleDone => 'Scheduled';

  @override
  String get scheduledListTitle => 'Scheduled messages';

  @override
  String get scheduledListEmpty => 'No scheduled messages in this chat.';

  @override
  String get scheduledSendNow => 'Send now';

  @override
  String get scheduledSentNow => 'Sent';

  @override
  String get scheduledHeldNow => 'Held for review before it is delivered';

  @override
  String get scheduledEdit => 'Edit';

  @override
  String get scheduledEditTitle => 'Edit scheduled message';

  @override
  String get scheduledMessageLabel => 'Message';

  @override
  String get scheduledCancel => 'Cancel message';

  @override
  String get scheduledDismiss => 'Dismiss';

  @override
  String get scheduledWaitsQuiet => 'Waits for quiet hours to end';

  @override
  String get scheduledFailed =>
      'Not sent: the chat or your access no longer allows sending.';

  @override
  String get scheduledMissed =>
      'Not sent: the time passed while the service was unavailable.';

  @override
  String scheduledAttachments(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count attachments',
      one: '1 attachment',
    );
    return '$_temp0';
  }

  @override
  String scheduledWhen(String when) {
    return '$when · Cairo time';
  }

  @override
  String settingsVersionLine(String version) {
    return 'Version $version';
  }

  @override
  String get appUpdateBarText => 'New Jawwid version available';

  @override
  String get appUpdateAction => 'Update';

  @override
  String get appUpdateClose => 'Close';

  @override
  String get appUpdateRequiredTitle => 'You need to update the app to continue';

  @override
  String get hiringStageClose => 'Close';

  @override
  String get hiringStageContinue => 'Continue';

  @override
  String get occasionCelebrationClose => 'Close';

  @override
  String get myBirthDateTitle => 'My birth date';

  @override
  String get myBirthDateNotSet => 'Not set';

  @override
  String get myBirthDateHelp => 'Select your birth date';

  @override
  String get myBirthDateSaved => 'Birth date saved';

  @override
  String get myBirthDateSaveFailed =>
      'Couldn\'t save your birth date. Try again.';

  @override
  String subscriptionSubjectLessonsLeft(String subject, int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count lessons left',
      one: '1 lesson left',
      zero: 'no lessons left',
    );
    return '$subject: $_temp0';
  }

  @override
  String subscriptionSubjectStopped(String subject) {
    return '$subject: stopped, waiting for the next package';
  }

  @override
  String subscriptionSubjectNone(String subject) {
    return '$subject: no package yet';
  }

  @override
  String lessonStoppedSubject(String subject) {
    return '$subject: stopped until renewal';
  }

  @override
  String get studentProfileSubject => 'Subject';

  @override
  String get lessonStoppedUntilRenewal => 'Stopped until renewal';

  @override
  String get stickerLabel => 'Sticker';

  @override
  String get composerSticker => 'Stickers';

  @override
  String get stickerSaveAction => 'Save sticker';

  @override
  String get stickerSaved => 'Sticker saved to My stickers';

  @override
  String get stickerSaveFailed => 'Couldn\'t save the sticker. Try again.';

  @override
  String get stickerAddFavourite => 'Add to favourites';

  @override
  String get stickerRemoveFavourite => 'Remove from favourites';

  @override
  String get stickerRemoveMine => 'Remove from My stickers';

  @override
  String get stickerActionFailed => 'That didn\'t work. Try again.';

  @override
  String get stickerTabFavourites => 'Favourites';

  @override
  String get stickerTabMostUsed => 'Most used';

  @override
  String get stickerTabMine => 'My stickers';

  @override
  String get stickerEmptyFavourites =>
      'Press and hold any sticker, then choose “Add to favourites”.';

  @override
  String get stickerEmptyMostUsed => 'Stickers you send often appear here.';

  @override
  String get stickerEmptyMine => 'Stickers you make or save appear here.';

  @override
  String get stickerEmptySection => 'No stickers here yet.';

  @override
  String get stickerLoadFailed => 'Couldn\'t load the stickers.';

  @override
  String get stickerRetry => 'Try again';

  @override
  String get stickerCreateButton => 'Make a sticker';

  @override
  String get stickerCreateTitle => 'Make your sticker';

  @override
  String get stickerFromPhoto => 'From a photo';

  @override
  String get stickerWordsOnly => 'Words only';

  @override
  String get stickerFromFile => 'From a file (a ready sticker)';

  @override
  String get stickerChooseGallery => 'Choose a photo';

  @override
  String get stickerTakePhoto => 'Take a photo';

  @override
  String get stickerTextOptionalHint => 'Add words to the sticker (optional)';

  @override
  String get stickerWordsHint => 'Type your words here';

  @override
  String get stickerShapeLabel => 'Shape';

  @override
  String get stickerFontLabel => 'Font';

  @override
  String get stickerSendNow => 'Send';

  @override
  String get stickerMoveHint =>
      'Drag the picture, or pinch to resize, if you like';

  @override
  String get stickerRemovingBackground => 'Removing the background…';

  @override
  String get stickerBackgroundKept =>
      'We couldn\'t remove the background, so we used the picture with rounded corners.';

  @override
  String get stickerPreparing => 'Preparing the sticker…';

  @override
  String get stickerExportFailed =>
      'Couldn\'t prepare the sticker. Try another picture or shorter words.';

  @override
  String get stickerFileNotSupported => 'Choose a WebP or PNG file.';

  @override
  String get stickerPickFailed =>
      'Couldn\'t open that picture. Try another one.';

  @override
  String get stickerPreviewLabel => 'Sticker preview';

  @override
  String get stickerSoundTitle => 'Add a sound';

  @override
  String get stickerSoundOptional =>
      'Optional. The sound only plays when the sticker is tapped.';

  @override
  String get stickerSoundRecord => 'Tap to record';

  @override
  String get stickerSoundStop => 'Tap to stop';

  @override
  String stickerSoundRecording(String duration) {
    return 'Recording… $duration';
  }

  @override
  String get stickerSoundListen => 'Listen';

  @override
  String get stickerSoundPause => 'Stop';

  @override
  String get stickerSoundRedo => 'Redo';

  @override
  String get stickerSoundRemove => 'Remove';

  @override
  String stickerSoundAdded(String duration) {
    return 'Sound added ($duration)';
  }

  @override
  String get stickerSoundTooShort => 'Record at least one second.';

  @override
  String get stickerSoundPermission =>
      'Allow microphone access in your device settings to record a sound.';

  @override
  String get stickerSoundUnsupported => 'This device cannot record sound.';

  @override
  String get stickerSoundFailed => 'Couldn\'t record. Please try again.';

  @override
  String get stickerWithSound => 'Sticker with sound, tap to listen';

  @override
  String get stickerSoundStopPlaying =>
      'Sticker with sound, tap to stop the sound';

  @override
  String get stickerHasSoundMark => 'Has sound';

  @override
  String get stickerFromVideo => 'Video';

  @override
  String get stickerVideoTitle => 'Video sticker';

  @override
  String get stickerVideoRecord => 'Record now';

  @override
  String get stickerVideoPickGallery => 'Choose from device';

  @override
  String get stickerVideoUpToSix => 'A sticker is up to 6 seconds.';

  @override
  String get stickerVideoTrimTitle => 'Choose the part you like (6 seconds)';

  @override
  String stickerVideoTrimRange(String from, String to) {
    return 'From $from to $to';
  }

  @override
  String get stickerVideoTrimSlider => 'Start of the chosen part';

  @override
  String get stickerVideoWholeClip =>
      'The video is short, so all of it is used.';

  @override
  String get stickerVideoPreviewLabel => 'Video sticker preview';

  @override
  String get stickerVideoMaking =>
      'Preparing the video… this can take a few seconds.';

  @override
  String get stickerVideoFailed =>
      'Couldn\'t prepare the video. Press Send to try again.';

  @override
  String get stickerVideoTooLarge =>
      'The video is too large. Choose a shorter one.';

  @override
  String get stickerVideoOffline =>
      'Check your internet connection, then press Send again.';

  @override
  String get stickerVideoOpenFailed =>
      'Couldn\'t open this video. Try another one.';

  @override
  String get stickerVideoChange => 'Choose another video';

  @override
  String get stickerVideoSoundPlay => 'Video sticker, tap to play the sound';

  @override
  String get stickerVideoSoundMute => 'Video sticker, tap to mute the sound';

  @override
  String get stickerVideoLabel => 'Video sticker';

  @override
  String get stickerVideoTapToPlay => 'Tap to play the sticker';

  @override
  String get notificationPermissionContinue => 'Continue';

  @override
  String get composerModeMessage => 'Message';

  @override
  String get composerModeNote => 'Internal note';

  @override
  String get composerNoteStaffOnly => 'Team only. The family never sees this.';

  @override
  String get composerNoteHint => 'Write a note for the team';

  @override
  String get composerSpeakAsLabel => 'Sent under the name of';

  @override
  String get composerSpeakAsSelf => 'Me';

  @override
  String composerSpeakAsSupervisor(String name) {
    return 'Supervisor $name';
  }

  @override
  String get quickRepliesTitle => 'Quick replies';

  @override
  String get quickRepliesHint =>
      'Ready texts. Insert puts the text in the message box; nothing is sent.';

  @override
  String get quickTeam => 'Team';

  @override
  String get quickMine => 'Mine';

  @override
  String get quickNone => 'No quick replies here yet.';

  @override
  String get quickNoMatch => 'No quick reply starts with this.';

  @override
  String get quickInsert => 'Insert';

  @override
  String get quickEdit => 'Edit';

  @override
  String get quickDelete => 'Delete';

  @override
  String get quickAdd => 'New quick reply';

  @override
  String get quickShortcut => 'Shortcut (type / then this)';

  @override
  String get quickBody => 'Text';

  @override
  String get quickSave => 'Save';

  @override
  String get quickCancel => 'Cancel';

  @override
  String get quickSaveFailed => 'Could not save the quick reply.';

  @override
  String get hideLastSeenTitle => 'Hide my last seen';

  @override
  String get hideLastSeenHint =>
      'When on, nobody sees when you were last online, and you do not see theirs. Online stays visible.';

  @override
  String get composerEmoji => 'Emoji';

  @override
  String get emojiPickerRegion => 'Emoji picker';

  @override
  String get emojiSearchHint => 'Search emoji';

  @override
  String get emojiRecent => 'Recently used';

  @override
  String get emojiNoMatch => 'No emoji by that name';

  @override
  String get emojiLoading => 'Loading…';

  @override
  String get emojiLoadFailed => 'Could not load the emoji. Try again.';

  @override
  String get emojiRetry => 'Try again';

  @override
  String get emojiTones => 'Skin tone';

  @override
  String get emojiDefaultTone => 'Default (yellow)';

  @override
  String get emojiGroupSmileys => 'Smileys & emotion';

  @override
  String get emojiGroupPeople => 'People & body';

  @override
  String get emojiGroupAnimals => 'Animals & nature';

  @override
  String get emojiGroupFood => 'Food & drink';

  @override
  String get emojiGroupTravel => 'Travel & places';

  @override
  String get emojiGroupActivities => 'Activities';

  @override
  String get emojiGroupObjects => 'Objects';

  @override
  String get emojiGroupSymbols => 'Symbols';

  @override
  String get emojiGroupFlags => 'Flags';

  @override
  String systemSeatAdded(String name, String department) {
    return '$name was added from the $department team';
  }

  @override
  String systemSeatAddedNoDepartment(String name) {
    return '$name was added';
  }

  @override
  String get systemSeatAddedNoName => 'A team member was added';

  @override
  String systemSeatLeftGroup(String name) {
    return '$name left the group';
  }

  @override
  String get addStaffToGroupAction => 'Add a team member';

  @override
  String get addStaffToGroupPickerTitle => 'Add a team member';

  @override
  String get addStaffToGroupReasonLabel => 'Reason for adding';

  @override
  String get addStaffToGroupDefaultReason => 'To handle an issue';

  @override
  String get addStaffToGroupConfirm => 'Add';

  @override
  String get addStaffToGroupHint => 'Everyone in the group will see this.';

  @override
  String get addedStaffSeatBar =>
      'You were added to this group to handle an issue. Members can see you, and you can leave at any time.';

  @override
  String get leaveAddedGroupAction => 'Leave group';

  @override
  String get leaveAddedGroupConfirm =>
      'Leave this group? It will disappear from your chats.';

  @override
  String get tabManagement => 'Management';

  @override
  String get manageUnavailableTitle => 'Management pages are not available';

  @override
  String get manageUnavailableBody =>
      'This build does not know where the management site is. Update the app, or use the web.';

  @override
  String chatDraftFromLabel(String name) {
    return 'Draft from $name:';
  }

  @override
  String get draftPhotoMark => '📷 Photo';

  @override
  String get draftRecordingMark => '🎤 Voice recording';

  @override
  String draftStripTitle(String name) {
    return 'Draft from $name';
  }

  @override
  String get draftSend => 'Send';

  @override
  String get draftEdit => 'Edit';

  @override
  String get draftDelete => 'Delete';

  @override
  String get draftDeleteConfirmTitle => 'Delete this draft?';

  @override
  String get draftDeleteConfirmBody => 'It will be removed for everyone.';

  @override
  String get draftEditTitle => 'Edit draft';

  @override
  String get draftEditSave => 'Save';

  @override
  String get draftStale => 'The draft changed. Review it and try again.';

  @override
  String get draftBusy => 'Someone else is sending this draft right now.';

  @override
  String get draftGone => 'This draft is gone.';

  @override
  String get draftFailed => 'That didn\'t work. Try again.';

  @override
  String get draftSaveForLater => 'Save as draft';

  @override
  String get draftPhotoLabel => 'Photo in the draft';

  @override
  String get draftRecordingLabel => 'Recording in the draft';

  @override
  String get draftRemoveMedia => 'Remove from the draft';

  @override
  String groupLessonLabel(String name, int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$name, $count students',
      one: '$name, 1 student',
      zero: '$name',
    );
    return '$_temp0';
  }

  @override
  String groupStudentCount(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count students',
      one: '1 student',
      zero: 'No students',
    );
    return '$_temp0';
  }

  @override
  String get calendarLegendGroup =>
      'Group / course (one lesson, several students)';

  @override
  String get groupReportTitle => 'Group lesson report';

  @override
  String get groupReportOneForAll =>
      'One report goes to all the group\'s parents.';

  @override
  String get groupAttendanceHeader => 'Attendance';

  @override
  String get groupAttendanceHint =>
      'Everyone is present. Untick whoever was absent.';

  @override
  String groupAbsentCount(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count absent',
      one: '1 absent',
      zero: 'Everyone present',
    );
    return '$_temp0';
  }

  @override
  String get groupAbsentCounted =>
      'An absent student\'s lesson is counted, with no make-up.';

  @override
  String get groupCoveredLabel => 'What was covered';

  @override
  String get groupHomeworkLabel => 'Homework';

  @override
  String get groupPrivateNoteLabel =>
      'Private note (only this student\'s parent sees it)';

  @override
  String get groupPrivateNoteToggle => 'Private note';

  @override
  String get groupReportSubmit => 'Send the group report';

  @override
  String get groupStudentsLoadFailed =>
      'Couldn\'t load the students. Please try again.';

  @override
  String get groupLessonSheetTitle => 'Group lesson';

  @override
  String groupMyChildPresent(String name) {
    return '$name: attended';
  }

  @override
  String groupMyChildAbsent(String name) {
    return '$name: absent';
  }

  @override
  String groupTeacherNoteFor(String name) {
    return 'Teacher\'s note about $name';
  }

  @override
  String get tabHome => 'Home';

  @override
  String get tabPayroll => 'Payroll';

  @override
  String get tabAcademy => 'Academy';

  @override
  String get tabOperations => 'Operations';

  @override
  String get tabSales => 'Sales';

  @override
  String get tabTeachers => 'Teachers';

  @override
  String get tabMyStudents => 'My students';

  @override
  String get tabMyTasks => 'My tasks';

  @override
  String get manageSoonTitle => 'Coming soon';

  @override
  String get manageSoonBody =>
      'This page is being prepared and will arrive soon.';

  @override
  String get newChatTooltip => 'New chat';

  @override
  String get newChatDirect => 'Chat with a person';

  @override
  String get newChatDirectHint =>
      'A one-to-one chat with a teacher, a colleague or a parent. Type part of a name to find a parent.';

  @override
  String get newChatDirectSearch => 'Search by name';

  @override
  String get newChatDirectNone => 'Nobody matches that name.';

  @override
  String get newChatKindTeacher => 'Teacher';

  @override
  String get newChatKindStaff => 'Colleague';

  @override
  String get newChatKindParent => 'Parent';

  @override
  String get newChatFamilyGroup => 'New family group';

  @override
  String get newChatFamilyHint =>
      'A group about one or more children of one family who share a supervisor, with the parents and those children\'s teachers you choose.';

  @override
  String get newChatFamilyPick => 'Family';

  @override
  String get newChatFamilyChildren => 'Children';

  @override
  String get newChatFamilyParents => 'Parents';

  @override
  String get newChatFamilyTeachers => 'Teachers';

  @override
  String get newChatFamilyTitle => 'Group name (optional)';

  @override
  String get newChatFamilyOtherSupervisor =>
      'Different supervisor — separate group';

  @override
  String get newChatFamilyNone =>
      'No children in your charge to make a group about.';

  @override
  String get newChatFamilyNoParents => 'No parent of this family may message.';

  @override
  String get newChatFamilyNoTeachers =>
      'No active teacher for the chosen children.';

  @override
  String get newChatFamilyPickChild => 'Choose at least one child.';

  @override
  String get newChatFamilyCreate => 'Create group';

  @override
  String get newChatFamilyPickTitle => 'Choose a family';

  @override
  String get newChatJoinGroup => 'Join a group';

  @override
  String get newChatJoinHint =>
      'Groups of your teachers\' students. Members see that you joined.';

  @override
  String get newChatJoinSearch => 'Search by student or teacher';

  @override
  String get newChatJoinEmpty =>
      'No groups of your teachers. Ask the Teachers Manager.';

  @override
  String get newChatJoinAction => 'Join';

  @override
  String get newChatJoinOpen => 'Open';

  @override
  String get newChatJoinJoined => 'Joined';

  @override
  String get newChatJoinMember => 'Member';

  @override
  String newChatJoinTeacher(String name) {
    return 'Teacher: $name';
  }

  @override
  String get supervisionSeatBar =>
      'You joined this chat to support. Members can see you.';

  @override
  String get supervisionSeatLeave => 'Leave';

  @override
  String get familyGroupRenameLabel => 'Group name';

  @override
  String get familyGroupRenameAction => 'Rename';

  @override
  String get ciActionFailed => 'The action could not be completed. Try again.';

  @override
  String get ciTabFamily => 'Family';

  @override
  String get ciTabConversation => 'Conversation';

  @override
  String get ciFamilyMoney => 'Money';

  @override
  String get ciDueNow => 'Due now';

  @override
  String get ciNothingDue => 'Nothing due';

  @override
  String ciOverdue(String amount) {
    return '$amount overdue';
  }

  @override
  String ciDaysLate(int days) {
    String _temp0 = intl.Intl.pluralLogic(
      days,
      locale: localeName,
      other: '$days days late',
      one: '1 day late',
    );
    return '$_temp0';
  }

  @override
  String ciNextDue(String date) {
    return 'Next due $date';
  }

  @override
  String get ciLastPayment => 'Last payment';

  @override
  String get ciOpenRequest => 'Open request';

  @override
  String get ciPackage => 'Package';

  @override
  String ciPlanMonths(int months) {
    String _temp0 = intl.Intl.pluralLogic(
      months,
      locale: localeName,
      other: '$months months',
      one: '1 month',
    );
    return '$_temp0';
  }

  @override
  String get ciPlanNone => 'Not set';

  @override
  String get ciPlan => 'Plan';

  @override
  String get ciRecordPayment => 'Record a payment';

  @override
  String get ciRequestPayment => 'Request a payment';

  @override
  String get ciChildren => 'Children';

  @override
  String get ciParent => 'Parent';

  @override
  String ciNextLesson(String when) {
    return 'Next lesson $when';
  }

  @override
  String get ciMethodBank => 'Bank transfer';

  @override
  String get ciMethodCard => 'Card';

  @override
  String get ciMethodCash => 'Cash';

  @override
  String get ciMethodInvoice => 'Invoice';

  @override
  String get ciRecordTitle => 'Record a payment';

  @override
  String get ciRecordHint =>
      'Record a bank transfer the family made. The server checks it and keeps it once, even if you send it twice.';

  @override
  String get ciTowards => 'Towards';

  @override
  String get ciTowardsNothing => 'Nothing in particular';

  @override
  String ciTowardsRequest(String label, String remaining) {
    return 'Request: $label ($remaining left)';
  }

  @override
  String ciTowardsInstalment(String label, String remaining) {
    return 'Instalment: $label ($remaining left)';
  }

  @override
  String get ciAmount => 'Amount';

  @override
  String get ciAmountInvalid =>
      'Enter an amount with at most the currency\'s decimals.';

  @override
  String get ciCurrency => 'Currency';

  @override
  String get ciPaidOn => 'Paid on';

  @override
  String get ciChild => 'Child';

  @override
  String get ciNoChild => 'No particular child';

  @override
  String get ciReference => 'Reference (optional)';

  @override
  String get ciSaving => 'Saving…';

  @override
  String get ciRecordSave => 'Record';

  @override
  String get ciRequestTitle => 'Request a payment';

  @override
  String get ciRequestHint =>
      'Creates a payment link for the family. The link shows once it is made, and can be copied.';

  @override
  String get ciPurpose => 'Purpose';

  @override
  String get ciPurposeSubscription => 'Subscription';

  @override
  String get ciPurposeRenewal => 'Renewal';

  @override
  String get ciPurposeInstalment => 'Instalment';

  @override
  String get ciPurposeBalance => 'Balance';

  @override
  String get ciPurposeOther => 'Other';

  @override
  String get ciLabel => 'Label';

  @override
  String get ciLabelHint => 'What the family sees next to the amount.';

  @override
  String get ciRequired => 'Required.';

  @override
  String get ciLessonsIncluded => 'Lessons included (optional)';

  @override
  String get ciPeriodStart => 'Period from';

  @override
  String get ciPeriodEnd => 'Period to';

  @override
  String get ciPeriodOrder => 'The end must not be before the start.';

  @override
  String get ciValidDays => 'Link valid for (days)';

  @override
  String get ciDaysInvalid => 'Enter 1 to 90 days.';

  @override
  String get ciRequestCreate => 'Create the link';

  @override
  String get ciRequestCreated => 'The payment request was created.';

  @override
  String get ciCopyLink => 'Copy the link';

  @override
  String get ciLinkCopied => 'Link copied';

  @override
  String get ciDone => 'Done';

  @override
  String get ciMembers => 'Members';

  @override
  String get ciRoleParent => 'Parent';

  @override
  String get ciRoleTeacher => 'Teacher';

  @override
  String get ciRoleStaff => 'Staff';

  @override
  String get ciNotifications => 'This chat for me';

  @override
  String get ciListNotLoaded =>
      'Open the chat list once to change mute, pin and archive.';

  @override
  String get ciPin => 'Pin';

  @override
  String get ciUnpin => 'Unpin';

  @override
  String get ciArchive => 'Archive';

  @override
  String get ciUnarchive => 'Unarchive';

  @override
  String get ciGroupDetails => 'Group details';

  @override
  String get ciGroupDetailsHint => 'Photo, adding a member, each child\'s card';

  @override
  String get ciLessonsTitle => 'Package and lessons';

  @override
  String get ciNoPackage => 'No package';

  @override
  String ciPackageLeft(String left, int total) {
    String _temp0 = intl.Intl.pluralLogic(
      total,
      locale: localeName,
      other: '$total lessons',
      one: '1 lesson',
    );
    return '$left of $_temp0 left';
  }

  @override
  String ciPackageFinished(int total) {
    String _temp0 = intl.Intl.pluralLogic(
      total,
      locale: localeName,
      other: '$total lessons',
      one: '1 lesson',
    );
    return 'The package is finished ($_temp0)';
  }

  @override
  String ciPackageEnds(String date) {
    return 'Ends $date';
  }

  @override
  String ciApologies(String used, String allowance) {
    return 'Apologies this month: $used of $allowance';
  }

  @override
  String ciPausedUntil(String date) {
    return 'Paused until $date';
  }

  @override
  String ciPausedNoReturn(String date) {
    return 'Paused since $date';
  }

  @override
  String get ciPause => 'Pause the package';

  @override
  String get ciPauseTitle => 'Pause the package';

  @override
  String get ciPauseHint =>
      'The lessons in this range are paused and the package\'s last day moves by the same days.';

  @override
  String get ciPauseReason => 'Reason';

  @override
  String get ciPauseFrom => 'From';

  @override
  String get ciPauseUntil => 'Back on';

  @override
  String get ciPauseSave => 'Pause';

  @override
  String get ciPauseDatesInvalid =>
      'Choose a return date after the start date.';

  @override
  String get ciPauseMove => 'Move the return date';

  @override
  String get ciPauseEnd => 'End the pause now';

  @override
  String get ciPauseExams => 'Exams';

  @override
  String get ciPauseTeacherEmergency => 'Teacher emergency';

  @override
  String get ciPauseTravel => 'Travel';

  @override
  String get ciPauseHealth => 'Health';

  @override
  String get ciPauseHoliday => 'Holiday';

  @override
  String get ciPauseOther => 'Other';

  @override
  String get ciNote => 'Note (optional)';

  @override
  String get ciLessonActions => 'Lesson actions';

  @override
  String get ciLengthChange => 'Change the lesson length';

  @override
  String get ciLengthUndo => 'Undo the length change';

  @override
  String ciLengthNow(int minutes) {
    String _temp0 = intl.Intl.pluralLogic(
      minutes,
      locale: localeName,
      other: 'The lesson is $minutes minutes now.',
      one: 'The lesson is 1 minute now.',
    );
    return '$_temp0';
  }

  @override
  String get ciLengthMerge => 'Merge with the next lesson';

  @override
  String get ciLengthExtend => 'Extend the time';

  @override
  String get ciLengthMinutes => 'New length (minutes)';

  @override
  String ciMinutesInvalid(String min, String max) {
    return 'Enter a whole number of minutes from $min to $max, different from now.';
  }

  @override
  String get ciScopeThis => 'This lesson only';

  @override
  String get ciScopeRest => 'All the remaining lessons in the package';

  @override
  String get ciLengthConfirm => 'Change the length';

  @override
  String get ciCountAction => 'Count this lesson';

  @override
  String get ciNotCountAction => 'Do not count this lesson';

  @override
  String get ciRewriteAction => 'Change how this lesson counts';

  @override
  String get ciReason => 'Reason';

  @override
  String get ciReasonRequired =>
      'Choose a reason (and write a note where it is needed).';

  @override
  String get ciSave => 'Save';

  @override
  String get ciStateUpcoming => 'Upcoming';

  @override
  String get ciStateWaitingReport => 'Waiting for the report';

  @override
  String get ciStateCounted => 'Counted';

  @override
  String get ciStateNotCounted => 'Not counted';

  @override
  String get ciStateReturned => 'Returned to the package';

  @override
  String get ciStateMakeupOwed => 'Make-up owed';

  @override
  String get ciStateMadeUp => 'Made up';

  @override
  String get ciStatePaused => 'Paused';

  @override
  String get ciStateMoved => 'Moved';

  @override
  String get ciStateCancelled => 'Cancelled';

  @override
  String get ciStateVoided => 'Voided';

  @override
  String get ciTimesSection => 'Lesson times';

  @override
  String get ciTimesChange => 'Change lesson times';

  @override
  String ciTimesTitle(String name) {
    return 'Change lesson times: $name';
  }

  @override
  String get ciTimesHint =>
      'Tick what changes. Only lessons still to come move; finished lessons and reports stay as they are. Everything ticked is saved together, or nothing is.';

  @override
  String get ciTimesNothing => 'Tick at least one subject to change.';

  @override
  String ciTimesClash(String a, String timeA, String b, String timeB) {
    return '$a at $timeA clashes with $b at $timeB: a student cannot have two lessons at once.';
  }

  @override
  String get ciTimesFrom => 'From';

  @override
  String get ciTimesFromNow => 'From now';

  @override
  String get ciMainSubject => 'Main subject';

  @override
  String get ciWeekday => 'Day';

  @override
  String get ciTime => 'Time';

  @override
  String get ciAddTime => 'Add a time';

  @override
  String get ciRemoveTime => 'Remove this time';

  @override
  String get ciDurationMinutes => 'Lesson length (minutes)';

  @override
  String get ciDurationInvalid => 'Enter 15 to 240 minutes.';

  @override
  String get ciTimesIncomplete => 'Every time needs a day and an hour.';

  @override
  String get ciTimesDone =>
      'The times were changed everywhere: the schedule, the family, the teacher and the next reports.';

  @override
  String get ciTeacherSection => 'Teacher';

  @override
  String get ciChangeTeacher => 'Change the teacher';

  @override
  String ciTeacherTitle(String name) {
    return 'Change the teacher: $name';
  }

  @override
  String get ciTeacherHint =>
      'Every child taught by the outgoing teacher moves together, in one step. The group, its members, messages and files stay.';

  @override
  String get ciNewTeacher => 'New teacher';

  @override
  String get ciTeacherInactive => 'Not active';

  @override
  String ciTeacherSuspended(String date) {
    return 'Suspended until $date';
  }

  @override
  String ciTeacherOnLeave(String date) {
    return 'On leave until $date';
  }

  @override
  String get ciTeacherLocked =>
      'These children are locked for payment, so nothing can be moved now.';

  @override
  String get ciWhichReplaced => 'Which teacher is replaced';

  @override
  String get ciWhichReplacedHint =>
      'The group has more than one teacher: choose one.';

  @override
  String get ciNoTeacher => 'No teacher';

  @override
  String ciFutureLessons(int n) {
    String _temp0 = intl.Intl.pluralLogic(
      n,
      locale: localeName,
      other: '$n lessons to come',
      one: '1 lesson to come',
    );
    return '$_temp0';
  }

  @override
  String get ciSlotFree => 'free';

  @override
  String get ciSlotBusy => 'busy with the new teacher';

  @override
  String get ciChangeTime => 'Change';

  @override
  String get ciPickReplacement => 'Pick a replacement time';

  @override
  String get ciResolveBusy =>
      'Replace every busy time with one of the new teacher\'s free times.';

  @override
  String get ciChooseNewTeacher => 'Choose the new teacher.';

  @override
  String get ciHandoverNote => 'Handover note (optional)';

  @override
  String get ciConfirmChange => 'Confirm the change';

  @override
  String get ciTeacherDone => 'The teacher was changed for the group.';

  @override
  String get ciReasonFamilyRequest => 'The family asked';

  @override
  String get ciReasonTeacherRequest => 'The teacher asked';

  @override
  String get ciReasonScheduleFit => 'Better times';

  @override
  String get ciReasonLevelFit => 'Better level fit';

  @override
  String get ciReasonQuality => 'Quality';

  @override
  String get ciReasonTeacherLeaving => 'The teacher is leaving';

  @override
  String get ciReasonOther => 'Other';

  @override
  String get ciSupervisorSection => 'Supervisor';

  @override
  String get ciChangeSupervisor => 'Change the supervisor';

  @override
  String ciSupervisorTitle(String name) {
    return 'Change the supervisor: $name';
  }

  @override
  String get ciSupervisorHint =>
      'The same chat stays, with every member, message and file. Every child of the group moves to the new supervisor.';

  @override
  String ciCurrentSupervisor(String name) {
    return 'Current supervisor: $name';
  }

  @override
  String get ciAssignTo => 'Hand over to';

  @override
  String ciLearnerCount(int n) {
    String _temp0 = intl.Intl.pluralLogic(
      n,
      locale: localeName,
      other: '$n students',
      one: '1 student',
    );
    return '$_temp0';
  }

  @override
  String ciSupervisorMoved(String names, String supervisor) {
    return '$names moved to $supervisor.';
  }

  @override
  String get ciSupervisorUnchanged =>
      'Nothing changed: the group already has this supervisor.';

  @override
  String get reactionsWhoAction => 'Who reacted';

  @override
  String get reactionsWhoYou => 'You';

  @override
  String get reactionsWhoUnknown => 'Someone';

  @override
  String get mentionBannerLead => 'Mentioned by';

  @override
  String get mentionJoinAction => 'Join';

  @override
  String get mentionStepInAction => 'Step in';

  @override
  String get mentionDismissAction => 'Not for me';

  @override
  String get mentionJoinHint => 'Join to reply here; the family sees you join.';

  @override
  String get mentionStepInHint => 'Step in to reply; the family sees it.';

  @override
  String chatHeaderMembers(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count members',
      one: '1 member',
    );
    return '$_temp0';
  }

  @override
  String chatHeaderLate(String amount) {
    return '$amount late';
  }

  @override
  String chatHeaderDue(String amount) {
    return '$amount due';
  }

  @override
  String packageExtrasLeft(int count, String name) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count exceptional lessons left for $name',
      one: '1 exceptional lesson left for $name',
    );
    return '$_temp0';
  }

  @override
  String caseEscalatedBy(String name) {
    return '$name escalated a case to this department.';
  }

  @override
  String caseEscalatedOwner(String name) {
    return 'Owner: $name.';
  }

  @override
  String get exportChatAction => 'Export chat';

  @override
  String get exportChatBody =>
      'Downloads a .zip with the whole conversation as text plus its photos, files and voice notes, including internal notes. It contains family and children\'s data, so keep it somewhere safe.';

  @override
  String get exportChatLogged =>
      'Every export is recorded in the audit log under your name.';

  @override
  String get exportChatConfirm => 'Save the .zip';

  @override
  String get exportChatWorking => 'Preparing…';

  @override
  String get exportChatDone => 'Export saved';

  @override
  String get exportChatFailed => 'The export couldn\'t be made. Try again.';

  @override
  String get fullRecordAction => 'Full record';

  @override
  String get fullRecordTitle => 'Full record of the conversation';

  @override
  String get fullRecordHint =>
      'Super admin only: every message as stored, including rejected ones, ones deleted only by their owner, and internal notes.';

  @override
  String fullRecordLatest(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'Showing the latest $count messages.',
      one: 'Showing the latest message.',
    );
    return '$_temp0';
  }

  @override
  String get fullRecordEmpty => 'No messages in this conversation yet.';

  @override
  String get fullRecordUnknownAuthor => 'Unknown sender';

  @override
  String get fullRecordDeleted => 'This message was deleted.';

  @override
  String get fullRecordAwaiting => 'Awaiting approval';

  @override
  String get fullRecordRejected => 'Rejected';

  @override
  String get fullRecordKindFamily => 'Family';

  @override
  String get fullRecordKindStaff => 'Staff';

  @override
  String get fullRecordKindTeacher => 'Teacher';

  @override
  String get fullRecordKindSystem => 'System';

  @override
  String fullRecordAttachments(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count attachments',
      one: '1 attachment',
    );
    return '$_temp0';
  }

  @override
  String sentByForYou(String name) {
    return 'Sent by $name for you';
  }

  @override
  String sentByYouCovering(String supervisor) {
    return 'You, covering for $supervisor';
  }

  @override
  String sentByCoveringNoSupervisor(String name) {
    return '$name, covering';
  }

  @override
  String get forwardMaxMessages =>
      'You can forward at most 30 messages at once.';

  @override
  String get deleteForEveryoneRefused =>
      'You may not delete this message for everyone.';

  @override
  String get pfTitle => 'Family file';

  @override
  String get pfOpen => 'Open the family file';

  @override
  String get pfTabOverview => 'Overview';

  @override
  String get pfTabMoney => 'Money';

  @override
  String get pfTabChildren => 'Children';

  @override
  String get pfContact => 'Contact';

  @override
  String get pfPhone => 'Phone';

  @override
  String get pfEmail => 'E-mail';

  @override
  String get pfLocation => 'Location';

  @override
  String get pfOldRegion => 'Old note on region';

  @override
  String get pfNoteTitle => 'Internal note';

  @override
  String get pfNoteHint => 'For staff only. The parent never sees it.';

  @override
  String get pfNotSet => 'Not set';

  @override
  String get pfEdit => 'Edit';

  @override
  String get pfEditContact => 'Edit contact';

  @override
  String get pfEditNote => 'Edit the note';

  @override
  String get pfName => 'Name';

  @override
  String get pfSave => 'Save';

  @override
  String get pfInactive => 'Inactive';

  @override
  String get pfNoChildren => 'No children in this family.';

  @override
  String get pfOpenInstalments => 'Open instalments';

  @override
  String get pfMoneyNone => 'Nothing is owed.';

  @override
  String get pfStaffOnly => 'Staff only';

  @override
  String get lrOpen => 'Lesson record';

  @override
  String get lrTitle => 'Lesson record';

  @override
  String lrTitleFor(String name) {
    return 'Lesson record — $name';
  }

  @override
  String get lrUnavailable => 'You cannot open this lesson\'s record.';

  @override
  String get lrLesson => 'Lesson';

  @override
  String get lrOutcome => 'Outcome';

  @override
  String get lrNoOutcome => 'No outcome yet';

  @override
  String get lrExcuseReason => 'Reason';

  @override
  String get lrNoteStaffTeacher => 'Note (staff and the teacher only)';

  @override
  String get lrReasonStaffTeacher => 'Reason (staff and the teacher only)';

  @override
  String get lrReportHeading => 'Report';

  @override
  String lrVersion(String n) {
    return 'Version $n';
  }

  @override
  String get lrDeletedReport => 'This report was deleted.';

  @override
  String get lrCorrect => 'Correct outcome';

  @override
  String get lrCorrectTo => 'Correct to';

  @override
  String get lrCorrectHint =>
      'The previous outcome, the new one, your reason and the time are kept. The statistics follow automatically.';

  @override
  String get lrChoose => 'Choose…';

  @override
  String get lrRequestCorrection => 'Request correction';

  @override
  String get lrRequestReport => 'Ask for the report';

  @override
  String get lrRequestHint =>
      'The teacher gets your reason in their supervision chat and edits the report themselves. Every version is kept.';

  @override
  String get lrRequestReason => 'What needs correcting';

  @override
  String get lrRequested => 'Request sent to the teacher.';

  @override
  String get lrDeleteReport => 'Delete report';

  @override
  String get lrDeleteHow => 'After deleting';

  @override
  String get lrResend => 'Resend a corrected version';

  @override
  String get lrResendHint =>
      'The old card leaves the chat and the corrected one is posted. The lesson is still counted once.';

  @override
  String get lrLeaveUnsent => 'Leave it unsent';

  @override
  String get lrLeaveUnsentHint =>
      'The card leaves the chat and this lesson is removed from every statistic. This cannot be undone.';

  @override
  String get lrHistory => 'History';

  @override
  String get lrNoHistory => 'No changes recorded.';

  @override
  String lrHistoryCount(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count changes',
      one: '1 change',
    );
    return '$_temp0';
  }

  @override
  String get lrReasonInternal => 'Reason (staff only)';

  @override
  String get lrRequired => 'Required';

  @override
  String get lrSave => 'Save';

  @override
  String get lrSaving => 'Saving…';

  @override
  String get lrBack => 'Back';

  @override
  String get lrCorrectionSaved => 'Outcome corrected.';

  @override
  String get lrReportDeletedDone => 'Report deleted.';

  @override
  String get lrOutcomeHeld => 'Student attended';

  @override
  String get lrOutcomeStudentNoShow => 'Student did not attend';

  @override
  String get lrOutcomeStudentApology => 'Student excuse';

  @override
  String get lrOutcomeTeacherApology => 'Teacher excuse';

  @override
  String get lrOutcomeTeacherNoShow => 'Teacher absent';

  @override
  String get lrOutcomeAdminCancelled => 'Cancelled';

  @override
  String get lrOutcomeRescheduled => 'Moved';

  @override
  String get lrOutcomeSuspended => 'Paused';

  @override
  String get lrOutcomeVoided => 'Removed from the record';

  @override
  String get lrTimingBefore => 'Before the lesson started';

  @override
  String get lrTimingAfter => 'After the lesson started';

  @override
  String get lrRevEdit => 'Report edited';

  @override
  String get lrRevDelete => 'Report deleted';

  @override
  String get lrRevResend => 'Report deleted and resent';

  @override
  String get lrRevRestore => 'Report restored';

  @override
  String get pfEditLocation => 'Edit location';

  @override
  String get pfCountry => 'Country';

  @override
  String get pfSubdivision => 'Region';

  @override
  String get pfPickCountry => 'Choose a country';

  @override
  String get pfPickSubdivision => 'Choose';

  @override
  String get pfNone => 'None';

  @override
  String get pfOwnership => 'Sign-in and ownership';

  @override
  String get pfSignIn => 'Sign-in';

  @override
  String get pfHasSignIn => 'Has a sign-in e-mail';

  @override
  String get pfNoSignIn => 'No sign-in e-mail';

  @override
  String get pfSetSignIn => 'Set sign-in e-mail';

  @override
  String get pfSupervisor => 'Operations supervisor';

  @override
  String get pfSalesOwner => 'Sales owner';

  @override
  String get pfNeedsSupervisor => 'Waiting for a supervisor';

  @override
  String pfSuggestedName(String name) {
    return 'Suggested: $name';
  }

  @override
  String get pfChoose => 'Choose';

  @override
  String get pfSuggest => 'Suggest';

  @override
  String get pfChangeOwner => 'Change owner';

  @override
  String get pfReason => 'Reason';

  @override
  String get pfReasonRequired => 'Write a reason.';

  @override
  String get pfTabHistory => 'History';

  @override
  String get pfHistoryTitle => 'Family history';

  @override
  String get pfHistoryEmpty => 'Nothing recorded yet.';

  @override
  String get pfSystem => 'The system';

  @override
  String get pfFeedbackTitle => 'What the family sent about teachers';

  @override
  String get pfFeedbackEmpty => 'Nothing sent by this family.';

  @override
  String get pfPraise => 'Praise';

  @override
  String get pfSuggestion => 'Suggestion';

  @override
  String get pfComplaint => 'Complaint';

  @override
  String get pfChat => 'Chat';

  @override
  String get pfCall => 'Call';

  @override
  String get pfBillingTerms => 'Payment terms';

  @override
  String get pfEditTerms => 'Edit payment terms';

  @override
  String get pfPlan => 'Subscription';

  @override
  String get pfMethod => 'Usual method';

  @override
  String get pfCurrency => 'Currency';

  @override
  String get pfInstalments => 'Instalments';

  @override
  String pfInstalmentsCount(int n) {
    String _temp0 = intl.Intl.pluralLogic(
      n,
      locale: localeName,
      other: '$n instalments',
      one: '1 instalment',
      zero: 'No instalments',
    );
    return '$_temp0';
  }

  @override
  String get pfRequests => 'Payment requests';

  @override
  String get pfReceived => 'Payments received';

  @override
  String get pfInvoices => 'Invoices';

  @override
  String get pfReceipts => 'Receipts from the family';

  @override
  String get pfNothingHere => 'Nothing here.';

  @override
  String get pfPaymentLink => 'Payment link';

  @override
  String get pfCreateLink => 'Create link';

  @override
  String get pfExpiresDays => 'Expires in (days)';

  @override
  String get pfInvalidDays => 'Enter 1 to 90 days.';

  @override
  String get pfVoid => 'Void';

  @override
  String get pfVoidInstalment => 'Void this instalment';

  @override
  String get pfVoidPayment => 'Void this payment';

  @override
  String get pfCancelRequest => 'Cancel this request';

  @override
  String get pfConfirm => 'Confirm';

  @override
  String get pfRefund => 'Refund';

  @override
  String get pfRefundAmount => 'Amount to refund';

  @override
  String get pfRefundTooMuch => 'More than can be refunded.';

  @override
  String get pfInvalidAmount => 'Enter a valid amount.';

  @override
  String pfRefunded(String amount) {
    return 'Refunded $amount';
  }

  @override
  String get pfPaidOn => 'Paid on';

  @override
  String get pfReference => 'Reference';

  @override
  String get pfRecordInstalment => 'Record payment';

  @override
  String get pfInstalmentMethod => 'Paid by';

  @override
  String get pfStatusOverdue => 'Late';

  @override
  String get pfStatusDue => 'Due';

  @override
  String get pfStatusUpcoming => 'Upcoming';

  @override
  String get pfStatusPaid => 'Paid';

  @override
  String get pfStatusVoided => 'Voided';

  @override
  String get pfStatusOpen => 'Open';

  @override
  String get pfStatusCancelled => 'Cancelled';

  @override
  String get pfStatusExpired => 'Expired';

  @override
  String get pfStatusPending => 'Waiting for review';

  @override
  String get pfStatusApproved => 'Approved';

  @override
  String get pfStatusRejected => 'Rejected';

  @override
  String pfDueOn(String date) {
    return 'Due $date';
  }

  @override
  String get pfLinkReady => 'The link';

  @override
  String get pfDone => 'Done';

  @override
  String get pfHistEntered => 'Entered the family';

  @override
  String get pfHistChildren => 'Added children';

  @override
  String get pfHistOwnerSet => 'Set the Sales owner';

  @override
  String get pfHistOwnerChanged => 'Changed the Sales owner';

  @override
  String get pfHistSuggested => 'Suggested an Operations supervisor';

  @override
  String get pfHistSupervisorSet => 'Chose the Operations supervisor';

  @override
  String get pfHistPlaced => 'Placed a child on a supervisor';

  @override
  String get pfHistImported => 'Supervisor brought in by an import';

  @override
  String get pfHistEnrolled => 'Enrolled from a trial';

  @override
  String get pfHistCarried => 'Carried over the package';

  @override
  String get pfHistPackageVoided => 'Removed a package';

  @override
  String get pfHistSignInSet => 'Set the sign-in e-mail';

  @override
  String get pfSignInLogin => 'Sign-in e-mail';

  @override
  String get pfAddInstalments => 'Add instalments';

  @override
  String get pfEqualMode => 'Equal instalments';

  @override
  String get pfCustomMode => 'Custom schedule';

  @override
  String get pfLabel => 'Label';

  @override
  String get pfAmountEach => 'Amount of each instalment';

  @override
  String get pfFirstDue => 'First due date';

  @override
  String get pfCountN => 'Number of instalments';

  @override
  String get pfEveryMonths => 'Every (months)';

  @override
  String pfRowAmount(int n) {
    return 'Amount $n';
  }

  @override
  String pfRowDue(int n) {
    return 'Due date $n';
  }

  @override
  String get pfAddRow => 'Add a row';

  @override
  String get pfRemoveRow => 'Remove row';

  @override
  String pfScheduleTotal(String amount) {
    return 'Total: $amount';
  }

  @override
  String get pfWholeFamily => 'The whole family';

  @override
  String get pfChild => 'Child';

  @override
  String get pfLessonsIncluded => 'Lessons in the package';

  @override
  String get pfLessonsPlan => 'Package length';

  @override
  String get pfRequired => 'Required.';

  @override
  String get pfCreate => 'Create';

  @override
  String get pfInvalidLessons => 'A whole number from 1 to 1000.';

  @override
  String get pfDownload => 'Download';

  @override
  String get pfOpenFile => 'Open the file';

  @override
  String get pfReviewReceipts => 'Review in Payments';

  @override
  String get pfAttention => 'Needs attention now';

  @override
  String get pfCalm => 'Nothing is waiting on this family.';

  @override
  String get pfComingUp => 'Coming up';

  @override
  String get pfAllInstalments => 'All instalments';

  @override
  String get pfOpenRequest => 'Open request';

  @override
  String pfLateDays(int n) {
    String _temp0 = intl.Intl.pluralLogic(
      n,
      locale: localeName,
      other: '$n days late',
      one: '1 day late',
    );
    return '$_temp0';
  }

  @override
  String get pfSendLink => 'Send a payment link';

  @override
  String pfCalloutLateOne(String amount) {
    return '$amount overdue on one instalment.';
  }

  @override
  String pfCalloutLate(String amount, int n) {
    return '$amount overdue across $n instalments.';
  }

  @override
  String pfCalloutOldest(String label, String late) {
    return 'The oldest, $label, is $late.';
  }

  @override
  String get pfCalloutLocked =>
      'The subscription is locked: lessons stop until the family pays.';

  @override
  String get pfCalloutGrace => 'The subscription is in its grace period.';

  @override
  String get pfCalloutGraceBody =>
      'Lessons stop when it ends unless the family pays.';

  @override
  String get pfCalloutReceipt =>
      'A receipt the family uploaded waits to be checked.';

  @override
  String pfCalloutReceipts(int n) {
    return '$n receipts the family uploaded wait to be checked.';
  }

  @override
  String get pfCalloutNoSupervisor =>
      'No Operations supervisor follows this family yet.';

  @override
  String get pfAssignSupervisor => 'Assign a supervisor';

  @override
  String get pfHlOutstanding => 'Outstanding';

  @override
  String get pfHlNothingDue => 'Nothing due';

  @override
  String get pfHlNextInstalment => 'Next instalment';

  @override
  String get pfHlNone => 'None scheduled';

  @override
  String get pfHlLastContact => 'Last contact';

  @override
  String get pfHlNoChat => 'No chat yet';

  @override
  String get pfHlOpenRequests => 'Open requests';

  @override
  String get pfHlSignedIn => 'E-mail set';

  @override
  String get pfHlNoSignIn => 'Not set up';

  @override
  String pfOverdueOf(String amount) {
    return 'Overdue $amount';
  }

  @override
  String pfLessonsUsed(String lessons, String used) {
    return '$used of $lessons';
  }

  @override
  String pfLessonsLeft(int n) {
    return '$n left';
  }

  @override
  String get pfStateOpen => 'Active';

  @override
  String get pfStateGrace => 'Grace period';

  @override
  String get pfStateLocked => 'Locked subscription';

  @override
  String get pfEditDates => 'Birth and joining dates';

  @override
  String get pfBirthDate => 'Birth date';

  @override
  String get pfJoinedOn => 'Joined on';

  @override
  String get pfPickDate => 'Choose a date';

  @override
  String get pfClearDate => 'Clear';

  @override
  String get pfTimeZone => 'Time zone';

  @override
  String pfZoneEstimate(String city) {
    return '≈ $city time (from location)';
  }

  @override
  String pfZoneHint(String city, String country) {
    return 'Location: $country · App clock: $city';
  }

  @override
  String get pfAddChild => 'Add child';

  @override
  String get pfChildName => 'Child\'s name';

  @override
  String get pfTeacher => 'Teacher';

  @override
  String get pfNoTeacher => 'No teacher yet';

  @override
  String get pfAge => 'Age';

  @override
  String get pfOrigin => 'Arab or not';

  @override
  String get pfOriginArab => 'Arab';

  @override
  String get pfOriginNonArab => 'Non-Arab';

  @override
  String get pfCourse => 'Course';

  @override
  String get pfSchedule => 'Weekly times';

  @override
  String get pfAddTime => 'Add a time';

  @override
  String get pfWeekday => 'Day';

  @override
  String get pfTimeOfDay => 'Time';

  @override
  String get pfDuration => 'Lesson length (minutes)';

  @override
  String get pfCarried => 'Package carried over';

  @override
  String get pfCarriedTotal => 'Total lessons';

  @override
  String get pfCarriedDone => 'Completed lessons';

  @override
  String get pfConfirmTwin => 'It is another child with the same name';

  @override
  String get pfConfirmOver => 'Confirm completed lessons above the package';

  @override
  String get pfAddedDone => 'Added.';

  @override
  String get pfNeedsSupervisorHint =>
      'A supervisor still needs to be chosen for this family.';

  @override
  String get pfTimesNotSet => 'Some times could not be set';

  @override
  String get pfValid => 'Enter a valid date.';

  @override
  String get prTitleNotAvailable => 'Payroll is not available to you.';

  @override
  String get prNotAvailableBody =>
      'Payroll is not open for this account. Nothing is shown here.';

  @override
  String get prMonth => 'Month';

  @override
  String get prMonthPrev => 'Previous month';

  @override
  String get prMonthNext => 'Next month';

  @override
  String get prDepts => 'Departments';

  @override
  String get prDeptTeaching => 'Teachers';

  @override
  String get prDeptSales => 'Sales';

  @override
  String get prDeptOperations => 'Operations';

  @override
  String get prDeptSupervision => 'Teachers supervision';

  @override
  String get prDeptMarketing => 'Marketing';

  @override
  String get prViews => 'View';

  @override
  String get prViewSlips => 'Payslips';

  @override
  String get prViewSummary => 'Summary';

  @override
  String get prDraft => 'Draft';

  @override
  String get prSubmittedStatus => 'With the owner';

  @override
  String get prApprovedStatus => 'Approved';

  @override
  String get prPaidStatus => 'Paid';

  @override
  String prCounts(
    String draft,
    String submitted,
    String approved,
    String paid,
  ) {
    return 'Draft $draft · With the owner $submitted · Approved $approved · Paid $paid';
  }

  @override
  String get prLocked => 'This month is locked: nothing changes.';

  @override
  String get prEmpty => 'Nobody is set up in this department yet.';

  @override
  String get prEmptyWeb => 'People are added to payroll on the web.';

  @override
  String get prNet => 'Net';

  @override
  String get prBlocked => 'Needs setup';

  @override
  String get prFormer => 'Deleted account';

  @override
  String prOpenSlip(String name) {
    return 'Open the payslip: $name';
  }

  @override
  String get prSentLists => 'Sent or not yet';

  @override
  String get prNotSent => 'Not sent';

  @override
  String get prSent => 'Sent';

  @override
  String get prSentEmpty => 'No payslip has been sent for this month yet.';

  @override
  String get prAllSentEmpty => 'Every payslip of this month has been sent.';

  @override
  String get prTeacherTypes => 'Teacher type';

  @override
  String get prTypeHourly => 'Hourly';

  @override
  String get prTypePart => 'Part-time';

  @override
  String get prTypeFull => 'Full-time';

  @override
  String get prTypeSetup => 'Needs setup';

  @override
  String get prEmptyFilter => 'Nobody here.';

  @override
  String get prLoadFailed => 'Could not load payroll.';

  @override
  String get prSubTitle => 'Hand-over to the owner';

  @override
  String get prSubOpen => 'Entering';

  @override
  String get prSubSubmitted => 'Submitted, waiting for the owner';

  @override
  String get prSubApproved => 'Approved by the owner';

  @override
  String get prSubmitToOwner => 'Submit to the owner';

  @override
  String get prSubmitHint =>
      'Enter every KPI, bonus, deduction and advance first. After you submit, the lines are locked until the owner approves or you take it back.';

  @override
  String get prWithdraw => 'Take it back';

  @override
  String get prSubmittedNote =>
      'Sent to the owner. The lines are locked; take it back to change them.';

  @override
  String prSubmittedOwnerNote(String name) {
    return 'Submitted by $name. Approve the department, or return it.';
  }

  @override
  String get prApproveDept => 'Approve the department';

  @override
  String prDeptApproved(int n) {
    String _temp0 = intl.Intl.pluralLogic(
      n,
      locale: localeName,
      other: '$n payslips approved.',
      one: '1 payslip approved.',
    );
    return '$_temp0';
  }

  @override
  String prDeptSkipped(String names) {
    return 'Not approved (fix, then approve one by one): $names';
  }

  @override
  String get prReturnDept => 'Return the department';

  @override
  String get prReturnSlip => 'Return this person';

  @override
  String get prReturnDeptTitle => 'Return the department to its manager';

  @override
  String get prReturnSlipTitle => 'Return this payslip to the manager';

  @override
  String get prReturnLabel => 'Note for the manager (they will read it)';

  @override
  String get prReturnConfirm => 'Return';

  @override
  String prReturnedBanner(String note) {
    return 'The owner returned this: $note';
  }

  @override
  String get prReturnedHint => 'Fix it and press “إرسال للمالك” again.';

  @override
  String get prSlipTitle => 'Payslip';

  @override
  String get prLines => 'Payslip lines';

  @override
  String get prEarnings => 'Total earnings';

  @override
  String get prDeductionsTotal => 'Total deductions';

  @override
  String get prNetPay => 'Net pay';

  @override
  String prUsdNet(String usd, String rate) {
    return 'About $usd at the rate of $rate';
  }

  @override
  String prRateLine(String rate, String date, String source) {
    return '1 USD = $rate EGP · $date · $source';
  }

  @override
  String prRateFrozen(String rate) {
    return '1 USD = $rate EGP, saved with the submission';
  }

  @override
  String get prSrcAuto => 'automatic';

  @override
  String get prSrcManual => 'set by the owner';

  @override
  String get prSrcFixed => 'fixed';

  @override
  String prApprovedOn(String date) {
    return 'Approved $date';
  }

  @override
  String prPaidOn(String date) {
    return 'Paid $date';
  }

  @override
  String get prFrozen => 'Approved: the numbers are frozen.';

  @override
  String get prHistory => 'Approval history';

  @override
  String prHistoryLine(String name, String reason) {
    return '$name: $reason';
  }

  @override
  String get prNoBase => 'No salary is set for this person yet.';

  @override
  String get prNoRate => 'No exchange rate is known for this month.';

  @override
  String get prTimeMissing =>
      'Choose full-time or part-time in the pay settings (on the web).';

  @override
  String get prNegativeNet => 'The deductions are more than the earnings.';

  @override
  String prWarnNoReport(int n) {
    String _temp0 = intl.Intl.pluralLogic(
      n,
      locale: localeName,
      other: '$n lessons have no written report: they are not paid.',
      one: '1 lesson has no written report: it is not paid.',
    );
    return '$_temp0';
  }

  @override
  String prWarnRateNotSet(int n) {
    String _temp0 = intl.Intl.pluralLogic(
      n,
      locale: localeName,
      other:
          '$n paid subscriptions earn a bonus but its rate is not set: they count as 0.',
      one: '1 paid subscription earns a bonus but its rate is not set: it counts as 0.',
    );
    return '$_temp0';
  }

  @override
  String prWarnUnpriced(int n) {
    String _temp0 = intl.Intl.pluralLogic(
      n,
      locale: localeName,
      other:
          '$n decided deductions have no amount in the pay settings: they are not counted.',
      one: '1 decided deduction has no amount in the pay settings: it is not counted.',
    );
    return '$_temp0';
  }

  @override
  String get prLineBase => 'Fixed salary';

  @override
  String get prLineBaseCalc =>
      'The same every month, whatever the number of lessons';

  @override
  String prLineBaseOriginal(String original) {
    return 'File salary $original, paid in EGP';
  }

  @override
  String get prLineHours => 'Lessons with a written report';

  @override
  String prLineHoursCalc(
    String rate,
    String hours,
    int lessons,
    String trials,
  ) {
    String _temp0 = intl.Intl.pluralLogic(
      lessons,
      locale: localeName,
      other: '$lessons lessons',
      one: '1 lesson',
    );
    return '$rate per hour × $hours hours ($_temp0$trials)';
  }

  @override
  String prHoursTrials(int n) {
    String _temp0 = intl.Intl.pluralLogic(
      n,
      locale: localeName,
      other: ', $n subscribed trials',
      one: ', 1 subscribed trial',
    );
    return '$_temp0';
  }

  @override
  String get prLineGroupHours => 'Group hours';

  @override
  String prGroupHoursCalc(
    String rate,
    String hours,
    int lessons,
    String trials,
  ) {
    String _temp0 = intl.Intl.pluralLogic(
      lessons,
      locale: localeName,
      other: '$lessons group lessons',
      one: '1 group lesson',
    );
    return '$rate per hour × $hours hours ($_temp0$trials), paid once per lesson';
  }

  @override
  String prGroupHoursMixed(String hours, int lessons, String trials) {
    String _temp0 = intl.Intl.pluralLogic(
      lessons,
      locale: localeName,
      other: '$lessons group lessons',
      one: '1 group lesson',
    );
    return 'Each group at its own rate × $hours hours ($_temp0$trials), paid once per lesson';
  }

  @override
  String get prTierHours => 'Hours by number of students';

  @override
  String prTierReason(int students, String price) {
    String _temp0 = intl.Intl.pluralLogic(
      students,
      locale: localeName,
      other: '$students students',
      one: '1 student',
    );
    return '$_temp0, $price an hour';
  }

  @override
  String prTierReasonHours(String reason, String hours, int lessons) {
    String _temp0 = intl.Intl.pluralLogic(
      lessons,
      locale: localeName,
      other: '$lessons lessons',
      one: '1 lesson',
    );
    return '$reason · $hours h · $_temp0';
  }

  @override
  String get prLineKpi => 'KPI bonus';

  @override
  String get prKpiFull => 'Full-time';

  @override
  String get prKpiPart => 'Part-time';

  @override
  String prKpiHourly(String rate, String hours) {
    return '$rate per hour × $hours hours';
  }

  @override
  String get prNameRequest => 'Requested by name';

  @override
  String prNameRequestCalc(String rate, int lessons) {
    String _temp0 = intl.Intl.pluralLogic(
      lessons,
      locale: localeName,
      other: '$lessons lessons',
      one: '1 lesson',
    );
    return '$rate × $_temp0';
  }

  @override
  String get prSalesCommission => 'Sales commission (new paid subscribers)';

  @override
  String get prRenewal3m => 'Renewals, 3 months';

  @override
  String get prRenewal6m => 'Renewals, 6 months';

  @override
  String get prCrossSell => 'Cross-sale of another course';

  @override
  String prAwardCalcUsd(String times, String rate, String usd) {
    return '$times × $rate (USD $usd)';
  }

  @override
  String prAwardUnset(String times) {
    return 'Counted $times, rate not set: 0';
  }

  @override
  String get prBonus => 'Bonus';

  @override
  String get prDeduction => 'Deduction';

  @override
  String get prFromDiscipline => 'From lateness & apologies';

  @override
  String get prFromFile => 'From the teacher file';

  @override
  String get prLineAdvance => 'Advance installment';

  @override
  String prAdvanceSummary(String amount, String taken, String remaining) {
    return 'Advance $amount, taken $taken, remaining $remaining';
  }

  @override
  String prItemCalc(String times, String unit, String conv) {
    return '$times × $unit$conv';
  }

  @override
  String prConvTo(String egp) {
    return ' = $egp';
  }

  @override
  String prOriginalAmount(String original, String egp) {
    return '$original = $egp';
  }

  @override
  String get prKpiAdded => 'KPIs were added';

  @override
  String get prGrantAdded => 'A grant was added';

  @override
  String get prInputs => 'Inputs';

  @override
  String get prKpiHit => 'KPI achieved this month';

  @override
  String get prKpiHint =>
      'No absence, lateness or apology, all reports written, no complaint.';

  @override
  String get prCountsTitle => 'This month’s items';

  @override
  String get prCountsHint =>
      'Type how many times each item applies. The system works out the amount and converts it to EGP.';

  @override
  String get prCountsEmpty =>
      'This department has no items yet. Items are set up on the web.';

  @override
  String prPerUnit(String amount) {
    return '$amount per unit';
  }

  @override
  String prCountOf(String name) {
    return 'Count: $name';
  }

  @override
  String prCountMore(String name) {
    return 'One more: $name';
  }

  @override
  String prCountLess(String name) {
    return 'One less: $name';
  }

  @override
  String get prAddLineStaff => 'A line for this person only';

  @override
  String prAddLineTitle(String name) {
    return 'A line for $name only';
  }

  @override
  String get prAddBonus => 'Add a bonus';

  @override
  String get prAddDeduction => 'Add a deduction';

  @override
  String get prLineName => 'Name of the line';

  @override
  String get prLineKind => 'Type';

  @override
  String get prKindKpi => 'KPI';

  @override
  String get prAmount => 'Amount';

  @override
  String get prCurrency => 'Currency';

  @override
  String get prReason => 'Reason';

  @override
  String get prAmountBad =>
      'Type an amount above zero with at most two decimals.';

  @override
  String prRemoveLine(String name) {
    return 'Remove: $name';
  }

  @override
  String get prSave => 'Save';

  @override
  String get prApprove => 'Approve';

  @override
  String get prMarkPaid => 'Mark as paid';

  @override
  String get prUnapprove => 'Take the approval back';

  @override
  String get prUnapproveHint =>
      'The payslip goes back to a draft and the reason is kept in its history.';

  @override
  String get prSendWebHint =>
      'Sending the payslip to the person as an image is done on the web.';

  @override
  String get prStatsLabel => 'This month’s lessons';

  @override
  String get prStLessons => 'Lessons with reports';

  @override
  String get prStHours => 'Hours';

  @override
  String get prStTrialYes => 'Trials subscribed';

  @override
  String get prStTrialNo => 'Trials not subscribed';

  @override
  String get prStAbsences => 'Absences';

  @override
  String get prStLateness => 'Lateness';

  @override
  String get prStApologies => 'Apologies';

  @override
  String get prStDeductions => 'Discipline deductions';

  @override
  String prStUnpriced(int n) {
    String _temp0 = intl.Intl.pluralLogic(
      n,
      locale: localeName,
      other:
          '$n decided deductions have no amount yet, so they are not in this pay.',
      one: '1 decided deduction has no amount yet, so it is not in this pay.',
    );
    return '$_temp0';
  }

  @override
  String get prActivityTitle => 'Who changed what';

  @override
  String prActCount(String name, String item, String from, String to) {
    return '$name set “$item” from $from to $to';
  }

  @override
  String prActLineAdded(String name, String line, String amount) {
    return '$name added a line: $line ($amount)';
  }

  @override
  String prActLineRemoved(String name, String line) {
    return '$name removed a line: $line';
  }

  @override
  String prActBase(String name, String from, String to) {
    return '$name changed the base salary from $from to $to';
  }

  @override
  String prActKpi(String name) {
    return '$name changed the KPI tick';
  }

  @override
  String prActSubmitted(String name) {
    return '$name sent the department to the owner';
  }

  @override
  String prActResubmitted(String name) {
    return '$name sent it to the owner again';
  }

  @override
  String prActWithdrawn(String name) {
    return '$name took the department back';
  }

  @override
  String prActReturnedDept(String name, String note) {
    return '$name returned the department: $note';
  }

  @override
  String prActReturned(String name, String note) {
    return '$name returned this payslip: $note';
  }

  @override
  String prActApproved(String name) {
    return '$name approved it';
  }

  @override
  String prActUnapproved(String name, String reason) {
    return '$name took the approval back: $reason';
  }

  @override
  String prActPaid(String name) {
    return '$name marked it paid';
  }

  @override
  String prActItem(String name) {
    return '$name changed the department items';
  }

  @override
  String prActOther(String name) {
    return '$name changed something';
  }

  @override
  String get prAdvTitle => 'Advances';

  @override
  String get prAdvHint =>
      'An advance has an amount and a monthly installment. The installment is taken from each month’s payslip when it is approved.';

  @override
  String get prAdvEmpty => 'No advances.';

  @override
  String get prAdvAdd => 'Add an advance';

  @override
  String get prAdvAmount => 'Advance amount';

  @override
  String get prAdvInstallmentEgp => 'Monthly installment (EGP)';

  @override
  String get prAdvStartMonth => 'First month to take it (YYYY-MM)';

  @override
  String get prAdvNote => 'Note';

  @override
  String get prAdvTotal => 'Still owed in advances';

  @override
  String get prAdvPaidOff => 'Paid off';

  @override
  String prAdvInstallmentLine(String amount, String month) {
    return 'Installment $amount a month from $month';
  }

  @override
  String prAdvTakenIn(String month, String amount) {
    return 'Taken in $month: $amount';
  }

  @override
  String get prAdvChangeInstallment => 'Change installment';

  @override
  String get prAdvNeedsSalary =>
      'Record the employee’s salary first: an advance is taken from the payslip.';

  @override
  String get prAdvDelete => 'Delete the advance';

  @override
  String get prAdvAmountHint =>
      'Numbers with up to two decimals. The installment is not more than the advance.';

  @override
  String get prAdvMonthBad => 'Type the month as YYYY-MM.';

  @override
  String get prAcademyTitle => 'Academy payroll';

  @override
  String get prPeople => 'People';

  @override
  String get prTotalPayroll => 'Total payroll';

  @override
  String get prDeptTotal => 'Department payroll';

  @override
  String get prBaseTotal => 'Base salaries';

  @override
  String get prItemsTotal => 'Items and extra lines';

  @override
  String get prOtherTotal => 'Other (awards, advances…)';

  @override
  String get prItemsTitle => 'Items this month';

  @override
  String get prItemsEmpty => 'This department has no items yet.';

  @override
  String get prCountWord => 'Count';

  @override
  String get prAmountEgp => 'Amount (EGP)';

  @override
  String get prAdhoc => 'One-person line';

  @override
  String get prHoursTitle => 'Teaching hours';

  @override
  String get prHoursTaught => 'Hours taught';

  @override
  String get prHoursPaid => 'Hours paid (lessons with a report)';

  @override
  String get prAdvOutstanding => 'Advances still owed';

  @override
  String get prAdvDeducted => 'Advances taken this month';

  @override
  String prNoRateWarn(int n) {
    String _temp0 = intl.Intl.pluralLogic(
      n,
      locale: localeName,
      other: '$n payslips are left out of the total: no exchange rate.',
      one: '1 payslip is left out of the total: no exchange rate.',
    );
    return '$_temp0';
  }

  @override
  String get prByDept => 'By department';

  @override
  String get prHoursUnit => 'h';

  @override
  String mgTaskTplLessonReport(String learner, String when) {
    return 'Write the lesson report: $learner, $when';
  }

  @override
  String mgTaskTplReportCorrection(String learner, String when) {
    return 'Correct the lesson report: $learner, $when';
  }

  @override
  String mgTaskTplLessonRuling(String learner, String when) {
    return 'Rule on a lesson: $learner, $when';
  }

  @override
  String mgTaskTplLeaveDecision(String teacher, String first, String last) {
    return 'Decide on leave: $teacher, $first to $last';
  }

  @override
  String mgTaskTplViolationDecision(String teacher) {
    return 'Decide on a violation: $teacher';
  }

  @override
  String mgTaskTplCase(String title) {
    return 'Escalation: $title';
  }

  @override
  String mgTaskTplInstalment(String family, String label, String amount) {
    return 'Instalment due: $family, $label, $amount';
  }

  @override
  String mgTaskTplPackageLow(String learner, String balance) {
    return 'Lessons running out: $learner, $balance left';
  }

  @override
  String mgTaskTplRenewalRequest(String learner) {
    return 'Renewal requested: $learner';
  }

  @override
  String mgTaskTplReceiptReview(String family, String amount) {
    return 'Review a transfer receipt: $family, $amount';
  }

  @override
  String mgTaskTplCheckoutFailed(String family, String label, String amount) {
    return 'Card payment failed: $family, $label, $amount';
  }

  @override
  String mgTaskTplFamilyUnsupervised(String family, String count) {
    return 'Choose an Operations supervisor: $family, $count waiting';
  }

  @override
  String mgTaskTplTeacherSetup(String teacher, String count) {
    return 'Finish setting up $teacher: $count left';
  }

  @override
  String mgTaskTplNewStudentAssign(String prospect, String when) {
    return 'Assign the new family: $prospect, trial $when';
  }

  @override
  String mgTaskTplNewStudentGroup(String family) {
    return 'Open the family group: $family';
  }

  @override
  String mgTaskTplTeacherUnsupervised(String teacher) {
    return 'Choose a supervisor for $teacher';
  }

  @override
  String mgTaskTplTrialAttendance(String prospect, String when) {
    return 'Record attendance: $prospect, trial $when';
  }

  @override
  String mgTaskTplTrialOutcome(String prospect, String when) {
    return 'Record the trial outcome: $prospect, trial $when';
  }

  @override
  String mgTaskTplCertificateAccept(String name) {
    return 'Decide on a suggested certificate: $name';
  }

  @override
  String mgTaskTplCertificateDesign(String name) {
    return 'Design the certificate: $name';
  }

  @override
  String mgTaskTplCertificateResubmit(String name) {
    return 'Revise the certificate request: $name';
  }

  @override
  String mgTaskTplCertificateReview(String name) {
    return 'Review the certificate design: $name';
  }

  @override
  String mgTaskTplCertificateSend(String name) {
    return 'Send the certificate: $name';
  }

  @override
  String mgTaskTplComplaint(String teacher) {
    return 'Resolve a complaint about $teacher';
  }

  @override
  String mgTaskTplFeedback(String teacher, String learner) {
    return 'Answer a parent about $teacher: $learner';
  }

  @override
  String mgTaskTplScheduleChange(String learner) {
    return 'Decide on new lesson times: $learner';
  }

  @override
  String mgTaskTplMakeupOwed(String learner, String when) {
    return 'Make sure a lesson is made up: $learner, $when';
  }

  @override
  String mgTaskTplFamilyWithoutAccount(String family, String count) {
    return 'A family has nobody who can sign in: $family, $count children';
  }

  @override
  String get mgTaskTplTeacherAccountDeleted =>
      'A teacher deleted their account: record their departure';

  @override
  String mgTaskTplTeacherDeletionRequest(String teacher) {
    return 'Close the lessons and payroll of $teacher, who asked to delete their account';
  }

  @override
  String mgTaskTplLearnerNeedsTeacher(String learner, String count) {
    return 'Find a new teacher for $learner: their teacher’s account was deleted ($count lessons ahead to move or cancel)';
  }

  @override
  String get mgTaskTplErasedTeacherPayroll =>
      'Payroll still open for a deleted teacher: pay what is owed (their bank details are deleted once it is settled)';

  @override
  String mgTaskTplGroupAdminAbsent(String group) {
    return 'Add an admin to the group: $group (the teacher and parents cannot write until then)';
  }

  @override
  String get mgTaskTplContactShieldHold => 'A held message needs your decision';

  @override
  String get mgHomeDecisionsTitle => 'Waiting for your decision';

  @override
  String get mgHomeDecisionsEmpty => 'Nothing is waiting for your decision.';

  @override
  String get mgHomePayroll => 'Payroll sent for your approval';

  @override
  String get mgHomeHiring => 'New staff at the last step';

  @override
  String get mgHomeUnmanaged => 'Tasks only you can move';

  @override
  String get mgHomeDecisionTasks => 'Tasks waiting for a decision';

  @override
  String get mgHomeFamiliesTitle => 'Families waiting for a reply';

  @override
  String get mgHomeAll => 'All';

  @override
  String get mgHomeFamiliesEmpty => 'No family is waiting for a reply.';

  @override
  String get mgHomeNoSupervisor => 'No supervisor';

  @override
  String mgHomeOldest(String wait) {
    return 'Oldest: $wait';
  }

  @override
  String get mgHomeTodayTitle => 'Today';

  @override
  String get mgHomeTileLessons => 'Lessons today';

  @override
  String get mgHomeTileNoResult => 'Lessons without a result';

  @override
  String get mgHomeTileTeacherAbsent => 'Teachers absent';

  @override
  String get mgHomeTileOverdue => 'Overdue instalments';

  @override
  String get mgHomeTileReceipts => 'Receipts waiting';

  @override
  String get mgHomeTileUnsupervised => 'Students without a supervisor';

  @override
  String mgHomeTileCount(String label, String count) {
    return '$label: $count';
  }

  @override
  String get mgHomeLoadFailed => 'Couldn\'t load this part. Try again.';

  @override
  String get mgHomeWebBanner =>
      'Temporary page. The app\'s own screen for this is coming.';

  @override
  String get mgTasksTitleDecisions => 'Decisions';

  @override
  String get mgTasksTitleUnmanaged => 'Only you can move';

  @override
  String get mgTasksTitleOverdue => 'Overdue tasks';

  @override
  String get mgTasksTitleTeam => 'Team tasks';

  @override
  String get mgTasksTitleAll => 'All tasks';

  @override
  String get mgTasksDecisionsRow => 'Waiting for your decision';

  @override
  String get mgTasksOverdueRow => 'Overdue';

  @override
  String get mgTasksMineTitle => 'My tasks with due dates';

  @override
  String get mgTasksMineEmpty => 'You have no open tasks.';

  @override
  String get mgTasksListEmpty => 'No tasks here.';

  @override
  String get mgTasksMore => 'There are more tasks than this list shows.';

  @override
  String mgTaskAssignedTo(String name) {
    return 'Assigned to $name';
  }

  @override
  String get mgTaskUnmanagedFlag => 'Only you can move this';

  @override
  String get mgTaskGoneFlag => 'Its person has left';

  @override
  String get mgTaskReturn => 'Return with instructions';

  @override
  String get mgTaskRemove => 'Remove';

  @override
  String get mgTaskReassign => 'Hand on to someone else';

  @override
  String get mgTaskInstructionsLabel => 'Instructions';

  @override
  String get mgTaskReasonLabel => 'Reason';

  @override
  String get mgTaskChoosePerson => 'Choose who takes it';

  @override
  String mgTaskDepartmentOf(String name) {
    return 'Department: $name';
  }

  @override
  String get mgTaskNobody => 'Nobody can take it right now.';

  @override
  String get mgTaskReturned => 'Returned.';

  @override
  String get mgTaskRemoved => 'Removed.';

  @override
  String get mgTaskHandedOn => 'Handed on.';

  @override
  String get mgTaskNoActions => 'Nothing can be done with this task from here.';

  @override
  String get deptTempMark => 'Temporary';

  @override
  String get deptGroupPeople => 'People';

  @override
  String get deptGroupWork => 'Work';

  @override
  String get deptGroupMoney => 'Money';

  @override
  String get deptEntryTeam => 'Team and backups';

  @override
  String get deptEntryTeamSub =>
      'Supervisors, their students and their backups';

  @override
  String get deptEntryNewStudents => 'New students';

  @override
  String get deptEntryNewStudentsSub =>
      'Families Sales signed up, and who takes them';

  @override
  String get deptEntryFamilyPayments => 'Family payments';

  @override
  String get deptEntryFamilyPaymentsSub =>
      'Find a family, its instalments, record a payment';

  @override
  String get deptEntrySupervisorMonth => 'Supervisors\' results';

  @override
  String get deptEntrySupervisorMonthSub => 'This month, for your supervisors';

  @override
  String get deptEntryStaffApplicants => 'Staff applicants';

  @override
  String get deptEntryStaffApplicantsSub => 'Applicants for your department';

  @override
  String get deptEntryLeads => 'Leads';

  @override
  String get deptEntryLeadsSub =>
      'Every lead by stage, and who to follow up today';

  @override
  String get deptEntryTrials => 'Trials';

  @override
  String get deptEntryTrialsSub => 'Booked, waiting for a result, and done';

  @override
  String get deptEntryTeacherFiles => 'Teacher files';

  @override
  String get deptEntryTeacherFilesSub =>
      'Every teacher, their students and open complaints';

  @override
  String get deptEntryTeacherRecords => 'Teacher records';

  @override
  String get deptEntryTeacherRecordsSub => 'Attendance, complaints and leave';

  @override
  String get deptEntryTeacherSupervision => 'Teacher follow-up';

  @override
  String get deptEntryTeacherSupervisionSub => 'Your teachers\' queues';

  @override
  String get deptEntryNewTeachers => 'New teachers';

  @override
  String get deptEntryNewTeachersSub => 'Applicants, interviews and training';

  @override
  String get deptEntryTeachersPay => 'Teachers\' pay';

  @override
  String get deptEntryTeachersPaySub => 'Opens in Payroll';

  @override
  String get deptTeamTitle => 'Team and backups';

  @override
  String get deptTeamEmpty => 'No team to show.';

  @override
  String deptTeamManager(String name) {
    return 'Manager: $name';
  }

  @override
  String get deptTeamNoManager => 'No manager assigned';

  @override
  String get deptTeamSupervisors => 'Supervisors';

  @override
  String get deptTeamBackups => 'Backups';

  @override
  String get deptTeamBackupPosition => 'Backup supervisor';

  @override
  String get deptTeamInactive => 'Not active';

  @override
  String get deptTeamNoBackups => 'No backup links.';

  @override
  String deptTeamCovers(String backup, String primary) {
    return '$backup covers $primary';
  }

  @override
  String deptTeamUntil(String date) {
    return 'until $date';
  }

  @override
  String get deptBackupDormant => 'Dormant';

  @override
  String get deptBackupActive => 'Active';

  @override
  String get deptBackupExpired => 'Expired';

  @override
  String get deptBackupDeactivated => 'Deactivated';

  @override
  String get deptBackupEnded => 'Ended';

  @override
  String deptStudentsCount(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count students',
      one: '1 student',
      zero: 'No students',
    );
    return '$_temp0';
  }

  @override
  String get deptNsTitle => 'New students';

  @override
  String get deptNsEmpty => 'No new students right now.';

  @override
  String get deptNsUnassigned => 'No supervisor yet';

  @override
  String deptNsSupervisor(String name) {
    return 'Supervisor: $name';
  }

  @override
  String deptNsChildren(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count children',
      one: '1 child',
      zero: 'No children',
    );
    return '$_temp0';
  }

  @override
  String deptNsRecordedBy(String name) {
    return 'Signed up by $name';
  }

  @override
  String get deptNsParent => 'Parent';

  @override
  String get deptNsCall => 'Call';

  @override
  String deptNsTeacher(String name) {
    return 'Teacher: $name';
  }

  @override
  String deptNsSubjects(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count subjects',
      one: '1 subject',
    );
    return '$_temp0';
  }

  @override
  String get deptNsSignupNotStarted => 'Parent has not started signing up';

  @override
  String get deptNsSignupCode => 'A sign-up code is waiting for the parent';

  @override
  String get deptNsSignupDone => 'Parent has signed up';

  @override
  String get deptNsOpenGroup => 'Open the family group';

  @override
  String get deptNsAssign => 'Assign a supervisor (Admin Web, temporary)';

  @override
  String get deptLeadsTitle => 'Leads';

  @override
  String get deptLeadsSearch => 'Search leads';

  @override
  String get deptLeadsAll => 'All';

  @override
  String get deptLeadsDue => 'Follow-up due';

  @override
  String get deptLeadsEmpty => 'No leads here.';

  @override
  String get deptLeadsTruncated =>
      'Showing the first 50. Search to narrow them.';

  @override
  String get deptStageNew_lead => 'New lead';

  @override
  String get deptStageContacted => 'Contacted';

  @override
  String get deptStageTrial_booked => 'Trial booked';

  @override
  String get deptStageTrial_completed => 'Trial completed';

  @override
  String get deptStageConverted => 'Converted';

  @override
  String get deptStageLost => 'Lost';

  @override
  String deptLeadOwner(String name) {
    return 'Owner: $name';
  }

  @override
  String deptLeadFollowUp(String date) {
    return 'Follow-up: $date';
  }

  @override
  String deptLeadLastContact(String date) {
    return 'Last contact: $date';
  }

  @override
  String get deptLeadNote => 'Note';

  @override
  String deptLeadTrial(String when) {
    return 'Trial: $when';
  }

  @override
  String get deptLeadPhone => 'Phone';

  @override
  String get deptLeadWhatsapp => 'WhatsApp';

  @override
  String get deptLeadEmail => 'Email';

  @override
  String get deptLeadMarkContacted => 'I contacted them';

  @override
  String get deptLeadContactedDone => 'Saved.';

  @override
  String get deptLeadConvert => 'Turn into a family';

  @override
  String get deptLeadConvertIntake => 'Operations must enter the family first.';

  @override
  String get deptLeadConvertAwaiting =>
      'Subscribed after the trial; waiting for Operations to enrol the family.';

  @override
  String get deptLeadOpenFamily => 'Open the family';

  @override
  String get deptLeadNoContact => 'No contact details saved.';

  @override
  String get deptTrialsTitle => 'Trials';

  @override
  String get deptTrialsEmpty => 'No trials in this period.';

  @override
  String get deptTrialUpcoming => 'Upcoming';

  @override
  String get deptTrialAwaiting => 'Needs an outcome';

  @override
  String get deptTrialNoShow => 'Did not attend';

  @override
  String get deptTrialSubscribed => 'Subscribed';

  @override
  String get deptTrialNotSubscribed => 'Did not subscribe';

  @override
  String get deptTrialCancelled => 'Did not take place';

  @override
  String deptTrialWith(String teacher) {
    return 'With $teacher';
  }

  @override
  String deptTrialDuration(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count minutes',
      one: '1 minute',
    );
    return '$_temp0';
  }

  @override
  String deptTrialCovered(String text) {
    return 'Covered: $text';
  }

  @override
  String get deptTrialOpenSchedule => 'Open the schedule';

  @override
  String get deptTrialOpenWeb => 'Record or change it (Admin Web, temporary)';

  @override
  String get deptTfTitle => 'Teacher files';

  @override
  String get deptTfEmpty => 'No teachers to show.';

  @override
  String get deptTfInactive => 'Not active';

  @override
  String deptTfComplaints(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count open complaints',
      one: '1 open complaint',
      zero: 'No open complaints',
    );
    return '$_temp0';
  }

  @override
  String deptTfSetup(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count set-up steps missing',
      one: '1 set-up step missing',
      zero: 'Set-up complete',
    );
    return '$_temp0';
  }

  @override
  String deptTfAwayLeave(String date) {
    return 'On leave until $date';
  }

  @override
  String deptTfAwaySuspended(String date) {
    return 'Suspended until $date';
  }

  @override
  String deptTfAwayDayOff(String date) {
    return 'Day off until $date';
  }

  @override
  String get deptTfOpenFile => 'Open the full file (Admin Web, temporary)';

  @override
  String get deptTfOpenRecords =>
      'Attendance and complaints (Admin Web, temporary)';

  @override
  String get deptTfOpenPay => 'Pay is in Payroll';

  @override
  String get deptTfOpenSchedule => 'Open the schedule';

  @override
  String get deptWebTitle => 'Temporary page';

  @override
  String get mgsTitle => 'Schedule';

  @override
  String get mgsRange => 'Choose a date';

  @override
  String get mgsToday => 'Today';

  @override
  String get mgsPrevious => 'Previous';

  @override
  String get mgsNext => 'Next';

  @override
  String get mgsDate => 'Date';

  @override
  String get mgsViewLabel => 'View';

  @override
  String get mgsTeacher => 'Teacher';

  @override
  String get mgsNoTeachers => 'No teacher matches these filters.';

  @override
  String get mgsNoTeachersHint => 'Clear a filter to see the others.';

  @override
  String get mgsFilters => 'Filters';

  @override
  String get mgsMoreFilters => 'More filters';

  @override
  String get mgsWeekStartsOn => 'Week starts on';

  @override
  String get mgsClearAll => 'Clear all';

  @override
  String get mgsSearch => 'Search';

  @override
  String get mgsNoOptions => 'Nothing to choose';

  @override
  String get mgsFTeacher => 'Teacher';

  @override
  String get mgsFCategory => 'Category';

  @override
  String get mgsFSupervisor => 'Supervisor';

  @override
  String get mgsFStudent => 'Student';

  @override
  String get mgsFStatus => 'Status';

  @override
  String get mgsFKind => 'Lesson type';

  @override
  String get mgsFDays => 'Days';

  @override
  String get mgsFHours => 'Hours';

  @override
  String get mgsFUtilization => 'Shift used';

  @override
  String get mgsFEmpty => 'Empty time';

  @override
  String get mgsNoSupervisor => 'No supervisor';

  @override
  String get mgsFrom => 'From';

  @override
  String get mgsTo => 'To';

  @override
  String get mgsAny => 'Any';

  @override
  String mgsEmptyAtLeast(String h) {
    return 'At least $h h empty';
  }

  @override
  String get mgsOnlyMatching => 'Only teachers with matching lessons';

  @override
  String get mgsLt50 => 'Under 50%';

  @override
  String get mgsTo80 => '50–80%';

  @override
  String get mgsGte80 => '80% or more';

  @override
  String get mgsMineDefault =>
      'Showing your students. Clear the supervisor filter to see everyone\'s.';

  @override
  String get mgsStatsLabel => 'Figures for this view';

  @override
  String get mgsTeachingHours => 'Booked hours';

  @override
  String mgsHeldSoFar(String h) {
    return '$h held';
  }

  @override
  String get mgsStudents => 'Students';

  @override
  String mgsStudentsHint(String trial, String paused) {
    return '+$trial trial · $paused paused';
  }

  @override
  String mgsTrialCount(String n) {
    return '+$n trial';
  }

  @override
  String mgsPausedCount(String n) {
    return '$n paused';
  }

  @override
  String get mgsUtilization => 'Shift used';

  @override
  String mgsUtilizationHint(String booked, String base) {
    return '$booked of $base shift hours';
  }

  @override
  String get mgsEmptyHours => 'Empty in shift';

  @override
  String get mgsOutsideHours => 'Outside the shift';

  @override
  String get mgsLeaveHours => 'Leave';

  @override
  String get mgsPausedHours => 'Paused';

  @override
  String get mgsFreeHours => 'Free (hourly)';

  @override
  String get mgsCapacityNote =>
      'Shift, empty and leave count every lesson of the teachers shown; booked hours and students count only the matching lessons.';

  @override
  String get mgsByTeacher => 'Figures by teacher';

  @override
  String get mgsHoursPeriod => 'Period';

  @override
  String get mgsColTotal => 'All teachers';

  @override
  String get mgsColShift => 'Shift';

  @override
  String get mgsColBooked => 'Booked';

  @override
  String get mgsColUsed => 'Used';

  @override
  String get mgsColRemaining => 'Empty';

  @override
  String get mgsColOutside => 'Outside';

  @override
  String get mgsColLeave => 'Leave';

  @override
  String mgsHours(String h) {
    return '$h h';
  }

  @override
  String get mgsDash => '—';

  @override
  String get mgsViewStudents => 'Students';

  @override
  String get mgsSearchPlaceholder => 'Search teacher, student or family';

  @override
  String get mgsSearchTeacher => 'Teacher';

  @override
  String get mgsSearchStudent => 'Student';

  @override
  String get mgsSearchFamily => 'Family';

  @override
  String get mgsSearchNone => 'No match';

  @override
  String get mgsSavedViews => 'Saved filters';

  @override
  String get mgsSavedViewsHint =>
      'Save the current filter under a name and come back to it in one tap.';

  @override
  String mgsShowAllN(String n) {
    return 'Show all $n';
  }

  @override
  String get mgsWeekDays => 'Days of the week';

  @override
  String get mgsShowFewer => 'Show fewer';

  @override
  String get mgsViewAll => 'Everyone, today';

  @override
  String get mgsViewMine => 'My students today';

  @override
  String get mgsViewSave => 'Save filter';

  @override
  String get mgsViewDelete => 'Delete saved filter';

  @override
  String get mgsViewNamePlaceholder => 'Name this filter';

  @override
  String get mgsFiltersButton => 'Filters';

  @override
  String get mgsDone => 'Done';

  @override
  String get mgsGroupLesson => 'Group lesson';

  @override
  String get mgsLegendGroup =>
      'Group or course lesson (one block for all its students)';

  @override
  String get mgsStudentClash =>
      'A student of this group has another lesson at the same time.';

  @override
  String get mgsAvailableSlot => 'Available, no student';

  @override
  String get mgsOnLeave => 'On leave';

  @override
  String get mgsNoLessonsDay => 'No lessons';

  @override
  String mgsDayTotals(String lessons, String empty) {
    return 'Lessons: $lessons, empty: $empty';
  }

  @override
  String get mgsAllTeachers => 'All teachers';

  @override
  String get mgsLegend => 'Legend';

  @override
  String get mgsLegendButton => 'What the shapes mean';

  @override
  String get mgsLegendLessons => 'Lessons';

  @override
  String get mgsLegendLane => 'A teacher\'s day';

  @override
  String get mgsScheduled => 'Booked';

  @override
  String get mgsPastLesson => 'Already over';

  @override
  String get mgsNotHappening => 'Moved away or called off';

  @override
  String get mgsClash => 'Two lessons at once';

  @override
  String get mgsNeedsSubstitute => 'Teacher on leave: needs a substitute';

  @override
  String get mgsNowLine => 'Now';

  @override
  String get mgsSupervisorsLegend => 'Supervisors';

  @override
  String get mgsSupervisorsFilter => 'Supervisors';

  @override
  String get mgsSupervisorsHint => 'Choose one to show only their students.';

  @override
  String get mgsOffHours => 'Outside working hours (no lessons expected)';

  @override
  String mgsHourlyBooked(String h) {
    return '$h h booked';
  }

  @override
  String mgsBookedOf(String booked, String base) {
    return '$booked of $base h';
  }

  @override
  String get mgsStatusLegend => 'Status';

  @override
  String get mgsNoColor => 'No color yet';

  @override
  String get mgsEmptySlot => 'Available time without a student';

  @override
  String get mgsOutsideShift => 'Outside working hours';

  @override
  String get mgsShiftBand => 'Shift';

  @override
  String get mgsWorkBand => 'Working hours';

  @override
  String get mgsLeaveBand => 'Leave';

  @override
  String get mgsOtherBooking => 'Other booking';

  @override
  String get mgsBooked => 'Booked';

  @override
  String get mgsOutsideMark => 'outside working hours';

  @override
  String get mgsLessonTitle => 'Lesson';

  @override
  String get mgsWhen => 'When';

  @override
  String get mgsStudent => 'Student';

  @override
  String get mgsStatus => 'Status';

  @override
  String get mgsOutcome => 'Outcome';

  @override
  String get mgsOpenStudent => 'Open student profile';

  @override
  String get mgsAnonymousLesson => 'Another supervisor\'s student';

  @override
  String get mgsMovedHere => 'Moved to this time';

  @override
  String get mgsPaymentHold => 'Suspended until the family pays';

  @override
  String get mgsClose => 'Close';

  @override
  String get mgsMoveThisLesson => 'Move this lesson only';

  @override
  String get mgsChangeWeekly => 'Change weekly times from now on';

  @override
  String get mgsReturning => 'Returning';

  @override
  String get mgsReturningNote => 'First lesson after the pause';

  @override
  String get mgsFreeWord => 'Free';

  @override
  String mgsFreeOf(String h) {
    return 'Free $h';
  }

  @override
  String get mgsNoHoursWarn =>
      'No working hours set: free time can\'t be shown until they are';

  @override
  String get mgsLegendFree => 'Free time inside working hours';

  @override
  String get mgsLegendClash => 'Clash (two lessons at once)';

  @override
  String get mgsLegendSubstitute => 'Needs a substitute teacher';

  @override
  String get mgsLegendPaused => 'Paused student (back date on it)';

  @override
  String get mgsLegendReturning => 'Returning: first lesson after a pause';

  @override
  String get mgsLegendTrial => 'Trial lesson (dashed edge)';

  @override
  String get mgsLegendMakeup => 'Make-up lesson';

  @override
  String get mgsLegendSupervisorFill => 'Filled with its supervisor\'s colour';

  @override
  String get mgsPauseStudent => 'Pause student';

  @override
  String get mgsMoveTrial => 'Move trial';

  @override
  String get mgsCancelTrial => 'Cancel trial';

  @override
  String mgsCancelTrialFor(String name) {
    return 'Cancel the trial — $name';
  }

  @override
  String get mgsCancelTrialReason => 'Reason';

  @override
  String get mgsCancelTrialSubmit => 'Cancel the trial';

  @override
  String get mgsReadOnlyNote =>
      'You can view this lesson. Changes belong to the student\'s supervisor and the Teachers department.';

  @override
  String mgsPauseStudentFor(String name) {
    return 'Pause student: $name';
  }

  @override
  String get mgsPauseFromDate => 'From date';

  @override
  String get mgsPauseReturnDate => 'Return date (first day back)';

  @override
  String get mgsPauseNoteOptional => 'Note (optional)';

  @override
  String get mgsPauseReasonLabel => 'Reason';

  @override
  String get mgsPauseHint =>
      'Lessons from the start date up to the return date are paused. The first lesson on or after the return date is marked Returning.';

  @override
  String get mgsPauseSubmit => 'Pause';

  @override
  String get mgsReturnNow => 'Return now';

  @override
  String mgsReturnNowFor(String name) {
    return 'Return now: $name';
  }

  @override
  String get mgsReturnNowHint =>
      'The pause ends today and the paused lessons from today on are put back. This is recorded in the audit log.';

  @override
  String get mgsReturnNowSubmit => 'Return now';

  @override
  String mgsBackOn(String date) {
    return 'Back $date';
  }

  @override
  String mgsPausedNow(String date) {
    return 'Paused until $date';
  }

  @override
  String mgsPausedUntil(String date) {
    return 'Paused until $date';
  }

  @override
  String get mgsPausedNoReturn => 'Paused';

  @override
  String get mgsPauseLabel => 'Pause';

  @override
  String get mgsPauseNote => 'Pause note';

  @override
  String get mgsFindButton => 'Find free teacher';

  @override
  String get mgsFindTitle => 'Find a free teacher';

  @override
  String get mgsFindDays => 'Days';

  @override
  String get mgsFindStart => 'Start time';

  @override
  String get mgsFindLength => 'Lesson length (minutes)';

  @override
  String mgsFindMinutes(String n) {
    return '$n min';
  }

  @override
  String get mgsFindGo => 'Find teachers';

  @override
  String get mgsFindAll => 'Free on all the chosen days';

  @override
  String get mgsFindSome => 'Free on some of the days';

  @override
  String get mgsFindNone =>
      'No teacher is free at that time on any of those days.';

  @override
  String get mgsFindNoneAll => 'No teacher is free on all the days.';

  @override
  String mgsFindLeave(String days) {
    return 'On leave: $days';
  }

  @override
  String mgsFindBusy(String days) {
    return 'Not free: $days';
  }

  @override
  String mgsFindMost(String n, String total) {
    return 'free $n of $total times';
  }

  @override
  String get mgsFindOpen => 'Open calendar';

  @override
  String mgsFindWindow(String weeks, String from) {
    return 'Every week for the next $weeks weeks, from $from. Free means inside working hours with no lesson or pause over the time; leave is only noted.';
  }

  @override
  String get mgsOpenDesk => 'Open Teachers\' schedules';

  @override
  String get mgsOpenLesson => 'Open the lesson';

  @override
  String get mgsReviewLesson => 'Review the lesson';

  @override
  String get mgsReviewLessons => 'Review the lessons';

  @override
  String get mgsChangeTeacher => 'Open Teachers\' schedules';

  @override
  String get mgsChangeTeacherHint =>
      'In the Teachers\' schedules desk, where a student\'s teacher is changed';

  @override
  String get mgsOpenWeek => 'Open this week';

  @override
  String mgsWithoutTeacher(String n) {
    return '$n without a teacher';
  }

  @override
  String mgsOutsideDays(String n) {
    return 'After hours, $n days';
  }

  @override
  String get mgsNoColorLesson => 'Booked, supervisor has no colour';

  @override
  String get mgsHeatLess => 'Less free time';

  @override
  String get mgsHeatMore => 'More free time';

  @override
  String get mgsShowOnGrid => 'Show on the schedule';

  @override
  String get mgsAttnTitle => 'Needs your attention';

  @override
  String get mgsAttnNone => 'Nothing needs you here';

  @override
  String get mgsAttnNoneHint =>
      'Two lessons at once, a teacher on leave with lessons, a lesson suspended for payment or booked outside working hours will appear here.';

  @override
  String get mgsAttnFold => 'Hide what needs attention';

  @override
  String get mgsAttnOpen => 'Show what needs attention';

  @override
  String mgsAttnConflict(String teacher, String time, String a, String b) {
    return '$teacher has two lessons at $time: $a and $b.';
  }

  @override
  String mgsAttnConflictMany(String teacher, String n, String time) {
    return '$teacher has $n lessons at once from $time.';
  }

  @override
  String mgsAttnStudentClash(String group, String teacher, String time) {
    return 'A student of $group (with $teacher, $time) has another lesson at the same time.';
  }

  @override
  String mgsAttnAbsent(String teacher, String n, String time) {
    return '$teacher is on leave with $n that need a substitute, the first at $time.';
  }

  @override
  String mgsAttnPayment(String student, String teacher, String time) {
    return 'The lesson of $student with $teacher at $time is suspended until the family pays.';
  }

  @override
  String mgsAttnConflictAt(String teacher, String time) {
    return '$teacher has two lessons at $time, one with another supervisor\'s student.';
  }

  @override
  String get mgsAttnMonth =>
      'Open a week or a day to see clashes, teachers on leave with lessons and payment holds.';

  @override
  String get mgsEarlier => 'Earlier hours';

  @override
  String get mgsLater => 'Later hours';

  @override
  String mgsPastLessons(String n) {
    return 'Show $n already over';
  }

  @override
  String mgsAttnOutside(String teacher, String n, String time) {
    return '$teacher has $n outside working hours, the first at $time.';
  }

  @override
  String mgsAttnOutsideOne(String teacher, String time) {
    return '$teacher has a lesson outside working hours at $time.';
  }

  @override
  String mgsAttnAbsentOne(String teacher, String time) {
    return '$teacher is on leave with a lesson at $time that needs a substitute.';
  }

  @override
  String mgsOfHours(String base) {
    return '/ $base h';
  }

  @override
  String get mgsNoWorkingHours => 'No working hours';

  @override
  String get mgsMarkConflict => 'Clash';

  @override
  String get mgsMarkAbsent => 'Leave';

  @override
  String get mgsMarkPayment => 'On hold';

  @override
  String get mgsMarkOutside => 'After hours';

  @override
  String get mgsTodayMark => 'Today';

  @override
  String get mgsBoardLabel => 'Day board: teachers by time';

  @override
  String get mgsBoardTools => 'Board tools';

  @override
  String get mgsBoardCorner => 'Teacher';

  @override
  String get mgsStudentsBoardLabel => 'Students board: students by time';

  @override
  String get mgsStudentsBoardCorner => 'Student';

  @override
  String get mgsNoStudents => 'No student matches these filters.';

  @override
  String mgsStudentLessonWith(String name, String teacher) {
    return '$name with $teacher';
  }

  @override
  String get mgsBoardCount => 'Lessons';

  @override
  String mgsBoardCountAt(String time, String n) {
    return 'Lessons at $time: $n';
  }

  @override
  String mgsBoardCountNone(String time) {
    return 'No lessons at $time';
  }

  @override
  String mgsBoardCountTitle(String time) {
    return 'Lessons at $time';
  }

  @override
  String get mgsHideEmpty => 'Hide teachers with no lessons';

  @override
  String get mgsHideEmptyShort => 'Hide empty';

  @override
  String get mgsZoom => 'Zoom';

  @override
  String get mgsZoomCompact => 'Compact';

  @override
  String get mgsZoomDetailed => 'Detailed';

  @override
  String get mgsDaySummary => 'Day summary';

  @override
  String get mgsSummaryTitleDay => 'Day summary';

  @override
  String get mgsSummaryTitleRange => 'Summary of the range';

  @override
  String get mgsSumLessons => 'Lessons';

  @override
  String get mgsSumHours => 'Scheduled hours';

  @override
  String get mgsSumDelivered => 'Hours actually given';

  @override
  String get mgsSumDeliveredHint =>
      'Scheduled hours less apologies, absences and cancellations.';

  @override
  String mgsSumHoursUnit(String n) {
    return '$n h';
  }

  @override
  String get mgsSumStates => 'Lessons by state';

  @override
  String get mgsSumStateActive => 'Scheduled';

  @override
  String get mgsSumMakeup => 'of them make-up';

  @override
  String mgsSumHeldBack(String n) {
    return 'Paused or moved away, not counted above: $n';
  }

  @override
  String get mgsSumSupervisors => 'By supervisor';

  @override
  String get mgsSumTeachers => 'By teacher';

  @override
  String get mgsSumNoSupervisor => 'No supervisor';

  @override
  String mgsSumShowAll(String n) {
    return 'Show all ($n)';
  }

  @override
  String get mgsSumShowLess => 'Show fewer';

  @override
  String get mgsSumBusiestFirst => 'Busiest first';

  @override
  String get mgsSumMore => 'Also today';

  @override
  String get mgsSumPeak => 'Busiest half hour';

  @override
  String mgsSumPeakValue(String time, String n) {
    return '$time, $n at once';
  }

  @override
  String get mgsSumWorking => 'Teachers working';

  @override
  String mgsSumWorkingValue(String n, String idle) {
    return '$n working, $idle with no lesson';
  }

  @override
  String get mgsSumPassed => 'Lessons so far';

  @override
  String mgsSumPassedValue(String done, String left) {
    return '$done over, $left still to come';
  }

  @override
  String get mgsSumEmpty => 'No lessons in this view.';

  @override
  String get mgsSumScope => 'Follows the day and the filters on the page.';

  @override
  String get mgsZoneLabel => 'Time zone';

  @override
  String get mgsZoneDisplayOnly => 'Display only: lessons do not move';

  @override
  String mgsNowAt(String time) {
    return 'Now, $time';
  }

  @override
  String get mgsAtCairo => 'Cairo time';

  @override
  String mgsInZone(String zone) {
    return 'In $zone';
  }

  @override
  String get mgsDayStrip => 'Days of the week';

  @override
  String get mgsViewDay => 'Day';

  @override
  String get mgsViewWeek => 'Week';

  @override
  String get mgsViewMonth => 'Month';

  @override
  String get mgsGroupFullShift => 'Full-time';

  @override
  String get mgsGroupPartShift => 'Part-time';

  @override
  String get mgsGroupHourly => 'Hourly';

  @override
  String get mgsGroupUnset => 'No working hours set';

  @override
  String get mgsCategoryFullShift => 'Full shift';

  @override
  String get mgsCategoryPartShift => 'Part shift';

  @override
  String get mgsCategoryHourly => 'Hourly';

  @override
  String get mgsCategoryUnset => 'Not set';

  @override
  String get mgsStatusActive => 'Active';

  @override
  String get mgsStatusTrial => 'Trial';

  @override
  String get mgsStatusPaused => 'Temporarily paused';

  @override
  String get mgsStatusMoved => 'Moved away';

  @override
  String get mgsKindRegular => 'Regular';

  @override
  String get mgsKindMakeup => 'Make-up';

  @override
  String get mgsKindTrial => 'Trial';

  @override
  String get mgsKindGroup => 'Group lesson';

  @override
  String get mgsOutcomeHeld => 'Held';

  @override
  String get mgsOutcomeStudentApology => 'Student apologised';

  @override
  String get mgsOutcomeTeacherApology => 'Teacher apologised';

  @override
  String get mgsOutcomeStudentNoShow => 'Student absent';

  @override
  String get mgsOutcomeTeacherNoShow => 'Teacher absent';

  @override
  String get mgsOutcomeAdminCancelled => 'Cancelled';

  @override
  String get mgsOutcomeRescheduled => 'Moved';

  @override
  String get mgsOutcomeSuspended => 'Paused';

  @override
  String get mgsWeekdayD6 => 'Saturday';

  @override
  String get mgsWeekdayD7 => 'Sunday';

  @override
  String get mgsWeekdayD1 => 'Monday';

  @override
  String get mgsWeekdayD2 => 'Tuesday';

  @override
  String get mgsWeekdayD3 => 'Wednesday';

  @override
  String get mgsWeekdayD4 => 'Thursday';

  @override
  String get mgsWeekdayD5 => 'Friday';

  @override
  String get mgsWeekdayShortD6 => 'Sat';

  @override
  String get mgsWeekdayShortD7 => 'Sun';

  @override
  String get mgsWeekdayShortD1 => 'Mon';

  @override
  String get mgsWeekdayShortD2 => 'Tue';

  @override
  String get mgsWeekdayShortD3 => 'Wed';

  @override
  String get mgsWeekdayShortD4 => 'Thu';

  @override
  String get mgsWeekdayShortD5 => 'Fri';

  @override
  String get mgsZoneCairo => 'Cairo';

  @override
  String get mgsZoneDubai => 'UAE';

  @override
  String get mgsZoneRiyadh => 'Saudi Arabia';

  @override
  String get mgsZoneQatar => 'Qatar';

  @override
  String get mgsZoneLondon => 'UK';

  @override
  String get mgsZoneNewYork => 'US Eastern';

  @override
  String get mgsZoneChicago => 'US Central';

  @override
  String get mgsZoneLosAngeles => 'US Pacific';

  @override
  String mgsLessonsCount(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count lessons',
      one: '1 lesson',
    );
    return '$_temp0';
  }

  @override
  String mgsStudentsCount(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count students',
      one: '1 student',
    );
    return '$_temp0';
  }

  @override
  String get mgaMove => 'Move this lesson only';

  @override
  String mgaMoveTitle(String name) {
    return 'Move: $name';
  }

  @override
  String get mgaMoveHint =>
      'Only this lesson moves; weekly times stay. It is not an apology and counts against nobody.';

  @override
  String get mgaMoveSave => 'Move the lesson';

  @override
  String mgaMoveSummary(String from, String to) {
    return '$from → $to';
  }

  @override
  String get mgaChooseTime => 'Choose a free time.';

  @override
  String get mgaJustTaken =>
      'That time was just taken. The free times were refreshed: pick another.';

  @override
  String get mgaLeaveDayNote => 'The teacher is on leave this day.';

  @override
  String get mgaRefusalStarted =>
      'This lesson has started; it can no longer be moved.';

  @override
  String get mgaRefusalNotMovable =>
      'This lesson cannot be moved (it is closed, cancelled or already moved).';

  @override
  String get mgaRefusalFamilyMoved =>
      'The family has already moved this lesson once.';

  @override
  String get mgaRefusalFamilyLimit =>
      'The family has used this month\'s moves.';

  @override
  String get mgaRefusalTooLate => 'Too close to the start to move.';

  @override
  String get mgaCancelLesson => 'Cancel lesson';

  @override
  String mgaCancelTitle(String name) {
    return 'Cancel the lesson: $name';
  }

  @override
  String get mgaCancelSubmit => 'Cancel the lesson';

  @override
  String get mgaReason => 'Reason';

  @override
  String get mgaReasonRequired => 'Write the reason.';

  @override
  String get mgaTeacherAbsent => 'Teacher absent';

  @override
  String mgaTeacherAbsentTitle(String name) {
    return 'Teacher absent: $name';
  }

  @override
  String get mgaTeacherAbsentSubmit => 'Record the teacher\'s absence';

  @override
  String get mgaNote => 'Note';

  @override
  String get mgaNoteRequired => 'Write a note.';

  @override
  String get mgaMakeup => 'Book the make-up lesson';

  @override
  String get mgaDaysOff => 'Teacher\'s leave';

  @override
  String mgaDaysOffTitle(String name) {
    return 'Leave: $name';
  }

  @override
  String get mgaDaysOffNone => 'No days off are recorded.';

  @override
  String get mgaAddDayOff => 'Add a day off';

  @override
  String get mgaDayOffDay => 'Day';

  @override
  String get mgaDayOffReason => 'Reason (optional)';

  @override
  String get mgaDayOffReturn => 'Return to work';

  @override
  String get mgaPauseStudent => 'Pause student';

  @override
  String get mgaReturnNow => 'Return now';

  @override
  String mgaReturnNowTitle(String name) {
    return 'Return now: $name';
  }

  @override
  String get mgaReturnNowHint =>
      'The pause ends today and the paused lessons from today on are put back. This is recorded in the audit log.';

  @override
  String get mgaMoveTrial => 'Move trial';

  @override
  String get mgaCancelTrial => 'Cancel trial';

  @override
  String mgaCancelTrialTitle(String name) {
    return 'Cancel the trial: $name';
  }

  @override
  String get mgaCancelTrialSubmit => 'Cancel the trial';

  @override
  String mgaEditTrialTitle(String name) {
    return 'Move the trial: $name';
  }

  @override
  String mgaNowBooked(String when) {
    return 'Now booked for $when';
  }

  @override
  String get mgaBookTrial => 'Book a trial';

  @override
  String get mgaStudentName => 'Student name';

  @override
  String get mgaStudentLevel => 'Level (optional)';

  @override
  String get mgaAddStudent => 'Add another student';

  @override
  String get mgaRemoveStudent => 'Remove';

  @override
  String get mgaTeacher => 'Teacher';

  @override
  String get mgaLength => 'Length (minutes)';

  @override
  String get mgaLengthHint => 'From 15 to 120 minutes.';

  @override
  String get mgaMissingStudent => 'Write the student\'s name.';

  @override
  String get mgaMissingTeacher => 'Choose the teacher.';

  @override
  String get mgaMissingLength => 'Enter a length from 15 to 120 minutes.';

  @override
  String get mgaBook => 'Book';

  @override
  String get mgaOtherTime => 'Another time';

  @override
  String get mgaGroupStudents => 'Students in this lesson';

  @override
  String get mgaPresent => 'Present';

  @override
  String get mgaAbsent => 'Absent';

  @override
  String get mgaStudentsHidden =>
      'The list of students is not available to you.';

  @override
  String get mgaPostpone => 'Postpone for the whole group';

  @override
  String get mgaPostponeHint => 'Nobody loses a lesson.';

  @override
  String get mgaSubstitute => 'Substitute teacher';

  @override
  String get mgaSubstitutePick => 'Substitute teacher for this lesson';

  @override
  String get mgaSubstituteConfirm => 'Set the substitute';

  @override
  String get mgaSubstituteSuggested =>
      'Suggested: the subject\'s fixed substitute.';

  @override
  String get mgaSaving => 'Saving…';

  @override
  String get mgaClose => 'Close';

  @override
  String get mgaNoTeachersToPick => 'No teachers to choose from.';

  @override
  String get smTitle => 'Student';

  @override
  String get smStudentsTitle => 'Students';

  @override
  String get smTabOverview => 'Overview';

  @override
  String get smTabSubscription => 'Subscription';

  @override
  String get smTabSchedule => 'Weekly times';

  @override
  String get smTabFamily => 'Family';

  @override
  String smLineIn(String family) {
    return 'Student in the $family family';
  }

  @override
  String smTaughtBy(String name) {
    return 'taught by $name';
  }

  @override
  String get smNoTeacherYet => 'No teacher yet';

  @override
  String get smNoSchedule => 'No regular times yet';

  @override
  String get smNextLesson => 'Next lesson';

  @override
  String get smLessonsLeft => 'Lessons left';

  @override
  String get smLessonsBought => 'Lessons bought';

  @override
  String get smLessonsUsed => 'Lessons used';

  @override
  String get smCalloutLocked => 'Subscription locked';

  @override
  String get smCalloutGrace => 'Lessons on grace';

  @override
  String get smSeeSubscription => 'See the subscription';

  @override
  String get smSeeSchedule => 'See the weekly times';

  @override
  String get smAttention => 'Needs attention';

  @override
  String get smCalm => 'Nothing waits on this student.';

  @override
  String get smInfo => 'About the student';

  @override
  String get smBirthDate => 'Date of birth';

  @override
  String get smJoinedOn => 'Joined Jawwid';

  @override
  String get smJoinedNote => 'Nobody has entered the joining day.';

  @override
  String get smParents => 'Parents';

  @override
  String get smParentsHint =>
      'Each opens the family file, which decides by its own rule.';

  @override
  String get smReasonBalance => 'The lessons bought are used up';

  @override
  String get smReasonOverdue => 'An instalment is overdue';

  @override
  String smOverdueRow(String label, String day) {
    return '$label, due $day';
  }

  @override
  String smGraceLeft(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count grace lessons left',
      one: '1 grace lesson left',
    );
    return '$_temp0';
  }

  @override
  String get smLedger => 'Subscriptions';

  @override
  String get smExceptions => 'Exceptions';

  @override
  String get smVoided => 'Voided';

  @override
  String get smActiveNow => 'In force';

  @override
  String smSubLessons(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count lessons',
      one: '1 lesson',
    );
    return '$_temp0';
  }

  @override
  String smStartsOn(String day) {
    return 'from $day';
  }

  @override
  String smUntil(String day) {
    return 'until $day';
  }

  @override
  String get smNotEnforced =>
      'The lock is not enforced yet; the state is shown for information.';

  @override
  String get smOnHold => 'Lessons are on hold.';

  @override
  String get smNoSubscription =>
      'The server sends no subscription for this student to you.';

  @override
  String get smTimesWaiting =>
      'Times asked for at registration, not yet regular';

  @override
  String smFamilyClock(String time) {
    return 'Family: $time';
  }

  @override
  String smNextOn(String when) {
    return 'next: $when';
  }

  @override
  String get smSearch => 'Search by student or family name';

  @override
  String get smAll => 'All';

  @override
  String get smActive => 'Active';

  @override
  String get smPaused => 'Paused';

  @override
  String get smStopped => 'Stopped for good';

  @override
  String get smStatus => 'Status';

  @override
  String get smTeacherFilter => 'Teacher';

  @override
  String get smAllTeachers => 'All teachers';

  @override
  String get smNoTeacherFilter => 'No teacher yet';

  @override
  String get smSupervisorFilter => 'Supervisor';

  @override
  String get smAllSupervisors => 'All supervisors';

  @override
  String get smNoSupervisor => 'No supervisor';

  @override
  String get smNoTeacher => 'No teacher';

  @override
  String smBackOn(String day) {
    return 'back $day';
  }

  @override
  String get smNone => 'No students match.';

  @override
  String get smNoneHint => 'Clear the search or a filter to widen the list.';

  @override
  String smTotal(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count students',
      one: '1 student',
    );
    return '$_temp0';
  }

  @override
  String smWeekly(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count weekly times',
      one: '1 weekly time',
    );
    return '$_temp0';
  }

  @override
  String get smNoWeekly => 'No weekly times yet';

  @override
  String get smLoadMore => 'Show more';

  @override
  String get smFilters => 'Filters';

  @override
  String get smChangeTeacher => 'Change teacher';

  @override
  String get smPause => 'Pause student';

  @override
  String get smReturnNow => 'Return now';

  @override
  String smPausedNow(String date) {
    return 'Paused until $date';
  }

  @override
  String smReturnTitle(String name) {
    return 'Return now: $name';
  }

  @override
  String get smReturnHint => 'The pause ends today and the lessons resume.';

  @override
  String get smEditDates => 'Edit dates';

  @override
  String get smClear => 'Clear';

  @override
  String get smJoinedFuture => 'The joining day cannot be in the future.';

  @override
  String get smBirthFuture => 'The date of birth cannot be in the future.';

  @override
  String get smSave => 'Save';

  @override
  String get smSaving => 'Saving…';

  @override
  String get smConfirm => 'Confirm';

  @override
  String get smRequired => 'Required.';

  @override
  String get smReason => 'Reason';

  @override
  String get smLessons => 'Lessons';

  @override
  String get smInvalidLessons => 'A whole number from 1 to 1000.';

  @override
  String get smPlanMonths => 'Plan (months)';

  @override
  String get smStartsOnField => 'Starts on';

  @override
  String get smAddSubscription => 'Add subscription';

  @override
  String get smAddSubscriptionHint =>
      'For lessons with no payment behind them. The server checks the date window.';

  @override
  String get smVoid => 'Void';

  @override
  String get smVoidTitle => 'Void this subscription';

  @override
  String get smGrantException => 'Grant exception';

  @override
  String get smRevoke => 'Revoke';

  @override
  String get smRevokeTitle => 'Revoke this exception';

  @override
  String get smKindLabel => 'Lets the student go on past';

  @override
  String get smKindBalance => 'Lessons used up';

  @override
  String get smKindOverdue => 'An overdue instalment';

  @override
  String get smKindBoth => 'Both';

  @override
  String get smValidUntil => 'Valid until';

  @override
  String get smExtraLessons => 'Grant exceptional lessons';

  @override
  String get smExtraLessonsInvalid => 'A whole number from 1 to 100.';

  @override
  String get smNoLedger => 'No subscription recorded yet.';

  @override
  String get smNoExceptions => 'No exceptions.';

  @override
  String get smRevoked => 'Revoked';

  @override
  String get smEnded => 'Ended';

  @override
  String smBy(String name) {
    return 'by $name';
  }

  @override
  String smPlanOf(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count months',
      one: '1 month',
    );
    return '$_temp0';
  }

  @override
  String get smSubjects => 'Subjects';

  @override
  String get smPrimary => 'Main';

  @override
  String get smPkgOpen => 'Package open';

  @override
  String get smPkgClosed => 'Package finished';

  @override
  String get smPkgNone => 'No package';

  @override
  String get smSubjectTeacher => 'Teacher';

  @override
  String get smSubjectPackage => 'Package';

  @override
  String smPackageCounter(String used, String included, String left) {
    return '$used of $included, $left left';
  }

  @override
  String smExtrasLeft(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count exceptional lessons left',
      one: '1 exceptional lesson left',
    );
    return '$_temp0';
  }

  @override
  String get smAddPackage => 'Add package';

  @override
  String get smSubjectChange => 'Change teacher or supervisor';

  @override
  String get smSetTimes => 'Set the times';

  @override
  String get smSubjectNoTimesYet =>
      'This subject has no weekly times yet. Add them with the package.';

  @override
  String get smSubjectTimes => 'Weekly times';

  @override
  String get smSubjectTimesHint =>
      'The lessons, the group and the teacher\'s reports follow these days and hours. A package is not saved without at least one.';

  @override
  String get smAddSubject => 'Add a subject';

  @override
  String get smAddSubjectHint =>
      'A subject has its own course, teacher, package and lessons. No commission is made on an added subject.';

  @override
  String get smSubjectCourse => 'Course';

  @override
  String get smChoose => 'Choose…';

  @override
  String get smSubjectSameChat =>
      'Use the student\'s current chat (same teacher)';

  @override
  String get smSubjectSameChatHint =>
      'Only for the student\'s own teacher. Otherwise the subject gets its own chat.';

  @override
  String get smNoCourse => 'No course';

  @override
  String get smCarriedTitle => 'Current package';

  @override
  String get smCarriedTotal => 'Total lessons';

  @override
  String get smCarriedCompleted => 'Completed lessons';

  @override
  String get smCarriedRemaining => 'Remaining';

  @override
  String get smPackageActive => 'Active';

  @override
  String get smPackageUsedUp => 'Used up';

  @override
  String smEnteredBy(String name) {
    return 'Entered by $name';
  }

  @override
  String get smEnterPackage => 'Enter the package';

  @override
  String get smCorrect => 'Correct';

  @override
  String get smCorrectTitle => 'Correct the package';

  @override
  String get smCorrectHint =>
      'The entered package is removed with a reason; then enter it again.';

  @override
  String get smRemove => 'Remove';

  @override
  String get smNoPackage => 'No package entered';

  @override
  String get smOverConfirm => 'Confirm completed lessons above the total';

  @override
  String smWalkPosition(String at, String of) {
    return '$at of $of';
  }

  @override
  String get smWalkPrev => 'Previous student';

  @override
  String get smWalkNext => 'Next student';

  @override
  String get pdTabReceipts => 'Receipts';

  @override
  String get pdTabInstalments => 'Instalments';

  @override
  String get pdTabFamilies => 'Families';

  @override
  String get pdReceiptsEmpty => 'No receipts are waiting.';

  @override
  String get pdReceiptsEmptyDecided => 'Nothing here yet.';

  @override
  String get pdInstalmentsEmpty => 'No instalments in this list.';

  @override
  String get pdDecideOnly => 'Only payment recorders decide receipts.';

  @override
  String get pdApprove => 'Approve';

  @override
  String get pdReject => 'Reject';

  @override
  String get pdAmountSent => 'Amount the parent says they sent';

  @override
  String pdTransferredOn(String date) {
    return 'Transferred on $date';
  }

  @override
  String get pdForWhat => 'Paying for';

  @override
  String get pdUploadedAt => 'Sent';

  @override
  String pdUploadedBy(String name) {
    return 'By $name';
  }

  @override
  String pdReviewedBy(String status, String name) {
    return '$status by $name';
  }

  @override
  String get pdNote => 'The parent wrote';

  @override
  String get pdHasNote => 'Has a note';

  @override
  String get pdRejectReason => 'Reason given';

  @override
  String get pdOpenFile => 'Open the receipt file';

  @override
  String get pdFileFailed => 'The file could not be opened.';

  @override
  String get pdOpenFamily => 'Open the family payments';

  @override
  String pdApproveTitle(String label) {
    return 'Approve $label';
  }

  @override
  String get pdApproveHint =>
      'Approving records the payment on the family. Change the amount or the day only if the money arrived differently.';

  @override
  String get pdCorrectedAmount => 'Amount received (optional)';

  @override
  String get pdInvalidAmount => 'Write a valid amount.';

  @override
  String get pdPaidOn => 'Arrived on';

  @override
  String pdRejectTitle(String label) {
    return 'Reject $label';
  }

  @override
  String get pdRejectHint => 'The parent reads this reason.';

  @override
  String get pdApprovedDone => 'The receipt was approved.';

  @override
  String get pdRejectedDone => 'The receipt was rejected.';

  @override
  String get pdFilterMine => 'Mine';

  @override
  String get pdFilterAll => 'All';

  @override
  String get pdFilterNone => 'No supervisor';

  @override
  String pdDueOn(String date) {
    return 'Due $date';
  }

  @override
  String pdDaysLate(int days) {
    String _temp0 = intl.Intl.pluralLogic(
      days,
      locale: localeName,
      other: '$days days late',
      one: '1 day late',
    );
    return '$_temp0';
  }

  @override
  String pdSupervisorLine(String name) {
    return 'Supervisor: $name';
  }

  @override
  String pdFilterCount(String label, int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$label ($count)',
    );
    return '$_temp0';
  }

  @override
  String get apNewTeachersTitle => 'New teachers';

  @override
  String get apNewStaffTitle => 'New staff';

  @override
  String get apSearchHint => 'Search by name, e-mail or phone';

  @override
  String get apFilterAll => 'All';

  @override
  String get apEmpty => 'No applicants here.';

  @override
  String get apNotAvailableTitle => 'Not available';

  @override
  String get apNotAvailableBody => 'This account does not see applicants.';

  @override
  String get apStageReceived => 'Waiting for review';

  @override
  String get apStagePracticalTask => 'Practical task';

  @override
  String get apStageFirstInterview => 'First interview';

  @override
  String get apStageSecondInterview => 'Second interview';

  @override
  String get apStageTraining => 'In training';

  @override
  String get apStageManagementMeeting => 'Management meeting';

  @override
  String get apStageProbation => 'On probation';

  @override
  String get apStageContract => 'Contract';

  @override
  String get apStageRejected => 'Not accepted';

  @override
  String apAppliedOn(String date) {
    return 'Applied $date';
  }

  @override
  String apInterviewOn(String when) {
    return 'Interview: $when';
  }

  @override
  String get apSectionActions => 'Next step';

  @override
  String get apSectionContact => 'Contact';

  @override
  String get apSectionForm => 'Application form';

  @override
  String get apSectionVideo => 'Video and recordings';

  @override
  String get apSectionTask => 'Practical task';

  @override
  String get apSectionEvaluation => 'Opinion and training evaluation';

  @override
  String get apSectionMeeting => 'Management meeting';

  @override
  String get apSectionNotes => 'Internal notes';

  @override
  String get apSectionHistory => 'History';

  @override
  String get apNoActions => 'Nothing for you to do at this stage.';

  @override
  String apMoveTitle(String stage) {
    return 'Move to: $stage';
  }

  @override
  String get apRejectTitle => 'Reject application';

  @override
  String get apConfirmMove => 'Move';

  @override
  String get apConfirmReject => 'Reject';

  @override
  String get apInterviewDate => 'Interview date and time';

  @override
  String get apPickDate => 'Choose the day';

  @override
  String get apPickTime => 'Choose the time';

  @override
  String get apTimeZone => 'Time zone';

  @override
  String get apZoneCairo => 'Cairo';

  @override
  String get apZoneRiyadh => 'Riyadh';

  @override
  String get apZoneDubai => 'Dubai';

  @override
  String get apZoneKuwait => 'Kuwait';

  @override
  String get apZoneDoha => 'Doha';

  @override
  String get apZoneLondon => 'London';

  @override
  String get apMeetingLink => 'Meeting link (optional)';

  @override
  String get apNeedDate => 'Choose the interview day and time first.';

  @override
  String get apVisibleReason => 'Reason shown to the applicant (optional)';

  @override
  String get apInternalReason => 'Internal reason, management only (optional)';

  @override
  String get apDisableQuestion =>
      'Also disable the account this applicant already has?';

  @override
  String get apDisableYes => 'Yes, disable it';

  @override
  String get apDisableNo => 'No, keep it';

  @override
  String get apNeedDisableChoice => 'Choose whether to disable the account.';

  @override
  String get apSendByEmail => 'Send the stage message by e-mail';

  @override
  String get apMailOff =>
      'E-mail sending is not set up. Send the message by WhatsApp.';

  @override
  String get apWillCreateAccount =>
      'An account is made for this applicant in this step.';

  @override
  String get apTaskDue => 'Deadline for the practical task';

  @override
  String get apNeedTaskDue => 'Choose the deadline for the practical task.';

  @override
  String apTasksWillSend(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count saved tasks will be sent.',
      one: '1 saved task will be sent.',
      zero: 'No task is saved for this job. Add it on the web.',
    );
    return '$_temp0';
  }

  @override
  String apMoved(String stage) {
    return 'Moved to: $stage';
  }

  @override
  String get apEmailSent => 'The e-mail was sent.';

  @override
  String get apEmailNotSent => 'The e-mail was not sent. Use WhatsApp.';

  @override
  String get apChangeInterview => 'Change the interview time';

  @override
  String get apInterviewSaved => 'The interview time was saved.';

  @override
  String get apFileOpen => 'Open';

  @override
  String get apFileFailed => 'Could not open the file.';

  @override
  String get apLinkOpen => 'Open link';

  @override
  String get apYes => 'Yes';

  @override
  String get apNo => 'No';

  @override
  String get apNoAnswer => 'No answer';

  @override
  String get apNothingHere => 'Nothing here.';

  @override
  String get apNoteHint => 'Internal note (the applicant never sees it)';

  @override
  String get apAddNote => 'Add note';

  @override
  String get apNoNotes => 'No notes yet.';

  @override
  String get apOpinion => 'Manager\'s opinion';

  @override
  String get apTrainingRating => 'Training rating';

  @override
  String apRatingOutOf(String n) {
    return '$n of 5';
  }

  @override
  String get apTrainingNote => 'Training note';

  @override
  String get apEvaluationHint =>
      'The super admin reads these before the management meeting.';

  @override
  String apMeetingHeldBy(String name) {
    return 'Held by: $name';
  }

  @override
  String get apMeetingOwner => 'the super admin';

  @override
  String get apMeetingAssign => 'Hand the meeting to someone else';

  @override
  String get apMeetingNote => 'Meeting note';

  @override
  String apTaskDueAt(String when) {
    return 'Deadline: $when';
  }

  @override
  String get apTaskNotYet => 'Not submitted yet.';

  @override
  String apTaskSubmitted(String when) {
    return 'Submitted $when';
  }

  @override
  String get apTaskLate => 'after the deadline';

  @override
  String get apTaskEdited => 'Edited for this applicant';

  @override
  String get apRejectedVisible => 'Reason shown to the applicant';

  @override
  String get apRejectedInternal => 'Internal reason (management only)';

  @override
  String apHistoryMoved(String from, String to) {
    return 'From $from to $to';
  }

  @override
  String apBy(String name) {
    return 'by $name';
  }

  @override
  String get apWhatsapp => 'WhatsApp';

  @override
  String get apEmail => 'E-mail';

  @override
  String get apCountry => 'Country';

  @override
  String get apMeetingLinkOpen => 'Open the meeting link';

  @override
  String get apLoadFailed => 'Could not load. Try again.';

  @override
  String get apFirstLoginTitle => 'New teacher\'s sign-in details';

  @override
  String get apFirstLoginHint =>
      'Give these to the teacher now. The code is shown only once.';

  @override
  String get apSignInLabel => 'Username';

  @override
  String get apCodeLabel => 'First-login code';

  @override
  String apCodeValidUntil(String when) {
    return 'Valid until $when';
  }

  @override
  String get apCodeEmailed => 'It was also sent by e-mail.';

  @override
  String get apCodeNotEmailed => 'It was not sent by e-mail.';

  @override
  String get apCodeAlreadyIssued =>
      'A code was already issued. Ask the Teachers manager if it is lost.';

  @override
  String get apCodeAskManager =>
      'The code is not shown to you. Ask the Teachers manager if it did not arrive by e-mail.';

  @override
  String get apDone => 'Done';

  @override
  String get acPeople => 'People and departments';

  @override
  String get acPeopleBody => 'Staff, teachers and the departments';

  @override
  String get acSupervisorMonthBody => 'Money and students for each supervisor';

  @override
  String get acNewTeachers => 'New teachers';

  @override
  String get acNewTeachersBody => 'Applicants for teaching';

  @override
  String get acNewStaff => 'New staff';

  @override
  String get acNewStaffBody => 'Applicants for staff jobs';

  @override
  String get acFinance => 'Finance';

  @override
  String get acMoneyIn => 'Money in';

  @override
  String get acExpenses => 'Total expenses';

  @override
  String get acMonthResult => 'Month result';

  @override
  String acMoneyInCount(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count payments',
      one: '1 payment',
    );
    return '$_temp0';
  }

  @override
  String acExpensesCount(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count expenses',
      one: '1 expense',
    );
    return '$_temp0';
  }

  @override
  String get acWebOnlyNote =>
      'Recording expenses and closing the month are done on the web.';

  @override
  String get acBooksNotStarted =>
      'The books have not started yet, so this month has no figures.';

  @override
  String get acBeforeBooks =>
      'This month is before the books started, so it has no figures.';

  @override
  String get acLocked => 'Month closed';

  @override
  String get acProfit => 'Surplus';

  @override
  String get acLoss => 'Loss';

  @override
  String get acResult => 'Result (in minus out)';

  @override
  String get acByDepartment => 'By department';

  @override
  String get acTotal => 'Total';

  @override
  String get acSalaries => 'Salaries';

  @override
  String get acAds => 'Ads';

  @override
  String get acTools => 'Tools';

  @override
  String get acOtherExpenses => 'Other expenses';

  @override
  String get acSales => 'Sales';

  @override
  String get acOperations => 'Operations';

  @override
  String get acCostPerStudent => 'Cost of a new student';

  @override
  String get acNoNewStudents => 'No new students this month';

  @override
  String get acNoRows => 'Nothing recorded in this month.';

  @override
  String get acVoided => 'Voided';

  @override
  String get acReversed => 'Reversed';

  @override
  String get acMethodCard => 'Card';

  @override
  String get acMethodBank => 'Bank transfer';

  @override
  String get acMethodCash => 'Cash';

  @override
  String get acMethodInvoice => 'Invoice';

  @override
  String get acKindAds => 'Ads';

  @override
  String get acKindReversal => 'Reversal';

  @override
  String get acFinanceFailed => 'Could not load this figure.';

  @override
  String get svmTitle => 'Supervisor month';

  @override
  String get svmIntro =>
      'Money and students per supervisor, for one month. Numbers only: payroll, commission and bonuses are not changed here.';

  @override
  String get svmUnavailable => 'The supervisor month is not available to you.';

  @override
  String get svmTotalAll => 'Total of all supervisors';

  @override
  String get svmTotalEgp => 'Total (EGP)';

  @override
  String get svmAsPaid => 'As paid';

  @override
  String get svmRateLabel => 'Dollar rate of the month';

  @override
  String svmRateValue(String rate) {
    return '1 USD = $rate EGP';
  }

  @override
  String get svmNoRate =>
      'No dollar rate for this month yet: the total in EGP cannot be shown, so each currency is shown as paid.';

  @override
  String get svmEmpty => 'No supervisor has money or students in this month.';

  @override
  String get svmNew => 'New';

  @override
  String get svmRenewal => 'Renewal';

  @override
  String get svmReturning => 'Returning';

  @override
  String get svmAdded => 'Added subject';

  @override
  String svmOpenSupervisor(String name) {
    return 'Open $name';
  }

  @override
  String svmFamilies(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count families',
      one: '1 family',
    );
    return '$_temp0';
  }

  @override
  String svmStudents(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count students',
      one: '1 student',
    );
    return '$_temp0';
  }

  @override
  String get svmStudentLabel => 'Student';

  @override
  String get svmByType => 'By type';

  @override
  String get svmType => 'Type';

  @override
  String get svmMoney => 'Money';

  @override
  String get svmBySubject => 'By subject and length';

  @override
  String get svmSubject => 'Subject';

  @override
  String get svmUnknownSubject => 'Not set';

  @override
  String get svmLength => 'Length';

  @override
  String get svmM1 => '1 month';

  @override
  String get svmM2 => '2 months';

  @override
  String get svmM3 => '3 months';

  @override
  String get svmM6 => '6 months';

  @override
  String get svmM12 => 'A year';

  @override
  String get svmMOther => 'Other';

  @override
  String svmLessonsCount(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count lessons',
      one: '1 lesson',
    );
    return '$_temp0';
  }

  @override
  String get svmInstalments => 'Instalments';

  @override
  String get svmCollected => 'Collected this month (part of the total)';

  @override
  String get svmOverdue => 'Overdue (due and not collected)';

  @override
  String svmDueOn(String date) {
    return 'Due on $date';
  }

  @override
  String get svmNothingOverdue => 'Nothing is overdue.';

  @override
  String get svmAddedSection => 'Added subjects';

  @override
  String get svmCommission => 'With commission';

  @override
  String get svmNoCommission => 'Without commission';

  @override
  String get svmCommissionUnknown => 'Length not recorded';

  @override
  String get svmEveryStudent => 'Every student, by name';

  @override
  String get svmFromEarlier => 'Instalment of an earlier month';

  @override
  String get svmInstalmentTag => 'Instalment';

  @override
  String get svmUndecided => 'Needs a decision';

  @override
  String get svmUndecidedNote =>
      'Money nobody can be credited with for certain. It is in the page total, and it is never guessed.';

  @override
  String get svmReasonNoSupervisor => 'No supervisor was recorded with it';

  @override
  String get svmReasonNewOrMoved =>
      'Cannot tell if new or moved from the old system';

  @override
  String get svmReasonStripe => 'A card charge with no student behind it';

  @override
  String svmRecordedSupervisor(String name) {
    return 'Recorded supervisor: $name';
  }

  @override
  String get acNotAvailable => 'This is not available to you.';

  @override
  String get mgsHeaderFold => 'Hide the schedule controls';

  @override
  String get mgsHeaderOpen => 'Show the schedule controls';

  @override
  String get mgsSearchClear => 'Clear the search';
}
