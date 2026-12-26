import { defineStore } from 'pinia'
import { bootstrapUser, currentUid, signOut } from '../services/auth'
import { callFn } from '../services/api'
import type { UserProfile } from '../types'

export const useSessionStore = defineStore('session', {
  state: () => ({
    ready: false,
    uid: '',
    phone: '',
    points: 0,
    streak: 0,
    todayChecked: false,
    freeRemain: 3,
    extraCredits: 0,
    hdCredits: 0,
    profileDone: false,
    fullPhotoFileID: '',
    authorized: false,
    inviteCode: '',
  }),
  actions: {
    async initialize() {
      try {
        const uid = await currentUid()
        if (uid) await this.refresh(uid)
      } finally {
        this.ready = true
      }
    },
    apply(p: UserProfile) {
      this.uid = p.uid
      this.phone = p.phone
      this.points = p.points
      this.streak = p.streak
      this.todayChecked = p.todayChecked
      this.freeRemain = p.freeRemain
      this.extraCredits = p.extraCredits
      this.hdCredits = p.hdCredits
      this.profileDone = p.profileDone
      this.fullPhotoFileID = p.fullPhotoFileID
      this.authorized = p.authorized
      this.inviteCode = p.inviteCode
    },
    /** 幂等：云函数 login 只在首次注册时发放 100 积分 */
    async refresh(uid?: string, inviteCode?: string) {
      const p = await bootstrapUser(inviteCode)
      this.apply(p)
      // 云函数未回传 uid（旧版本代码）时，从平台 token 兜底，避免守卫反复打回登录页
      if (!this.uid) this.uid = await currentUid()
      return p
    },
    async logout() {
      await signOut()
      this.$reset()
      this.ready = true
    },
    async readLedger() {
      return callFn('login', { action: 'ledger' })
    },
  },
})
