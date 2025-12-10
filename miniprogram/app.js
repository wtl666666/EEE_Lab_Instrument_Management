// app.js
App({
  onLaunch() {
    // 小程序启动时执行
    if (!wx.cloud) {
      console.error('请确保您已开通云开发服务，并更新小程序基础库到 2.2.3 或以上！');
    } else {
      wx.cloud.init({
        // TODO: 请替换为您的云环境 ID
        env: 'cloud1-9g7f9hxo7748a27e', 
        traceUser: true,
      });
      console.log('云开发环境初始化成功！');
    }

    this.globalData = {
      // 存储用户的 OpenID 或其他全局信息
      userInfo: null,
      isAdmin: true, // 假设默认是管理员，以便测试添加仪器功能
    };

    // 可以在这里实现获取用户OpenID和权限验证的逻辑
  },

  globalData: {}
});