<script setup lang="ts">
import { useRouter } from 'vue-router'

const router = useRouter()

const tiers = [
  { days: '满 7 天', bonus: '+10', total: '12' },
  { days: '满 14 天', bonus: '+15', total: '17' },
  { days: '满 21 天', bonus: '+20', total: '22' },
  { days: '满 28 天', bonus: '+25', total: '27' },
  { days: '满 35 天起', bonus: '+30', total: '32' },
]
</script>

<template>
  <div class="page">
    <div class="topbar" style="margin: -16px -14px 16px">
      <button @click="router.back()">‹ 返回</button>
      <span class="tt">积分规则</span>
    </div>

    <div class="card apricot">
      <div class="label">积分说明</div>
      <div class="sub" style="margin-top: 6px">积分用于解锁 AI 合成次数与高清输出，长期有效、不过期，仅在账号注销时清零。</div>
    </div>

    <div class="rule-title">如何获得</div>
    <div class="card">
      <div class="rule-row"><span>新用户注册</span><b class="plus">+100</b></div>
      <div class="rule-row"><span>邀请好友（一级，完成首个有效动作后到账）</span><b class="plus">+50</b></div>
      <div class="rule-row"><span>每日签到</span><b class="plus">+2</b></div>
      <div class="rule-row last"><span>连续签到 7 天额外奖励</span><b class="plus">+10 ~ +30</b></div>
    </div>

    <div class="rule-title">连续签到阶梯</div>
    <div class="card">
      <div class="rule-head"><span>连续天数</span><span>额外奖励</span><span>当日合计</span></div>
      <div v-for="t in tiers" :key="t.days" class="rule-tier">
        <span>{{ t.days }}</span><b class="plus">{{ t.bonus }}</b><span class="tiny">{{ t.total }} 分</span>
      </div>
      <div class="tiny" style="margin-top: 10px">每满 7 天额外奖递增 5 分，封顶 30 分；含基础 2 分，单日最高 32 分。断签后连续天数归零，不补签。</div>
    </div>

    <div class="rule-title">积分用途</div>
    <div class="card">
      <div class="rule-row"><span>每日免费 AI 合成</span><b>3 次 / 天</b></div>
      <div class="rule-row"><span>兑换额外 3 次合成</span><b class="minus">30 分</b></div>
      <div class="rule-row last"><span>兑换高清效果图输出</span><b class="minus">20 分 / 次</b></div>
      <div class="tiny" style="margin-top: 10px">第三方合成失败时不扣次数；兑换所得次数长期有效，用完为止。</div>
    </div>

    <div class="rule-title">有效期与风控</div>
    <div class="card soft">
      <div class="sub">积分长期有效，不过期；注销账号时余额与流水同步清零，未结算邀请奖励失效。如同设备 30 天内 ≥3 账号连续签到、同 IP 单日 ≥10 账号集中签到，或检测到明显刷量，将暂时冻结并回收异常积分。</div>
    </div>
  </div>
</template>
