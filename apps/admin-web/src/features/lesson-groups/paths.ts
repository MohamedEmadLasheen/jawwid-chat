/** PD-94: where the groups and courses live (kept apart from the page so the navigation registry need not load it). */
export const LESSON_GROUPS_PATH = '/lesson-groups'
export const lessonGroupPath = (id: string) => `${LESSON_GROUPS_PATH}/${encodeURIComponent(id)}`
