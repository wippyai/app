<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { Icon } from '@iconify/vue'
import Button from 'primevue/button'
import Avatar from 'primevue/avatar'
import { useApi, useHost, useWippy } from '../composables/useWippy'

const router = useRouter()
const route = useRoute()
const api = useApi()
const host = useHost()
const instance = useWippy()

// A frame narrower than 768 px starts with the sidebar collapsed, so the page keeps its width.
// The logo still opens and closes it.
const narrowFrame = window.matchMedia('(max-width: 767px)')
const collapsed = ref(narrowFrame.matches)
function followFrameWidth(event: MediaQueryListEvent) {
  collapsed.value = event.matches
}
narrowFrame.addEventListener('change', followFrameWidth)
onUnmounted(() => narrowFrame.removeEventListener('change', followFrameWidth))
const logoUrl = '/app/wippy-logo.svg'

function toggleSidebar() {
  collapsed.value = !collapsed.value
}

// ── Color theme switch (auto / light / dark) ──
// Drives the proxy theme API: `host.setThemeMode` propagates to the host shell,
// every live child iframe, and the embedding parent; `on('@theme')` keeps this
// control in sync when the theme is changed elsewhere.
const themeOptions = [
  { mode: 'auto', label: 'Auto', icon: 'tabler:device-desktop' },
  { mode: 'light', label: 'Light', icon: 'tabler:sun' },
  { mode: 'dark', label: 'Dark', icon: 'tabler:moon' },
] as const

type ThemeMode = (typeof themeOptions)[number]['mode']

interface NavigateAction {
  data?: { path?: unknown }
  path?: unknown
}

const themeMode = ref<ThemeMode>('auto')
const currentThemeOption = computed(
  () => themeOptions.find(o => o.mode === themeMode.value) ?? themeOptions[0],
)

function setTheme(mode: ThemeMode) {
  themeMode.value = mode
  host.setThemeMode(mode)
}

function cycleTheme() {
  const idx = themeOptions.findIndex(o => o.mode === themeMode.value)
  setTheme(themeOptions[(idx + 1) % themeOptions.length].mode)
}

instance.on('action:navigate', (value: unknown) => {
  const data = value as NavigateAction
  const path = typeof data.data?.path === 'string'
    ? data.data.path
    : typeof data.path === 'string' ? data.path : null
  if (path) router.push(path)
})

interface NavItem {
  path: string
  name: string
  label: string
  icon: string
  hostNav?: boolean
}

const navItems: NavItem[] = [
  { path: '/', name: 'home', label: 'Home', icon: 'tabler:home' },
  { path: '/users', name: 'users', label: 'Users', icon: 'tabler:users' },
  { path: '/components', name: 'components', label: 'Components', icon: 'tabler:components' },
  { path: '/nested-nav', name: 'nested-nav', label: 'Nested Nav', icon: 'tabler:route-2' },
  { path: '/research', name: 'research', label: 'Web Research', icon: 'tabler:world-search' },
  { path: '/c/keeper:main', name: 'keeper', label: 'Keeper', icon: 'tabler:shield-code', hostNav: true },
]

const currentName = computed(() => route.name)
const currentUser = ref<{ email: string; full_name: string } | null>(null)
const wippyToken = ref<string | null>(null)

function navigate(item: NavItem) {
  if (item.hostNav) {
    host.navigate(item.path)
    return
  }
  router.push(item.path)
}

function userInitials(user: { email: string; full_name: string }): string {
  if (user.full_name) {
    return user.full_name.split(' ').map(w => w[0]).join('').toUpperCase().slice(0, 2)
  }
  return user.email.charAt(0).toUpperCase()
}

async function fetchMe() {
  try {
    const { data } = await api.get('/api/v1/user/me')
    if (data.success && data.user) {
      currentUser.value = { email: data.user.email, full_name: data.user.full_name }
    }
  } catch {
    // silently fail
  }
}

async function fetchWippyAgent() {
  try {
    const { data } = await api.get('/api/v1/agents/list')
    if (data.success && data.agents) {
      const primary = data.agents.find((a: { class: string[] }) =>
        a.class && a.class.includes('primary')
      )
      if (primary) {
        wippyToken.value = primary.start_token
      }
    }
  } catch {
    // silently fail
  }
}

function openWippy() {
  if (wippyToken.value) {
    host.startChat(wippyToken.value, { sidebar: true })
  }
}

function logout() {
  host.logout()
}

onMounted(() => {
  fetchMe()
  fetchWippyAgent()
  themeMode.value = host.getThemeMode()
  instance.on('@theme', (mode: unknown) => {
    if (themeOptions.some(option => option.mode === mode))
      themeMode.value = mode as ThemeMode
  })
})
</script>

<template>
  <div class="h-full flex">
    <aside
      aria-label="App sidebar"
      :class="[collapsed ? 'w-14' : 'w-56', 'shrink-0 h-full border-r border-surface-200 dark:border-surface-700 bg-surface-100 dark:bg-surface-800 flex flex-col transition-all duration-200']"
    >
      <div
        class="py-4 flex items-center"
        :class="collapsed ? 'px-2 justify-center' : 'px-4 gap-2.5'"
      >
        <img
          :src="logoUrl"
          alt="Wippy"
          class="w-8 h-8 rounded-lg shrink-0 cursor-pointer"
          @click="toggleSidebar"
        >
        <span
          v-if="!collapsed"
          class="text-sm font-bold text-surface-900 dark:text-surface-0 tracking-tight"
        >Wippy App</span>
      </div>

      <nav
        aria-label="Main navigation"
        class="flex-1 px-2 py-1 space-y-0.5"
      >
        <button
          v-for="item in navItems"
          :key="item.name"
          class="w-full flex items-center rounded-lg text-sm transition-colors"
          :class="[
            collapsed ? 'justify-center px-0 py-2' : 'gap-2.5 px-3 py-2',
            currentName === item.name
              ? 'bg-primary/10 text-primary font-medium'
              : 'text-surface-500 dark:text-surface-400 hover:text-surface-700 dark:hover:text-surface-300 hover:bg-surface-100 dark:hover:bg-surface-800',
          ]"
          :aria-current="currentName === item.name ? 'page' : undefined"
          :title="collapsed ? item.label : undefined"
          @click="navigate(item)"
        >
          <Icon
            :icon="item.icon"
            class="w-[18px] h-[18px] shrink-0"
            aria-hidden="true"
          />
          <span v-if="!collapsed">{{ item.label }}</span>
        </button>
      </nav>

      <!-- Color theme switch: segmented (expanded) / single cycling icon (collapsed) -->
      <div class="px-2 pt-2 pb-1">
        <div
          v-if="!collapsed"
          class="flex items-center gap-0.5 rounded-lg bg-surface-200 dark:bg-surface-900 p-0.5"
          role="group"
          aria-label="Color theme"
        >
          <button
            v-for="opt in themeOptions"
            :key="opt.mode"
            type="button"
            class="flex-1 flex items-center justify-center rounded-md py-1.5 transition-colors"
            :class="themeMode === opt.mode
              ? 'bg-surface-0 dark:bg-surface-700 text-primary shadow-sm'
              : 'text-surface-500 hover:text-surface-700 dark:hover:text-surface-300'"
            :aria-pressed="themeMode === opt.mode"
            :aria-label="opt.label"
            :title="opt.label"
            @click="setTheme(opt.mode)"
          >
            <Icon
              :icon="opt.icon"
              class="w-4 h-4"
              aria-hidden="true"
            />
          </button>
        </div>
        <button
          v-else
          type="button"
          class="w-full flex items-center justify-center rounded-lg py-2 text-surface-500 hover:text-surface-700 dark:hover:text-surface-300 hover:bg-surface-100 dark:hover:bg-surface-800 transition-colors"
          :aria-label="`Theme: ${currentThemeOption.label}, click to cycle`"
          :title="`Theme: ${currentThemeOption.label} (click to cycle)`"
          @click="cycleTheme"
        >
          <Icon
            :icon="currentThemeOption.icon"
            class="w-[18px] h-[18px] shrink-0"
            aria-hidden="true"
          />
        </button>
      </div>

      <div
        v-if="wippyToken"
        class="px-2 py-2"
      >
        <button
          class="w-full flex items-center rounded-lg text-sm font-medium bg-primary/10 text-primary hover:bg-primary/20 transition-colors"
          :class="collapsed ? 'justify-center px-0 py-2' : 'gap-2.5 px-3 py-2'"
          :title="collapsed ? 'Ask Wippy' : undefined"
          @click="openWippy"
        >
          <Icon
            icon="tabler:message-circle"
            class="w-[18px] h-[18px] shrink-0"
            aria-hidden="true"
          />
          <span v-if="!collapsed">Ask Wippy</span>
        </button>
      </div>

      <div
        class="border-t border-surface-200 dark:border-surface-700"
        :class="collapsed ? 'px-2 py-3' : 'px-3 py-3'"
      >
        <div
          v-if="currentUser"
          class="flex items-center"
          :class="collapsed ? 'justify-center' : 'gap-2.5'"
        >
          <Avatar
            :label="userInitials(currentUser)"
            shape="circle"
            class="bg-primary/10 text-primary text-xs font-semibold shrink-0 cursor-pointer"
            :title="collapsed ? (currentUser.full_name || currentUser.email) : undefined"
            @click="toggleSidebar"
          />
          <template v-if="!collapsed">
            <div class="min-w-0 flex-1">
              <div class="text-sm font-medium text-surface-900 dark:text-surface-0 truncate">
                {{ currentUser.full_name || currentUser.email }}
              </div>
              <div
                v-if="currentUser.full_name"
                class="text-[11px] text-surface-400 truncate"
              >
                {{ currentUser.email }}
              </div>
            </div>
            <Button
              text
              rounded
              class="!p-1.5 shrink-0"
              aria-label="Sign out"
              @click="logout"
            >
              <template #icon>
                <Icon
                  icon="tabler:logout"
                  class="w-4 h-4"
                  aria-hidden="true"
                />
              </template>
            </Button>
          </template>
        </div>
        <div
          v-else
          class="flex items-center gap-2 text-[11px] text-surface-400"
          :class="collapsed ? 'justify-center' : ''"
        >
          <Icon
            icon="tabler:circle-filled"
            class="w-2 h-2 text-primary"
            aria-hidden="true"
          />
          <span v-if="!collapsed">Connected</span>
        </div>
      </div>
    </aside>

    <main class="flex-1 h-full overflow-y-auto bg-surface-50 dark:bg-surface-850">
      <router-view />
    </main>
  </div>
</template>
