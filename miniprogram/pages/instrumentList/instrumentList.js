// pages/instrumentList/instrumentList.js

const db = wx.cloud.database()
const _ = db.command

const PAGE_SIZE = 10 // 每页加载记录数

Page({
  data: {
    instrumentList: [],
    categories: ['所有分类'], // 分类列表，默认包含“所有分类”
    selectedCategory: '所有分类', // 当前选中的分类
    loading: false, 
    hasMore: true, 
    skipCount: 0, 
    searchQuery: ''
  },

  // 页面显示时，检查是否需要刷新（从添加页返回时触发）
  onShow: function() {
    // 检查是否需要刷新列表（从添加页返回时设置的标记）
    if (wx.getStorageSync('refreshInstrumentList')) {
      this.loadCategories(); // 刷新分类和列表
      wx.removeStorageSync('refreshInstrumentList');
    }
  },

  onLoad: function() {
    this.loadCategories();
  },

  // 异步加载所有分类
  loadCategories: async function() {
    try {
      // 从 categories 集合获取所有分类名称
      const res = await db.collection('categories').orderBy('name', 'asc').get();
      const categoryNames = res.data.map(item => item.name);
      
      this.setData({
        categories: ['所有分类'].concat(categoryNames)
      }, () => {
        // 分类加载完成后，开始加载仪器列表
        this.loadInstruments(true); 
      });
    } catch (e) {
      console.error('加载分类失败', e);
      wx.showToast({ title: '加载分类失败', icon: 'error' });
      this.loadInstruments(true); // 即使分类失败，也要尝试加载仪器
    }
  },

  // 切换分类
  selectCategory: function(e) {
    const category = e.currentTarget.dataset.category;
    if (this.data.selectedCategory === category) return; // 避免重复点击

    this.setData({
      selectedCategory: category,
      instrumentList: [],
      skipCount: 0,
      hasMore: true,
      loading: false
    }, () => {
      this.loadInstruments(true); // 重新加载数据
    });
  },

  // 处理搜索输入
  handleSearchInput: function(e) {
    this.setData({ searchQuery: e.detail.value });
  },

  // 触发搜索
  startSearch: function() {
    this.setData({
      instrumentList: [],
      skipCount: 0,
      hasMore: true,
      loading: false
    }, () => {
      this.loadInstruments(true);
    });
  },

  // 核心数据加载逻辑
  loadInstruments: async function(isRefresh = false) {
    if (!this.data.hasMore && !isRefresh) return;
    if (this.data.loading) return;

    this.setData({ loading: true });

    const { selectedCategory, searchQuery, skipCount } = this.data;
    let queryCondition = {};

    // 1. 添加分类筛选条件
    if (selectedCategory !== '所有分类') {
      queryCondition.category = selectedCategory;
    }

    // 2. 添加搜索条件（模糊查询）
    if (searchQuery) {
      const searchRegExp = db.RegExp({
        regexp: searchQuery,
        options: 'i', // 忽略大小写
      });

      // 使用 _.and 来组合分类和搜索条件
      // 注意：如果 queryCondition 初始有值（即选中了分类），则与 _.or 组合
      const searchOrCondition = _.or([
        { instrument_id: searchRegExp }, // 匹配编号
        { name: searchRegExp }, // 匹配名称
        { location: searchRegExp } // 匹配位置
      ]);
      
      if (Object.keys(queryCondition).length > 0) {
          // 有分类条件 + 搜索条件
          queryCondition = _.and([
            queryCondition, 
            searchOrCondition
          ]);
      } else {
          // 无分类条件，只有搜索条件
          queryCondition = searchOrCondition;
      }
    }

    try {
      const res = await db.collection('instruments')
        .where(queryCondition)
        .orderBy('name', 'asc')
        .skip(skipCount)
        .limit(PAGE_SIZE)
        .get();

      const newInstruments = res.data;
      const totalList = isRefresh ? newInstruments : this.data.instrumentList.concat(newInstruments);

      this.setData({
        instrumentList: totalList,
        skipCount: totalList.length,
        hasMore: newInstruments.length === PAGE_SIZE,
        loading: false
      });

    } catch (err) {
      console.error('加载仪器列表失败', err);
      this.setData({ loading: false });
      wx.showToast({ title: '加载失败', icon: 'error' });
    }
  },

  // 跳转到详情页
  goToDetail: function(e) {
    const id = e.currentTarget.dataset.id;
    wx.navigateTo({
      url: `/pages/instrumentDetail/instrumentDetail?instrument_id=${id}`
    });
  },

  // 页面触底事件，用于加载更多
  onReachBottom: function() {
    this.loadInstruments(false);
  },

  // 跳转到添加页面 (使用用户提供的路径)
  goToAdd: function() {
    wx.navigateTo({
      url: '/pages/addInstrument/addInstrument'
    });
  }
});