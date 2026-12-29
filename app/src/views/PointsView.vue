<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { callFn, errorMessage } from '../services/api'
import { useSessionStore } from '../stores/session'
import BackHeader from '../components/BackHeader.vue'

const router = useRouter()
const session = useSessionStore()
const err = ref('')
const busy = ref(false)

onMounted(() => { session.refresh().catch(() => {}) })

async function checkIn() {
  err.value = ''
  busy.value = true
  try {
    const r = await callFn<{ streak: number; points?: number }>('login', { action: 'checkIn' })
    session.streak = r.streak
    if (typeof r.points === 'number') session.points = r.points
    session.todayChecked = true
    await session.refresh()
  } catch (e) { err.value = errorMessage(e) } finally { busy.value = false }
}
</script>

<template>
  <div class="page">
    <BackHeader title="我的积分" fallback="/profile" />

    <div class="card apricot row" style="align-items: flex-start">
      <div class="grow">
        <div class="points-title">
          <span class="label">可用积分</span>
          <button class="btn sec mini" @click="router.push('/points/ledger')">明细 ›</button>
        </div>
        <div style="font-size: 34px; font-weight: 600; line-height: 1.3">{{ session.points }}</div>
        <div class="tiny">长期有效，不过期；仅账号注销清零</div>
      </div>
      <button class="btn sec mini" @click="router.push('/points/rules')">规则 ›</button>
    </div>

    <div class="card">
      <div class="row"><b style="font-size: 14px" class="grow">每日签到 · 已连续 {{ session.streak }} 天</b>
        <button class="btn mini" :disabled="busy || session.todayChecked" @click="checkIn">
          {{ session.todayChecked ? '今日已签到 ✓' : '签到 +2' }}
        </button>
      </div>
      <div class="row" style="justify-content: space-between; margin-top: 12px">
        <span v-for="i in 7" :key="i" class="pill" :class="{ sage: i <= (session.streak % 7 || (session.todayChecked ? 7 : 0)) }">
          {{ i === 7 ? '🎁 +10起' : 'D' + i }}
        </span>
      </div>
      <div class="tiny" style="margin-top: 10px">每满 7 天额外奖 +10 / +15 / +20 / +25 / +30（封顶 30），断签归零不补签</div>
    </div>

    <div class="row" style="gap: 8px">
      <button class="btn sec grow" @click="router.push('/invite')">邀请好友 +50</button>
      <button class="btn grow" @click="router.push('/points/redeem')">去兑换权益</button>
    </div>

    <div v-if="err" class="error">{{ err }}</div>
  </div>
</template>
