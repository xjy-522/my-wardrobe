<script setup lang="ts">
import { useRouter } from 'vue-router'
const router = useRouter()
</script>

<template>
  <div class="page" style="padding-top: 48px">
    <div style="text-align: center; margin-bottom: 28px">
      <div class="label">MY-WARDROBE</div>
      <h1 style="font-size: 24px; font-weight: 600; letter-spacing: .04em; margin: 12px 0 6px">每天 3 套，穿给自己看</h1>
      <div class="sub">AI 智能衣橱与每日穿搭助手</div>
    </div>
    <div class="card">
      <div class="row"><span class="pill sage">01</span><b style="font-size: 14px">整套组合试穿</b></div>
      <div class="sub" style="margin: 6px 0 0 38px">把真实衣橱合成到你的全身照上</div>
    </div>
    <div class="card">
      <div class="row"><span class="pill sage">02</span><b style="font-size: 14px">按天气与场合推荐</b></div>
      <div class="sub" style="margin: 6px 0 0 38px">每天生成 3 套差异化完整穿搭</div>
    </div>
    <div class="card">
      <div class="row"><span class="pill sage">03</span><b style="font-size: 14px">读懂你的穿衣偏好</b></div>
      <div class="sub" style="margin: 6px 0 0 38px">上传穿搭案例，自动提炼风格画像</div>
    </div>
    <button class="btn block" style="margin-top: 24px" @click="router.push('/auth')">手机号登录 / 注册，开始使用</button>
    <div class="tiny" style="text-align: center; margin-top: 10px">需登录后建立个人衣橱与数字形象，不提供游客浏览</div>
  </div>
</template>
