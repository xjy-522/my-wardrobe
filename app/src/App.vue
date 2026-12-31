<script setup lang="ts">
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import ToastTip from './components/ToastTip.vue'

const route = useRoute()
const router = useRouter()

const nav = [
  { path: '/today', label: '今日搭配' },
  { path: '/wardrobe', label: '衣橱' },
  { path: '/preference', label: '偏好' },
  { path: '/profile', label: '我的' },
]
// 仅 4 个主 Tab 显示底部导航；所有二级详情页隐藏，避免误跳「今日搭配」
const showTabbar = computed(() => nav.some((item) => item.path === route.path))
const activeIndex = computed(() => {
  const i = nav.findIndex((item) => route.path === item.path || route.path.startsWith(item.path + '/'))
  return i < 0 ? 0 : i
})
</script>

<template>
  <div :class="{ 'detail-shell': !showTabbar && !['/launch', '/auth'].includes(route.path) }">
    <router-view />
  </div>
  <ToastTip />
  <nav v-if="showTabbar" class="tabbar" :style="{ '--active': activeIndex, '--tab-count': nav.length }">
    <div class="tabbar-inner">
      <div class="spotlight" aria-hidden="true">
        <span class="beam"></span>
        <span class="beam-glow"></span>
        <span class="beam-cap"></span>
      </div>
      <button
        v-for="item in nav"
        :key="item.path"
        type="button"
        :class="{ on: route.path === item.path || route.path.startsWith(item.path + '/') }"
        @click="router.push(item.path)"
      >
        <svg v-if="item.path === '/today'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2.5v2M12 19.5v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2.5 12h2M19.5 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
        </svg>
        <svg v-else-if="item.path === '/wardrobe'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
          <rect x="3.5" y="3.5" width="17" height="17" rx="2" />
          <path d="M12 3.5v17M7.5 10h1M15.5 10h1M7.5 14h1M15.5 14h1" />
        </svg>
        <svg v-else-if="item.path === '/preference'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
          <path d="M20.5 5.2a5.2 5.2 0 0 0-7.4 0L12 6.3l-1.1-1.1a5.2 5.2 0 0 0-7.4 7.4L12 20.9l8.5-8.3a5.2 5.2 0 0 0 0-7.4Z" />
        </svg>
        <svg v-else viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="12" cy="8" r="3.8" />
          <path d="M4.5 20.5a7.5 7.5 0 0 1 15 0" />
        </svg>
        <span>{{ item.label }}</span>
      </button>
    </div>
  </nav>
</template>
