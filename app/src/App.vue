<script setup lang="ts">
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useSessionStore } from './stores/session'

const route = useRoute()
const router = useRouter()
const session = useSessionStore()

const showTabbar = computed(() => !['/launch', '/auth'].includes(route.path))
const nav = [
  { path: '/today', label: '今日搭配' },
  { path: '/wardrobe', label: '衣橱' },
  { path: '/preference', label: '偏好' },
  { path: '/profile', label: '我的' },
]
</script>

<template>
  <router-view />
  <nav v-if="showTabbar" class="tabbar">
    <button
      v-for="item in nav"
      :key="item.path"
      :class="{ on: route.path === item.path || route.path.startsWith(item.path + '/') }"
      @click="router.push(item.path)"
    >{{ item.label }}</button>
  </nav>
</template>
