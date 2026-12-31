<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { callFn, errorMessage } from '../services/api'
import { getBlobImageUrl, pickImages, uploadImage } from '../services/storage'
import { analyzeCasesLocal, DEFAULT_PREFERENCE, extractCaseFeature, orderWeight, summarizeFeatures, type CaseFeature, type PreferenceProfile } from '../services/preference'
import { useCaseImages } from '../composables/useCaseImages'
import { toast } from '../composables/useToast'
import { useSessionStore } from '../stores/session'
import BackHeader from '../components/BackHeader.vue'

interface CaseItem { _id: string; fileID: string; createdAt: string; order: number; label: string }

const session = useSessionStore()
const busy = ref(false)
const err = ref('')
const cases = ref<CaseItem[]>([])
const preference = ref<PreferenceProfile>(DEFAULT_PREFERENCE)
const labels = ref<Record<string, string>>({})
const previewCase = ref('')
const confirmDel = ref('')
const dragFrom = ref(-1)
const dragOver = ref(-1)
const { urlMap: caseUrls, errMap: caseErrs, hydrate: hydrateCases, onError: onCaseImgError } = useCaseImages()
let featureCache = new Map<string, CaseFeature>()

function syncLabels() {
  const next: Record<string, string> = {}
  for (const c of cases.value) next[c.fileID] = c.label || ''
  labels.value = next
}

/** 逐张取云端图片计算特征，供拖拽排序后按新序号重新加权画像 */
async function loadFeatures() {
  const pending = cases.value.filter((c) => !featureCache.has(c.fileID))
  for (let i = 0; i < pending.length; i += 4) {
    await Promise.all(pending.slice(i, i + 4).map(async (c) => {
      try {
        const blobUrl = await getBlobImageUrl(c.fileID)
        const blob = await (await fetch(blobUrl)).blob()
        const file = new File([blob], c.label || c.fileID.split('/').pop() || 'case.jpg', { type: blob.type || 'image/jpeg' })
        const ft = await extractCaseFeature(file)
        if (ft) featureCache.set(c.fileID, ft)
      } catch { /* 单张提取失败不影响排序 */ }
    }))
  }
}

async function loadCases() {
  err.value = ''
  try {
    const r = await callFn<{ count: number; cases: CaseItem[]; preference: PreferenceProfile }>('profile', { action: 'listCases' })
    cases.value = (r.cases || []).map((c, i) => ({ ...c, order: i + 1 }))
    if (r.preference) preference.value = r.preference
    syncLabels()
    await hydrateCases(cases.value.map((c) => c.fileID))
    loadFeatures()
  } catch (e) { err.value = errorMessage(e) }
}
onMounted(loadCases)

function weightedPreference(): PreferenceProfile | null {
  if (!cases.value.length) return null
  const items = cases.value.map((c, i) => ({ feature: featureCache.get(c.fileID), weight: orderWeight(i) }))
  if (items.some((x) => !x.feature)) return null
  return summarizeFeatures(items as Array<{ feature: CaseFeature; weight: number }>)
}

async function onPickCases() {
  err.value = ''
  busy.value = true
  try {
    const files = await pickImages(10)
    if (!files.length) return
    const offset = cases.value.length
    const { preference: analyzed, features } = await analyzeCasesLocal(files, files.map((_, i) => orderWeight(offset + i)))
    const fileIDs: string[] = []
    for (const f of files) fileIDs.push(await uploadImage(session.uid, f, 'cases'))
    // 缓存新上传图片的特征，供后续拖拽重排按新序号加权
    fileIDs.forEach((id, i) => { if (features[i]) featureCache.set(id, features[i]) })
    const r = await callFn<{ count: number; cases: CaseItem[]; preference: PreferenceProfile }>('profile', {
      action: 'analyzePreference',
      fileIDs,
      preference: analyzed,
    })
    cases.value = (r.cases || []).map((c, i) => ({ ...c, order: i + 1 }))
    if (r.preference) preference.value = r.preference
    syncLabels()
    await hydrateCases(cases.value.map((c) => c.fileID), true)
    toast(`已添加 ${fileIDs.length} 张案例并更新偏好画像`)
  } catch (e) { err.value = errorMessage(e) } finally { busy.value = false }
}

async function onLabelBlur(c: CaseItem) {
  const label = (labels.value[c.fileID] || '').trim()
  if (label === (c.label || '')) return
  try {
    const r = await callFn<{ cases: CaseItem[] }>('profile', { action: 'updateCase', fileID: c.fileID, label })
    cases.value = (r.cases || []).map((x, i) => ({ ...x, order: i + 1 }))
    syncLabels()
    toast('备注已保存')
  } catch (e) { err.value = errorMessage(e) }
}

async function saveOrder(next: CaseItem[]) {
  err.value = ''
  const ordered = next.map((c, i) => ({ ...c, order: i + 1 }))
  cases.value = ordered
  const weighted = weightedPreference()
  try {
    const r = await callFn<{ cases: CaseItem[]; preference: PreferenceProfile }>('profile', {
      action: 'reorderCases',
      fileIDs: ordered.map((c) => c.fileID),
      ...(weighted ? { preference: weighted } : {}),
    })
    cases.value = (r.cases || []).map((c, i) => ({ ...c, order: i + 1 }))
    if (r.preference) preference.value = r.preference
    syncLabels()
    toast('偏好排序已保存，序号 1 权重最高')
  } catch (e) {
    err.value = errorMessage(e)
    await loadCases()
  }
}

function onDragStart(i: number, e: DragEvent) {
  dragFrom.value = i
  if (e.dataTransfer) { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(i)) }
}
function onDragOver(i: number, e: DragEvent) { e.preventDefault(); dragOver.value = i }
function onDrop(i: number) {
  const from = dragFrom.value
  dragFrom.value = -1
  dragOver.value = -1
  if (from < 0 || from === i) return
  const next = cases.value.slice()
  const [moved] = next.splice(from, 1)
  next.splice(i, 0, moved)
  saveOrder(next)
}
function moveBy(i: number, delta: number) {
  const j = i + delta
  if (j < 0 || j >= cases.value.length) return
  const next = cases.value.slice()
  const [moved] = next.splice(i, 1)
  next.splice(j, 0, moved)
  saveOrder(next)
}

async function doDelete() {
  const fileID = confirmDel.value
  if (!fileID) return
  confirmDel.value = ''
  err.value = ''
  try {
    const r = await callFn<{ cases: CaseItem[] }>('profile', { action: 'deleteCase', fileID })
    cases.value = (r.cases || []).map((c, i) => ({ ...c, order: i + 1 }))
    featureCache.delete(fileID)
    syncLabels()
    toast('案例已删除，序号已自动重排')
  } catch (e) { err.value = errorMessage(e) }
}
</script>

<template>
  <div class="page">
    <BackHeader title="穿搭案例库" fallback="/preference" />

    <div class="card soft">
      <div class="row">
        <b style="font-size: 14px" class="grow">案例库（{{ cases.length }} 张）</b>
        <button class="btn mini" :disabled="busy" @click="onPickCases">相册多选添加案例</button>
      </div>
      <div class="tiny" style="margin-top: 8px">序号从 1 开始，越靠前偏好权重越高；偏好首页仅展示排序前 3 张。拖拽案例或点 ↑↓ 调整顺序。</div>
      <div v-if="err" class="error">{{ err }}</div>
    </div>

    <div v-if="!cases.length" class="card tiny">还没有案例图，点上方「相册多选添加案例」上传 3~10 张穿搭照片。</div>

    <div
      v-for="(c, i) in cases"
      :key="c.fileID || c._id"
      class="lib-item"
      :class="{ 'drag-over': dragOver === i }"
      draggable="true"
      @dragstart="onDragStart(i, $event)"
      @dragover="onDragOver(i, $event)"
      @drop="onDrop(i)"
      @dragend="dragFrom = -1; dragOver = -1"
    >
      <span class="lib-drag" title="拖拽排序">⋮⋮</span>
      <span class="lib-order">{{ i + 1 }}</span>
      <div class="lib-thumb" @click="previewCase = caseUrls[c.fileID]">
        <img v-if="caseUrls[c.fileID]" :src="caseUrls[c.fileID]" alt="穿搭案例" @error="onCaseImgError(c.fileID)">
        <div v-else class="case-ph">{{ caseErrs[c.fileID] ? '失败' : '…' }}</div>
      </div>
      <div class="lib-main">
        <input v-model="labels[c.fileID]" class="field" placeholder="备注（如：通勤针织）" maxlength="40" @blur="onLabelBlur(c)" @keyup.enter="($event.target as HTMLInputElement).blur()">
        <div class="tiny" style="margin-top: 4px">{{ i < 3 ? '偏好首页展示' : '已收起' }} · 权重约 {{ Math.round(orderWeight(i) * 100) }}%</div>
      </div>
      <div class="lib-ops">
        <button type="button" :disabled="i === 0" @click="moveBy(i, -1)">↑</button>
        <button type="button" :disabled="i === cases.length - 1" @click="moveBy(i, 1)">↓</button>
        <button type="button" class="del" @click="confirmDel = c.fileID">删</button>
      </div>
    </div>

    <div v-if="cases.length" class="card soft tiny" style="margin-top: 12px">
      当前画像：{{ preference.summary }}
    </div>

    <div v-if="previewCase" class="mw-modal center" @click.self="previewCase = ''">
      <div class="preview-photo"><img :src="previewCase" alt="案例大图" @click="previewCase = ''"></div>
    </div>

    <div v-if="confirmDel" class="mw-modal center" @click.self="confirmDel = ''">
      <div class="mw-sheet confirm-card">
        <b class="confirm-title">删除这张穿搭案例？</b>
        <div class="sub confirm-desc">删除后其余案例序号自动从 1 重新排列，偏好画像将按剩余案例重新计算权重。</div>
        <div class="row confirm-actions">
          <button class="btn sec" @click="confirmDel = ''">取消</button>
          <button class="btn" @click="doDelete">确认删除</button>
        </div>
      </div>
    </div>
  </div>
</template>
