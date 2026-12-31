<script setup lang="ts">
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { callFn, errorMessage } from '../services/api'
import { toast } from '../composables/useToast'
import { useSessionStore } from '../stores/session'
import BackHeader from '../components/BackHeader.vue'

const router = useRouter()
const session = useSessionStore()
const err = ref('')
const busy = ref(false)

async function redeem(kind: 'pack' | 'hd', cost: number) {
  if (session.points < cost) {
    err.value = `还差 ${cost - session.points} 积分，去邀请好友吧`
    return
  }
  err.value = ''
  busy.value = true
  try {
    await callFn('login', { action: 'redeem', kind })
    await session.refresh()
    toast('兑换成功，权益已到账（长期有效，用完为止）')
  } catch (e) { err.value = errorMessage(e) } finally { busy.value = false }
}
</script>

<template>
  <div class="page">
    <BackHeader title="积分兑换" fallback="/points" />
    <div class="card soft">可用积分 <b>{{ session.points }}</b> · 兑换所得次数长期有效</div>
    <div class="card row">
      <div class="grow"><b style="font-size: 14px">额外 3 次 AI 合成</b><div class="tiny">30 积分 · 1 次 = 1 套效果图</div></div>
      <button class="btn mini" :disabled="busy" @click="redeem('pack', 30)">兑换</button>
    </div>
    <div class="card row">
      <div class="grow"><b style="font-size: 14px">高清效果图输出</b><div class="tiny">20 积分 / 次 · 任一套导出高清并保存</div></div>
      <button class="btn mini" :disabled="busy" @click="redeem('hd', 20)">兑换</button>
    </div>
    <div class="card soft tiny">衣橱容量扩展 / 优先合成队列：规划中，本期不可兑。</div>
    <div v-if="err" class="error">{{ err }}</div>
    <button class="btn sec block" style="margin-top: 8px" @click="router.push('/invite')">积分不够？邀请好友 +50</button>
  </div>
</template>
