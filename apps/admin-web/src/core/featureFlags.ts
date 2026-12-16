/**
 * Build-time feature flags. Each is OFF unless its variable is exactly "true".
 * Read at call time (not frozen at import) so a test can switch one with vi.stubEnv.
 */

/**
 * VITE_SHOW_UNFINISHED_ADMIN_PAGES: the super admin's "Admin & Settings" pages that are not finished
 * (Quality, Academy operations, Forms, Integrations, Approvals, Audit log, WhatsApp Business, and
 * Reports & analytics). Off: they are left out of the navigation and the Cmd+K search, and their
 * addresses answer "not available". Hidden, not deleted: no data or API changes.
 */
export function showUnfinishedAdminPages(): boolean {
  return import.meta.env?.VITE_SHOW_UNFINISHED_ADMIN_PAGES === 'true'
}
