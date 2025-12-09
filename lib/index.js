"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.Config = exports.inject = exports.name = void 0;
exports.apply = apply;
const koishi_1 = require("koishi");
exports.name = 'sensoji-anime';
exports.inject = ['puppeteer', 'http'];
exports.Config = koishi_1.Schema.object({
    backgroundMode: koishi_1.Schema.union([
        koishi_1.Schema.const('static').description('固定图片'),
        koishi_1.Schema.const('api').description('使用 API 获取'),
    ]).default('api').description('背景图来源模式'),
    backgroundImage: koishi_1.Schema.string().description('固定背景图 URL').default('https://img.picui.cn/free/2024/07/04/6686b24a350e9.jpg'),
    // --- 修改点：更新默认 API 地址 ---
    backgroundApiUrl: koishi_1.Schema.string().description('背景图 API 地址').default('https://t.alcy.cc/mp'),
    backgroundJsonPath: koishi_1.Schema.string().description('API若返回JSON，请填写图片字段路径（如 data.url）').default(''),
    backgroundOpacity: koishi_1.Schema.number().min(0).max(1).step(0.1).default(0.3).description('背景图显示浓度 (0-1，越小越白)'),
    paperBlur: koishi_1.Schema.number().min(0).max(20).step(0.5).default(8).description('签面纸张高斯模糊强度 (0-20px，0=无模糊)'),
    borderColor: koishi_1.Schema.string().default('#d4af37').description('签面边框颜色 (十六进制颜色码，如 #d4af37)'),
    borderOpacity: koishi_1.Schema.number().min(0).max(1).step(0.1).default(1).description('签面边框透明度 (0-1)'),
    showText: koishi_1.Schema.boolean().description('是否同时发送文字版签文').default(false),
});
// 内存存储每日运势：{ "userId-YYYY-MM-DD": FortuneObject }
const dailyFortunes = {};
function apply(ctx, config) {
    // 辅助：解析背景图 API 图片
    async function getImageUrl(apiUrl, jsonPath) {
        if (!apiUrl)
            return '';
        try {
            if (!jsonPath)
                return apiUrl;
            const res = await ctx.http.get(apiUrl);
            const path = jsonPath.split('.');
            let current = res;
            for (const key of path) {
                if (current && current[key] !== undefined)
                    current = current[key];
                else
                    return '';
            }
            return typeof current === 'string' ? current : '';
        }
        catch (e) {
            return '';
        }
    }
    // 辅助：获取今日日期 Key
    function getTodayKey(userId) {
        const now = new Date();
        const dateStr = `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
        return `${userId}-${dateStr}`;
    }
    // 辅助：将十六进制颜色转换为 rgba
    function hexToRgba(hex, alpha) {
        // 移除 # 符号
        const h = hex.replace('#', '');
        // 解析 hex 为 RGB
        const r = parseInt(h.substring(0, 2), 16);
        const g = parseInt(h.substring(2, 4), 16);
        const b = parseInt(h.substring(4, 6), 16);
        return `rgba(${r}, ${g}, ${b}, ${alpha})`;
    }
    // 辅助：从 API 获取签文
    async function fetchFortuneFromApi() {
        try {
            const response = await ctx.http.get('https://v2.xxapi.cn/api/guanyinrandom');
            if (response.code === 200 && response.data) {
                return {
                    type: response.data.fortune,
                    poem: response.data.poem_version_1,
                    explain: response.data.meaning,
                    name: response.data.name
                };
            }
            return null;
        }
        catch (e) {
            ctx.logger('sensoji').error('API 请求失败:', e);
            return null;
        }
    }
    const FALLBACK_FORTUNE = {
        type: '平签',
        poem: 'API请求失灵验  请君稍后再来求  这也是一种修行  莫急莫躁心自安',
        explain: '网络波动，请稍后再试。'
    };
    ctx.command('sensoji', '求签')
        .action(async ({ session }) => {
        if (!session)
            return;
        // --- 1. 每日运势锁定逻辑 ---
        const userId = session.userId || 'anonymous';
        const fortuneKey = getTodayKey(userId);
        let fortune = dailyFortunes[fortuneKey];
        if (!fortune) {
            const apiFortune = await fetchFortuneFromApi();
            if (apiFortune) {
                fortune = apiFortune;
                dailyFortunes[fortuneKey] = fortune;
                Object.keys(dailyFortunes).forEach(key => {
                    if (!key.endsWith(fortuneKey.split('-').slice(1).join('-'))) {
                        delete dailyFortunes[key];
                    }
                });
            }
            else {
                fortune = FALLBACK_FORTUNE;
            }
        }
        // --- 2. 准备资源 (背景图) ---
        // 默认先用 config 中的图片作为 CSS 样式
        let finalBgStyle = `background-image: url('${config.backgroundImage}');`;
        ctx.logger('sensoji').debug(`背景模式: ${config.backgroundMode}, 默认图片: ${config.backgroundImage}`);
        if (config.backgroundMode === 'api') {
            try {
                ctx.logger('sensoji').debug(`API URL: ${config.backgroundApiUrl}, JSON路径: ${config.backgroundJsonPath}`);
                let targetUrl = await getImageUrl(config.backgroundApiUrl, config.backgroundJsonPath);
                ctx.logger('sensoji').debug(`解析后的目标URL: ${targetUrl || '(空)'}`);
                if (targetUrl) {
                    const timestamp = Date.now();
                    const separator = targetUrl.includes('?') ? '&' : '?';
                    targetUrl = `${targetUrl}${separator}t=${timestamp}`;
                    ctx.logger('sensoji').info(`开始下载背景图: ${targetUrl}`);
                    const imageBuffer = await ctx.http.get(targetUrl, {
                        responseType: 'arraybuffer',
                        headers: {
                            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
                        }
                    });
                    const BufferClass = require('buffer').Buffer;
                    const buffer = BufferClass.from(new Uint8Array(imageBuffer));
                    ctx.logger('sensoji').debug(`下载的图片大小: ${buffer.length} 字节`);
                    if (buffer.length < 1024) {
                        ctx.logger('sensoji').warn(`下载数据过小 (${buffer.length}B)，跳过，将使用默认背景。`);
                    }
                    else {
                        const header = buffer.toString('hex', 0, 4).toUpperCase();
                        let mimeType = 'image/jpeg';
                        if (header.startsWith('89504E47'))
                            mimeType = 'image/png';
                        else if (header.startsWith('47494638'))
                            mimeType = 'image/gif';
                        else if (header.startsWith('52494646'))
                            mimeType = 'image/webp';
                        // 【核心修复】：生成 Base64 后移除所有换行符，防止破坏 HTML 结构
                        const base64 = buffer.toString('base64').replace(/[\r\n]/g, '');
                        ctx.logger('sensoji').info(`背景图转换成功: ${mimeType}, 大小: ${buffer.length}B, Base64长度: ${base64.length}`);
                        // Puppeteer 对极长的 data: URI 兼容性不好，优先使用外部 URL
                        // 特别是 base64 > 50KB 时，改用外部 URL 方式更稳定
                        if (base64.length > 50000) {
                            ctx.logger('sensoji').info(`Base64数据较大 (${base64.length}B)，使用外部URL方式（Puppeteer兼容）。`);
                            finalBgStyle = `background-image: url('${targetUrl}');`;
                        }
                        else {
                            ctx.logger('sensoji').debug(`使用 data:URI 方式加载背景图。`);
                            finalBgStyle = `background-image: url('data:${mimeType};base64,${base64}');`;
                        }
                    }
                }
                else {
                    ctx.logger('sensoji').warn(`无法从API获取图片URL，将使用默认背景。`);
                }
            }
            catch (e) {
                ctx.logger('sensoji').error(`背景图下载失败: ${e instanceof Error ? e.message : String(e)}`);
            }
        }
        const avatarUrl = userId !== 'anonymous' ? `https://q1.qlogo.cn/g?b=qq&nk=${userId}&s=100` : '';
        const userName = session.username || '有缘人';
        const poemLines = fortune.poem.split(/\s+/).filter(Boolean);
        // 计算动态边框颜色
        const borderColorRgba = hexToRgba(config.borderColor, config.borderOpacity);
        const borderColorRgbaShadow = hexToRgba(config.borderColor, config.borderOpacity * 0.7);
        // --- 3. 构建 HTML ---
        // 改回 .bg-layer 使用 style 属性，并强制指定 px 尺寸
        const html = `
      <!DOCTYPE html>
      <html>
      <head>
        <style>
          @import url('https://fonts.googleapis.com/css2?family=Ma+Shan+Zheng&display=swap');

          body {
            margin: 0; padding: 0;
            width: 450px; height: 800px;
            font-family: 'ZCOOL XiaoWei', 'Noto Serif SC', serif;
            position: relative;
            overflow: hidden;
            display: flex; justify-content: center; align-items: center;
          }

          /* 修复背景层：写死像素尺寸，确保不会塌陷 */
          .bg-layer {
            position: absolute; top: 0; left: 0; 
            width: 450px; height: 800px;
            z-index: 0;
            background-size: cover; 
            background-position: center;
            background-repeat: no-repeat;
            opacity: ${config.backgroundOpacity};
            filter: grayscale(30%);
            /* 兜底颜色：灰色 */
            background-color: #f0f0f0; 
          }

          .user-badge {
            position: absolute; top: 20px; left: 20px;
            z-index: 20;
            display: flex; align-items: center;
            background: rgba(0, 0, 0, 0.6);
            padding: 4px 15px 4px 4px;
            border-radius: 50px;
            box-shadow: 0 4px 6px rgba(0,0,0,0.2);
          }
          .user-avatar {
            width: 36px; height: 36px;
            border-radius: 50%;
            border: 2px solid #fff;
            margin-right: 8px;
          }
          .user-text {
            color: #fff; font-size: 14px; font-weight: bold;
            letter-spacing: 1px;
          }
          .paper {
            position: relative; z-index: 10;
            width: 300px; height: 620px;
            background: inherit;
            background-attachment: fixed;
            -webkit-backdrop-filter: blur(${config.paperBlur}px);
            backdrop-filter: blur(${config.paperBlur}px);
            background-color: rgba(255, 253, 245, 0.75);
            border: 2px solid ${borderColorRgba};
            box-shadow: 
              0 0 0 4px rgba(255, 253, 245, 0.7),
              0 0 0 6px ${borderColorRgbaShadow},
              0 15px 40px rgba(0,0,0,0.3);
            display: flex; flex-direction: column;
            align-items: center;
            padding: 30px 20px;
            box-sizing: border-box;
          }
          .paper::before {
            content: ''; position: absolute;
            top: 10px; left: 10px; right: 10px; bottom: 10px;
            border: 1px solid rgba(212, 175, 55, 0.3);
            pointer-events: none;
          }
          .main-title-box {
            height: 140px;
            margin-bottom: 15px;
            border-left: 1px solid #ccc;
            padding-left: 15px;
            display: flex; flex-direction: column; justify-content: center;
          }
          .main-title {
            writing-mode: vertical-rl;
            font-size: 28px;
            letter-spacing: 8px;
            color: #333;
          }
          .sub-title {
             writing-mode: vertical-rl;
             font-size: 16px;
             color: #888;
             margin-right: 8px;
             letter-spacing: 2px;
          }
          .rank-container {
            margin-bottom: 25px;
          }
          .rank-text {
            font-family: 'Noto Serif SC', serif;
            font-size: 56px;
            color: #cc0000;
            font-weight: 900;
            white-space: nowrap;
          }
          .poem-section {
            flex-grow: 1;
            display: flex; 
            flex-direction: row-reverse;
            justify-content: center;
            gap: 15px;
            width: 90%;
          }
          .poem-col {
            writing-mode: vertical-rl;
            font-size: 22px;
            color: #222;
            letter-spacing: 4px;
            font-weight: bold;
            border-left: 1px dashed #d0d0d0;
            padding-left: 5px;
            line-height: 1.5;
          }
          .poem-col:last-child {
            border-left: none;
          }
          .explain-section {
            width: 100%;
            text-align: center;
            border-top: 1px solid #d4af37;
            padding-top: 15px;
            margin-top: 15px;
          }
          .explain-label {
            font-size: 14px; color: #888; margin-bottom: 5px;
          }
          .explain-text {
            font-size: 16px; color: #444; font-weight: bold;
            padding: 0 10px;
          }
        </style>
      </head>
      <body>
        <div class="bg-layer" style="${finalBgStyle}"></div>

        <div class="user-badge">
          <img src="${avatarUrl}" class="user-avatar" onerror="this.style.display='none'">
          <span class="user-text">${userName} 的运势</span>
        </div>

        <div class="paper">
          <div class="main-title-box">
            <div style="display: flex; flex-direction: row-reverse;">
              <div class="main-title">观音灵签</div>
              ${fortune.name ? `<div class="sub-title">${fortune.name}</div>` : ''}
            </div>
          </div>

          <div class="rank-container">
            <div class="rank-text" style="${fortune.type.length > 2 ? 'font-size: 42px;' : ''}">${fortune.type}</div>
          </div>

          <div class="poem-section">
            ${poemLines.map(line => `<div class="poem-col">${line}</div>`).join('')}
          </div>

          <div class="explain-section">
            <div class="explain-label">解曰</div>
            <div class="explain-text">${fortune.explain}</div>
          </div>
        </div>
      </body>
      </html>
      `;
        try {
            const imgBuf = await ctx.puppeteer.render(html, async (page) => {
                // 保留简单的 500ms 等待，确保渲染不被掐断
                await new Promise(resolve => setTimeout(resolve, 500));
                const element = await page.$('body');
                return element.screenshot({
                    type: 'jpeg',
                    quality: 60
                });
            });
            if (config.showText) {
                const namePart = fortune.name ? `【${fortune.name}】` : '';
                await session.send(`结果：${fortune.type} ${namePart}\n${fortune.poem}\n解曰：${fortune.explain}`);
            }
            return koishi_1.h.image(imgBuf, 'image/jpeg');
        }
        catch (e) {
            ctx.logger('sensoji').error(e);
            return '求签失败，请检查 Puppeteer 服务。';
        }
    });
}
