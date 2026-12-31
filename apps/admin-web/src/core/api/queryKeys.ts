/**
 * Centralised query keys. Realtime events invalidate through these, so every
 * key must be derivable from an event payload without guessing.
 */
export const qk = {
  me: ['me'] as const,

  adminOverview: ['admin', 'overview'] as const,
  adminUsers: ['admin', 'users'] as const,
  adminConversations: ['admin', 'conversations'] as const,
  adminMessages: (id: string) => ['admin', 'conversations', id, 'messages'] as const,
  adminStories: ['admin', 'stories'] as const,

  teacherProfileReviews: ['teacher-profile-reviews'] as const,
  teacherProfileReview: (profileId: string) =>
    ['teacher-profile-reviews', profileId] as const,

  // PD-47: everything under ['tasks'] (features/tasks), so one invalidation refreshes the page.
  tasksAll: ['tasks'] as const,

  coverageAll: ['coverage'] as const,

  // Accounts settings (the Finance API): everything under ['finance'].
  financeAll: ['finance'] as const,
  financeOverview: ['finance', 'overview'] as const,
  // App update notice (inside Finance settings): everything under ['app-update'].
  appUpdate: ['app-update'] as const,
  hiringStageBar: ['hiring-stage-bar'] as const,
  // Occasions (birthdays and joining days): everything under ['occasions'].
  occasionsAll: ['occasions'] as const,
  occasionPerson: (kind: string, id: string) => ['occasions', 'person', kind, id] as const,

  // Announcements (notifications center, phase 1): everything under ['announcements'].
  announcementsAll: ['announcements'] as const,
  announcementList: ['announcements', 'list'] as const,
  announcementScheduled: ['announcements', 'scheduled'] as const,
  announcement: (id: string) => ['announcements', 'one', id] as const,
  announcementFacts: ['announcements', 'audience', 'facts'] as const,
  announcementSenders: ['announcements', 'log', 'senders'] as const,
  announcementLogAll: ['announcements', 'log'] as const,
  announcementLog: (senderId: string, kind: string) => ['announcements', 'log', 'entries', senderId, kind] as const,
  announcementSegments: ['announcements', 'saved', 'segments'] as const,
  announcementTemplates: ['announcements', 'saved', 'templates'] as const,
  announcementEstimate: (key: string) => ['announcements', 'audience', 'estimate', key] as const,

  // Stories studio: everything under ['stories'], so one invalidation of
  // studioAll refreshes the list, a story, its numbers and its viewers.
  studioAll: ['stories'] as const,
  studioStories: ['stories', 'list'] as const,
  studioStory: (id: string) => ['stories', 'one', id] as const,
  storyAnalytics: (id: string, tz: string) => ['stories', 'one', id, 'analytics', tz] as const,
  storyViewers: (id: string) => ['stories', 'one', id, 'viewers'] as const,
  storyAudienceFacts: ['stories', 'audience', 'facts'] as const,
  storyEstimateAll: ['stories', 'audience', 'estimate'] as const,
  storyEstimate: (key: string) => ['stories', 'audience', 'estimate', key] as const,
  storyFamiliesAll: ['stories', 'audience', 'families'] as const,
  storyFamilies: (filters: Record<string, unknown>) => ['stories', 'audience', 'families', filters] as const,
}
