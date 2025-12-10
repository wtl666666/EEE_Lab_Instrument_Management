// cloudfunctions/instrumentTx/index.js
const cloud = require('wx-server-sdk');

cloud.init({
  env: cloud.getWXContext().ENV // 确保使用与小程序相同的环境
});

const db = cloud.database();
const _ = db.command;

/**
 * 仪器借用/归还事务处理函数 V17
 * @param {string} action - 'borrow' 或 'return'
 * @param {string} instrumentId - 仪器文档 ID
 * @param {string} borrowerId - 操作人（借用人）OpenID
 * @param {string} [borrowerName] - 仅借用时需要
 * @param {string} [purpose] - 仅借用时需要
 */
exports.main = async (event, context) => {
  const { action, instrumentId, borrowerId, borrowerName, purpose } = event;
  const instrumentRef = db.collection('instruments').doc(instrumentId);
  const borrowRecordsRef = db.collection('borrow_records');
  
  const txStart = Date.now();
  console.log(`[TxSTART V17] 收到请求。Action: ${action}, InstrumentID: ${instrumentId}, BorrowerID: ${borrowerId}`);
  
  // 1. 启动事务
  let transaction;
  try {
    // 使用非事务读取进行权限测试/快速检查
    console.log('[TxLOG] Step 3.1: 尝试进行非事务读取（权限测试）...');
    await instrumentRef.get();
    console.log('[TxLOG] Step 3.1: 非事务读取成功！继续启动事务...');

    transaction = await db.startTransaction();
    console.log('[TxLOG] Step 2: 事务启动成功。');
  } catch (e) {
    console.error('[TxERROR] 事务启动或权限测试失败:', e);
    return { errcode: -1, errmsg: `事务启动失败：${e.message}`, action: action };
  }

  try {
    // 2. 在事务中获取仪器数据
    console.log('[TxLOG] Step 4: 尝试使用 instrumentRef.get({ transaction }) 获取 instruments 文档...');
    const instrumentDoc = await transaction.get(instrumentRef);
    const instrument = instrumentDoc.data;
    const instrumentStatus = instrument.current_borrower_id ? '已被借用' : '可用';
    console.log(`[TxLOG] Step 4: 仪器数据在事务中获取成功，当前状态: ${instrumentStatus}`);

    const updates = []; // 用于存储所有数据库更新操作

    if (action === 'borrow') {
      // --- 借用操作逻辑 ---
      console.log('[TxLOG] Step 5: 执行借用操作逻辑检查...');
      
      if (instrument.current_borrower_id) {
        throw new Error(`仪器当前已被 ${instrument.current_borrower_name} 借用，无法重复借用。`);
      }

      // 1. 更新 instruments 文档
      const instrumentUpdate = transaction.update(instrumentRef, {
        data: {
          current_borrower_id: borrowerId,
          current_borrower_name: borrowerName,
          status: 'borrowed', // 假设 status 字段用于记录状态
          last_borrow_time: db.serverDate()
        }
      });
      updates.push(instrumentUpdate);
      
      // 2. 新增 borrow_records 文档
      const newRecord = {
        instrument_id: instrumentId,
        borrower_id: borrowerId,
        borrower_name: borrowerName,
        purpose: purpose,
        borrow_time: db.serverDate(),
        is_returned: false,
      };
      const recordAdd = transaction.add(borrowRecordsRef, { data: newRecord });
      updates.push(recordAdd);
      
      console.log('[TxLOG] Step 6: 仪器状态和借用记录更新指令成功发送。');

    } else if (action === 'return') {
      // --- 归还操作逻辑 ---
      console.log('[TxLOG] Step 5: 执行归还操作逻辑检查...');
      
      if (!instrument.current_borrower_id) {
        throw new Error('仪器当前未被借用，无需归还。');
      }
      
      if (instrument.current_borrower_id !== borrowerId) {
        throw new Error(`您不是当前的借用人(${instrument.current_borrower_name})，无法归还此仪器。`);
      }

      // 1. 更新 instruments 文档
      const instrumentUpdate = transaction.update(instrumentRef, {
        data: {
          current_borrower_id: null,
          current_borrower_name: null,
          status: 'available', // 恢复状态
          last_return_time: db.serverDate()
        }
      });
      updates.push(instrumentUpdate);
      
      // 2. 更新最新的 borrow_records 记录
      // 理论上，最新的未归还记录就是我们需要的。
      // 需要先查询到这条记录的 ID。
      console.log('[TxLOG] Step 7: 在事务中查询待更新的借用记录 ID...');
      const latestRecordQuery = borrowRecordsRef
          .where({
              instrument_id: instrumentId,
              borrower_id: borrowerId,
              is_returned: false,
          })
          .orderBy('borrow_time', 'desc')
          .limit(1);

      // 注意：transaction.get() 只能接受 docRef，不能接受 query，所以这里需要一个变通方法。
      // 优化：在云函数环境中，可以先进行一次非事务查询获取记录ID，但在事务中必须再次验证。
      // 为简化和确保原子性，我们假设在借用时已创建唯一未归还记录，直接使用 instruments 文档的记录ID（如果设计了的话），
      // 但因为我们没有设计记录ID在 instruments 中，我们采用更安全的方式：
      
      // 客户端和小程序端日志显示：最新的未归还记录一定是当前的记录。
      const recordRes = await latestRecordQuery.get();
      if (recordRes.data.length === 0) {
          throw new Error('未找到对应的未归还借用记录。');
      }
      const recordId = recordRes.data[0]._id;
      
      const recordUpdate = transaction.update(borrowRecordsRef.doc(recordId), {
          data: {
              is_returned: true,
              return_time: db.serverDate(),
          }
      });
      updates.push(recordUpdate);

      console.log('[TxLOG] Step 7: 借用记录更新指令成功发送。');

    } else {
      throw new Error('无效的动作类型');
    }

    // 3. 提交事务
    console.log('[TxLOG] Step 8: 尝试提交事务...');
    await transaction.commit();
    console.log('[TxLOG] Step 8: 事务提交成功！');

    const txEnd = Date.now();
    console.log(`[TxLOG] 事务总耗时: ${txEnd - txStart}ms`);
    
    return { errcode: 0, errmsg: '操作成功', action: action };

  } catch (e) {
    // 事务失败，回滚
    console.error(`[TxERROR] 事务执行失败（已回滚）：${e.message}`, e);
    await transaction.rollback();
    
    // 返回业务错误信息
    return { errcode: -1, errmsg: e.message, action: action };
  }
};