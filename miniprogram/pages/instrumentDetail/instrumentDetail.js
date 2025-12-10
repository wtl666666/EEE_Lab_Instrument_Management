// pages/instrumentDetail/instrumentDetail.js
const app = getApp();

Page({
  data: {
    instrumentId: '', // 存储从options.id获取的ID
    userId: '',
    instrument: null,
    lastRecord: null,
    loading: true,
    message: '',
    messageType: '',
    isBorrowed: false,
    isCurrentBorrower: false,

    // 模态框状态
    showBorrowModal: false,
    showReturnModal: false,

    // 借用表单数据
    borrowForm: {
      borrowerName: '',
      purpose: '',
    }
  },

  /**
   * 生命周期函数--监听页面加载
   */
  onLoad(options) {
    // 关键：优先从 instrument_id 获取，然后是 id，保证兼容历史记录和主列表
    let id = options.instrument_id || options.id; 
    
    // 核心修复点：严格校验 ID，过滤掉 'undefined' 字符串或空值
    if (typeof id === 'string') {
        id = id.trim();
        // 确保过滤掉 'undefined' 字符串、空字符串、null字符串
        if (id === '' || id.toLowerCase() === 'undefined' || id.toLowerCase() === 'null') {
            id = null;
        }
    } else if (!id) {
        id = null; // 确保非字符串的 null/undefined/false 也会被视为无效
    }

    // 新增日志：查看 onLoad 接收到的原始 options 和处理后的 ID
    console.log('[onLoad] 原始 options:', options);
    console.log('[onLoad] 校验后 ID:', id);


    if (id) {
      // 关键：确保 instrumentId 被正确设置到 data 中
      this.setData({ instrumentId: id }); 
      
      this.getUserId().then((success) => {
        if (success) {
          // 使用获取到的 ID 传递给 loadInstrumentDetail
          this.loadInstrumentDetail(id);
        } else {
           this.setData({ loading: false });
        }
      });
    } else {
      this.setData({ 
        message: '缺少仪器ID参数，无法加载详情。',
        messageType: 'error',
        loading: false
      });
      // 这是您看到的错误日志，如果它仍然出现，说明 ID 传递失败
      console.error('[LoadError] 页面加载时缺少有效仪器ID。', options); 
    }
  },
  
  /**
   * 生命周期函数--监听页面显示
   */
  onShow() {
    const { instrumentId, instrument, userId } = this.data;
    // 如果 instrumentId 存在，但仪器信息或用户ID尚未加载，则触发重新加载
    if (instrumentId && userId && !instrument) {
      console.log('[onShow] 仪器信息丢失，触发重新加载...');
      this.loadInstrumentDetail(instrumentId);
    }
  },

  /**
   * 获取用户 OpenID 作为 userId
   * @returns {boolean} 是否成功获取ID
   */
  async getUserId() {
    try {
      const res = await wx.cloud.callFunction({
        name: 'get-openid', 
        data: {}
      });
      const userId = res.result.openid;
      this.setData({ userId });
      console.log('[Init] 成功获取用户ID:', userId);
      return true;
    } catch (e) {
      console.error('[InitError] 获取用户ID失败:', e);
      this.setData({ 
        message: '无法获取用户身份信息，请检查云函数 get-openid 是否已部署。',
        messageType: 'error',
      });
      return false;
    }
  },

  /**
   * 从云数据库加载仪器详情和最新记录
   * @param {string} instrumentId - 仪器的唯一ID (可能是 Document _id 或自定义编号)
   */
  async loadInstrumentDetail(instrumentId) {
    // 检查 ID 是否有效，防止出现 undefined 错误
    if (!instrumentId) {
        console.error('[LoadError] 缺少 instrumentId，无法查询数据库。');
        this.setData({
            loading: false,
            message: '仪器ID丢失，无法加载。',
            messageType: 'error'
        });
        return;
    }

    this.setData({ loading: true, message: '' });
    const userId = this.data.userId;
    if (!userId) {
        this.setData({ loading: false });
        return;
    }

    try {
      const db = wx.cloud.database();
      let instrument = null;
      let usedIdType = ''; // 新增变量，用于记录使用哪种ID找到仪器

      // 1. 获取仪器详情：双重查找机制 (兼容仪器编号和 Document ID)
      
      // A. 优先查找：尝试使用传入的 ID 匹配 instrument_id 字段 (应对历史记录传入仪器编号)
      console.log(`[Query] 尝试使用 instrument_id 字段 (${instrumentId}) 进行查询...`);
      const instrumentQueryRes = await db.collection('instruments')
        .where({ 
            instrument_id: instrumentId 
        }) 
        .get();

      if (instrumentQueryRes.data && instrumentQueryRes.data.length > 0) {
        // 找到了自定义编号对应的仪器
        instrument = instrumentQueryRes.data[0];
        usedIdType = 'instrument_id';
      } 
      
      // B. 次要查找：如果 A 没找到，则尝试使用 Document ID 查找 (应对主列表传入 Document ID)
      if (!instrument) {
        console.log(`[Query] 尝试使用 Document ID (_id) 字段 (${instrumentId}) 进行查询...`);
        try {
            // 注意：如果 instrumentId 是无效的 Document ID 格式，这里会跳入 catch
            const docRes = await db.collection('instruments').doc(instrumentId).get();
            // 确保 data 存在且非空对象
            if (docRes.data && Object.keys(docRes.data).length > 0) {
                 instrument = docRes.data;
                 usedIdType = '_id';
            }
        } catch(e) {
             // 捕获 doc() 失败，通常是传入的 ID 不是合法的 Document ID 格式
             console.log('[Fallback Query] 尝试 Document ID (_id) 失败:', e.message);
        }
      }
      
      if (!instrument) {
          // 如果两次查询都失败，抛出错误
          throw new Error('仪器记录不存在。请检查列表页传入的ID是否为正确的文档ID或自定义编号。');
      }

      console.log(`[Query Success] 仪器通过 ${usedIdType} 找到。仪器编号: ${instrument.instrument_id}`);


      // **时间戳处理 1: 处理 instruments 表的时间戳**
      if (instrument.last_borrow_time) {
        instrument.last_borrow_time_display = this.formatDate(instrument.last_borrow_time);
      }
      if (instrument.last_return_time) {
        instrument.last_return_time_display = this.formatDate(instrument.last_return_time);
      }

      // 2. 获取最新借用记录 (使用仪器文档内的 instrument_id 字段进行查询)
      // 使用 instrument.instrument_id (即仪器的编号) 来查询 borrow_records 关联字段
      const recordsRes = await db.collection('borrow_records')
        // 关键：这里使用 instrument 中存储的自定义编号进行关联查询
        .where({ instrument_id: instrument.instrument_id }) 
        .orderBy('borrow_time', 'desc')
        .limit(1)
        .get();
      let lastRecord = recordsRes.data[0] || null;

      // **时间戳处理 2: 处理 borrow_records 表的时间戳**
      if (lastRecord) {
        if (lastRecord.borrow_time) {
          lastRecord.borrow_time_display = this.formatDate(lastRecord.borrow_time);
        }
        if (lastRecord.return_time) {
          lastRecord.return_time_display = this.formatDate(lastRecord.return_time);
        }
      }

      const isBorrowed = !!instrument.current_borrower_id;
      const isCurrentBorrower = isBorrowed && (instrument.current_borrower_id === userId);

      this.setData({
        instrument: instrument,
        lastRecord: lastRecord,
        isBorrowed: isBorrowed,
        isCurrentBorrower: isCurrentBorrower,
        loading: false,
      });

      console.log('[LoadSuccess] 仪器详情加载成功，当前用户是否为借用人:', isCurrentBorrower);

    } catch (e) {
      console.error('[LoadError] 仪器详情加载失败:', e);
      // 如果错误是由于找不到文档导致的，可以给出更具体的提示
      const errMsg = e.message.includes('仪器记录不存在') ? e.message : '仪器详情加载失败，请检查网络、ID或权限。';
      this.setData({
        loading: false,
        instrument: null,
        message: errMsg,
        messageType: 'error'
      });
    }
  },

  /**
   * 格式化日期时间 (统一格式化函数)
   */
  formatDate(timestamp) {
    if (!timestamp) return 'N/A';
    
    let date;
    
    // 1. 优先处理云数据库的 Date 对象/时间戳对象
    if (typeof timestamp === 'object' && timestamp !== null) {
      if (timestamp.hasOwnProperty('$date')) {
        // 兼容 { "$date": 1678886400000 } 格式
        date = new Date(timestamp['$date']);
      } else if (timestamp instanceof Date) {
        date = timestamp;
      }
    } 
    
    // 2. 处理纯数字时间戳（毫秒或秒）
    if (!date) {
        let ts = Number(timestamp);
        if (!isNaN(ts)) {
            // 假设超过 100 亿是毫秒，否则是秒
            if (ts > 100000000000) { 
                date = new Date(ts); // 毫秒级
            } else if (ts > 10000000) {
                date = new Date(ts * 1000); // 秒级
            }
        }
    }
    
    // 3. 检查日期是否有效，否则返回默认值
    if (!date || isNaN(date.getTime())) {
        return '日期无效';
    }

    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    const hour = String(date.getHours()).padStart(2, '0');
    const minute = String(date.getMinutes()).padStart(2, '0');
    return `${year}-${month}-${day} ${hour}:${minute}`;
  },

  // --- 模态框控制函数 ---

  /**
   * 显示借用表单模态框
   */
  showBorrowForm() {
    this.setData({ showBorrowModal: true });
  },

  /**
   * 隐藏借用表单模态框
   */
  hideBorrowForm() {
    this.setData({ showBorrowModal: false });
  },

  /**
   * 显示归还确认模态框
   */
  showReturnForm() {
    this.setData({ showReturnModal: true });
  },

  /**
   * 隐藏归还确认模态框
   */
  hideReturnForm() {
    this.setData({ showReturnModal: false });
  },

  /**
   * 处理表单输入
   */
  handleInputChange(e) {
    const { field } = e.currentTarget.dataset;
    const value = e.detail.value;
    this.setData({
      [`borrowForm.${field}`]: value
    });
  },

  // --- 事务操作函数 ---

  /**
   * 核心事务处理逻辑
   */
  async handleTransaction(action, data) {
    const title = action === 'borrow' ? '借用' : '归还';
    const instrumentId = this.data.instrumentId; 

    wx.showLoading({ title: `${title}中...` });

    try {
      const res = await wx.cloud.callFunction({
        name: 'instrumentTx',
        data: data,
      });

      wx.hideLoading();
      
      console.log('云函数返回的完整结果:', res.result); 

      if (res.result && res.result.errcode === 0) {
        wx.showToast({ title: `${title}成功`, icon: 'success' });
        
        // 关键：确保在成功后使用明确的 instrumentId 刷新详情
        this.loadInstrumentDetail(instrumentId);

        this.hideBorrowForm();
        this.hideReturnForm();

      } else if (res.result && res.result.errmsg) {
        wx.showModal({
          title: `${title}失败`,
          content: res.result.errmsg,
          showCancel: false
        });
        // 即使失败也要刷新，获取最新状态
        this.loadInstrumentDetail(instrumentId); 
      } else {
        throw new Error('云函数返回结构异常或未知错误');
      }

    } catch (err) {
      wx.hideLoading();
      console.error(`${title}失败（客户端捕获）:`, err);
      wx.showModal({
        title: `${title}失败`,
        content: `操作失败，请重试或查看日志：${err.message || '网络连接失败'}`,
        showCancel: false
      });
    }
  },

  /**
   * 确认借用操作 (借用模态框的确认按钮)
   */
  confirmBorrow() {
    const { instrumentId, userId } = this.data;
    const { borrowerName, purpose } = this.data.borrowForm;

    if (!borrowerName || !purpose) {
      wx.showToast({ title: '请填写借用人和用途', icon: 'none' });
      return;
    }
    
    // 事务函数 instrumentTx 接受 instrumentId，无论它是 Document ID 还是自定义编号
    const transactionData = {
      action: 'borrow',
      instrumentId: instrumentId,
      borrowerId: userId,
      borrowerName: borrowerName,
      purpose: purpose,
    };

    this.handleTransaction('borrow', transactionData);
  },

  /**
   * 确认归还操作 (归还模态框的确认按钮)
   */
  confirmReturn() {
    const { instrumentId, userId } = this.data;
    
    // 事务函数 instrumentTx 接受 instrumentId，无论它是 Document ID 还是自定义编号
    const transactionData = {
      action: 'return',
      instrumentId: instrumentId,
      borrowerId: userId,
    };

    this.handleTransaction('return', transactionData);
  },

  /**
   * 防止点击模态框背景时，事件冒泡到模态框内容
   */
  stopBubble() {}
})