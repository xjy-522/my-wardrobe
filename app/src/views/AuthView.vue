<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  startEmailSignUp,
  verifyEmailSignUpOtp,
  signInWithPassword,
  currentUid,
  type SignUpOtpCallback,
} from '../services/auth'
import { errorMessage } from '../services/api'
import { useSessionStore } from '../stores/session'

const route = useRoute()
const router = useRouter()
const session = useSessionStore()

const mode = ref<'login' | 'register'>('register')
const email = ref('')
const account = ref('')
const password = ref('')
const otp = ref('')
const otpCallback = ref<SignUpOtpCallback | null>(null)
const agreed = ref(true)
const busy = ref(false)
const err = ref('')
const inviteCode = String(route.query.invite_code || '')
const targetPath = () => String(route.query.redirect || (session.profileDone ? '/today' : '/onboarding'))

// 已登录状态停在 /auth 时直接进入目标页，避免重复验证
onMounted(() => {
  if (session.uid) router.replace(targetPath())
})

function unwrap<T>(res: { data?: T; error?: any }): T {
  if (res?.error) throw new Error(res.error.message || String(res.error))
  return res?.data as T
}

function switchMode(m: 'login' | 'register') {
  mode.value = m
  otpCallback.value = null
  otp.value = ''
  err.value = ''
}

async function onSubmit() {
  err.value = ''
  if (!agreed.value) { err.value = '请先阅读并同意用户协议、隐私政策与人像处理说明'; return }
  if (!/^(?=.*[A-Za-z])(?=.*\d).{8,32}$/.test(password.value)) {
    err.value = '密码 8~32 位，需包含字母与数字'; return
  }

  busy.value = true
  try {
    if (mode.value === 'register') {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.value.trim())) {
        err.value = '请输入有效邮箱，用于接收注册验证码'; return
      }
      if (otpCallback.value) {
        if (!/^\d{4,8}$/.test(otp.value.trim())) { err.value = '请输入邮箱收到的验证码'; return }
        await verifyEmailSignUpOtp(otpCallback.value, otp.value.trim())
      } else {
        const data = unwrap(await startEmailSignUp(email.value.trim(), password.value))
        if (data?.verifyOtp) {
          otpCallback.value = data.verifyOtp
          busy.value = false
          return
        }
      }
      await session.refresh('', inviteCode)
    } else {
      if (!account.value.trim()) { err.value = '请输入邮箱'; return }
      unwrap(await signInWithPassword(account.value.trim(), password.value))
      await session.refresh()
    }
    // 兜底：若验证回调与 session 刷新存在时序差，确保 uid 就绪后再跳转
    if (!session.uid) await session.initialize()
    if (!session.uid) {
      const uid = await currentUid()
      if (uid) {
        session.uid = uid
        await session.refresh(uid)
      }
    }
    await router.replace(targetPath())
  } catch (e) {
    err.value = errorMessage(e)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="page" style="padding-top: 8px">
    <div class="topbar" style="margin: -16px -16px 16px; padding-left: 16px">
      <span class="tt">注册 / 登录</span>
    </div>
    <div v-if="inviteCode" class="notice">来自好友的邀请，注册后你得 100 积分、好友得 50 积分</div>
    <h2 class="sec-title">欢迎来到 my-wardrobe</h2>
    <div class="sub" style="margin-bottom: 16px">登录后建立专属衣橱，按 4 步补齐即可生成每日 3 套</div>
    <div class="card">
      <div class="row" style="margin-bottom: 12px">
        <button class="btn mini" :class="{ sec: mode !== 'register' }" @click="switchMode('register')">注册</button>
        <button class="btn mini" :class="{ sec: mode !== 'login' }" @click="switchMode('login')">登录</button>
      </div>

      <template v-if="mode === 'register'">
        <input v-if="!otpCallback" v-model="email" class="field" type="email" placeholder="邮箱（用于接收注册验证码）" />
        <div v-else class="soft" style="padding:10px 12px;border-radius:10px;font-size:13px">
          验证码已发送至 {{ email }}，请输入后完成注册
        </div>
        <input v-if="otpCallback" v-model="otp" class="field" style="margin-top: 10px" inputmode="numeric" maxlength="8" placeholder="邮箱验证码" />
      </template>
      <template v-else>
        <input v-model="account" class="field" type="email" placeholder="邮箱" />
      </template>

      <input v-model="password" class="field" style="margin-top: 10px" type="password" placeholder="密码（8~32 位，字母 + 数字）" />
      <label class="row tiny" style="margin-top: 12px; align-items: flex-start">
        <input v-model="agreed" type="checkbox" />
        <span>已阅读并同意用户协议、隐私政策与人像处理说明</span>
      </label>
      <div v-if="err" class="error">{{ err }}</div>
      <button class="btn block" style="margin-top: 14px" :disabled="busy" @click="onSubmit">
        {{ busy ? '处理中…' : (otpCallback ? '验证并继续（赠 100 积分）' : mode === 'register' ? '获取验证码并注册（赠 100 积分）' : '登录并继续') }}
      </button>
    </div>
    <div class="tiny">本产品需登录使用；人像信息单独授权、仅用于生成试穿效果图，长期有效，可随时删除。</div>
  </div>
</template>
