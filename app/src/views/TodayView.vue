<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { callFn, errorMessage } from '../services/api'
import { generateLooks } from '../services/vton'
import { useSessionStore } from '../stores/session'

const router = useRouter()
const session = useSessionStore()
const city = ref(localStorage.getItem('mw_city') || '常州')
const cityInput = ref(city.value)
const editingCity = ref(false)
const occasion = ref('日常通勤')
const custom = ref('')
const weather = ref('获取天气中…')
const weatherTip = ref('')
const busy = ref(false)
const err = ref('')
const occasions = ['日常通勤', '客户拜访', '周末休闲', '约会']

async function loadWeather() {
  try {
    const w = await callFn<{ text: string; tip: string }>('weather', { city: city.value })
    weather.value = w.text
    weatherTip.value = w.tip
  } catch {
    weather.value = '天气暂不可用'
    weatherTip.value = '可点击刷新重试，不影响生成搭配'
  }
}

function applyCity() {
  const v = cityInput.value.trim().replace(/市$/, '')
  if (!v) return
  city.value = v
  localStorage.setItem('mw_city', v)
  editingCity.value = false
  loadWeather()
}
onMounted(loadWeather)

async function onGenerate() {
  err.value = ''
  busy.value = true
  try {
    await generateLooks(occasion.value, city.value)
    await session.refresh()
    await router.push('/today/looks')
  } catch (e) {
    err.value = errorMessage(e)
    if (e && (e as any).code === 'QUOTA_EXHAUSTED') await router.push('/points/redeem')
  } finally { busy.value = false }
}

async function saveCustom() {
  const v = custom.value.trim()
  if (!v) return
  if (!occasions.includes(v)) occasions.push(v)
  occasion.value = v
  custom.value = ''
  await callFn('profile', { action: 'saveOccasion', occasion: v })
}
</script>

<template>
  <div class="page">
    <div class="card soft">
      <div class="row">
        <div class="grow">
          <div class="label">{{ city }} · 国内城市 <button class="pill" style="border: 0; cursor: pointer" @click="editingCity = !editingCity; cityInput = city">切换城市</button></div>
          <div style="font-size: 18px; font-weight: 600">{{ weather }}</div>
        </div>
        <button class="btn sec mini" @click="loadWeather">刷新</button>
      </div>
      <div v-if="editingCity" class="row" style="margin-top: 8px; gap: 6px">
        <input v-model="cityInput" class="field grow" placeholder="输入国内城市，如 上海" @keyup.enter="applyCity" />
        <button class="btn mini" @click="applyCity">确定</button>
      </div>
      <div class="sub" style="margin-top: 6px">穿衣提示：{{ weatherTip }}</div>
    </div>

    <div class="occasion-head row" style="margin-bottom: 8px">
      <span class="label grow">今日场合</span>
      <button class="btn sec mini" @click="saveCustom">保存自定义场合</button>
    </div>
    <div class="row" style="flex-wrap: wrap; gap: 6px; margin-bottom: 14px">
      <button v-for="o in occasions" :key="o" class="btn mini" :class="{ sec: occasion !== o }" @click="occasion = o">{{ o }}</button>
    </div>
    <input v-model="custom" class="field" placeholder="输入自定义场合，如「周三客户拜访」" />

    <div class="card apricot" style="text-align: center; margin-top: 16px; padding: 20px 16px">
      <div style="font-size: 17px; font-weight: 600">✦ 生成今日 3 套穿搭 ✦</div>
      <div class="sub" style="margin: 6px 0 16px">结合天气 · 场合 · 偏好 · 你的真实衣橱</div>
      <button class="btn block" :disabled="busy" @click="onGenerate">{{ busy ? '正在计算 3 套方案…' : '生成今日 3 套穿搭' }}</button>
      <div class="tiny" style="margin-top: 10px">今日免费剩余 {{ session.freeRemain }}/3 次 · 兑换额度 {{ session.extraCredits }} 次</div>
      <div style="margin-top: 10px">
        <button class="pill" style="border: 0; cursor: pointer" @click="router.push('/points')">
          {{ session.points }} 积分 ›<span v-if="!session.todayChecked" style="color: #c07a4f"> · 可签到</span>
        </button>
      </div>
      <div v-if="err" class="error">{{ err }}</div>
    </div>

    <div v-if="!session.profileDone" class="card soft row">
      <div class="grow"><b style="font-size: 13px">还差：全身照 / 偏好 / 核心单品</b><div class="tiny">补齐后 3 套会更贴合你，也可稍后回来补录</div></div>
      <button class="btn mini" @click="router.push('/onboarding')">去补录</button>
    </div>
    <div class="card row" @click="router.push('/profile')">
      <div class="grow"><b style="font-size: 13px">收藏与历史搭配</b><div class="tiny">回看今天之前的选择</div></div>
      <span class="tiny">›</span>
    </div>
  </div>
</template>
