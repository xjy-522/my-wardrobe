<script setup lang="ts">
import { ref } from 'vue'
import { callFn, errorMessage } from '../services/api'
import { pickImages, uploadImage } from '../services/storage'
import { useSessionStore } from '../stores/session'

const session = useSessionStore()
const busy = ref(false)
const err = ref('')
const caseCount = ref(3)

async function onPickCases() {
  err.value = ''
  busy.value = true
  try {
    const files = await pickImages(10)
    for (const f of files) await uploadImage(session.uid, f, 'cases')
    const r = await callFn<{ count: number }>('profile', { action: 'analyzePreference' })
    caseCount.value = r.count
  } catch (e) { err.value = errorMessage(e) } finally { busy.value = false }
}
</script>

<template>
  <div class="page">
    <div class="card">
      <div class="row"><b style="font-size: 14px" class="grow">穿搭案例（{{ caseCount }} 张）</b><span class="tiny">3~10 张 · 相册多选</span></div>
      <button class="btn mini" style="margin-top: 10px" :disabled="busy" @click="onPickCases">相册多选添加案例</button>
      <div v-if="err" class="error">{{ err }}</div>
    </div>
    <div class="card soft">
      <b style="font-size: 14px">偏好画像（6 维度）</b>
      <div class="sub" style="margin-top: 8px">风格 / 色彩 / 廓形 / 材质 / 场合 / 不喜欢黑名单</div>
      <div class="tiny" style="margin-top: 8px">由案例 AI 分析生成，用户可编辑确认；画像落 `preference_profiles` 集合。</div>
    </div>
  </div>
</template>
