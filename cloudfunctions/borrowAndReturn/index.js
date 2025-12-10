// cloudfunctions/borrowAndReturn/index.js

const cloud = require('wx-server-sdk')
// 使用动态环境初始化
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV }) 

const db = cloud.database()

exports.main = async (event, context) => {
  // ⚠️ 增加日志：记录传入的事件参数，以便调试
  console.log('Incoming Event:', event) 
  
  const { action, instrumentId, userId, purpose } = event
  const { OPENID } = cloud.getWXContext()
  
  // 核心事务逻辑
  try {
    
    // 检查 action 是否有效，如果无效则跳入 default
    if (action !== 'borrow' && action !== 'return') {
      return { success: false, msg: '无效的操作类型: action参数错误' }
    }

    const result = await db.runTransaction(async transaction => {
      
      switch (action) {
        
        case 'borrow':
          // --- 借出逻辑 ---
          // a. 查询仪器
          const instrumentRes = await transaction.collection('instruments').where({
            instrument_id: instrumentId
          }).get()

          if (instrumentRes.data.length === 0) {
            throw new Error('仪器不存在')
          }

          const instrument = instrumentRes.data[0]
          const instrumentDocId = instrument._id

          if (instrument.status !== '可用') {
            throw new Error('仪器当前状态不可用')
          }

          // b. 更新仪器状态为“借出”
          await transaction.collection('instruments').doc(instrumentDocId).update({
            data: {
              status: '借出'
            }
          })

          // c. 新增借出记录
          await transaction.collection('records').add({
            data: {
              instrument_id: instrumentId,
              user_id: userId || OPENID,
              borrow_time: db.serverDate(),
              return_time: null,
              purpose: purpose,
              is_returned: false
            }
          })
          return { success: true, action: 'borrow' }
          
        case 'return':
          // ⚠️ 数据校验：确保 instrumentId 存在，防止无效数据类型错误
          if (!instrumentId) {
             throw new Error('instrumentId 缺失，无法执行归还操作')
          }
          
          // --- 归还逻辑 ---
          
          // 1. 查找当前仪器文档 ID
          const currentInstRes = await transaction.collection('instruments').where({
             instrument_id: instrumentId
          }).limit(1).get()
          
          if (currentInstRes.data.length === 0) {
            // 如果仪器不在 instruments 集合中，事务应该失败
            throw new Error('仪器文档不存在，无法归还') 
          }
          const currentInstDocId = currentInstRes.data[0]._id

          // 2. 查找未归还的记录 (is_returned: false)
          const recordRes = await transaction.collection('records').where({
            instrument_id: instrumentId,
            is_returned: false
          }).limit(1).get()

          if (recordRes.data.length === 0) {
             // 如果仪器状态是借出但 records 找不到记录，仅警告并继续将仪器状态改回“可用”
             console.warn(`仪器 ${instrumentId} 状态异常，未找到匹配的未归还记录。`)
          } else {
             const recordDocId = recordRes.data[0]._id
             // 3. 更新记录：设置归还时间，is_returned: true
             await transaction.collection('records').doc(recordDocId).update({
               data: {
                 return_time: db.serverDate(),
                 is_returned: true,
               }
             })
          }
          
          // 4. 更新仪器状态：改回“可用”
          await transaction.collection('instruments').doc(currentInstDocId).update({
            data: {
              status: '可用'
            }
          })
          
          return { success: true, action: 'return' }

        default:
          return { success: false, msg: '无效的操作类型 (Default)' }
      }
    })
    
    // 返回事务结果
    return result

  } catch (e) {
    console.error(`[事务失败]：${e.message}`, e)
    // 返回更清晰的错误消息
    return { success: false, msg: `事务处理失败: ${e.message}` } 
  }
}