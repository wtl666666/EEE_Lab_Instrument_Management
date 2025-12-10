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
      loading: false // 重置 loading 状态，防止多次触发
    }, () => {
      this.loadRecords(true)
    })
  },

  // ------------------- 核心数据加载逻辑 -------------------

  // 加载记录
  loadRecords: function(isRefresh = false) {
    if (!this.data.hasMore && !isRefresh) {
      return // 没有更多数据时不再加载
    }
    if (this.data.loading) {
      return // 正在加载中，防止重复加载
    }

    this.setData({ loading: true })

    const { searchId, skipCount } = this.data
    let queryCondition = {}

    // 模糊搜索：同时搜索仪器ID和用户ID
    if (searchId) {
      // 使用正则匹配实现模糊查询 (注意：正则查询在云开发中可能性能较低，但适用于简单搜索)
      // 这里的模糊查询实现可能需要云数据库的 Index 支持
      const regex = new RegExp(searchId, 'i')
      queryCondition = _.or([
        { instrument_id: db.RegExp({ regexp: searchId, options: 'i' }) },
        { borrower_name: db.RegExp({ regexp: searchId, options: 'i' }) }
      ])
    }

    // 查询云数据库的 borrow_records 集合
    db.collection('borrow_records')
      .where(queryCondition)
      .orderBy('borrow_time', 'desc') // 按借出时间倒序排列
      .skip(skipCount) // 跳过已加载的记录
      .limit(PAGE_SIZE) // 限制加载记录数
      .get()
      .then(res => {
        const newRecords = res.data.map(record => ({
          ...record,
          // 格式化时间，以供 WXML 渲染
          borrow_time_format: this.formatDate(record.borrow_time),
          return_time_format: record.is_returned ? this.formatDate(record.return_time) : '未归还'
        }))

        const totalList = isRefresh ? newRecords : this.data.recordList.concat(newRecords)

        this.setData({
          recordList: totalList,
          skipCount: totalList.length,
          hasMore: newRecords.length === PAGE_SIZE, // 如果返回数量小于限制数量，则认为没有更多了
          loading: false
        })
      })
      .catch(err => {
        console.error('加载历史记录失败', err)
        this.setData({ loading: false })
        wx.showToast({ title: '加载失败', icon: 'error' })
      })
  },
  
  // ------------------- 核心修复：跳转到详情页 -------------------
  /**
   * 跳转到仪器详情页
   * 传入 instrument_id (仪器编号) 而不是 Document _id
   */
  goToDetail: function(e) {
    const record = e.currentTarget.dataset.record;
    
    if (!record || !record.instrument_id) {
      console.error('跳转失败：记录对象或仪器编号 (instrument_id) 缺失', record); // 增强日志
      wx.showModal({ title: '跳转失败', content: '当前记录缺少仪器编号，无法查看详情。', showCancel: false });
      return;
    }
    
    // 关键日志：打印将要传递的 ID，用于核对
    const idToPass = record.instrument_id;
    console.log(`[Navigation] 正在跳转详情页，传递的 instrument_id: ${idToPass}`);

    wx.navigateTo({
      // 传递 instrument_id，详情页会使用它进行 instrument_id 字段查询
      url: `/pages/instrumentDetail/instrumentDetail?instrument_id=${idToPass}`
    });
  },
  // ------------------- 辅助函数 -------------------

  // 页面触底事件，用于加载更多
  onReachBottom: function() {
    this.loadRecords(false)
  },

  // 格式化时间戳
  formatDate: function(date) {
    if (!date) return 'N/A'
    // 兼容云数据库的 ServerDate 对象（有 toDate() 方法）和普通时间戳
    const d = (date && typeof date.toDate === 'function') ? date.toDate() : new Date(date) 
    
    return dayjs(d).format('YYYY-MM-DD HH:mm:ss')
  }
})