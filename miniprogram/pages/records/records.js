// pages/records/records.js
// 展示当前用户自己的借用和归还历史记录

const db = wx.cloud.database();
// 确保您的 utils 目录下有 dayjs.min.js 文件
const dayjs = require('../../utils/dayjs.min.js'); 

// 辅助函数：内部时间格式化
const _formatTime = function(date) {
    if (!date) return 'N/A';
    
    // 兼容服务器时间对象 (如云数据库的 ServerDate)
    const d = (date && typeof date.toDate === 'function') ? date.toDate() : new Date(date); 
    
    // 1. 尝试使用 dayjs 格式化
    if (typeof dayjs === 'function' && !isNaN(d.getTime())) {
        return dayjs(d).format('YYYY-MM-DD HH:mm:ss');
    }

    // 2. Fallback：使用原生 Date 对象格式化
    if (!isNaN(d.getTime())) {
        const y = d.getFullYear();
        const m = String(d.getMonth() + 1).padStart(2, '0');
        const dt = String(d.getDate()).padStart(2, '0');
        const h = String(d.getHours()).padStart(2, '0');
        const mi = String(d.getMinutes()).padStart(2, '0');
        const s = String(d.getSeconds()).padStart(2, '0');
        return `${y}-${m}-${dt} ${h}:${mi}:${s} [Native]`; 
    }

    return '时间信息缺失'; 
};


Page({
  data: {
    activeTab: 'borrowed', // 'borrowed' (未归还) 或 'history' (已归还)
    tabList: [
      { id: 'borrowed', name: '借出中 (未归还)' },
      { id: 'history', name: '历史记录 (已归还)' }
    ],
    records: [],
    loading: true,
    userId: null, // 当前用户的 OpenID
  },

  onLoad: function() {
    // 页面加载时先获取用户身份
    this.getUserIdentity().then(userId => {
      // 必须获取到 OpenID 才能进行后续查询，否则数据库规则会拒绝
      if (userId) {
        this.setData({ userId: userId });
        this.loadRecords(this.data.activeTab);
      } else {
        wx.showModal({
          title: '身份验证失败',
          content: '无法获取您的用户身份，请检查网络或云函数配置。',
          showCancel: false
        });
        this.setData({ loading: false });
      }
    });
  },

  // 辅助函数：获取当前用户的身份标识 (OpenID)
  getUserIdentity: async function() {
    try {
      // 调用已部署的 get-openid 云函数
      const { result } = await wx.cloud.callFunction({ name: 'get-openid' });
      return result.openid;
    } catch (e) {
      console.error('Failed to get user identity via get-openid function:', e);
      // 身份验证失败，返回 null
      return null;
    }
  },

  // 切换 Tab 时的处理
  handleTabChange: function(e) {
    const newTab = e.currentTarget.dataset.id;
    if (newTab !== this.data.activeTab) {
      this.setData({
        activeTab: newTab,
        records: [], // 清空旧数据，防止闪烁
        loading: true,
      });
      this.loadRecords(newTab);
    }
  },

  // 核心函数：加载记录
  loadRecords: async function(tab) {
    if (!this.data.userId) { // 再次检查用户ID是否存在
        this.setData({ loading: false });
        return;
    }

    this.setData({ loading: true });
    
    // 确定查询条件
    const isReturned = tab === 'history';
    
    try {
      // 1. 查询借还记录
      const recordsRes = await db.collection('borrow_records').where({
        borrower_id: this.data.userId, // 使用用户 OpenID 作为查询条件
        is_returned: isReturned
      })
      .orderBy('borrow_time', 'desc') 
      .limit(20) 
      .get();

      let records = recordsRes.data;
      
      if (records.length === 0) {
        this.setData({ records: [], loading: false });
        return;
      }
      
      // 2. 批量获取仪器详情
      // 使用 instrument_id 字段来获取 ID 列表 (这是正确的仪器文档ID字段)
      const instrumentDocIds = [...new Set(records.map(r => r.instrument_id))];
      
      // 批量查询 instruments 集合 (使用过滤后的有效 ID)
      const instrumentsRes = await db.collection('instruments').where({
        _id: db.command.in(instrumentDocIds.filter(id => !!id)) 
      }).get();
      
      // 建立 ID 到仪器详情的映射
      const instrumentMap = {};
      instrumentsRes.data.forEach(inst => {
        instrumentMap[inst._id] = inst;
      });
      
      // 3. 整合数据并格式化时间 (FIX)
      const finalRecords = records.map(record => {
        // 使用 record.instrument_id 作为键来查找仪器详情
        const instrumentDetail = instrumentMap[record.instrument_id] || { name: '仪器信息缺失', instrument_id: 'ID缺失' };
        
        console.log(`[DebugName] ID: ${record.instrument_id}, Fetched Name: ${instrumentDetail.name}`);
        
        return {
          ...record,
          
          // *** V17 FIX: 格式化时间并存储为新字段 ***
          formatted_borrow_time: _formatTime(record.borrow_time),
          formatted_return_time: _formatTime(record.return_time),
          
          // 覆盖为正确的字段，以便 WXML 使用 data-id 跳转
          instrument_doc_id: record.instrument_id, 
          
          // 确保显示友好的信息
          borrower_name: record.borrower_name || '信息缺失',
          purpose: record.purpose || '无',
          
          instrumentDetail: {
            name: instrumentDetail.name || record.instrument_name || '未知仪器',
             // 提取用户可见的仪器编号
             instrument_id: instrumentDetail.instrument_id || record.instrument_id || 'N/A',
          }
        };
      });

      this.setData({
        records: finalRecords,
        loading: false
      });

    } catch (e) {
      console.error('Failed to load my records:', e);
      wx.showToast({ title: '加载记录失败，请检查网络或权限。', icon: 'error' });
      this.setData({ loading: false });
    }
  },

  // 跳转到仪器详情页
  goToInstrumentDetail: function(e) {
    // 获取传递的 ID 
    const id = e.currentTarget.dataset.id;
    
    if (!id || typeof id !== 'string' || id.trim().length === 0) {
        console.error('[Navigation Error] 我的记录页跳转失败：ID无效或缺失。ID值:', id);
        wx.showToast({ title: '仪器ID缺失', icon: 'error' });
        return; 
    }
    console.log('[Navigation Trace] 我的记录页正在跳转，传递 ID:', id);

    wx.navigateTo({
      url: `/pages/instrumentDetail/instrumentDetail?id=${id}`
    });
  }
});