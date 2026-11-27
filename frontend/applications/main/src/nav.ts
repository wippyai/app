import { mountPrefix } from '@example/app-nav'
import type { NavItem, PageInfo } from '@example/app-nav'

/**
 * The app's own sidebar items, top to bottom. Their `order` also places the
 * registry groups below: a group sorts by its `group_order` meta, so keep
 * these orders under the smallest group order you show (Dashboards uses 50).
 *
 * `route` items open inside this page. `host` items hand the window to the
 * Web Host, which opens that page on its own. Add `pageId` to show an item
 * only while the viewer's page list holds that page.
 */
export const NAV_ITEMS: readonly NavItem[] = [
  { key: 'home', label: 'Overview', icon: 'tabler:home', order: 1, target: { kind: 'route', path: '/' } },
  { key: 'users', label: 'People', icon: 'tabler:users', order: 2, target: { kind: 'route', path: '/users' } },
]

/**
 * Registry groups (`meta.group` of a view.page) whose pages join the sidebar,
 * live, as the registry changes. Each page opens inside this page at the
 * start of its own mount route, for example `/home/reports/llm-usage`.
 * Pages of other groups, and ungrouped pages, stay out of this sidebar.
 */
export const NAV_GROUPS: readonly string[] = ['Dashboards']

// Stable page identities only. New fixture pages never enter sales navigation
// merely because they belong to the Dashboards group. Routing uses the full list.
const SALES_ROUTES = new Set(['/dash/ultraviolet', '/reports/llm-usage', '/ops/app-activity', '/reports/llm-calls'])

/** Sales presentation only. Exclusion affects menu items, never page routing. */
export function isSalesPage(page: PageInfo): boolean {
  return !!page.mountRoute && SALES_ROUTES.has(mountPrefix(page.mountRoute))
}
