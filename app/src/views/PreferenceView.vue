<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { callFn, errorMessage } from '../services/api'
import { DEFAULT_PREFERENCE, type PreferenceProfile } from '../services/preference'
import { useCaseImages } from '../composables/useCaseImages'

interface CaseItem { _id: string; fileID: string; createdAt: string; order: number; label: string }

const router = useRouter()
const err = ref('')
const caseCount = ref(0)
const cases = ref<CaseItem[]>([])
const preference = ref<PreferenceProfile>(DEFAULT_PREFERENCE)
const analyzedBy = ref('default')
const previewCase = ref('')
const { urlMap: caseUrls, errMap: caseErrs, hydrate: hydrateCases, onError: onCaseImgError } = useCaseImages()

// 首页仅展示偏好排序前 3 张，其余收进案例库
const topCases = computed(() => cases.value.slice(0, 3))
const hiddenCount = computed(() => Math.max(0, caseCount.value - 3))

async function loadCases() {
  err.value = ''
  try {
    const r = await callFn<{ count: number; cases: CaseItem[]; preference: PreferenceProfile; analyzedBy: string }>('profile', { action: 'listCases' })
    caseCount.value = r.count || 0
    cases.value = r.cases || []
    if (r.preference) preference.value = r.preference
    analyzedBy.value = r.analyzedBy || 'default'
    await hydrateCases(topCases.value.map((c) => c.fileID))
  } catch (e) { err.value = errorMessage(e) }
}
onMounted(loadCases)
</script>

<template>
  <div class="page">
    <div class="topbar" style="margin: -16px -14px 16px"><span class="tt">穿搭偏好</span></div>

    <div class="card">
      <div class="row">
        <b style="font-size: 14px" class="grow">穿搭案例（{{ caseCount }} 张）</b>
        <button class="btn sec mini" @click="router.push('/preference/cases')">案例库 ›</button>
      </div>
      <div v-if="topCases.length" class="case-grid" style="margin-top: 12px">
        <div v-for="c in topCases" :key="c.fileID || c._id" class="case-cell">
          <img v-if="caseUrls[c.fileID]" :src="caseUrls[c.fileID]" alt="穿搭案例" @click="previewCase = caseUrls[c.fileID]" @error="onCaseImgError(c.fileID)">
          <div v-else class="case-ph">{{ caseErrs[c.fileID] ? '加载失败' : '加载中…' }}</div>
          <span class="case-rank">{{ c.order || 1 }}</span>
        </div>
      </div>
      <div class="tiny" style="margin-top: 10px">
        {{ hiddenCount > 0 ? `展示偏好排序前 3 张，其余 ${hiddenCount} 张已收起；进案例库上传、编辑、删除或拖拽调整顺序。` : '展示偏好排序前 3 张；进案例库上传、编辑、删除或拖拽调整顺序。' }}
      </div>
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
      <div class="tiny" style="margin-top: 12px">画像由案例图本地图像特征统计生成，序号越靠前权重越高；后续可平滑切换视觉大模型分析。</div>
    </div>

    <div v-if="previewCase" class="mw-modal center" @click.self="previewCase = ''">
      <div class="preview-photo"><img :src="previewCase" alt="案例大图" @click="previewCase = ''"></div>
    </div>
  </div>
</template>
