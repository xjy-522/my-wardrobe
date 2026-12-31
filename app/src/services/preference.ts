/**
 * 穿搭案例「本地图像特征统计」画像分析（零外部依赖）
 * 逐张提取主色 / 饱和度 / 明度 / 前景形态，并结合文件名关键词，
 * 汇总为 6 维度偏好画像；结果随上传案例与偏好排序真实变化。
 * 后续接入视觉大模型时，只需替换本文件入口，云函数接口保持不变。
 */

export interface PreferenceProfile {
  style: Record<string, number>
  color: string[]
  silhouette: string[]
  material: string[]
  occasion: Record<string, number>
  blacklist: string[]
  summary: string
}

export interface CaseFeature {
  name: string
  color: string
  hueName: string
  saturation: number
  lightness: number
  density: number
  aspect: number
}

const HINTS: Array<{ re: RegExp; styles?: string[]; occasions?: string[]; materials?: string[] }> = [
  { re: /通勤|西装|衬衫|西裤|office|blazer|shirt|trouser/i, styles: ['简约', '轻熟'], occasions: ['通勤'], materials: ['棉', '羊毛混纺'] },
  { re: /约会|连衣裙|针织|毛衣|温柔|date|dress|knit|sweater/i, styles: ['温柔', '简约'], occasions: ['约会'], materials: ['针织', '羊毛混纺'] },
  { re: /户外|运动|冲锋|徒步|露营|hike|sport|outdoor|camp/i, styles: ['运动', '休闲'], occasions: ['户外'], materials: ['功能面料', '棉'] },
  { re: /休闲|卫衣|T恤|牛仔|帆布|casual|hoodie|tee|denim/i, styles: ['休闲'], occasions: ['休闲'], materials: ['棉', '牛仔'] },
  { re: /复古|呢子|格纹|皮衣|vintage|tweed|leather|plaid/i, styles: ['复古', '轻熟'], occasions: ['约会', '通勤'], materials: ['羊毛混纺', '皮革'] },
  { re: /羊毛|羊绒|wool|cashmere/i, materials: ['羊毛混纺'] },
  { re: /棉| linen|亚麻|cotton/i, materials: ['棉'] },
  { re: /针织|毛衣|knit|sweater|cardigan/i, materials: ['针织'] },
]

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rr = r / 255, gg = g / 255, bb = b / 255
  const max = Math.max(rr, gg, bb), min = Math.min(rr, gg, bb)
  const l = (max + min) / 2
  const d = max - min
  if (!d) return [0, 0, l]
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  let h = 0
  if (max === rr) h = ((gg - bb) / d + (gg < bb ? 6 : 0)) / 6
  else if (max === gg) h = ((bb - rr) / d + 2) / 6
  else h = ((rr - gg) / d + 4) / 6
  return [h * 360, s, l]
}

function colorLabel(h: number, s: number, l: number): { hue: string; name: string } {
  if (l > 0.86 && s < 0.18) return { hue: '白色系', name: '米白' }
  if (l < 0.22) return { hue: '深色系', name: '黑色' }
  if (s < 0.12) return { hue: l > 0.55 ? '浅灰米' : '中性灰', name: l > 0.55 ? '燕麦米' : '灰色' }
  if (h < 18 || h >= 345) return { hue: '红色系', name: s > 0.5 ? '砖红' : '浅杏' }
  if (h < 45) return { hue: '大地色系', name: l > 0.6 ? '浅杏' : '棕色' }
  if (h < 75) return { hue: '黄色系', name: '暖黄' }
  if (h < 165) return { hue: '绿色系', name: '草木绿' }
  if (h < 255) return { hue: '蓝色系', name: '雾霾蓝' }
  if (h < 300) return { hue: '紫色系', name: '藕紫' }
  return { hue: '粉色系', name: '干枯玫瑰' }
}

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => { URL.revokeObjectURL(url); resolve(img) }
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('图片读取失败')) }
    img.src = url
  })
}

export async function extractCaseFeature(file: File): Promise<CaseFeature | null> {
  try {
    const img = await loadImage(file)
    const size = 64
    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = size
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) return null
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, size, size)
    const scale = Math.min(size / img.naturalWidth, size / img.naturalHeight)
    const dw = img.naturalWidth * scale
    const dh = img.naturalHeight * scale
    ctx.drawImage(img, (size - dw) / 2, (size - dh) / 2, dw, dh)
    const data = ctx.getImageData(0, 0, size, size).data

    const corners = [0, size - 1]
    let br = 0, bg = 0, bb = 0
    for (const x of corners) for (const y of corners) {
      const i = (y * size + x) * 4
      br += data[i]; bg += data[i + 1]; bb += data[i + 2]
    }
    br /= 4; bg /= 4; bb /= 4

    let count = 0, sr = 0, sg = 0, sb = 0
    let minX = size, minY = size, maxX = 0, maxY = 0
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4
      const r = data[i], g = data[i + 1], b = data[i + 2]
      if (Math.abs(r - br) + Math.abs(g - bg) + Math.abs(b - bb) > 48) {
        count++
        sr += r; sg += g; sb += b
        if (x < minX) minX = x
        if (x > maxX) maxX = x
        if (y < minY) minY = y
        if (y > maxY) maxY = y
      }
    }
    // 纯色背景整图时取全图均值，避免前景为空导致画像失真
    if (!count) {
      for (let i = 0; i < data.length; i += 4) { sr += data[i]; sg += data[i + 1]; sb += data[i + 2]; count++ }
      minX = 0; minY = 0; maxX = size - 1; maxY = size - 1
    }
    const [h, s, l] = rgbToHsl(sr / count, sg / count, sb / count)
    const { hue, name } = colorLabel(h, s, l)
    return {
      name: file.name,
      color: name,
      hueName: hue,
      saturation: Math.round(s * 100) / 100,
      lightness: Math.round(l * 100) / 100,
      density: Math.round((count / (size * size)) * 100) / 100,
      aspect: Math.round(((maxX - minX + 1) / Math.max(1, maxY - minY + 1)) * 100) / 100,
    }
  } catch {
    return null
  }
}

function bump(map: Record<string, number>, keys: string[], weight = 1) {
  for (const k of keys) map[k] = (map[k] || 0) + weight
}

function normWeights(raw: Record<string, number>, top = 3): Record<string, number> {
  const sorted = Object.entries(raw).sort((a, b) => b[1] - a[1]).slice(0, top)
  if (!sorted.length) return {}
  const max = sorted[0][1] || 1
  const out: Record<string, number> = {}
  for (const [k, v] of sorted) out[k] = Math.round(Math.min(0.98, Math.max(0.25, v / max)) * 100) / 100
  return out
}

function topKeys(map: Record<string, number>, top = 3): string[] {
  return Object.entries(map).sort((a, b) => b[1] - a[1]).slice(0, top).map(([k]) => k)
}

/** 按案例序列（可带权重，序号 1 权重最高）汇总 6 维画像 */
export function summarizeFeatures(items: Array<{ feature: CaseFeature; weight?: number }>): PreferenceProfile {
  const style: Record<string, number> = {}
  const occasion: Record<string, number> = {}
  const material: Record<string, number> = {}
  const silhouette: Record<string, number> = {}
  const color: Record<string, number> = {}
  const hue: Record<string, number> = {}
  let totalW = 0
  let sW = 0
  let lW = 0
  const weighted = items.filter((x) => x && x.feature)
  const hasOrderWeight = weighted.some((x) => (x.weight || 1) !== 1)

  for (const item of weighted) {
    const ft = item.feature
    const w = Math.max(0.1, Number(item.weight) || 1)
    totalW += w
    sW += ft.saturation * w
    lW += ft.lightness * w
    bump(color, [ft.color], w)
    bump(hue, [ft.hueName], w)
    // 色彩心理映射：低饱和偏简约温柔，高饱和偏个性休闲，深色偏轻熟通勤
    if (ft.saturation < 0.28) bump(style, ['简约', '温柔'], 1.2 * w)
    else if (ft.saturation > 0.52) bump(style, ['休闲', '复古'], 1.1 * w)
    else bump(style, ['简约', '轻熟'], 0.8 * w)
    if (ft.lightness > 0.65) bump(style, ['温柔'], w)
    if (ft.lightness < 0.35) bump(style, ['轻熟'], 1.2 * w)
    // 前景宽高比与密度映射廓形
    if (ft.aspect < 0.72) bump(silhouette, ['修长直筒'], w)
    else if (ft.aspect > 1.32) bump(silhouette, ['宽松廓形'], w)
    else bump(silhouette, ['合身直筒'], w)
    if (ft.density < 0.3) bump(silhouette, ['柔和针织'], 0.8 * w)
    else bump(silhouette, ['利落线条'], 0.6 * w)

    let name = ''
    try { name = decodeURIComponent(ft.name || '') } catch { name = ft.name || '' }
    for (const hint of HINTS) {
      if (hint.re.test(name)) {
        bump(style, hint.styles || [], 1.4 * w)
        bump(occasion, hint.occasions || [], 1.4 * w)
        bump(material, hint.materials || [], 1.4 * w)
      }
    }
  }
  if (!weighted.length) {
    bump(style, ['简约'], 1)
    bump(occasion, ['通勤'], 1)
    bump(silhouette, ['合身直筒'], 1)
    bump(material, ['棉'], 1)
    bump(color, ['燕麦米'], 1)
    bump(hue, ['大地色系'], 1)
  }
  if (!Object.keys(occasion).length) bump(occasion, ['通勤', '休闲'], 1)
  if (!Object.keys(material).length) bump(material, ['棉', '针织'], 1)

  const avgS = totalW ? sW / totalW : 0.3
  const avgL = totalW ? lW / totalW : 0.6
  const dominantHue = topKeys(hue, 1)[0] || '大地色系'
  const tone = dominantHue === '大地色系' || dominantHue === '浅灰米'
    ? '低饱和大地色'
    : avgL > 0.68 ? '柔和浅色' : avgL < 0.35 ? '沉稳深色' : `${dominantHue}系`
  const colors = [tone, ...topKeys(color, 3)].filter((v, i, arr) => arr.indexOf(v) === i).slice(0, 4)
  const styleWeights = normWeights(style, 4)
  const occasionWeights = normWeights(occasion, 3)
  const blacklist = avgS < 0.35
    ? ['荧光色', '高饱和亮色']
    : avgL < 0.4 ? ['大面积浅荧光', '紧身亮片'] : ['全身高饱和撞色', '紧身亮片']
  const topStyle = topKeys(styleWeights, 1)[0] || '简约'
  const topSilhouette = topKeys(silhouette, 1)[0] || '合身直筒'
  const topOccasion = topKeys(occasionWeights, 1)[0] || '通勤'
  const summary = weighted.length
    ? `基于 ${weighted.length} 张案例${hasOrderWeight ? '（按偏好序号加权）' : ''}图像统计：主色偏${colors[0]}，饱和度${avgS < 0.28 ? '偏低' : avgS > 0.52 ? '偏高' : '适中'}，廓形以${topSilhouette}为主，整体偏${topStyle}风格，${topOccasion}场景权重最高。`
    : '暂未识别到有效案例图像，已使用默认建议，请补充 3~10 张穿搭案例。'

  return {
    style: styleWeights,
    color: colors,
    silhouette: topKeys(silhouette, 3),
    material: topKeys(material, 3),
    occasion: occasionWeights,
    blacklist,
    summary,
  }
}

/** 给一批新上传图片生成画像；weights 可用于按偏好序号加权 */
export async function analyzeCasesLocal(files: File[], weights?: number[]): Promise<{ preference: PreferenceProfile; features: CaseFeature[] }> {
  const items: Array<{ feature: CaseFeature; weight?: number }> = []
  const features: CaseFeature[] = []
  for (let i = 0; i < files.length; i++) {
    const ft = await extractCaseFeature(files[i])
    if (ft) {
      features.push(ft)
      items.push({ feature: ft, weight: weights ? weights[i] : 1 })
    }
  }
  return { features, preference: summarizeFeatures(items) }
}

/** 序号 1 起越靠前权重越高：1.5 / 1.35 / 1.2 / 1.05 … */
export function orderWeight(index: number): number {
  return Math.max(0.8, 1.5 - index * 0.15)
}

export const DEFAULT_PREFERENCE: PreferenceProfile = {
  style: { 简约: 0.82, 温柔: 0.68, 轻熟: 0.51 },
  color: ['低饱和大地色', '燕麦米', '浅杏'],
  silhouette: ['合身直筒', '柔和针织'],
  material: ['针织', '棉', '羊毛混纺'],
  occasion: { 通勤: 0.88, 约会: 0.62, 户外: 0.35 },
  blacklist: ['荧光色', '紧身亮片'],
  summary: '上传 3~10 张穿搭案例后，将按图像主色、饱和度与廓形生成你的专属 6 维画像。',
}
