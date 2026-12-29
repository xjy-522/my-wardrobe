<script setup lang="ts">
import { useRouter } from 'vue-router'

const props = defineProps<{ title: string; fallback?: string }>()
const router = useRouter()

function goBack() {
  const back = router.options.history.state?.back
  if (back && !String(back).startsWith('/auth')) router.back()
  else router.replace(props.fallback || '/profile')
}
</script>

<template>
  <div class="topbar detail-topbar" style="margin: -16px -14px 16px">
    <button type="button" class="back-btn" aria-label="返回" @click="goBack">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M15 5l-7 7 7 7" />
      </svg>
    </button>
    <span class="tt">{{ title }}</span>
  </div>
</template>
