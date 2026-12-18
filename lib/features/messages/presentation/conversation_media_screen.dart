import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart' show DateFormat;

import '../../../app/providers.dart';
import '../../../app/router.dart';
import '../../../core/errors/app_error.dart';
import '../../../core/errors/error_presenter.dart';
import '../../../core/media/local_image.dart';
import '../../../design/tokens.dart';
import '../../../design/widgets/state_views.dart';
import '../../../l10n/app_localizations.dart';
import '../../../shared/models/message.dart';
import '../../../shared/utils/byte_size_format.dart';
import '../../../shared/utils/relative_time.dart';
import '../../../shared/utils/text_direction.dart';
import '../data/message_search_repository.dart';
import 'chat_video_screen.dart';
import 'media_viewer.dart';

/// Media, files and links of one conversation, grouped by month, newest first.
///
/// Reached from Conversation Info (§29 -- secondary navigation, never a section of the app).
///
/// Each tab is the server's own filtered message search (`kind` = media, files, voice,
/// links; no text), so it lists what this viewer is allowed to read -- held, deleted and
/// "deleted for me" messages never appear -- and it pages back through the whole history,
/// not only what the chat screen has loaded. A tap on the message icon opens the chat at
/// that message.
class ConversationMediaScreen extends StatelessWidget {
  const ConversationMediaScreen({super.key, required this.conversationId});

  final String conversationId;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    return DefaultTabController(
      length: 4,
      child: Scaffold(
        appBar: AppBar(
          title: Text(l10n.mediaAndFilesTitle),
          bottom: TabBar(
            isScrollable: true,
            tabs: [
              Tab(text: l10n.mediaMediaTab),
              Tab(text: l10n.mediaFilesTab),
              Tab(text: l10n.mediaVoiceTab),
              Tab(text: l10n.mediaLinksTab),
            ],
          ),
        ),
        body: TabBarView(
          children: [
            for (final kind in SearchKind.values) _KindTab(conversationId: conversationId, kind: kind),
          ],
        ),
      ),
    );
  }
}

/// One shared item: an attachment (or, for a link, a URL) and the message that carried it.
class SharedItem {
  const SharedItem({required this.message, this.attachment, this.url});

  final Message message;
  final Attachment? attachment;
  final String? url;
}

/// The items one [kind] tab shows for these messages, in the order given.
List<SharedItem> sharedItemsOf(SearchKind kind, Iterable<Message> messages) {
  final items = <SharedItem>[];
  for (final message in messages) {
    if (message.isDeleted) continue;
    switch (kind) {
      case SearchKind.media:
        for (final a in message.attachments) {
          if (a.kind == MessageKind.image || a.kind == MessageKind.video) items.add(SharedItem(message: message, attachment: a));
        }
      case SearchKind.files:
        for (final a in message.attachments) {
          if (a.kind == MessageKind.file) items.add(SharedItem(message: message, attachment: a));
        }
      case SearchKind.voice:
        for (final a in message.attachments) {
          if (a.kind == MessageKind.voice) items.add(SharedItem(message: message, attachment: a));
        }
      case SearchKind.links:
        for (final url in linksIn(message.body)) {
          items.add(SharedItem(message: message, url: url));
        }
    }
  }
  return items;
}

final _linkPattern = RegExp(r'(?:https?://|www\.)[^\s<>"]+', caseSensitive: false);

/// The links in a message text, trailing punctuation removed; a bare `www.` link gets https://.
List<String> linksIn(String body) => [
      for (final m in _linkPattern.allMatches(body))
        () {
          final raw = m.group(0)!.replaceAll(RegExp(r'[).,;:!?،؛]+$'), '');
          return raw.toLowerCase().startsWith('www.') ? 'https://$raw' : raw;
        }(),
    ];

/// Items grouped by the calendar month of their message, in the order they came.
List<({DateTime month, List<SharedItem> items})> groupByMonth(List<SharedItem> items) {
  final groups = <({DateTime month, List<SharedItem> items})>[];
  for (final item in items) {
    final at = item.message.createdAt.toLocal();
    final month = DateTime(at.year, at.month);
    if (groups.isEmpty || groups.last.month != month) {
      groups.add((month: month, items: <SharedItem>[]));
    }
    groups.last.items.add(item);
  }
  return groups;
}

class _KindTab extends ConsumerStatefulWidget {
  const _KindTab({required this.conversationId, required this.kind});

  final String conversationId;
  final SearchKind kind;

  @override
  ConsumerState<_KindTab> createState() => _KindTabState();
}

class _KindTabState extends ConsumerState<_KindTab> with AutomaticKeepAliveClientMixin {
  final _messages = <Message>[];
  String? _next;
  bool _loading = true;
  bool _more = false;
  Object? _error;

  @override
  bool get wantKeepAlive => true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final page = await ref
          .read(messageSearchRepositoryProvider)
          .searchIn(widget.conversationId, '', kind: widget.kind, before: _next);
      if (!mounted) return;
      setState(() {
        _messages.addAll(page.hits);
        _next = page.nextBefore;
        _more = page.nextBefore != null;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e;
        _loading = false;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    super.build(context);
    final l10n = L10n.of(context);
    final items = sharedItemsOf(widget.kind, _messages);

    if (_error != null && items.isEmpty) {
      final message = ErrorPresenter.present((_error is AppError ? _error! as AppError : const AppError(AppErrorKind.unknown)), l10n);
      return JawwidErrorView(
        title: message.title,
        body: message.body,
        retryLabel: l10n.retryAction,
        onRetry: _load,
      );
    }
    if (_loading && items.isEmpty) return JawwidLoadingView(label: l10n.mediaAndFilesTitle);
    if (items.isEmpty && !_more) {
      return ListView(children: [
        const SizedBox(height: Spacing.spacing9),
        JawwidEmptyView(icon: Icons.photo_library_outlined, title: l10n.mediaEmpty, body: l10n.mediaEmptyBody),
      ]);
    }

    final locale = Localizations.localeOf(context).toLanguageTag();
    final groups = groupByMonth(items);
    final photos = widget.kind == SearchKind.media
        ? [for (final i in items) if (i.attachment!.kind == MessageKind.image) i.attachment!]
        : const <Attachment>[];

    return CustomScrollView(
      slivers: [
        for (final group in groups) ...[
          SliverToBoxAdapter(
            child: Padding(
              padding: const EdgeInsetsDirectional.fromSTEB(Spacing.spacing5, Spacing.spacing5, Spacing.spacing5, Spacing.spacing2),
              child: Text(
                DateFormat.yMMMM(locale).format(group.month),
                key: ValueKey('media-month-${group.month.year}-${group.month.month}'),
                style: Theme.of(context).textTheme.titleSmall,
              ),
            ),
          ),
          if (widget.kind == SearchKind.media)
            SliverPadding(
              padding: const EdgeInsets.symmetric(horizontal: Spacing.spacing2),
              sliver: SliverGrid.builder(
                gridDelegate: const SliverGridDelegateWithMaxCrossAxisExtent(
                  maxCrossAxisExtent: 140,
                  mainAxisSpacing: Spacing.spacing2,
                  crossAxisSpacing: Spacing.spacing2,
                ),
                itemCount: group.items.length,
                itemBuilder: (context, index) {
                  final item = group.items[index];
                  final attachment = item.attachment!;
                  return InkWell(
                    onTap: () {
                      final url = attachment.url;
                      if (attachment.kind == MessageKind.video) {
                        if (url != null) showChatVideo(context, url: url, title: attachment.fileName);
                      } else {
                        showMediaViewer(
                          context,
                          photos: photos,
                          initialIndex: photos.indexWhere((p) => p.id == attachment.id).clamp(0, photos.length - 1),
                          takenAt: item.message.createdAt,
                        );
                      }
                    },
                    child: ClipRRect(
                      borderRadius: Radii.card,
                      child: Stack(
                        fit: StackFit.expand,
                        children: [
                          _Thumbnail(attachment: attachment),
                          if (attachment.kind == MessageKind.video)
                            Center(
                              child: DecoratedBox(
                                decoration: BoxDecoration(
                                  shape: BoxShape.circle,
                                  color: JawwidTokens.of(context).colorTextPrimary.withValues(alpha: 0.6),
                                ),
                                child: Icon(Icons.play_arrow, color: JawwidTokens.of(context).colorTextInverse, size: 28),
                              ),
                            ),
                        ],
                      ),
                    ),
                  );
                },
              ),
            )
          else
            SliverList.separated(
              itemCount: group.items.length,
              separatorBuilder: (context, index) => const Divider(height: 1),
              itemBuilder: (context, index) => _ItemTile(
                item: group.items[index],
                kind: widget.kind,
                locale: locale,
                conversationId: widget.conversationId,
              ),
            ),
        ],
        SliverToBoxAdapter(
          child: !_more
              ? const SizedBox(height: Spacing.spacing7)
              : Padding(
                  padding: const EdgeInsets.all(Spacing.spacing5),
                  child: Center(
                    child: _loading
                        ? const SizedBox.square(dimension: 20, child: CircularProgressIndicator(strokeWidth: 2))
                        : TextButton(onPressed: _load, child: Text(l10n.mediaLoadOlder)),
                  ),
                ),
        ),
      ],
    );
  }
}

class _Thumbnail extends StatelessWidget {
  const _Thumbnail({required this.attachment});

  final Attachment attachment;

  @override
  Widget build(BuildContext context) {
    final tokens = JawwidTokens.of(context);
    // The backend mints a thumbnail alongside the full image; falling back to
    // the full one keeps the grid working where it has not.
    final url = attachment.thumbnailUrl ?? (attachment.kind == MessageKind.image ? attachment.url : null);
    if (url == null || url.isEmpty) return ColoredBox(color: tokens.colorSurfaceMuted);
    if (attachment.isLocal) return Image(image: localImageProvider(url), fit: BoxFit.cover);
    return Image.network(
      url,
      fit: BoxFit.cover,
      errorBuilder: (_, _, _) => ColoredBox(color: tokens.colorSurfaceMuted),
    );
  }
}

class _ItemTile extends ConsumerWidget {
  const _ItemTile({required this.item, required this.kind, required this.locale, required this.conversationId});

  final SharedItem item;
  final SearchKind kind;
  final String locale;
  final String conversationId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = L10n.of(context);
    final attachment = item.attachment;
    final isLink = kind == SearchKind.links;
    final isVoice = kind == SearchKind.voice;
    final url = isLink ? item.url : attachment?.url;
    final byteSize = attachment?.byteSize;
    final title = isLink
        ? item.url!
        : (attachment?.fileName?.trim().isNotEmpty == true
            ? attachment!.fileName!
            : (isVoice ? l10n.attachmentVoiceLabel : l10n.attachmentFileLabel));

    return ListTile(
      leading: Icon(isLink
          ? Icons.link
          : isVoice
              ? Icons.mic_none_outlined
              : Icons.insert_drive_file_outlined),
      // Voice notes are played in the conversation, where the player and its position live.
      onTap: isVoice || url == null ? null : () => ref.read(attachmentOpenerProvider).open(url),
      title: isLink
          ? Directionality(
              textDirection: TextDirection.ltr,
              child: Text(title, maxLines: 2, overflow: TextOverflow.ellipsis),
            )
          : ContentText(title, maxLines: 1, overflow: TextOverflow.ellipsis),
      subtitle: Text(
        [
          RelativeTime.forBubble(item.message.createdAt, locale: locale),
          if (byteSize != null) ByteSizeFormat.format(byteSize, l10n, locale: locale),
        ].join(' · '),
      ),
      trailing: item.message.id == null
          ? null
          : IconButton(
              icon: const Icon(Icons.chat_bubble_outline),
              tooltip: l10n.mediaOpenInChat,
              onPressed: () => context.push(Routes.conversationAt(conversationId, item.message.id!)),
            ),
    );
  }
}
