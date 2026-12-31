<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { callFn, errorMessage } from '../services/api'
import { saveImageToAlbum } from '../services/storage'
import { toast } from '../composables/useToast'
import { useSessionStore } from '../stores/session'
import BackHeader from '../components/BackHeader.vue'

const session = useSessionStore()
const records = ref<any[]>([])
const err = ref('')

onMounted(async () => {
  try {
    const r = await callFn<{ records: any[] }>('login', { action: 'inviteRecords' })
    records.value = r.records || []
  } catch (e) { err.value = errorMessage(e) }
})

const inviteUrl = () => `${window.location.origin}${window.location.pathname}#/auth?invite_code=${session.inviteCode}`

async function copyCode() {
  try { await navigator.clipboard.writeText(session.inviteCode); toast('已复制邀请码，发给好友即可') }
  catch { toast(`邀请码：${session.inviteCode}`) }
}

/** 生成浅色邀请海报并保存到相册；不调用系统分享面板 */
async function savePoster() {
  const c = document.createElement('canvas')
  c.width = 720; c.height = 960
  const ctx = c.getContext('2d')!
  ctx.fillStyle = '#FAF7F2'; ctx.fillRect(0, 0, 720, 960)
  ctx.fillStyle = '#F3DFC9'; ctx.fillRect(40, 40, 640, 880)
  ctx.fillStyle = '#3E3934'; ctx.font = '600 40px sans-serif'; ctx.textAlign = 'center'
  ctx.fillText('一起穿出自己的 3 套', 360, 280)
  ctx.font = '24px sans-serif'; ctx.fillText('好友注册即得 100 积分 · 你得 50 积分', 360, 340)
  ctx.font = '600 32px monospace'; ctx.fillText(session.inviteCode, 360, 560)
  const url = c.toDataURL('image/jpeg', 0.9)
  await saveImageToAlbum(url, 'my-wardrobe-invite.jpg')
  toast('邀请海报已保存到相册，由你自行发送')
}
</script>

<template>
  <div class="page">
    <BackHeader title="邀请好友" fallback="/profile" />
    <div class="card apricot" style="text-align: center; padding: 22px 16px">
      <div style="font-size: 18px; font-weight: 600">邀请 1 位好友，你得 50 积分</div>
      <div class="sub" style="margin-top: 6px">好友注册即得 100 积分（仅一级邀请）</div>
      <div class="pill" style="margin-top: 14px">邀请码 {{ session.inviteCode }}</div>
    </div>
    <div class="row" style="gap: 8px">
      <button class="btn sec grow" @click="copyCode">复制邀请码</button>
      <button class="btn sec grow" @click="copyCode">复制邀请链接</button>
    </div>
    <button class="btn block" style="margin-top: 10px" @click="savePoster">生成邀请海报 → 保存到相册</button>
    <div class="tiny" style="text-align: center; margin-top: 6px">不调用系统分享面板，由你自行发送</div>
    <div class="sec-title">邀请记录</div>
    <div v-if="!records.length" class="empty">还没有邀请记录</div>
    <div v-for="r in records" :key="r._id" class="card row" style="padding: 10px 14px">
      <div class="grow"><b style="font-size: 13px">{{ r.phoneMask }}</b><div class="tiny">{{ r.createdAt }}</div></div>
      <span class="pill" :class="{ sage: r.status === '已到账' }">{{ r.status }}</span>
    </div>
    <div class="card soft tiny" style="margin-top: 12px">仅一级邀请；好友完成手机号验证与首个有效动作后奖励由「待解锁」转「已到账」；同设备/手机号/实名重复不计；异常刷量回收；注销后未结算奖励失效。</div>
    <div v-if="err" class="error">{{ err }}</div>
  </div>
</template>
