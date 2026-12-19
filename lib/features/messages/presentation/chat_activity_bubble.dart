import 'package:flutter/material.dart';

import '../../../core/realtime/chat_signal.dart';
import '../../../design/tokens.dart';
import '../../../l10n/app_localizations.dart';
import '../application/chat_activity.dart';

/// WhatsApp-style "someone is typing / recording" at the bottom of the message list: an
/// incoming-looking bubble with three bouncing dots (typing) or a mic and "بيسجّل…" (recording).
/// In a group the person's name sits above it ([showName]); in a chat of two it does not.
class ChatActivityBubble extends StatelessWidget {
  const ChatActivityBubble({super.key, required this.summary, required this.showName});

  final ChatActivitySummary summary;
  final bool showName;

  /// "Omar" / "Omar, Noura" / "Omar +2".
  static String namesLabel(List<String> names) {
    if (names.length <= 2) return names.join('، ');
    return '${names.first} +${names.length - 1}';
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final tokens = JawwidTokens.of(context);
    final recording = summary.activity == ChatActivity.recording;
    final label = recording ? l10n.chatRecordingBubble : l10n.chatTypingBubbleLabel;
    return Semantics(
      container: true,
      label: showName ? '${namesLabel(summary.names)}: $label' : label,
      excludeSemantics: true,
      child: Padding(
        key: const ValueKey('chat-activity-bubble'),
        padding: const EdgeInsetsDirectional.only(start: Spacing.spacing3, end: Spacing.spacing3, top: 2, bottom: 4),
        child: Align(
          alignment: AlignmentDirectional.centerStart,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisSize: MainAxisSize.min,
            children: [
              if (showName)
                Padding(
                  padding: const EdgeInsetsDirectional.only(start: 6, bottom: 2),
                  child: Text(
                    namesLabel(summary.names),
                    key: const ValueKey('chat-activity-name'),
                    style: Theme.of(context).textTheme.labelSmall?.copyWith(color: tokens.colorTextSecondary),
                  ),
                ),
              DecoratedBox(
                decoration: BoxDecoration(
                  color: tokens.colorMessageIncomingBg,
                  borderRadius: const BorderRadiusDirectional.only(
                    topStart: Radii.radiusBubbleTail,
                    topEnd: Radius.circular(16),
                    bottomStart: Radius.circular(16),
                    bottomEnd: Radius.circular(16),
                  ),
                ),
                child: Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                  child: recording
                      ? Row(
                          key: const ValueKey('chat-activity-recording'),
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Icon(Icons.mic, size: 18, color: tokens.colorMessageIncomingText),
                            const SizedBox(width: 6),
                            Text(
                              l10n.chatRecordingBubble,
                              style: Theme.of(context)
                                  .textTheme
                                  .bodyMedium
                                  ?.copyWith(color: tokens.colorMessageIncomingText),
                            ),
                          ],
                        )
                      : _Dots(key: const ValueKey('chat-activity-dots'), color: tokens.colorTextSecondary),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// Three dots that rise and fall one after the other.
class _Dots extends StatefulWidget {
  const _Dots({super.key, required this.color});

  final Color color;

  @override
  State<_Dots> createState() => _DotsState();
}

class _DotsState extends State<_Dots> with SingleTickerProviderStateMixin {
  late final AnimationController _c = AnimationController(vsync: this, duration: const Duration(milliseconds: 1200))
    ..repeat();

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return AnimatedBuilder(
      animation: _c,
      builder: (context, _) => Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          for (var i = 0; i < 3; i++)
            Padding(
              padding: EdgeInsetsDirectional.only(start: i == 0 ? 0 : 4),
              child: Transform.translate(
                offset: Offset(0, -4 * _lift((_c.value - i * 0.15) % 1.0)),
                child: Container(
                  width: 7,
                  height: 7,
                  decoration: BoxDecoration(color: widget.color.withValues(alpha: 0.5 + 0.5 * _lift((_c.value - i * 0.15) % 1.0)), shape: BoxShape.circle),
                ),
              ),
            ),
        ],
      ),
    );
  }

  /// 0..1..0 over the first half of the cycle, resting for the second.
  static double _lift(double t) => t < 0.5 ? (1 - (t * 4 - 1).abs()) : 0;
}
