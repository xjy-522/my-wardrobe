<script setup lang="ts">
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { callFn, errorMessage } from '../services/api'
import { pickImages, uploadImage } from '../services/storage'
import { useSessionStore } from '../stores/session'

const router = useRouter()
const session = useSessionStore()
const step = ref(1)
const busy = ref(false)
const err = ref('')
const consentOpen = ref(false)
const caseCount = ref(0)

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
    for (const f of files) await uploadImage(session.uid, f, 'cases')
    const r = await callFn<{ count: number }>('profile', { action: 'analyzePreference' })
    caseCount.value = r.count
    step.value = 3
  } catch (e) { err.value = errorMessage(e) } finally { busy.value = false }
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
    <div class="topbar" style="margin: -16px -16px 16px"><span class="tt">建立我的衣橱</span></div>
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
