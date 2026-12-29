<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { callFn, errorMessage } from '../services/api'
import { clearImageCache, getBlobImageUrl, getTempFileURL, pickImages, uploadImage } from '../services/storage'
import { classifyImage, ITEM_CATEGORIES } from '../services/classify'
import { useSessionStore } from '../stores/session'
import type { WardrobeItem } from '../types'

interface Draft {
  key: string
  file: File
  url: string
  name: string
  category: string
  color: string
  by: string
}

const session = useSessionStore()
const categories = ['全部', ...ITEM_CATEGORIES]
const active = ref('全部')
const items = ref<WardrobeItem[]>([])
const urlMap = ref<Record<string, string>>({})
const urlErr = ref<Record<string, string>>({})
const fallbackTried = new Set<string>()
const busy = ref(false)
const err = ref('')
const notice = ref('')
let noticeTimer: ReturnType<typeof setTimeout> | undefined

function showNotice(text: string) {
  notice.value = text
  if (noticeTimer) clearTimeout(noticeTimer)
  noticeTimer = setTimeout(() => { notice.value = '' }, 4000)
}

// 上传预览与自动分类
const drafts = ref<Draft[]>([])
const showPicker = ref(false)
const classifying = ref(false)
const uploading = ref(false)
const progress = ref('')

// 单品大图预览 / 校对
const previewItem = ref<WardrobeItem | null>(null)
const previewBusy = ref(false)

const filtered = computed(() => items.value.filter((x) => active.value === '全部' || x.category === active.value))

function todayKey(): string {
  const d = new Date(Date.now() + 8 * 3600 * 1000)
  return d.toISOString().slice(0, 10)
}
function isNew(it: WardrobeItem): boolean {
  return String(it.createdAt || '').slice(0, 10) === todayKey()
}

async function hydrateUrls(force = false) {
  if (force) {
    clearImageCache()
    fallbackTried.clear()
  }
  const pending = items.value.filter((it) => it.fileID && (force || (!urlMap.value[it.fileID] && !urlErr.value[it.fileID])))
  for (let i = 0; i < pending.length; i += 6) {
    await Promise.all(pending.slice(i, i + 6).map(async (it) => {
      try {
        const url = await getTempFileURL(it.fileID)
        if (url) {
          urlMap.value = { ...urlMap.value, [it.fileID]: url }
          const next = { ...urlErr.value }
          delete next[it.fileID]
          urlErr.value = next
        }
      } catch (e) {
        urlErr.value = { ...urlErr.value, [it.fileID]: String((e as any)?.message || e || '加载失败') }
      }
    }))
  }
}

async function onImgError(fileID: string) {
  if (!fileID) return
  const next = { ...urlMap.value }
  delete next[fileID]
  urlMap.value = next
  if (!fallbackTried.has(fileID)) {
    fallbackTried.add(fileID)
    try {
      const url = await getBlobImageUrl(fileID, false)
      urlMap.value = { ...urlMap.value, [fileID]: url }
      const errs = { ...urlErr.value }
      delete errs[fileID]
      urlErr.value = errs
      return
    } catch (e) {
      urlErr.value = { ...urlErr.value, [fileID]: String((e as any)?.message || e || '加载失败') }
      return
    }
  }
  urlErr.value = { ...urlErr.value, [fileID]: '图片资源不可访问，点「重试图片」重新获取' }
}

async function load() {
  try {
    const r = await callFn<{ items: WardrobeItem[] }>('wardrobe', { action: 'list' })
    items.value = r.items || []
    await hydrateUrls()
  } catch (e) { err.value = errorMessage(e) }
}
onMounted(load)

function clearDrafts() {
  for (const d of drafts.value) URL.revokeObjectURL(d.url)
  drafts.value = []
}
function closePicker() {
  if (uploading.value) return
  clearDrafts()
  showPicker.value = false
}

async function onPick() {
  err.value = ''
  const files = await pickImages(9)
  if (!files.length) return
  clearDrafts()
  drafts.value = files.map((f, i) => ({
    key: `${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
    file: f,
    url: URL.createObjectURL(f),
    name: f.name.replace(/\.[^.]+$/, ''),
    category: '识别中',
    color: '',
    by: '',
  }))
  showPicker.value = true
  classifying.value = true
  try {
    const results = await Promise.all(files.map(classifyImage))
    drafts.value = drafts.value.map((d, i) => ({
      ...d,
      category: results[i].category,
      color: results[i].color,
      by: results[i].by,
    }))
  } finally { classifying.value = false }
}

function removeDraft(key: string) {
  const target = drafts.value.find((d) => d.key === key)
  if (target) URL.revokeObjectURL(target.url)
  drafts.value = drafts.value.filter((d) => d.key !== key)
}

async function onConfirmUpload() {
  if (!drafts.value.length || uploading.value) return
  err.value = ''
  uploading.value = true
  err.value = ''
  try {
    const list = [...drafts.value]
    for (let i = 0; i < list.length; i++) {
      const d = list[i]
      progress.value = `正在上传 ${i + 1}/${list.length} · ${d.name}`
      const fileID = await uploadImage(session.uid, d.file, 'items')
      await callFn('wardrobe', {
        action: 'create', fileID,
        name: d.name || '未命名单品',
        category: d.category,
        color: d.color,
        warmLevel: 2, seasons: [], occasions: [], styles: [],
      })
    }
    // 必须在 uploading 复位后再关闭，否则 closePicker 的忙碌保护会直接 return
    uploading.value = false
    clearDrafts()
    showPicker.value = false
    progress.value = ''
    await load()
    showNotice(`已成功上传 ${list.length} 件，衣橱卡片已更新`)
  } catch (e) {
    err.value = errorMessage(e)
  } finally {
    uploading.value = false
    progress.value = ''
  }
}

async function savePreviewCategory(cat: string) {
  const it = previewItem.value
  if (!it) return
  if (!it._id) { err.value = '单品编号缺失，正在刷新列表后重试'; await load(); return }
  previewBusy.value = true
  try {
    await callFn('wardrobe', { action: 'update', itemId: it._id, category: cat })
    await load()
    previewItem.value = items.value.find((x) => x._id === it._id) || { ...it, category: cat }
    showNotice(`分类已更新为「${cat}」`)
  } catch (e) { err.value = errorMessage(e) } finally { previewBusy.value = false }
}

async function deletePreviewItem() {
  const it = previewItem.value
  if (!it || previewBusy.value) return
  if (!it._id) { err.value = '单品编号缺失，正在刷新列表后重试'; await load(); return }
  previewBusy.value = true
  try {
    await callFn('wardrobe', { action: 'delete', itemId: it._id })
    previewItem.value = null
    await load()
    showNotice('单品已删除')
  } catch (e) { err.value = errorMessage(e) } finally { previewBusy.value = false }
}
</script>

<template>
  <div class="page">
    <div class="row" style="margin-bottom: 12px">
      <b style="font-size: 17px; flex: 1">我的衣橱 · {{ items.length }} 件</b>
      <button class="btn mini" :disabled="busy" @click="onPick">+ 相册多选</button>
    </div>
    <div class="row" style="flex-wrap: wrap; gap: 6px; margin-bottom: 14px">
      <button v-for="c in categories" :key="c" class="btn mini" :class="{ sec: active !== c }" @click="active = c">{{ c }}</button>
    </div>
    <div v-if="notice" class="notice">✓ {{ notice }}</div>
    <div v-if="err" class="error">{{ err }}</div>
    <div v-if="Object.keys(urlErr).length" class="error" style="display:flex; align-items:center; gap:8px; flex-wrap:wrap">
      <span style="flex:1; font-size:12px">{{ Object.keys(urlErr).length }} 张图片加载失败 · {{ Object.values(urlErr)[0] }}</span>
      <button class="btn mini" @click="hydrateUrls(true)">重试图片</button>
    </div>

    <div v-if="!filtered.length" class="empty">还没有单品，点「相册多选」一次录入多件，上传时会自动分类</div>

    <div v-else class="wardrobe-grid">
      <div v-for="it in filtered" :key="it._id" class="wardrobe-card" @click="previewItem = it">
        <div class="wardrobe-photo">
          <img v-if="urlMap[it.fileID]" :src="urlMap[it.fileID]" :alt="it.name" loading="lazy" @error="onImgError(it.fileID)" />
          <span v-else class="wardrobe-ph">{{ urlErr[it.fileID] ? '图片缺失' : '加载中' }}</span>
          <span class="wardrobe-badge">{{ it.category || '待分类' }}</span>
          <span v-if="isNew(it)" class="wardrobe-new">NEW</span>
        </div>
        <div class="wardrobe-meta">
          <div class="wardrobe-name">{{ it.name }}</div>
          <div class="wardrobe-sub">{{ it.color || '待校对' }} · {{ it.wearCount || 0 }} 次</div>
        </div>
      </div>
    </div>

    <!-- 上传预览 + 自动分类校对 -->
    <div v-if="showPicker" class="mw-modal" @click.self="closePicker">
      <div class="mw-sheet">
        <div class="row" style="margin-bottom: 4px">
          <b style="font-size: 16px; flex: 1">上传预览 · 自动分类</b>
          <button class="btn sec mini" :disabled="uploading" @click="closePicker">关闭</button>
        </div>
        <div class="tiny" style="margin-bottom: 12px">
          已按文件名与图片形态自动识别类别，可直接调整后上传。
        </div>
        <div v-if="classifying" class="tiny" style="margin-bottom: 10px">正在自动分类…</div>
        <div class="draft-grid">
          <div v-for="d in drafts" :key="d.key" class="draft-card">
            <div class="draft-photo">
              <img :src="d.url" :alt="d.name" />
              <span class="wardrobe-badge">{{ d.category }}</span>
              <button class="draft-remove" :disabled="uploading" @click="removeDraft(d.key)">×</button>
            </div>
            <input v-model="d.name" class="draft-name" :disabled="uploading" maxlength="40" />
            <select v-model="d.category" class="draft-select" :disabled="uploading">
              <option v-for="c in ITEM_CATEGORIES" :key="c" :value="c">{{ c }}</option>
            </select>
            <div class="tiny">{{ d.color || '待校对' }} · {{ d.by === 'name' ? '名称识别' : d.by === 'visual' ? '图像识别' : '默认' }}</div>
          </div>
        </div>
        <div v-if="progress" class="tiny" style="margin-top: 10px">{{ progress }}</div>
        <button class="btn block" style="margin-top: 14px" :disabled="!drafts.length || classifying || uploading" @click="onConfirmUpload">
          {{ uploading ? '上传中…' : `确认上传 ${drafts.length} 件` }}
        </button>
      </div>
    </div>

    <!-- 单品大图预览与分类校对（居中卡片） -->
    <div v-if="previewItem" class="mw-modal center" @click.self="previewItem = null">
      <div class="mw-sheet item-card">
        <div class="item-card-head">
          <div style="flex:1; min-width:0">
            <div class="tiny">单品详情</div>
            <b style="font-size:16px; display:block; overflow:hidden; text-overflow:ellipsis; white-space:nowrap">{{ previewItem.name }}</b>
          </div>
          <button class="item-card-close" :disabled="previewBusy" @click="previewItem = null" aria-label="关闭">×</button>
        </div>
        <div class="preview-photo">
          <img v-if="urlMap[previewItem.fileID]" :src="urlMap[previewItem.fileID]" :alt="previewItem.name" @error="onImgError(previewItem.fileID)" />
          <span v-else>{{ urlErr[previewItem.fileID] ? '图片加载失败' : '图片加载中…' }}</span>
        </div>
        <div class="item-card-meta">
          <span>{{ previewItem.category || '待分类' }}</span>
          <span>{{ previewItem.color || '颜色待校对' }}</span>
          <span>穿着 {{ previewItem.wearCount || 0 }} 次</span>
        </div>
        <div class="tiny" style="margin: 12px 0 8px">分类校对（自动分类可手动修正）</div>
        <div class="row" style="flex-wrap: wrap; gap: 6px; margin-bottom: 14px">
          <button v-for="c in ITEM_CATEGORIES" :key="c" class="btn mini" :class="{ sec: previewItem.category !== c }" :disabled="previewBusy" @click="savePreviewCategory(c)">
            {{ c }}
          </button>
        </div>
        <div class="row">
          <button v-if="urlErr[previewItem.fileID]" class="btn mini" @click="hydrateUrls(true)">重试图片</button>
          <button class="btn sec grow" :disabled="previewBusy" @click="deletePreviewItem">删除单品</button>
        </div>
      </div>
    </div>
  </div>
</template>
