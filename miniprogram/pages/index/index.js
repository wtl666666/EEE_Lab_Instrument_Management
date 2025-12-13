// pages/index/index.js
const db = wx.cloud.database();
const _ = db.command;

// 核心常量：定义数据库中实际的“可用”状态字符串。
const AVAILABLE_STATUS_STRING = 'available'; 

Page({
    data: {
        // 状态Tab管理
        activeTab: 'all', 
        tabList: [
            { id: 'all', name: '全部仪器' },
            { id: 'available', name: '可用' },
            { id: 'borrowed', name: '借出' }
        ],
        
        // 分类Tab管理
        categories: [], // 存储所有分类
        activeCategory: 'all', // 当前选中的分类 ID ('all' 或实际的 _id)
        
        // 仪器列表和分页
        instruments: [],
        loading: true,
        searchKeyword: '',
        page: 0, 
        pageSize: 10,
        hasMore: true,
    },

    onLoad: function() {
        // 1. 首次加载分类数据
        this.loadCategories(true);
        // 2. 首次加载仪器列表
        this.loadInstruments(true);
    },
    
    // 【关键新增】监听页面显示，用于从新增页面返回时刷新分类
    onShow: function() {
        // 每次页面显示时，重新加载分类，如果分类数量有变化，会自动触发列表刷新
        this.loadCategories(false); 
    },
    
    // 【修改】加载分类数据：添加了数据对比逻辑
    loadCategories: async function(isInitialLoad = false) {
        try {
            const res = await db.collection('categories').get();
            const categoryList = [{ _id: 'all', name: '所有分类' }].concat(res.data);
            
            // 比较现有列表和新列表的长度，如果不同，则说明数据已更新
            // 注意：如果只是分类的名称改变，但数量没变，这里不会刷新，但对于新增分类足够了
            const categoriesChanged = categoryList.length !== this.data.categories.length;

            if (isInitialLoad || categoriesChanged) {
                this.setData({
                    categories: categoryList,
                    // 如果分类改变，且当前选中的分类ID已不存在，则重置为'all'
                    activeCategory: (categoriesChanged && categoryList.findIndex(c => c._id === this.data.activeCategory) === -1) 
                        ? 'all' : this.data.activeCategory 
                });
                
                // 如果分类数据发生变化，且不是初始加载，我们需要重置列表并重新加载仪器
                if (categoriesChanged && !isInitialLoad) {
                    this.resetListAndLoad();
                }
            }

        } catch (e) {
            console.error('加载分类失败', e);
            wx.showToast({ title: '加载分类失败', icon: 'error' });
        }
    },

    /**
     * 重置列表数据和分页状态，并重新加载
     * @param {string} newStatusTab - 新的状态 Tab ID (可选)
     * @param {string} newCategory - 新的分类 ID (可选)
     */
    resetListAndLoad: function(newStatusTab, newCategory) {
        this.setData({
            activeTab: newStatusTab !== undefined ? newStatusTab : this.data.activeTab,
            activeCategory: newCategory !== undefined ? newCategory : this.data.activeCategory,
            instruments: [], // 清空旧数据
            page: 0, // 重置页码
            hasMore: true,
            loading: true,
        });
        this.loadInstruments(true);
    },

    // Handle status tab change (状态分类)
    handleTabChange: function(e) {
        const newTab = e.currentTarget.dataset.id;
        if (newTab !== this.data.activeTab) {
            this.resetListAndLoad(newTab); 
        }
    },
    
    // Handle category tab change (分类)
    handleCategoryChange: function(e) {
        const newCategory = e.currentTarget.dataset.id;
        if (newCategory !== this.data.activeCategory) {
            this.resetListAndLoad(undefined, newCategory); 
        }
    },

    // Handle search input
    handleSearchInput: function(e) {
        this.setData({
            searchKeyword: e.detail.value
        });
    },

    // Perform search (reloads the list with search criteria)
    handleSearch: function() {
        this.resetListAndLoad();
    },

    // Core function to load instruments
    loadInstruments: async function(isRefresh = false) {
        // 如果没有更多数据且不是刷新操作，则返回
        if (!this.data.hasMore && !isRefresh) return;

        this.setData({ loading: true });

        const tab = this.data.activeTab;
        const categoryId = this.data.activeCategory;
        const keyword = this.data.searchKeyword.trim();
        const currentPage = isRefresh ? 0 : this.data.page;

        // 1. 构建查询条件 (Status + Category Filter)
        let whereCondition = {};
        
        // Status Filter
        if (tab === 'available') {
            whereCondition.status = AVAILABLE_STATUS_STRING;
        } else if (tab === 'borrowed') {
            whereCondition.status = _.neq(AVAILABLE_STATUS_STRING);
        }
        
        // Category Filter
        if (categoryId && categoryId !== 'all') {
            whereCondition.category_id = categoryId;
        }
        
        try {
            let query = db.collection('instruments').where(whereCondition)
                .orderBy('instrument_id', 'asc') // 保证分页顺序稳定
                .skip(currentPage * this.data.pageSize)
                .limit(this.data.pageSize);
            
            const res = await query.get();
            let newInstruments = res.data;

            // 2. 客户端搜索过滤 
            if (keyword) {
                const lowerKeyword = keyword.toLowerCase();
                newInstruments = newInstruments.filter(item => 
                    (item.name && item.name.toLowerCase().includes(lowerKeyword)) ||
                    (item.instrument_id && item.instrument_id.toLowerCase().includes(lowerKeyword))
                );
            }
            
            const totalInstruments = isRefresh ? newInstruments : this.data.instruments.concat(newInstruments);

            // 3. 映射 WXML 所需的 is_borrowed 和 statusText 字段
            const finalInstruments = totalInstruments.map(item => ({
                ...item,
                is_borrowed: item.status !== AVAILABLE_STATUS_STRING,
                statusText: item.status === AVAILABLE_STATUS_STRING ? '可用' : '借出中',
                // 确保有 category_name
                category_name: item.category_name || this.data.categories.find(c => c._id === item.category_id)?.name || '未知分类'
            }));


            this.setData({
                instruments: finalInstruments,
                loading: false,
                page: currentPage + 1,
                hasMore: res.data.length === this.data.pageSize
            });

        } catch (e) {
            console.error('Failed to load instruments:', e);
            wx.showToast({ title: '加载失败，请检查数据库连接或权限。', icon: 'error' });
            this.setData({ loading: false });
        }
    },
    
    // 跳转到历史记录页面 
    goToHistory: function() {
        wx.navigateTo({
            url: '/pages/recordHistory/recordHistory' 
        });
    },
    
    // 【新增仪器】跳转入口
    goToAddInstrument: function() {
        wx.navigateTo({
            url: '/pages/addInstrument/addInstrument'
        });
    },

    // Handle scrolling to the bottom to load more
    onReachBottom: function() {
        if (this.data.hasMore && !this.data.loading) {
            this.loadInstruments(false); 
        }
    },

    // Handle refresh via pull-down (if enabled in page config)
    onPullDownRefresh: function() {
        this.setData({
            instruments: [],
            page: 0,
            hasMore: true
        });
        // Pass true for refresh
        this.loadInstruments(true).then(() => { 
            wx.stopPullDownRefresh(); 
        });
    },

    // Navigate to instrument detail
    goToDetail: function(e) {
        const id = e.currentTarget.dataset.id;
        wx.navigateTo({
            url: `/pages/instrumentDetail/instrumentDetail?id=${id}`
        });
    },
});