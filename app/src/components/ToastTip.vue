<script setup lang="ts">
import { toastMessage } from '../composables/useToast'
</script>

<template>
  <div v-if="toastMessage" class="mw-toast" role="status" aria-live="polite">{{ toastMessage }}</div>
</template>
