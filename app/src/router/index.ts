import { createRouter, createWebHashHistory } from 'vue-router'
import { useSessionStore } from '../stores/session'

/**
 * 路由与《原型页面结构》v1.6 对齐；强制登录，不设访客浏览态。
 * 仅 /launch 与 /auth 不需要鉴权，其余全部由全局守卫拦截到 /auth。
 */
const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', redirect: '/launch' },
    { path: '/launch', name: 'launch', component: () => import('../views/LaunchView.vue'), meta: { public: true } },
    { path: '/auth', name: 'auth', component: () => import('../views/AuthView.vue'), meta: { public: true } },
    { path: '/onboarding', name: 'onboarding', component: () => import('../views/OnboardingView.vue') },
    { path: '/today', name: 'today', component: () => import('../views/TodayView.vue') },
    { path: '/today/looks', name: 'looks', component: () => import('../views/LooksView.vue') },
    { path: '/wardrobe', name: 'wardrobe', component: () => import('../views/WardrobeView.vue') },
    { path: '/preference', name: 'preference', component: () => import('../views/PreferenceView.vue') },
    { path: '/preference/cases', name: 'preference-cases', component: () => import('../views/CaseLibraryView.vue') },
    { path: '/points', name: 'points', component: () => import('../views/PointsView.vue') },
    { path: '/points/ledger', name: 'points-ledger', component: () => import('../views/PointsLedgerView.vue') },
    { path: '/points/rules', name: 'points-rules', component: () => import('../views/PointsRulesView.vue') },
    { path: '/points/redeem', name: 'redeem', component: () => import('../views/RedeemView.vue') },
    { path: '/invite', name: 'invite', component: () => import('../views/InviteView.vue') },
    { path: '/profile', name: 'profile', component: () => import('../views/ProfileView.vue') },
    { path: '/:pathMatch(.*)*', redirect: '/today' },
  ],
})

router.beforeEach(async (to) => {
  const session = useSessionStore()
  if (!session.ready) await session.initialize()
  const isPublic = Boolean(to.meta.public)
  if (!isPublic && !session.uid) {
    return { path: '/auth', query: { redirect: to.fullPath } }
  }
  // 已登录却停在登录页时，直接进入原目标页
  if (to.path === '/auth' && session.uid) {
    return String(to.query.redirect || (session.profileDone ? '/today' : '/onboarding'))
  }
  return true
})

export default router
