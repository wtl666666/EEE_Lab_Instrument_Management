// pages/index/index.js
const db = wx.cloud.database();
const _ = db.command;

// 核心常量：定义数据库中实际的“可用”状态字符串。
const AVAILABLE_STATUS_STRING = 'available'; 

Page({
    data: {
        // 当前选中的 Tab ID
        activeTab: 'all', 
        // 核心：使用状态进行分类的 Tab 列表
        tabList: [
            { id: 'all', name: '全部仪器' },
            { id: 'available', name: '可用' },
            { id: 'borrowed', name: '借出' }
        ],
        instruments: [],
        loading: true,
        searchKeyword: '',
        page: 0, // Current page number for pagination
        pageSize: 10,
        hasMore: true,
    },

    onLoad: function() {
        // Initial load using the default 'all' tab
        this.loadInstruments(this.data.activeTab, true);
    },

    // Handle tab change
    handleTabChange: function(e) {
        const newTab = e.currentTarget.dataset.id;
        if (newTab !== this.data.activeTab) {
            this.setData({
                activeTab: newTab,
                instruments: [], // Clear old data
                page: 0,
                hasMore: true,
                loading: true,
            });
            // Reload instruments based on the new tab, resetting the list
            this.loadInstruments(newTab, true);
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
        this.setData({
            instruments: [],
            page: 0,
            hasMore: true,
            loading: true,
        });
        this.loadInstruments(this.data.activeTab, true);
    },

    // Core function to load instruments
    loadInstruments: async function(tab, isRefresh = false) {
        if (!this.data.hasMore && !isRefresh) return;

        this.setData({ loading: true });

        // Build the query condition based on the active tab
        let whereCondition = {};
        let logCondition = '查询所有仪器';
        
        // 1. Filter by Status (使用 status 字符串字段进行过滤)
        if (tab === 'available') {
            whereCondition.status = AVAILABLE_STATUS_STRING;
            logCondition = '查询可用仪器';
        } else if (tab === 'borrowed') {
            // 使用 _.neq() 查找所有状态不为 'available' 的仪器（即借出）
            whereCondition.status = _.neq(AVAILABLE_STATUS_STRING);
            logCondition = '查询已借出仪器';
        }
        
        // 2. Filter by Search Keyword (If present)
        const keyword = this.data.searchKeyword.trim();
        const currentPage = this.data.page;
        
        console.log(`[Query] 当前Tab: ${tab}. 实际查询条件: ${logCondition}. 关键词: ${keyword}`);
        console.log('[Query Debug] 实际发送给 where() 的条件对象:', JSON.stringify(whereCondition));


        try {
            let collectionRef = db.collection('instruments');
            
            let query = collectionRef.where(whereCondition)
                .orderBy('instrument_id', 'asc') // Order by instrument_id 
                .skip(currentPage * this.data.pageSize)
                .limit(this.data.pageSize);
            
            // Execute the query
            const res = await query.get();
            let newInstruments = res.data;

            // Simple client-side search filtering (only runs if keyword is present)
            if (keyword) {
                 newInstruments = newInstruments.filter(item => 
                    (item.name && item.name.includes(keyword)) ||
                    (item.instrument_id && item.instrument_id.includes(keyword))
                 );
            }
            
            const totalInstruments = isRefresh ? newInstruments : this.data.instruments.concat(newInstruments);

            // 3. 映射 WXML 所需的 is_borrowed 字段 (用于状态颜色显示)
            const finalInstruments = totalInstruments.map(item => ({
                ...item,
                // 保持状态判断不变
                is_borrowed: item.status !== AVAILABLE_STATUS_STRING 
            }));


            this.setData({
                instruments: finalInstruments,
                loading: false,
                page: currentPage + 1,
                hasMore: newInstruments.length === this.data.pageSize
            });

        } catch (e) {
            console.error('Failed to load instruments:', e);
            wx.showToast({ title: '加载失败，请检查数据库连接或权限。', icon: 'error' });
            this.setData({ loading: false });
        }
    },
    
    // **已修正：跳转到历史记录页面 (使用 recordHistory)**
    goToHistory: function() {
        wx.navigateTo({
            url: '/pages/recordHistory/recordHistory' 
        });
    },

    // Handle scrolling to the bottom to load more
    onReachBottom: function() {
        if (this.data.hasMore && !this.data.loading) {
            this.loadInstruments(this.data.activeTab, false);
        }
    },

    // Handle refresh via pull-down (if enabled in page config)
    onPullDownRefresh: function() {
        this.setData({
            instruments: [],
            page: 0,
            hasMore: true
        });
        this.loadInstruments(this.data.activeTab, true).then(() => {
            wx.stopPullDownRefresh(); // Stop the refresh animation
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