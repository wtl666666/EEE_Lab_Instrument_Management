// pages/recordHistory/recordHistory.js

const db = wx.cloud.database()
const _ = db.command
// 引入 dayjs 库用于时间格式化
// 注意：请确保您在 utils/ 目录下有名为 dayjs.min.js 的文件
const dayjs = require('../../utils/dayjs.min.js') 

const PAGE_SIZE = 10 // 每页加载记录数

Page({
  data: {
    recordList: [],
    loading: false, // 正在加载数据
    hasMore: true, // 是否还有更多数据
    searchId: '', // 搜索框输入内容
    skipCount: 0, // 跳过记录数（用于分页）
  },

  onLoad: function() {
    this.loadRecords(true) // 页面加载时首次加载数据
  },

  // 处理搜索框输入
  handleSearchInput: function(e) {
    this.setData({
      searchId: e.detail.value
    })
  },

  // 触发搜索
  startSearch: function() {
    this.setData({
      recordList: [],
      skipCount: 0,
      hasMore: true,
      loading: false // 重置 loading 状态
    }, () => {
      this.loadRecords(true)
    })
  },

  // 辅助函数：批量查询仪器名称（使用 _id 关联）
  async getInstrumentNames(instrumentIds) {
    if (!instrumentIds || instrumentIds.length === 0) {
      return {};
    }

    // 过滤重复和无效ID
    const uniqueIds = Array.from(new Set(instrumentIds)).filter(id => id);

    if (uniqueIds.length === 0) {
      return {};
    }

    const instrumentsCollection = db.collection('instruments');
    let instrumentNameMap = {};

    try {
        // 批量查询 instruments 集合，使用 _id 字段匹配
        const res = await instrumentsCollection.where({
            _id: _.in(uniqueIds) // *** 关键修改：使用 _id 字段进行匹配 ***
        }).field({
            _id: true, 
            name: true // 只需要 _id 和 name 字段
        }).get();

        // 构造 ID -> 名称 的映射表
        res.data.forEach(instrument => {
            if (instrument._id && instrument.name) {
                // 使用 instrument._id 作为 key，与 borrow_records.instrument_id 对应
                instrumentNameMap[instrument._id] = instrument.name; 
            }
        });
        return instrumentNameMap;

    } catch (error) {
        console.error("获取仪器名称失败 (通过_id查询):", error);
        return {}; 
    }
  },


  // 核心数据加载逻辑 (异步函数)
  async loadRecords(isRefresh = false) {
    if (!this.data.hasMore && !isRefresh) {
      return // 没有更多数据时不再加载
    }
    if (this.data.loading) {
      return // 正在加载中
    }

    this.setData({ loading: true })

    const { searchId, skipCount } = this.data
    let queryCondition = {}

    // 模糊搜索条件（搜索仪器ID和借用人）
    if (searchId) {
      queryCondition = _.or([
        // 搜索 borrow_records 里的 instrument_id (文档ID)
        { instrument_id: db.RegExp({ regexp: searchId, options: 'i' }) },
        { borrower_name: db.RegExp({ regexp: searchId, options: 'i' }) }
      ])
    }
    
    try {
        // 1. 简单查询借用记录
        const recordRes = await db.collection('borrow_records')
          .where(queryCondition)
          .orderBy('borrow_time', 'desc') // 按借出时间倒序排列
          .skip(skipCount) 
          .limit(PAGE_SIZE) 
          .get();

        const rawRecords = recordRes.data;
        
        // 2. 提取所有仪器ID (这些 ID 实际上是 instruments 集合中的 _id)
        const instrumentIds = rawRecords.map(r => r.instrument_id);

        // 3. 批量获取仪器名称映射表
        const nameMap = await this.getInstrumentNames(instrumentIds);
        
        // 4. 结合名称和格式化记录
        const newRecords = rawRecords.map(record => {
            // 通过 instrument_id (即 instruments 的 _id) 查找名称
            const instrumentName = nameMap[record.instrument_id]; 
            
            return {
                ...record,
                // 列表主标题：优先显示查询到的仪器名称，其次是 instrument_id
                instrument_display_name: instrumentName || record.instrument_id || '未知仪器', 
                // 格式化时间
                borrow_time_format: this.formatDate(record.borrow_time),
                return_time_format: record.is_returned ? this.formatDate(record.return_time) : '借用中'
            };
        });

        const totalList = isRefresh ? newRecords : this.data.recordList.concat(newRecords)

        // 5. 更新状态
        this.setData({
          recordList: totalList,
          skipCount: totalList.length,
          hasMore: newRecords.length === PAGE_SIZE,
          loading: false
        })

    } catch(err) {
        console.error('加载历史记录失败', err)
        this.setData({ loading: false })
        wx.showToast({ title: '加载失败，请检查网络或权限', icon: 'error' })
    }
  },

  // 跳转到详情页
  goToDetail: function(e) {
    const record = e.currentTarget.dataset.record;
    // 确保传递的是 instrument_id，因为它就是 instruments 集合的 _id
    if (!record || !record.instrument_id) {
      console.error('跳转失败：记录对象或仪器编号 (instrument_id) 缺失', record); 
      wx.showModal({ title: '跳转失败', content: '当前记录缺少仪器编号，无法查看详情。', showCancel: false });
      return;
    }
    
    const idToPass = record.instrument_id;

    wx.navigateTo({
      url: `/pages/instrumentDetail/instrumentDetail?instrument_id=${idToPass}`
    });
  },

  // 页面触底事件，用于加载更多
  onReachBottom: function() {
    this.loadRecords(false)
  },

  // 格式化时间戳
  formatDate: function(date) {
    if (!date) return 'N/A'
    // 兼容 Firestore Date 对象和时间戳
    const d = (date && typeof date.toDate === 'function') ? date.toDate() : new Date(date) 
    return dayjs(d).format('YYYY-MM-DD HH:mm:ss')
  }
})