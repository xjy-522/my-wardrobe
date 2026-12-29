<script setup lang="ts">
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { callFn, errorMessage } from '../services/api'
import { useSessionStore } from '../stores/session'

const router = useRouter()
const session = useSessionStore()
const confirmOpen = ref(false)
const busy = ref(false)
const err = ref('')

async function doLogout() {
  err.value = ''
  busy.value = true
  try {
    // 注销：云函数彻底删除自有数据、COS 文件与第三方侧人像，再清本地会话
    await callFn('deleteAccount', {})
    await session.logout()
    await router.replace('/launch')
  } catch (e) { err.value = errorMessage(e) } finally { busy.value = false }
}
</script>

<template>
  <div class="page">
    <div class="topbar" style="margin: -16px -14px 16px"><span class="tt">我的</span></div>
    <div class="card row">
      <div class="avatar" style="width: 44px; height: 44px; border-radius: 999px; background: var(--soft); display: flex; align-items: center; justify-content: center">L</div>
      <div class="grow" style="margin-left: 8px"><b style="font-size: 15px">我的账号</b><div class="tiny">{{ session.phone }}</div></div>
      <button class="pill" style="border: 0; cursor: pointer" @click="router.push('/points')">{{ session.points }} 积分 ›</button>
    </div>
    <div class="card row" @click="router.push('/points')"><div class="grow"><b style="font-size: 13px">我的积分 / 每日签到</b><div class="tiny">长期有效 · 签到 +2/天</div></div><span class="tiny">›</span></div>
    <div class="card row" @click="router.push('/invite')"><div class="grow"><b style="font-size: 13px">邀请好友得 50 积分</b><div class="tiny">仅一级邀请</div></div><span class="tiny">›</span></div>
    <div class="card row" @click="router.push('/onboarding')"><div class="grow"><b style="font-size: 13px">形象与照片管理</b><div class="tiny">单独授权 · 可随时删除</div></div><span class="tiny">›</span></div>
    <div class="card row" @click="session.logout().then(() => router.replace('/launch'))"><div class="grow"><b style="font-size: 13px">退出登录</b></div><span class="tiny">›</span></div>
    <div class="card soft tiny">图片与数据长期有效，除非主动删除；积分长期有效不过期，注销时清零。</div>
    <button class="btn sec block" @click="confirmOpen = true">注销账号（删除全部个人数据）</button>

    <div v-if="confirmOpen" class="mw-modal center" @click.self="confirmOpen = false">
      <div class="mw-sheet confirm-card">
        <b class="confirm-title">确认注销账号？</b>
        <div class="sub confirm-desc">将彻底删除全部人像、穿搭案例、衣橱单品、搭配与历史合成图（含云存储与第三方侧）；积分余额 {{ session.points }} 与流水同步清零，未结算邀请奖励失效。此操作不可恢复。</div>
        <div v-if="err" class="error">{{ err }}</div>
        <div class="row confirm-actions">
          <button class="btn sec" @click="confirmOpen = false">取消</button>
          <button class="btn" :disabled="busy" @click="doLogout">确认注销</button>
        </div>
      </div>
    </div>
  </div>
</template>
