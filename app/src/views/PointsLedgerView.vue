<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { callFn, errorMessage } from '../services/api'
import { useSessionStore } from '../stores/session'

type LedgerRow = { _id: string; title: string; delta: number; status: string; createdAt: string }

const router = useRouter()
const session = useSessionStore()
const ledger = ref<LedgerRow[]>([])
const filter = ref<'all' | 'in' | 'out'>('all')
const err = ref('')
const busy = ref(false)

function fmtTime(raw: string): string {
  const d = new Date(raw)
  if (Number.isNaN(d.getTime())) return String(raw || '')
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`
}
function fmtDay(raw: string): string {
  const d = new Date(raw)
  if (Number.isNaN(d.getTime())) return String(raw || '').slice(0, 10)
  const today = new Date()
  const same = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
  const y = new Date(today.getTime() - 86400000)
  if (same(d, today)) return '今天'
  if (same(d, y)) return '昨天'
  return `${d.getMonth() + 1}月${d.getDate()}日`
}

const rows = computed(() => ledger.value.filter((r) => {
  const n = Number(r.delta || 0)
  return filter.value === 'all' || (filter.value === 'in' ? n > 0 : n < 0)
}))
const groups = computed(() => {
  const out: { day: string; rows: LedgerRow[] }[] = []
  for (const r of rows.value) {
    const day = fmtDay(r.createdAt)
    const g = out.find((x) => x.day === day)
    if (g) g.rows.push(r)
    else out.push({ day, rows: [r] })
  }
  return out
})
const earned = computed(() => ledger.value.filter((r) => Number(r.delta) > 0).reduce((s, r) => s + Number(r.delta), 0))
const spent = computed(() => ledger.value.filter((r) => Number(r.delta) < 0).reduce((s, r) => s - Number(r.delta), 0))

async function load() {
  busy.value = true
  err.value = ''
  try {
    const r = await callFn<{ ledger: LedgerRow[] }>('login', { action: 'ledger' })
    ledger.value = r.ledger || []
  } catch (e) { err.value = errorMessage(e) } finally { busy.value = false }
}
onMounted(load)
</script>

<template>
  <div class="page">
    <div class="topbar" style="margin: -16px -14px 16px">
      <button @click="router.back()">‹ 返回</button>
      <span class="tt">积分明细</span>
    </div>

    <div class="card apricot">
      <div class="row" style="align-items: flex-end; justify-content: space-between">
        <div>
          <div class="label">当前可用</div>
          <div style="font-size: 30px; font-weight: 600; line-height: 1.25">{{ session.points }}</div>
        </div>
        <div class="ledger-sum">
          <div class="tiny">累计获得 <b class="plus">+{{ earned }}</b></div>
          <div class="tiny">累计消耗 <b class="minus">-{{ spent }}</b></div>
        </div>
      </div>
    </div>

    <div class="row ledger-filters">
      <button class="pill-btn" :class="{ on: filter === 'all' }" @click="filter = 'all'">全部 {{ ledger.length }}</button>
      <button class="pill-btn" :class="{ on: filter === 'in' }" @click="filter = 'in'">收入</button>
      <button class="pill-btn" :class="{ on: filter === 'out' }" @click="filter = 'out'">支出</button>
    </div>

    <div v-if="err" class="error">{{ err }}</div>
    <div v-else-if="busy && !ledger.length" class="empty">正在加载明细…</div>
    <div v-else-if="!rows.length" class="empty">暂无相关积分记录</div>

    <template v-else>
      <div v-for="g in groups" :key="g.day" class="ledger-group">
        <div class="ledger-day">{{ g.day }}</div>
        <div v-for="row in g.rows" :key="row._id" class="card ledger-item">
          <div class="grow">
            <b style="font-size: 13px">{{ row.title }}</b>
            <div class="tiny" style="margin-top: 4px">{{ fmtTime(row.createdAt) }} · {{ row.status }}</div>
          </div>
          <b class="ledger-delta" :class="Number(row.delta) > 0 ? 'plus' : 'minus'">
            {{ Number(row.delta) > 0 ? '+' + row.delta : row.delta }}
          </b>
        </div>
      </div>
    </template>
  </div>
</template>
