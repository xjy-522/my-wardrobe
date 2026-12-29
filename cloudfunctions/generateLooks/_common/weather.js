/**
 * 国内天气服务适配层（供 weather / generateLooks 共享）：
 * 1) 配置 QWEATHER_KEY（和风天气）时优先走国内合规服务，支持任意中文城市；
 * 2) 未配置 Key 时走免 Key 的 Open-Meteo + 内置中国城市坐标表，保证联调即真实天气；
 * 3) 外部服务不可用时回退 sample 并标记 degraded，不阻塞搭配流程。
 */
const CITIES = {
  常州: [31.77359, 119.95401], 北京: [39.9042, 116.4074], 上海: [31.22222, 121.45806],
  广州: [23.1291, 113.2644], 深圳: [22.5431, 114.0579], 杭州: [30.2741, 120.1551],
  南京: [32.0603, 118.7969], 苏州: [31.2989, 120.5853], 无锡: [31.4912, 120.3119],
  成都: [30.5728, 104.0668], 武汉: [30.5928, 114.3055], 西安: [34.3416, 108.9398],
  重庆: [29.5630, 106.5516], 天津: [39.3434, 117.3616], 长沙: [28.2282, 112.9388],
  郑州: [34.7466, 113.6254], 青岛: [36.0671, 120.3826], 宁波: [29.8683, 121.5440],
  合肥: [31.8206, 117.2272], 福州: [26.0745, 119.2965], 厦门: [24.4798, 118.0894],
  济南: [36.6512, 117.1201], 大连: [38.9140, 121.6147], 沈阳: [41.8057, 123.4315],
  哈尔滨: [45.8038, 126.5349], 长春: [43.8171, 125.3235], 石家庄: [38.0428, 114.5149],
  太原: [37.8706, 112.5489], 昆明: [25.0389, 102.7183], 贵阳: [26.6470, 106.6302],
  南宁: [22.8170, 108.3665], 海口: [20.0440, 110.1999], 兰州: [36.0611, 103.8343],
  乌鲁木齐: [43.8256, 87.6168], 呼和浩特: [40.8426, 111.7492], 银川: [38.4872, 106.2309],
  西宁: [36.6171, 101.7782], 拉萨: [29.6525, 91.1721], 南昌: [28.6829, 115.8582],
  温州: [27.9944, 120.6994], 绍兴: [30.0025, 120.5797], 嘉兴: [30.7460, 120.7555],
  南通: [31.9802, 120.8943], 徐州: [34.2058, 117.2843], 扬州: [32.3935, 119.4129],
  镇江: [32.1877, 119.4254], 泰州: [32.4558, 119.9231], 盐城: [33.3484, 120.1624],
}

const WMO = {
  0: '晴', 1: '晴间多云', 2: '多云', 3: '阴', 45: '雾', 48: '雾凇',
  51: '毛毛雨', 53: '小雨', 55: '中雨', 56: '冻雨', 57: '冻雨',
  61: '小雨', 63: '中雨', 65: '大雨', 66: '冻雨', 67: '冻雨',
  71: '小雪', 73: '中雪', 75: '大雪', 77: '雪粒',
  80: '阵雨', 81: '阵雨', 82: '强阵雨', 85: '阵雪', 86: '阵雪',
  95: '雷阵雨', 96: '雷阵雨伴冰雹', 99: '雷暴伴冰雹',
}

function dressingTip(low, high, phenomenon) {
  const avg = (low + high) / 2
  let base = '长袖 + 长裤'
  if (avg >= 28) base = '短袖 / 薄裙 + 透气鞋'
  else if (avg >= 23) base = '短袖或薄长袖 + 单裤'
  else if (avg >= 18) base = '针织 / 衬衫 + 长裤'
  else if (avg >= 12) base = '针织 + 防风外套 + 长裤'
  else if (avg >= 5) base = '厚外套 / 大衣 + 长裤'
  else base = '羽绒服 + 保暖内搭'
  if (/雨/.test(phenomenon)) base += '；防水鞋面，避免露趾鞋'
  if (/雪/.test(phenomenon)) base += '；防滑保暖鞋'
  if (/风/.test(phenomenon)) base += '；加防风外层'
  if (high - low >= 8) base += '；早晚温差大，建议叠穿'
  return base
}

function normalizeCity(raw) {
  return String(raw || '常州').trim().replace(/市$/, '') || '常州'
}

function buildResult(city, low, high, phenomenon, source, extra = {}) {
  return {
    city,
    low: Math.round(low),
    high: Math.round(high),
    phenomenon,
    text: `${Math.round(low)}~${Math.round(high)}℃ ${phenomenon}`,
    tip: dressingTip(low, high, phenomenon),
    source,
    updatedAt: new Date().toISOString(),
    ...extra,
  }
}

/** 和风天气（国内合规，环境变量 QWEATHER_KEY 配置后启用） */
async function fromQWeather(city, key, timeoutMs = 10000) {
  const geoUrl = `https://geoapi.qweather.com/v2/city/lookup?location=${encodeURIComponent(city)}&adm=CN&number=1&key=${encodeURIComponent(key)}`
  const geoRes = await fetch(geoUrl, { signal: AbortSignal.timeout(timeoutMs) })
  const geo = await geoRes.json()
  const loc = geo && geo.location && geo.location[0]
  if (!loc || !loc.id) throw new Error('QWEATHER_GEO_NOT_FOUND')

  const wxUrl = `https://devapi.qweather.com/v7/weather/3d?location=${encodeURIComponent(loc.id)}&key=${encodeURIComponent(key)}`
  const wxRes = await fetch(wxUrl, { signal: AbortSignal.timeout(timeoutMs) })
  const wx = await wxRes.json()
  const today = wx && wx.daily && wx.daily[0]
  if (!today || !today.tempMin) throw new Error('QWEATHER_WX_EMPTY')
  return buildResult(loc.name || city, Number(today.tempMin), Number(today.tempMax), today.textDay || '晴', 'qweather')
}

/** Open-Meteo 免 Key 实时预报 + 内置城市坐标 */
async function fromOpenMeteo(city, timeoutMs = 10000) {
  const coord = CITIES[city]
  if (!coord) throw new Error('CITY_NOT_IN_COORD_TABLE')
  const [lat, lon] = coord
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
    '&current=temperature_2m,weather_code&daily=temperature_2m_max,temperature_2m_min,weather_code' +
    '&timezone=Asia%2FShanghai&forecast_days=1'
  const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) })
  if (!res.ok) throw new Error('OPEN_METEO_HTTP_' + res.status)
  const j = await res.json()
  const d = j && j.daily
  if (!d || !d.temperature_2m_min || !d.temperature_2m_min.length) throw new Error('OPEN_METEO_EMPTY')
  const code = d.weather_code && d.weather_code[0]
  const phenomenon = WMO[code] || '多云'
  return buildResult(city, d.temperature_2m_min[0], d.temperature_2m_max[0], phenomenon, 'open-meteo', {
    currentTemp: j.current ? Math.round(j.current.temperature_2m) : undefined,
  })
}

async function getWeather(rawCity, timeoutMs = 10000) {
  const city = normalizeCity(rawCity)
  const key = String(process.env.QWEATHER_KEY || '').trim()
  try {
    if (key) return await fromQWeather(city, key, timeoutMs)
    return await fromOpenMeteo(city, timeoutMs)
  } catch (e) {
    console.warn('[weather] 实时天气获取失败，回退示例：', e && e.message)
    return buildResult(city, 12, 18, '小雨', 'sample', { degraded: true })
  }
}

module.exports = { getWeather, CITIES, dressingTip }
