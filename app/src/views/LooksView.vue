<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { callFn, errorMessage } from '../services/api'
import { getTempFileURL, saveImageToAlbum } from '../services/storage'
import type { Look } from '../services/vton'

const router = useRouter()
const loading = ref(true)
const err = ref('')
const looks = ref<Look[]>([])
const tab = ref(0)
const favorites = ref<string[]>([])
const woreKey = ref('')
const previewUrl = ref('')

async function load() {
  loading.value = true
  try {
    const r = await callFn<{ looks: Look[]; favorites: string[]; woreKey: string }>('looks', { action: 'today' })
    looks.value = r.looks || []
    favorites.value = r.favorites || []
    woreKey.value = r.woreKey || ''
  } catch (e) { err.value = errorMessage(e) } finally { loading.value = false }
}
onMounted(load)

const current = () => looks.value[tab.value]
const isFav = (key: string) => favorites.value.includes(key)

async function toggleFav() {
  const key = current()?.key
  if (!key) return
  await callFn('looks', { action: 'favorite', key })
  await load()
}

async function wearIt() {
  const key = current()?.key
  if (!key) return
  await callFn('looks', { action: 'wear', key })
  await load()
}

async function onSaveImage() {
  const id = current()?.tryonFileID
  if (!id) { err.value = '当前为平铺拼图降级态，可保存搭配卡'; return }
  previewUrl.value = await getTempFileURL(id)
  await saveImageToAlbum(previewUrl.value, `my-wardrobe-${current()?.key}.jpg`)
}
</script>

<template>
  <div>
    <div class="topbar"><button @click="router.push('/today')">‹</button><span class="tt">今日 3 套搭配</span><span></span></div>
    <div class="tabs">
      <button v-for="(l, i) in looks" :key="l.key" :class="{ on: tab === i }" @click="tab = i">
        {{ l.key }} · {{ l.strategy }} {{ l.score }} 分
      </button>
    </div>
    <div class="page" v-if="!loading && current()">
      <div class="card">
        <div class="row"><span class="label grow">{{ current().headline }}</span><span class="pill" :class="{ sage: current().tryonStatus === 'ready' }">
          {{ current().tryonStatus === 'ready' ? 'AI 合成效果图' : '平铺拼图降级' }}
        </span></div>
        <div class="photo-frame" style="margin-top: 10px">
          <img v-if="current().tryonStatus === 'ready' && previewUrl" :src="previewUrl" alt="整套试穿效果图" />
          <span v-else>合成图 / 平铺拼图占位（{{ current().tryonStatus }}）</span>
        </div>
        <div class="row" style="margin-top: 10px">
          <button class="btn sec mini" @click="onSaveImage">保存到相册</button>
          <button class="btn sec mini" @click="router.push('/today')">重新生成</button>
        </div>
      </div>
      <div class="card soft">
        <div class="sub">天气：{{ current().weatherNote }}</div>
        <div class="sub">场合：{{ current().occasionNote }}</div>
        <div class="sub">亮点：{{ current().highlight }}</div>
      </div>
      <div class="sec-title">单品卡</div>
      <div v-for="(it, idx) in current().items" :key="idx" class="card row">
        <div class="photo-frame" style="width: 56px; min-height: 56px; margin: 0">图</div>
        <div class="grow" style="margin-left: 10px">
          <b style="font-size: 13px">{{ it.name }}</b>
          <div class="tiny">{{ it.category }} · {{ it.color }}</div>
          <div class="tiny">{{ it.reason }}</div>
        </div>
      </div>
      <div v-if="err" class="error">{{ err }}</div>
      <div class="row" style="gap: 8px; margin-top: 12px">
        <button class="btn sec grow" @click="toggleFav">{{ isFav(current().key) ? '已收藏该套' : '收藏该套' }}</button>
        <button class="btn grow" @click="wearIt">{{ woreKey === current().key ? '今日已穿 ✓' : '就穿这套' }}</button>
      </div>
    </div>
    <div v-else class="empty">{{ loading ? '正在加载今日方案…' : (err || '今日还没有生成方案') }}</div>
  </div>
</template>
