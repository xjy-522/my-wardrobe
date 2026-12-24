<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { callFn, errorMessage } from '../services/api'
import { pickImages, uploadImage } from '../services/storage'
import { useSessionStore } from '../stores/session'
import type { WardrobeItem } from '../types'

const session = useSessionStore()
const categories = ['全部', '上装', '下装', '外套', '连身装', '鞋子', '首饰', '配饰']
const active = ref('全部')
const items = ref<WardrobeItem[]>([])
const busy = ref(false)
const err = ref('')

async function load() {
  const r = await callFn<{ items: WardrobeItem[] }>('wardrobe', { action: 'list' })
  items.value = r.items || []
}
onMounted(load)

async function onUpload() {
  err.value = ''
  busy.value = true
  try {
    const files = await pickImages(9)
    for (const f of files) {
      const fileID = await uploadImage(session.uid, f, 'items')
      await callFn('wardrobe', {
        action: 'create', fileID,
        name: f.name.replace(/\.[^.]+$/, ''),
        category: active.value === '全部' ? '待分类' : active.value,
        color: '', warmLevel: 2, seasons: [], occasions: [], styles: [],
      })
    }
    await load()
  } catch (e) { err.value = errorMessage(e) } finally { busy.value = false }
}
</script>

<template>
  <div class="page">
    <div class="row" style="margin-bottom: 12px">
      <b style="font-size: 17px; flex: 1">我的衣橱 · {{ items.length }} 件</b>
      <button class="btn mini" :disabled="busy" @click="onUpload">+ 相册多选</button>
    </div>
    <div class="row" style="flex-wrap: wrap; gap: 6px; margin-bottom: 12px">
      <button v-for="c in categories" :key="c" class="btn mini" :class="{ sec: active !== c }" @click="active = c">{{ c }}</button>
    </div>
    <div v-if="err" class="error">{{ err }}</div>
    <div v-if="!items.length" class="empty">还没有单品，点「相册多选」一次录入多件</div>
    <div v-for="it in items.filter(x => active === '全部' || x.category === active)" :key="it._id" class="card row">
      <div class="photo-frame" style="width: 56px; min-height: 56px; margin: 0">图</div>
      <div class="grow" style="margin-left: 10px">
        <b style="font-size: 13px">{{ it.name }}</b>
        <div class="tiny">{{ it.category }} · {{ it.color || '待校对' }} · 穿着 {{ it.wearCount || 0 }} 次</div>
      </div>
    </div>
  </div>
</template>
