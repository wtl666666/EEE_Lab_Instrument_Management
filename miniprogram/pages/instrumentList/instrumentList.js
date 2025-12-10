// pages/instrumentList/instrumentList.js
const db = wx.cloud.database();
const _ = db.command;

// 分页配置
const PAGE_SIZE = 10; 

Page({
  data: {
    instrumentList: [],
    loading: true,
    activeTab: 'all', // all, available, borrowed
    searchKeyword: '',
    skip: 0, // 当前已跳过的数据条数 (用于分页)
    hasMore: true, // 是否还有更多数据
    statusMap: {
      'all': '全部',
      'available': '可用',
      'borrowed': '借出'
    }
  },

  onLoad: function() {
    this.loadInstruments(true);
  },

  // --------------------------------------------------
  // UI 事件处理
  // --------------------------------------------------

  // 处理搜索框输入
  handleSearchInput: function(e) {
    this.setData({
      searchKeyword: e.detail.value.trim()
    });
  },

  // 执行搜索
  handleSearch: function() {
    this.loadInstruments(true); // 重新加载并重置分页
  },

  // 切换 Tab
  handleTabChange: function(e) {
    const activeTab = e.currentTarget.dataset.tab;
    this.setData({ activeTab }, () => {
      this.loadInstruments(true); // 重新加载并重置分页
    });
  },

  // 跳转到仪器详情页
  goToDetail: function(e) {
    // 严格检查：确保获取到有效的 ID (Document _id)
    const id = e.currentTarget.dataset.id;
    
    // *** 关键修复与日志：在跳转前检查 ID ***
    if (!id || typeof id !== 'string' || id.trim().length === 0) {
        console.error('[Navigation Error] 列表页跳转失败：ID无效或缺失。ID值:', id);
        wx.showToast({ title: '仪器ID缺失', icon: 'error' });
        return; 
    }
    console.log('[Navigation Trace] 列表页正在跳转，传递 ID:', id);

    wx.navigateTo({
      // 我们传递的是 Document _id，instrumentDetail.js 会在 onLoad 中通过 options.id 接收
      url: `/pages/instrumentDetail/instrumentDetail?id=${id}`
    });
  },

  // 跳转到添加仪器页 (假设只有管理员可见和操作)
  goToAddInstrument: function() {
    wx.navigateTo({
      url: '/pages/addInstrument/addInstrument'
    });
  },
  
  // 跳转到查看历史记录页 (假设只有管理员可见和操作)
  goToRecords: function() {
    wx.navigateTo({
      url: '/pages/records/records'
    });
  },
  
  // --------------------------------------------------
  // 数据加载与分页
  // --------------------------------------------------

  /**
   * 加载仪器数据
   * @param {boolean} reset 是否重置分页 (用于搜索或切换tab时)
   */
  loadInstruments: function(reset = false) {
    if (reset) {
      this.setData({ 
        instrumentList: [], 
        skip: 0, 
        hasMore: true,
        loading: true // 显示加载中
      });
    } else if (!this.data.hasMore) {
      // 没有更多数据时，直接返回
      return; 
    }

    const { activeTab, searchKeyword, skip } = this.data;
    let collection = db.collection('instruments');
    let query = {};
    
    // 1. 设置 Tab 筛选条件
    if (activeTab === 'available') {
      query.status = '可用';
    } else if (activeTab === 'borrowed') {
      query.status = _.neq('可用'); // 非“可用”即为借出
    }
    
    // 2. 增加搜索条件
    if (searchKeyword) {
        // 使用正则查询实现模糊搜索 (名称或编号)
        // 注意：小程序端正则查询可能性能不高，但为了实现搜索功能暂时采用
        const regex = new RegExp(searchKeyword, 'i'); // i 忽略大小写
        query = _.or([
          { name: regex },
          { instrument_id: regex }
        ]);
        // 如果同时有 Tab 筛选，需要合并查询
        if (activeTab !== 'all') {
            const statusCondition = activeTab === 'available' ? { status: '可用' } : { status: _.neq('可用') };
            query = _.and([query, statusCondition]);
        }
    }
    
    // 设置加载状态
    this.setData({ loading: true });

    collection
      .where(query)
      .orderBy('instrument_id', 'asc') // 保持按编号排序
      .skip(skip)
      .limit(PAGE_SIZE)
      .get()
      .then(res => {
        const newInstruments = res.data;
        const currentList = reset ? [] : this.data.instrumentList;
        const totalList = currentList.concat(newInstruments);
        
        // 判断是否还有更多数据
        const hasMore = newInstruments.length === PAGE_SIZE;

        this.setData({
          instrumentList: totalList,
          skip: totalList.length, // 更新跳过条数
          hasMore: hasMore,
          loading: false
        });
        
        // 建议：如果 searchKeyword 存在，云开发控制台会提示建立 'instrument_id' 和 'status' 的组合索引
        // 建议管理员在云开发控制台手动创建索引：
        // 索引 1: { "instrument_id": "asc" } 
        // 索引 2: { "status": "asc", "instrument_id": "asc" }
      })
      .catch(err => {
        console.error('加载仪器列表失败', err);
        wx.showToast({ title: '加载失败', icon: 'error' });
        this.setData({ loading: false, hasMore: false });
      });
  },

  // 监听页面滚动到底部，加载下一页
  onReachBottom: function() {
    if (this.data.hasMore && !this.data.loading) {
      this.loadInstruments(false);
    }
  }
});