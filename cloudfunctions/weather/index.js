const { wrap, requireUid } = require('./_common/util')
const { getWeather } = require('./_common/weather')

/** 当日实时天气 + 穿衣提示；密钥与适配逻辑见 _common/weather.js */
exports.main = wrap(async (event) => {
  await requireUid()
  return getWeather(event.city)
})
