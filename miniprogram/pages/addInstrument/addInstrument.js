// pages/addInstrument/addInstrument.js
const db = wx.cloud.database();

// 🚨 修正：定义与列表页一致的“可用”状态字符串
const AVAILABLE_STATUS_STRING = 'available'; 

Page({
  data: {
    // 仪器数据结构（与数据库字段对应）
    instrumentData: {
      name: '',          // 仪器名称 (必填)
      instrument_id: '', // 仪器编号 (必填, 唯一性)
      model: '',         // 型号规格
      category: '',      // 分类
      location: '',      // 存放位置
      principal: '',     // 负责人
      status: AVAILABLE_STATUS_STRING,    // 默认状态：'available' (必填)
      notes: ''          // 备注
    },
    
    isSubmitting: false,
    categories: ['通用设备', '光学仪器', '电子测量', '机械加工', '其他'], // 预设分类
  },

  // 页面生命周期：加载时
  onLoad: function() {
    // 可以在这里加载用户权限等信息，限制非管理员访问
    // 目前暂不实现权限检查
  },

  // 处理输入框和文本域的通用输入
  handleInput: function(e) {
    const field = e.currentTarget.dataset.field;
    this.setData({
      [`instrumentData.${field}`]: e.detail.value.trim()
    });
  },

  // 处理分类选择器
  handleCategoryChange: function(e) {
    const selectedIndex = e.detail.value;
    this.setData({
      'instrumentData.category': this.data.categories[selectedIndex]
    });
  },

  // 表单提交：新增仪器
  submitForm: function() {
    const data = this.data.instrumentData;

    // 1. 基础校验
    if (!data.name || !data.instrument_id || !data.status) {
      wx.showToast({ title: '名称、编号和状态为必填项', icon: 'none' });
      return;
    }
    
    if (this.data.isSubmitting) return;

    this.setData({ isSubmitting: true });
    
    // 2. 检查仪器编号唯一性
    db.collection('instruments').where({
      instrument_id: data.instrument_id
    }).count().then(res => {
      if (res.total > 0) {
        wx.showModal({
          title: '编号重复',
          content: `仪器编号 ${data.instrument_id} 已存在，请使用其他编号。`,
          showCancel: false
        });
        this.setData({ isSubmitting: false });
        return Promise.reject(new Error('Instrument ID already exists.'));
      } else {
        // 3. 准备写入数据库的数据
        const newInstrument = {
          ...data,
            // 🚨 关键修正：确保初始状态为 'available'
            status: AVAILABLE_STATUS_STRING,
          // 初始化必要字段
          current_user_id: null, // 默认无借用人
          last_borrow_time: null,
          create_time: db.serverDate(), // 记录创建时间
          update_time: db.serverDate() // 记录更新时间
        };

        // 4. 写入数据库
        return db.collection('instruments').add({
          data: newInstrument
        });
      }
    })
    .then(() => {
      wx.showToast({ title: '添加成功', icon: 'success' });
      // 成功后清空表单并跳转回列表页
      this.resetForm();
      
      // 设置标记，通知列表页刷新
      wx.setStorageSync('refreshInstrumentList', true);
      wx.navigateBack(); 
    })
    .catch(err => {
      console.error('Add instrument failed:', err);
      if (err.message !== 'Instrument ID already exists.') {
        wx.showToast({ title: '添加失败，请重试', icon: 'error' });
      }
    })
    .finally(() => {
      this.setData({ isSubmitting: false });
    });
  },

  // 重置表单数据
  resetForm: function() {
    this.setData({
      instrumentData: {
        name: '',
        instrument_id: '',
        model: '',
        category: '',
        location: '',
        principal: '',
        status: AVAILABLE_STATUS_STRING, // <-- 确保重置时也是 'available'
        notes: ''
      },
    });
  }
});