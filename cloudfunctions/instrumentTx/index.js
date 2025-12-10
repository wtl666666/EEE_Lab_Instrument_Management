// 云函数入口文件
const cloud = require('wx-server-sdk');

// *** 警告：请将此处替换为您真实的云环境 ID，例如 'your-env-id' ***
const ENV_ID = 'cloud1-9g7f9hxo7748a27e'; 

// 使用硬编码的环境 ID 进行初始化
cloud.init({
  env: ENV_ID,
  traceUser: true, // 启用追踪，方便调试
});

const db = cloud.database();
const _ = db.command;

// 定义错误消息，用于区分业务错误和系统错误
const ERROR_MSGS = {
  INSTRUMENT_NOT_FOUND: '仪器ID无效或不存在。',
  ALREADY_BORROWED: '仪器已被他人借用，无法重复借用。',
  NOT_BORROWED: '仪器未处于借用状态，无法归还。',
  NOT_CURRENT_BORROWER: '您不是当前的借用人，无法归还。',
  RECORD_NOT_FOUND: '未找到匹配的未归还记录。',
};

exports.main = async (event, context) => {
  const { action, instrumentId, borrowerId, borrowerName, purpose } = event;
  
  // 1. 关键参数检查
  if (!instrumentId || !action || !borrowerId) {
    console.error('[TxFATAL] 缺少关键参数:', { instrumentId, action, borrowerId });
    return { errcode: 400, errmsg: '请求缺少关键参数。' };
  }

  // V17: 统一读写 API 语法（确认部署版本）
  console.log(`[TxSTART V17] 收到请求。Action: ${action}, InstrumentID: ${instrumentId}, BorrowerID: ${borrowerId}`);
  
  // 3. 定义文档引用
  const instrumentRef = db.collection('instruments').doc(instrumentId);
  const recordsCollection = db.collection('borrow_records'); 

  let transaction;

  try {
    // *** Step 3.1: 尝试进行非事务读取（权限测试） ***
    console.log('[TxLOG] Step 3.1: 尝试进行非事务读取（权限测试）...');
    const nonTxRes = await instrumentRef.get();
    
    const nonTxData = nonTxRes.data; 
    
    if (!nonTxData || Object.keys(nonTxData).length === 0) {
      console.log('[TxERROR] Step 3.1: 非事务读取失败，文档确实不存在或权限问题。');
      throw new Error(ERROR_MSGS.INSTRUMENT_NOT_FOUND);
    }
    console.log('[TxLOG] Step 3.1: 非事务读取成功！继续启动事务...');

    // 2. 尝试启动事务
    try {
      transaction = await db.startTransaction();
      console.log('[TxLOG] Step 2: 事务启动成功。');
    } catch (e) {
      console.error('[TxFATAL] Step 2: 启动事务失败！', e);
      return { errcode: 501, errmsg: `事务启动失败: ${e.message}` };
    }

    // 4. 获取仪器信息（在事务中读取并锁定）
    console.log('[TxLOG] Step 4: 尝试使用 instrumentRef.get({ transaction }) 获取 instruments 文档...');
    const instrumentGetRes = await instrumentRef.get({ transaction });
    
    const instrumentData = instrumentGetRes.data; 
    
    if (!instrumentData || Object.keys(instrumentData).length === 0) {
      console.log('[TxERROR] Step 4: 仪器文档在事务中读取失败。');
      throw new Error(ERROR_MSGS.INSTRUMENT_NOT_FOUND);
    }
    
    const instrument = instrumentData;
    console.log('[TxLOG] Step 4: 仪器数据在事务中获取成功，当前状态:', instrument.status);
    
    // --- 借用操作 ---
    if (action === 'borrow') {
      console.log('[TxLOG] Step 5: 执行借用操作逻辑检查...');
      if (instrument.current_borrower_id) {
        throw new Error(ERROR_MSGS.ALREADY_BORROWED);
      }

      // 6. 更新仪器状态 & 添加记录 (使用 docRef.update/collectionRef.add, 传入 transaction)
      
      // *** 修复点 1: 统一语法 - instrumentRef.update(data, { transaction }) ***
      await instrumentRef.update({
        data: { // update 方法要求数据包裹在 data 字段内
          status: 'borrowed',
          current_borrower_id: borrowerId,
          current_borrower_name: borrowerName,
          current_borrow_purpose: purpose,
          current_borrow_time: db.serverDate(),
          update_time: db.serverDate(),
        }
      }, { transaction }); // 传入 transaction 上下文
      
      // *** 修复点 2: 统一语法 - recordsCollection.add(data, { transaction }) ***
      await recordsCollection.add({
        data: { // add 方法要求数据包裹在 data 字段内
          instrument_id: instrumentId,
          borrower_id: borrowerId,
          borrower_name: borrowerName,
          purpose: purpose,
          borrow_time: db.serverDate(),
          is_returned: false, 
          return_time: null,
        }
      }, { transaction }); // 传入 transaction 上下文
      
      console.log('[TxLOG] Step 6: 仪器状态和借用记录更新指令成功发送。');

    // --- 归还操作 ---
    } else if (action === 'return') {
      console.log('[TxLOG] Step 5: 执行归还操作逻辑检查...');
      if (!instrument.current_borrower_id) {
        throw new Error(ERROR_MSGS.NOT_BORROWED);
      }
      if (instrument.current_borrower_id !== borrowerId) {
        throw new Error(ERROR_MSGS.NOT_CURRENT_BORROWER);
      }

      console.log('[TxLOG] Step 5: 查询最新未归还记录 ID (非事务操作)...');
      const latestRecordRes = await recordsCollection
        .where({ instrument_id: instrumentId, borrower_id: borrowerId, is_returned: false })
        .orderBy('borrow_time', 'desc')
        .limit(1)
        .get();

      if (latestRecordRes.data.length === 0) {
        throw new Error(ERROR_MSGS.RECORD_NOT_FOUND);
      }
      
      const recordId = latestRecordRes.data[0]._id;
      const recordRef = db.collection('borrow_records').doc(recordId);
      
      console.log(`[TxLOG] Step 6: 在事务中锁定记录 ${recordId} 并更新...`);
      
      // 再次读取记录，确保未被其他操作修改 (需要传入 transaction)
      const checkRecordGetRes = await recordRef.get({ transaction });
      
      const checkRecordData = checkRecordGetRes.data;
      
      if (!checkRecordData || Object.keys(checkRecordData).length === 0 || checkRecordData.is_returned) {
         throw new Error(ERROR_MSGS.RECORD_NOT_FOUND);
      }

      // *** 修复点 3: 统一语法 - recordRef.update(data, { transaction }) ***
      await recordRef.update({
        data: { // update 方法要求数据包裹在 data 字段内
          return_time: db.serverDate(),
          is_returned: true, 
        }
      }, { transaction }); // 传入 transaction 上下文

      console.log('[TxLOG] Step 7: 更新 instruments 状态为 available...');
      // *** 修复点 4: 统一语法 - instrumentRef.update(data, { transaction }) ***
      await instrumentRef.update({
        data: { // update 方法要求数据包裹在 data 字段内
          status: 'available', 
          current_borrower_id: _.remove(),
          current_borrower_name: _.remove(),
          current_borrow_purpose: _.remove(),
          current_borrow_time: _.remove(),
          update_time: db.serverDate(),
        }
      }, { transaction }); // 传入 transaction 上下文
      
      console.log('[TxLOG] Step 7: instruments 状态更新指令成功发送。');
      
    } else {
      throw new Error('无效的操作类型。');
    }

    // 8. 提交事务
    console.log('[TxLOG] Step 8: 尝试提交事务...');
    await transaction.commit(); // 提交事务
    console.log('[TxLOG] Step 8: 事务提交成功！');
    
    return { errcode: 0, errmsg: '操作成功', action: action }; 
    
  } catch (e) {
    // 9. 错误处理和回滚
    console.error(`[TxFATAL] 事务处理发生致命错误 (Action: ${action})`);
    
    // 如果事务已经启动，尝试回滚
    if (typeof transaction !== 'undefined') {
      await transaction.rollback().catch(rollbackErr => {
         console.error('[TxRollbackError] 回滚失败:', rollbackErr);
      });
    }

    let errcode = 500;
    let errmsg = '服务器事务处理失败，请查看云函数日志。';
    
    if (Object.values(ERROR_MSGS).includes(e.message) || e.message === '无效的操作类型。') {
      // 业务逻辑错误
      errcode = 1000;
      errmsg = e.message;
    } else {
      // 系统错误或事务提交失败
      console.error('完整错误堆栈:', e); 
    }

    return { errcode: errcode, errmsg: errmsg };
  }
};