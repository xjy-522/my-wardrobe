<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { callFn, errorMessage } from '../services/api'
import { pickImages, uploadImage } from '../services/storage'
import { analyzeCasesLocal, DEFAULT_PREFERENCE, type PreferenceProfile } from '../services/preference'
import { useCaseImages } from '../composables/useCaseImages'
import { useSessionStore } from '../stores/session'

interface CaseItem { _id: string; fileID: string; createdAt: string }

const session = useSessionStore()
const busy = ref(false)
const err = ref('')
const caseCount = ref(0)
const cases = ref<CaseItem[]>([])
const preference = ref<PreferenceProfile>(DEFAULT_PREFERENCE)
const analyzedBy = ref('default')
const previewCase = ref('')
const { urlMap: caseUrls, errMap: caseErrs, hydrate: hydrateCases, onError: onCaseImgError } = useCaseImages()

async function loadCases() {
  err.value = ''
  try {
    const r = await callFn<{ count: number; cases: CaseItem[]; preference: PreferenceProfile; analyzedBy: string }>('profile', { action: 'listCases' })
    caseCount.value = r.count || 0
    cases.value = r.cases || []
    if (r.preference) preference.value = r.preference
    analyzedBy.value = r.analyzedBy || 'default'
    await hydrateCases(cases.value.map((c) => c.fileID))
  } catch (e) { err.value = errorMessage(e) }
}
onMounted(loadCases)

async function onPickCases() {
  err.value = ''
  busy.value = true
  try {
    const files = await pickImages(10)
    if (!files.length) return
    const { preference: analyzed } = await analyzeCasesLocal(files)
    const fileIDs: string[] = []
    for (const f of files) fileIDs.push(await uploadImage(session.uid, f, 'cases'))
    const r = await callFn<{ count: number; cases: CaseItem[]; preference: PreferenceProfile; analyzedBy: string }>('profile', {
      action: 'analyzePreference',
      fileIDs,
      preference: analyzed,
    })
    caseCount.value = r.count || 0
    cases.value = r.cases || []
    preference.value = r.preference || analyzed
    analyzedBy.value = r.analyzedBy || 'local-visual'
    await hydrateCases(cases.value.map((c) => c.fileID), true)
  } catch (e) { err.value = errorMessage(e) } finally { busy.value = false }
}

async function onDeleteCase(fileID: string) {
  err.value = ''
  try {
    const r = await callFn<{ count: number; cases: CaseItem[] }>('profile', { action: 'deleteCase', fileID })
    caseCount.value = r.count || 0
    cases.value = r.cases || []
  } catch (e) { err.value = errorMessage(e) }
}
</script>

<template>
  <div class="page">
    <div class="topbar" style="margin: -16px -14px 16px"><span class="tt">穿搭偏好</span></div>

    <div class="card">
      <div class="row"><b style="font-size: 14px" class="grow">穿搭案例（{{ caseCount }} 张）</b><span class="tiny">3~10 张 · 相册多选</span></div>
      <button class="btn mini" style="margin-top: 10px" :disabled="busy" @click="onPickCases">相册多选添加案例</button>
      <div v-if="cases.length" class="case-grid" style="margin-top: 12px">
        <div v-for="c in cases" :key="c.fileID || c._id" class="case-cell">
          <img v-if="caseUrls[c.fileID]" :src="caseUrls[c.fileID]" alt="穿搭案例" @click="previewCase = caseUrls[c.fileID]" @error="onCaseImgError(c.fileID)">
          <div v-else class="case-ph">{{ caseErrs[c.fileID] ? '加载失败' : '加载中…' }}</div>
          <button class="case-del" title="删除案例" @click="onDeleteCase(c.fileID)">×</button>
        </div>
      </div>
      <div v-else class="tiny" style="margin-top: 10px">还没有案例图，上传后即可自动提取主色、饱和度与廓形。</div>
      <div v-if="err" class="error">{{ err }}</div>
    </div>

    <div class="card">
      <div class="row">
        <b style="font-size: 14px" class="grow">偏好画像（6 维度）</b>
        <span class="pill" :class="{ sage: analyzedBy === 'local-visual' }">
          {{ analyzedBy === 'local-visual' ? `案例图像分析 · ${caseCount} 张` : '默认建议' }}
        </span>
      </div>
      <div class="tiny" style="margin-top: 8px">{{ preference.summary }}</div>

      <div class="dim-block">
        <div class="dim-title">风格权重</div>
        <div v-for="(v, k) in preference.style" :key="'s'+k" class="dim-row">
          <span>{{ k }}</span>
          <div class="dim-bar"><i :style="{ width: Math.round(Number(v) * 100) + '%' }"></i></div>
          <b>{{ Math.round(Number(v) * 100) }}%</b>
        </div>
      </div>
      <div class="dim-block">
        <div class="dim-title">场合权重</div>
        <div v-for="(v, k) in preference.occasion" :key="'o'+k" class="dim-row">
          <span>{{ k }}</span>
          <div class="dim-bar"><i :style="{ width: Math.round(Number(v) * 100) + '%' }"></i></div>
          <b>{{ Math.round(Number(v) * 100) }}%</b>
        </div>
      </div>
      <div class="row" style="flex-wrap: wrap; gap: 6px; margin-top: 12px">
        <span class="tiny">色彩：</span>
        <span v-for="c in preference.color" :key="'c'+c" class="pill">{{ c }}</span>
      </div>
      <div class="row" style="flex-wrap: wrap; gap: 6px; margin-top: 8px">
        <span class="tiny">廓形：</span>
        <span v-for="s in preference.silhouette" :key="'sil'+s" class="pill">{{ s }}</span>
      </div>
      <div class="row" style="flex-wrap: wrap; gap: 6px; margin-top: 8px">
        <span class="tiny">材质：</span>
        <span v-for="m in preference.material" :key="'m'+m" class="pill">{{ m }}</span>
      </div>
      <div class="row" style="flex-wrap: wrap; gap: 6px; margin-top: 8px">
        <span class="tiny">黑名单：</span>
        <span v-for="b in preference.blacklist" :key="'b'+b" class="pill">{{ b }}</span>
      </div>
      <div class="tiny" style="margin-top: 12px">画像由案例图本地图像特征统计生成，随案例增删实时更新；后续可平滑切换视觉大模型分析。</div>
    </div>

    <div v-if="previewCase" class="mw-modal center" @click.self="previewCase = ''">
      <div class="preview-photo"><img :src="previewCase" alt="案例大图" @click="previewCase = ''"></div>
    </div>
  </div>
</template>
