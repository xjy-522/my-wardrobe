<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { callFn, errorMessage } from '../services/api'
import { pickImages, uploadImage } from '../services/storage'
import { analyzeCasesLocal, DEFAULT_PREFERENCE, type PreferenceProfile } from '../services/preference'
import { useCaseImages } from '../composables/useCaseImages'
import { useSessionStore } from '../stores/session'
import BackHeader from '../components/BackHeader.vue'

interface CaseItem { _id: string; fileID: string; createdAt: string }

const router = useRouter()
const session = useSessionStore()
const step = ref(1)
const busy = ref(false)
const err = ref('')
const consentOpen = ref(false)
const caseCount = ref(0)
const cases = ref<CaseItem[]>([])
const preference = ref<PreferenceProfile>(DEFAULT_PREFERENCE)
const analyzedBy = ref('default')
const previewCase = ref('')
const { urlMap: caseUrls, errMap: caseErrs, hydrate: hydrateCases, onError: onCaseImgError } = useCaseImages()

async function loadCases() {
  try {
    const r = await callFn<{ count: number; cases: CaseItem[]; preference: PreferenceProfile; analyzedBy: string }>('profile', { action: 'listCases' })
    caseCount.value = r.count || 0
    cases.value = r.cases || []
    if (r.preference) preference.value = r.preference
    analyzedBy.value = r.analyzedBy || 'default'
    await hydrateCases(cases.value.map((c) => c.fileID))
  } catch { /* 未登录或首次进入时忽略，后续上传会重新拉取 */ }
}
onMounted(loadCases)

async function onPickPhoto() {
  err.value = ''
  if (!session.authorized) { consentOpen.value = true; return }
  await doUploadPhoto()
}

async function agreeAndUpload() {
  await callFn('profile', { action: 'setConsent', authorized: true })
  session.authorized = true
  consentOpen.value = false
  await doUploadPhoto()
}

async function doUploadPhoto() {
  busy.value = true
  try {
    const files = await pickImages(1)
    if (!files.length) return
    const fileID = await uploadImage(session.uid, files[0], 'photos')
    await callFn('profile', { action: 'savePhoto', fileID })
    session.fullPhotoFileID = fileID
    session.profileDone = true
    step.value = 2
  } catch (e) { err.value = errorMessage(e) } finally { busy.value = false }
}

async function onPickCases() {
  err.value = ''
  busy.value = true
  try {
    const files = await pickImages(10)
    if (!files.length) return
    // 基于本次案例图提取色彩 / 明度 / 廓形特征，生成随图片变化的 6 维偏好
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
    step.value = 3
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

async function onPickItems() {
  err.value = ''
  busy.value = true
  try {
    const files = await pickImages(9)
    if (!files.length) return
    for (const f of files) {
      const fileID = await uploadImage(session.uid, f, 'items')
      // 属性先落库为「待校对」，再由 P08 表单逐件确认（骨架占位）
      await callFn('wardrobe', { action: 'create', fileID, name: f.name.replace(/\.[^.]+$/, ''), category: '待分类', color: '', warmLevel: 2, seasons: [], occasions: [], styles: [] })
    }
    step.value = 4
  } catch (e) { err.value = errorMessage(e) } finally { busy.value = false }
}
</script>

<template>
  <div class="page">
    <BackHeader title="建立我的衣橱" fallback="/profile" />
    <h2 class="sec-title">4 步，让 3 套穿搭更像你</h2>
    <div class="sub" style="margin-bottom: 14px">每一步都可以稍后再说，随时回来补录</div>
    <div class="card">
      <div class="row"><span class="pill" :class="{ sage: step > 1 }">01</span><b style="font-size: 14px">上传全身照</b></div>
      <div class="sub" style="margin: 6px 0 10px">正面站立 · 全身入镜 · 均匀光线 · 单人 · 简洁背景</div>
      <button class="btn mini" :disabled="busy" @click="onPickPhoto">拍摄 / 相册多选（取 1 张主照）</button>
      <span v-if="session.authorized" class="pill sage" style="margin-left: 8px">已单独授权</span>
    </div>
    <div class="card">
      <div class="row"><span class="pill" :class="{ sage: step > 2 }">02</span><b style="font-size: 14px">设置穿衣偏好</b></div>
      <div class="sub" style="margin: 6px 0 10px">上传 3~10 张穿搭案例，AI 分析 6 维度画像</div>
      <button class="btn mini" :disabled="busy" @click="onPickCases">相册多选添加案例</button>
      <span v-if="caseCount" class="pill sage" style="margin-left: 8px">已分析 {{ caseCount }} 张</span>

      <div v-if="cases.length" class="case-grid" style="margin-top: 12px">
        <div v-for="c in cases" :key="c.fileID || c._id" class="case-cell">
          <img v-if="caseUrls[c.fileID]" :src="caseUrls[c.fileID]" alt="穿搭案例" @click="previewCase = caseUrls[c.fileID]" @error="onCaseImgError(c.fileID)">
          <div v-else class="case-ph">{{ caseErrs[c.fileID] ? '加载失败' : '加载中…' }}</div>
          <button class="case-del" title="删除案例" @click="onDeleteCase(c.fileID)">×</button>
        </div>
      </div>
      <div v-if="caseCount" class="case-summary">
        <div class="tiny">{{ preference.summary }}</div>
        <div class="row" style="flex-wrap: wrap; gap: 6px; margin-top: 8px">
          <span v-for="(v, k) in preference.style" :key="'s'+k" class="pill sage">{{ k }} {{ Math.round(Number(v) * 100) }}%</span>
          <span v-for="c in preference.color.slice(0, 2)" :key="'c'+c" class="pill">{{ c }}</span>
        </div>
        <div class="tiny" style="margin-top: 8px">
          {{ analyzedBy === 'local-visual' ? '图像特征统计 · 可继续追加案例重新分析' : '默认建议 · 上传案例后自动更新' }}
          <button class="link-btn" @click="router.push('/preference')">查看完整画像 ›</button>
        </div>
      </div>
    </div>
    <div class="card">
      <div class="row"><span class="pill" :class="{ sage: step > 3 }">03</span><b style="font-size: 14px">建立分类衣橱</b></div>
      <div class="sub" style="margin: 6px 0 10px">衣服 / 裤子 / 首饰 / 鞋子，相册多选一次录入</div>
      <button class="btn mini" :disabled="busy" @click="onPickItems">相册多选上传单品</button>
    </div>
    <div class="card">
      <div class="row"><span class="pill" :class="{ sage: step > 4 }">04</span><b style="font-size: 14px">天气与场合</b></div>
      <div class="sub" style="margin: 6px 0 10px">按国内当日天气与场合生成 3 套</div>
      <button class="btn mini" @click="router.push('/today')">开始生成今日 3 套</button>
    </div>
    <div v-if="err" class="error">{{ err }}</div>
    <button class="btn sec block" style="margin-top: 8px" @click="router.push('/today')">跳过，先进首页看看</button>

    <div v-if="previewCase" class="mw-modal center" @click.self="previewCase = ''">
      <div class="preview-photo"><img :src="previewCase" alt="案例大图" @click="previewCase = ''"></div>
    </div>

    <div v-if="consentOpen" class="card apricot" style="position: fixed; left: 16px; right: 16px; top: 30%; z-index: 50; max-width: 448px; margin: 0 auto">
      <b>人像信息处理授权</b>
      <div class="sub" style="margin: 8px 0">用途：生成试穿效果图；加密长期有效、可随时删除；不用于模型训练；撤回授权视同账号注销。</div>
      <div class="row">
        <button class="btn sec mini" @click="consentOpen = false">暂不授权</button>
        <button class="btn mini" @click="agreeAndUpload">同意并上传</button>
      </div>
    </div>
  </div>
</template>
