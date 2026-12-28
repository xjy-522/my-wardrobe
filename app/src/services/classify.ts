/**
 * 衣橱单品「上传即自动分类」轻量分类器
 * 1) 优先按文件名关键词识别（中英文，准确率最高）
 * 2) 兜底按图片前景形态（占比 / 宽高比 / 位置）推断类别
 * 3) 同时提取主色调，供后续穿搭规则使用
 * 结果仅为建议，用户在预览面板可一键改分类。
 */

export const ITEM_CATEGORIES = ['上装', '下装', '外套', '连身装', '鞋子', '首饰', '配饰'] as const
export type ItemCategory = (typeof ITEM_CATEGORIES)[number]

export interface ClassifyResult {
  category: string
  color: string
  by: 'name' | 'visual' | 'default'
}

const KEYWORDS: Array<{ category: ItemCategory; re: RegExp }> = [
  { category: '鞋子', re: /鞋子|运动鞋|皮鞋|靴|高跟|凉鞋|拖鞋|板鞋|shoe|sneaker|boot|heel|loafer|sandal/i },
  { category: '首饰', re: /首饰|项链|耳环|耳钉|戒指|手链|手镯|胸针|吊坠|jewel|necklace|earring|ring|bracelet|pendant/i },
  { category: '连身装', re: /连衣裙|连身|连体|裙装|礼服|dress|jumpsuit|romper|gown/i },
  { category: '外套', re: /外套|大衣|风衣|夹克|西装|羽绒|棉服|披肩|开衫|coat|jacket|blazer|trench|parka|cardigan/i },
  { category: '下装', re: /下装|裤子|牛仔裤|短裤|半身裙|长裤|阔腿裤|西裤|裤裙|pant|jean|skirt|trouser|shorts/i },
  { category: '配饰', re: /包包|手提包|背包|帽子|围巾|腰带|眼镜|袜子|手套|领带|bag|hat|cap|scarf|belt|glass|sock|glove|tie/i },
  { category: '上装', re: /上装|上衣|t恤|衬衫|针织|毛衣|卫衣|背心|打底|polo|top|shirt|tee|sweater|hoodie|blouse|vest/i },
]

const COLORS: Array<{ name: string; test: (r: number, g: number, b: number) => boolean }> = [
  { name: '黑色', test: (r, g, b) => Math.max(r, g, b) < 70 },
  { name: '白色', test: (r, g, b) => Math.min(r, g, b) > 218 && Math.max(r, g, b) - Math.min(r, g, b) < 28 },
  { name: '米色', test: (r, g, b) => r > 175 && g > 155 && b > 115 && r >= g && g >= b && r - b < 85 },
  { name: '棕色', test: (r, g, b) => r > 80 && r > g && g >= b && r - b > 35 && r < 190 },
  { name: '灰色', test: (r, g, b) => Math.max(r, g, b) - Math.min(r, g, b) < 26 },
  { name: '蓝色', test: (r, g, b) => b > r + 18 && b > g + 6 },
  { name: '绿色', test: (r, g, b) => g > r + 14 && g > b + 8 },
  { name: '红色', test: (r, g, b) => r > g + 45 && r > b + 45 },
  { name: '粉色', test: (r, g, b) => r > 170 && b > 120 && r > g + 25 && b > g + 10 },
  { name: '黄色', test: (r, g, b) => r > 150 && g > 130 && b < g - 30 },
  { name: '紫色', test: (r, g, b) => b > g + 25 && r > g + 15 },
]

function colorName(r: number, g: number, b: number): string {
  for (const c of COLORS) if (c.test(r, g, b)) return c.name
  return '混色'
}

function byFileName(name: string): ItemCategory | '' {
  const clean = decodeURIComponent(name || '').replace(/[_\-]+/g, ' ')
  for (const rule of KEYWORDS) if (rule.re.test(clean)) return rule.category
  return ''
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

async function analyzeVisual(file: File): Promise<{ category: ItemCategory; color: string }> {
  const img = await loadImage(file)
  const size = 64
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return { category: '上装', color: '混色' }
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, size, size)
  // 等比缩放居中，保留原图宽高比用于形态判断
  const scale = Math.min(size / img.naturalWidth, size / img.naturalHeight)
  const dw = img.naturalWidth * scale
  const dh = img.naturalHeight * scale
  ctx.drawImage(img, (size - dw) / 2, (size - dh) / 2, dw, dh)
  const data = ctx.getImageData(0, 0, size, size).data

  // 取四角平均色作为背景参考
  const corners = [0, size - 1]
  let br = 0, bg = 0, bb = 0
  for (const x of corners) for (const y of corners) {
    const i = (y * size + x) * 4
    br += data[i]; bg += data[i + 1]; bb += data[i + 2]
  }
  br /= 4; bg /= 4; bb /= 4

  let minX = size, minY = size, maxX = 0, maxY = 0, count = 0
  let sr = 0, sg = 0, sb = 0
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = (y * size + x) * 4
    const r = data[i], g = data[i + 1], b = data[i + 2]
    const diff = Math.abs(r - br) + Math.abs(g - bg) + Math.abs(b - bb)
    if (diff > 54) {
      count++
      sr += r; sg += g; sb += b
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
    }
  }
  const density = count / (size * size)
  const color = count ? colorName(sr / count, sg / count, sb / count) : '混色'
  if (count < 40) return { category: '配饰', color }

  const bw = Math.max(1, maxX - minX + 1)
  const bh = Math.max(1, maxY - minY + 1)
  const aspect = bw / bh
  const heightRatio = bh / size
  const centerY = (minY + maxY) / 2 / size

  let category: ItemCategory = '上装'
  if (density < 0.12 || (bw < 22 && bh < 22)) {
    category = '首饰'
  } else if (aspect > 1.35 && density < 0.42) {
    category = centerY > 0.58 ? '鞋子' : '配饰'
  } else if (aspect < 0.62 && heightRatio > 0.72) {
    category = density < 0.32 ? '连身装' : '下装'
  } else if (aspect > 0.85 && aspect < 1.25 && heightRatio > 0.78 && centerY < 0.48) {
    category = '外套'
  }
  return { category, color }
}

export async function classifyImage(file: File): Promise<ClassifyResult> {
  const nameHit = byFileName(file.name)
  try {
    const visual = await analyzeVisual(file)
    if (nameHit) return { category: nameHit, color: visual.color, by: 'name' }
    return { category: visual.category, color: visual.color, by: 'visual' }
  } catch {
    return {
      category: nameHit || '上装',
      color: '待校对',
      by: nameHit ? 'name' : 'default',
    }
  }
}
