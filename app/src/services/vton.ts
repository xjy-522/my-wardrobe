import { callFn } from './api'

export interface LookItem {
  fileID: string
  name: string
  category: string
  color: string
  reason: string
}

export interface Look {
  key: 'A' | 'B' | 'C'
  strategy: '偏好优先' | '天气最优' | '新鲜感'
  score: number
  headline: string
  weatherNote: string
  occasionNote: string
  highlight: string
  items: LookItem[]
  tryonStatus: 'ready' | 'processing' | 'fallback'
  tryonFileID?: string
  fallbackFlatLay?: string[]
}

export interface GenerateResult {
  date: string
  freeRemain: number
  looks: Look[]
}

/** 云函数内完成搭配计算 + 第三方 VTON 适配 + 失败降级；前端只消费结果 */
export function generateLooks(occasion: string, city: string) {
  return callFn<GenerateResult>('generateLooks', { occasion, city })
}
