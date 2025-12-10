// 云函数入口文件：专门用于测试文档读取权限 (V12 - 修复了doc().get()结果解析)
const cloud = require('wx-server-sdk');

// *** 警告：请将此处替换为您真实的云环境 ID，例如 'cloud1-9g7f9hxo7748a27e' ***
const ENV_ID = 'cloud1-9g7f9hxo7748a27e'; 

cloud.init({
  env: ENV_ID,
  traceUser: true,
});

const db = cloud.database();

exports.main = async (event, context) => {
    const { instrumentId } = event;

    if (!instrumentId) {
        return { success: false, msg: '缺少 instrumentId 参数。' };
    }

    console.log(`[DebugStart] 收到读取请求，目标ID: ${instrumentId}`);
    
    const instrumentRef = db.collection('instruments').doc(instrumentId);

    try {
        // 尝试执行最基本的非事务读取
        const res = await instrumentRef.get();
        
        console.log('[DebugLog] 数据库返回的原始结果:', res);
        
        // --- 核心修复：doc().get()返回的data是对象，不是数组 ---
        const data = res.data; 

        if (Object.keys(data).length > 0) { // 检查返回数据是否为空对象
            console.log('[DebugSuccess] 文档读取成功。文档名称:', data.name);
            return { 
                success: true, 
                msg: '文档读取成功。', 
                data: data 
            };
        } else {
            console.log('[DebugFailure] 文档读取成功，但返回数据为空。文档ID可能不匹配或文档在数据库中不存在。');
            return { 
                success: false, 
                msg: '文档不存在或ID不匹配。',
                rawData: res
            };
        }
    } catch (e) {
        // 如果读取操作本身抛出异常（例如权限问题）
        console.error('[DebugFatal] 文档读取发生系统错误！请检查权限或云环境ID配置。');
        console.error('完整错误对象:', e);
        
        return { 
            success: false, 
            msg: `云函数系统错误: ${e.message}`,
            errorStack: e.stack 
        };
    }
};