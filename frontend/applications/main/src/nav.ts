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

/** Sales presentation only. Exclusion affects menu items, never page routing. */
export function isSalesPage(page: PageInfo): boolean {
  const identity = `${page.id} ${page.mountRoute ?? ''}`
  if (/(?:^|[\s/:])(?:rc2_tour|visual_live|visual_artifact|fx_[\w-]*)(?=$|[\s/:])/i.test(identity))
    return false
  // Published test copies have a date/time suffix; retain the canonical page.
  return !/(?:\d{4}[-_]\d{2}[-_]\d{2}|\d{8}[-_]\d{6}|\d{10,13})/.test(`${identity} ${page.title}`)
}
