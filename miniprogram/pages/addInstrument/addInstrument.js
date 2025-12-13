// pages/addInstrument/addInstrument.js
const db = wx.cloud.database();

Page({
    data: {
        // 仪器表单数据
        instrumentData: {
            name: '',
            instrument_id: '', // 仪器编号
            category_id: '', // 关联分类ID
            manufacturer: '',
            status: 'available', // 默认可用
            location: '',
            purchase_date: new Date().toISOString().split('T')[0],
            remark: ''
        },
        categories: [], // 用于选择器的分类列表
        categoryIndex: -1, // 用于 Picker 显示当前选中项的索引
        statusOptions: [
            { id: 'available', name: '可用' },
            { id: 'borrowed', name: '借出' },
            { id: 'maintenance', name: '维护中' }
        ],
        statusIndex: 0, 
        
        // 【新增分类状态管理】
        showNewCategoryInput: false, // 是否显示新增分类输入框
        newCategoryName: '',        // 新分类的名称输入
        
        loading: false,
    },

    onLoad: function() {
        this.loadCategories();
    },

    // 1. 加载分类数据 (已改进初始化逻辑)
    loadCategories: async function() {
        try {
            const res = await db.collection('categories').get();
            this.setData({
                categories: res.data
            });
            
            // 默认选中第一个分类（如果存在）
            if (res.data.length > 0 && this.data.categoryIndex === -1) {
                this.setData({
                    'instrumentData.category_id': res.data[0]._id,
                    categoryIndex: 0 
                });
            } else if (res.data.length === 0) {
                 wx.showModal({
                    title: '提示',
                    content: '当前数据库中没有分类数据，请创建新分类。',
                    showCancel: false
                });
            }

        } catch (e) {
            console.error('加载分类失败', e);
            wx.showModal({
                title: '错误提示',
                content: '加载分类数据失败，请检查云数据库中是否存在名为 "categories" 的集合。'
            });
        }
    },

    // 通用输入处理
    handleInput: function(e) {
        const { field } = e.currentTarget.dataset;
        this.setData({
            [`instrumentData.${field}`]: e.detail.value
        });
    },
    
    // 【新增】切换显示/隐藏新分类输入框
    toggleNewCategoryInput: function() {
        this.setData({
            showNewCategoryInput: !this.data.showNewCategoryInput,
            newCategoryName: '' // 清空输入
        });
    },

    // 【新增】处理新分类名称输入
    handleNewCategoryNameInput: function(e) {
        this.setData({
            newCategoryName: e.detail.value.trim()
        });
    },

    // 【新增】创建并保存新分类到数据库
    createNewCategory: async function() {
        const name = this.data.newCategoryName;

        if (!name) {
            wx.showToast({ title: '分类名称不能为空', icon: 'none' });
            return;
        }

        this.setData({ loading: true });

        try {
            // 1. 检查分类是否已存在（可选，防止重复）
            const existing = await db.collection('categories').where({
                name: name
            }).get();

            if (existing.data.length > 0) {
                wx.showToast({ title: '该分类已存在', icon: 'none' });
                this.setData({ loading: false });
                return;
            }

            // 2. 添加新分类
            const res = await db.collection('categories').add({
                data: {
                    name: name,
                    create_time: db.serverDate()
                }
            });
            
            wx.showToast({ title: '新分类创建成功', icon: 'success' });

            // 3. 更新本地分类列表并自动选中新分类
            await this.loadCategories(); // 重新加载列表
            
            // 找到新创建的分类的索引
            const newIndex = this.data.categories.findIndex(cat => cat._id === res._id);
            
            if (newIndex !== -1) {
                this.setData({
                    'instrumentData.category_id': res._id,
                    categoryIndex: newIndex
                });
            }

            // 4. 隐藏输入框
            this.setData({
                showNewCategoryInput: false,
                newCategoryName: '',
                loading: false
            });

        } catch (e) {
            console.error('创建新分类失败:', e);
            wx.showModal({
                title: '错误',
                content: '创建新分类失败，请检查数据库权限。',
                showCancel: false
            });
            this.setData({ loading: false });
        }
    },

    // 分类选择器改变 
    handleCategoryChange: function(e) {
        const index = parseInt(e.detail.value);
        
        if (index >= 0 && index < this.data.categories.length) {
            const selectedCategory = this.data.categories[index];
            this.setData({
                'instrumentData.category_id': selectedCategory._id,
                categoryIndex: index
            });
        }
    },

    // 日期选择器改变
    handleDateChange: function(e) {
        this.setData({
            'instrumentData.purchase_date': e.detail.value
        });
    },
    
    // 状态选择器改变
    handleStatusChange: function(e) {
        const index = parseInt(e.detail.value);
        this.setData({
            'instrumentData.status': this.data.statusOptions[index].id,
            statusIndex: index
        });
    },

    // 提交表单
    handleSubmit: async function() {
        const data = this.data.instrumentData;

        if (!data.name || !data.instrument_id || !data.category_id) {
            wx.showToast({
                title: '请填写仪器名称、编号和分类',
                icon: 'none'
            });
            return;
        }
        
        // 确保分类名称也同步保存
        const currentCategory = this.data.categories[this.data.categoryIndex];
        if (!currentCategory) {
            wx.showToast({ title: '请选择或创建分类', icon: 'none' });
            return;
        }

        this.setData({ loading: true });

        try {
            await db.collection('instruments').add({
                data: {
                    ...data,
                    category_name: currentCategory.name, // 记录分类名称
                    create_time: db.serverDate() // 记录创建时间
                }
            });

            wx.showToast({
                title: '设备添加成功',
                icon: 'success',
                duration: 2000
            });
            
            setTimeout(() => {
                wx.navigateBack();
            }, 2000);

        } catch (e) {
            console.error('设备添加失败:', e);
            wx.showModal({
                title: '错误',
                content: '设备添加失败，请检查数据库连接和权限。',
                showCancel: false
            });
        } finally {
            this.setData({ loading: false });
        }
    }
});