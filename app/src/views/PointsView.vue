<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { callFn, errorMessage } from '../services/api'
import { useSessionStore } from '../stores/session'

const router = useRouter()
const session = useSessionStore()
const tab = ref<'ledger' | 'rules'>('ledger')
const ledger = ref<any[]>([])
const err = ref('')
const busy = ref(false)
const ruleOpen = ref(false)

onMounted(loadLedger)
async function loadLedger() {
  try {
    const r = await callFn<{ ledger: any[] }>('login', { action: 'ledger' })
    ledger.value = r.ledger || []
  } catch (e) { err.value = errorMessage(e) }
}

async function checkIn() {
  err.value = ''
  busy.value = true
  try {
    const r = await callFn<{ streak: number; points?: number }>('login', { action: 'checkIn' })
    session.streak = r.streak
    if (typeof r.points === 'number') session.points = r.points
    session.todayChecked = true
    await session.refresh()
    await loadLedger()
  } catch (e) { err.value = errorMessage(e) } finally { busy.value = false }
}
</script>

<template>
  <div class="page">
    <div class="topbar" style="margin: -16px -14px 16px"><span class="tt">我的积分</span></div>
    <div class="card apricot">
      <div class="label">可用积分</div>
      <div style="font-size: 34px; font-weight: 600; line-height: 1.3">{{ session.points }}</div>
      <div class="tiny">长期有效，不过期；仅账号注销清零</div>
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
      <div class="row" style="margin-top: 10px">
        <button class="btn sec mini" @click="ruleOpen = !ruleOpen">连续奖励规则 {{ ruleOpen ? '▴' : '▾' }}</button>
      </div>
      <div v-if="ruleOpen" class="sub" style="margin-top: 8px">额外奖 = min(10 + 5 × (满 7 天周期数 - 1), 30)；含基础 2 分单日最高 32 分。仅同设备 30 天内 ≥3 账号连续签到或同 IP 单日 ≥10 账号集中签到触发冻结核查。</div>
    </div>

    <div class="row" style="gap: 8px">
      <button class="btn sec grow" @click="router.push('/invite')">邀请好友 +50</button>
      <button class="btn grow" @click="router.push('/points/redeem')">去兑换权益</button>
    </div>

    <div class="row" style="margin-top: 18px; border-bottom: 1px solid var(--line)">
      <button class="btn mini" :class="{ sec: tab !== 'ledger' }" @click="tab = 'ledger'">明细</button>
      <button class="btn mini" :class="{ sec: tab !== 'rules' }" @click="tab = 'rules'">规则</button>
    </div>
    <div v-if="tab === 'ledger'" style="margin-top: 10px">
      <div v-if="!ledger.length" class="empty">还没有积分记录</div>
      <div v-for="row in ledger" :key="row._id" class="card row" style="padding: 10px 14px">
        <div class="grow"><b style="font-size: 13px">{{ row.title }}</b><div class="tiny">{{ row.createdAt }}</div></div>
        <b style="font-size: 14px">{{ row.delta > 0 ? '+' + row.delta : row.delta }}</b>
        <span class="pill">{{ row.status }}</span>
      </div>
    </div>
    <div v-else class="card soft" style="margin-top: 10px">
      <div class="sub">新用户注册 +100；仅一级邀请 +50（好友完成手机号验证与首个有效动作后由「待解锁」转「已到账」）；同手机号/设备/实名去重；异常刷量回收；注销清零。兑换「额外 3 次合成」30 积分、「高清效果图输出」20 积分/次；每日免费 3 次合成，第三方失败不扣次数。</div>
    </div>
    <div v-if="err" class="error">{{ err }}</div>
  </div>
</template>
