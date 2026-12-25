const pointsActions = require('./_common/points')

/** 积分相关操作统一由 common/points 实现，同时可由 login 函数承载 */
exports.main = async (event, context) => {
  const action = String((event || {}).action || '')
  return pointsActions.handle(action, event || {}, context || {})
}
