// ============================================================
// ui_theme.js — 界面主题层（像素电玩风）+ 中英双语文案
// ============================================================
// 【主题层】所有 UI 文字的颜色/字号/描边/遮罩统一从这里取值，
//   禁止在绘制函数内散落硬编码字面量（此前 67 处 fillStyle、49 处 font 各自为政）。
//
// 【双语】UI_LANG = 'zh' | 'en' 一键切换全中文 / 全英文版本。
//   字体规则（机械化防呆）：含 CJK 字符的文案自动用 Arial（Press Start 2P 无中文字形，
//   强套会静默降级且小字号不可读）；纯英文/数字自动用 Press Start 2P 像素字——
//   像素电玩风格由英文招牌词（STAGE SELECT / GAME OVER / TIME ...）承载，信息层跟随语言。
//
// 【已迁移】主菜单 / HUD / 暂停面板 / CLEAR / GAME OVER（一期界面修整第 1 步）
// 【待迁移】彩蛋三阶段 / BOSS 胜利 / 测试 HUD（第 2 轮）
//
// 游戏侧用法：
//   ctx.font = uiFont('pixel', 16)                    → 像素字 16px（也可 uiFont('cn', 16, true)）
//   drawOutlinedText(ctx, 'GAME OVER', x, y, {
//       size: 36, color: UI_THEME.color.danger, baseline: 'middle' })
//   T('pause.title')                                  → 按当前语言取文案
//   T('menu.page', pageNo + '/' + pages)              → %s 依序填充数字
// ============================================================

// ---------- 语言（'zh' 信息层全中文 | 'en' 全英文）----------
const UI_LANG = 'zh';

// ---------- 文案表（%s 为数字占位，按序填充）----------
const UI_STRINGS = {
    en: {
        'menu.title':      'STAGE SELECT',
        'menu.subtitle':   '· SELECT A STAGE ·',
        'menu.score':      'SCORE',
        'menu.insertCoin': 'INSERT COIN',
        'menu.page':       'PAGE %s',
        'menu.navHint':    'Arrow Keys: Select · Enter/Space: Start · Esc: Title',
        'home.title':      'GO PIG I',
        'home.start':      'START GAME',
        'home.continue':   'CONTINUE',
        'home.settings':   'SETTINGS',
        'home.settingsTitle': 'SETTINGS',
        'home.sound':      'AUDIO: %s',
        'home.hint':       '[Up/Down] Select   [Enter] Confirm',
        'home.hintSettings': '[Up/Down] Select   [Enter] Confirm   [Esc] Back',
        'home.keysEntry':  'CONTROLS',
        'home.hintBack':   '[Esc] Back',
        'home.keysTitle':  '—— CONTROLS ——',
        'home.keys.move':  '[Arrows / WASD] Move · [P] Pause',
        'home.keys.flip':  '[J] Flip tile (Bonus: flip card)',
        'home.keys.grab':  '[K] Pick up stunned enemy · press again to throw',
        'home.keys.settle': '[Space] Retry / Next · [Esc] Back',
        'home.keys.ads':   '[R] Ad revive (game over) · [D] Ad 2x score (clear)',
        'home.keys.mobile': 'Mobile: use the on-screen control pad below',
        'menu.testCard':   'TEST MAP',
        'menu.testSub':    'Sandbox: Free Spawn',
        'menu.locked':     'LOCKED',
        'hud.time':        'TIME %s',
        'hud.round':       'ROUND %s',
        'pause.title':     'PAUSE',
        'pause.settingsTitle': 'SETTINGS',
        'pause.continue':  'Continue',
        'pause.exit':      'Main Menu',
        'pause.settings':  'Settings',
        'pause.sound':     'Sound: %s',
        'sound.on':        'ON',
        'sound.off':       'OFF',
        'pause.hint':      '[Up/Down] Select   [Enter] Confirm   [P] Resume',
        'pause.settingsHint': '[Enter] Toggle Sound   [Esc] Back',
        'clear.title':     'STAGE CLEAR!',
        'clear.sub':       'All Tiles Flipped!',
        'clear.detail.first':    'First clear: +%s',
        'clear.detail.rating':   'Rating %s: +%s',
        'clear.detail.ratingKeep': 'Rating %s',
        'clear.btnNext':   'NEXT STAGE',
        'clear.btnDouble': '2X REWARD [D]',
        'clear.btnMenu':   'MAIN MENU [ESC]',
        'over.title':      'GAME OVER',
        'over.cause.timeout':   "Time's Up!",
        'over.cause.defeated':  'You were defeated!',
        'over.retry':      'Space: Retry this stage',
        'over.adRevive':   'R: Watch ad to revive',
        'over.scoreLine':  'Round score: %s · Total: %s',
        'boss.title':      'THANK YOU!',
        'boss.thanks':     'Thank you for playing!',
        'boss.sub1':       'All stages clear · The Ghost King is defeated',
        'boss.sub2':       'PVP & more coming soon',
        'boss.score':      'TOTAL SCORE: %s',
        'bonus.flashTitle': 'BONUS ROUND!',
        'bonus.flashSub':  'Match the hidden fruits!',
        'bonus.next':      'Space / Click for next stage',
    },
    zh: {
        'menu.title':      'STAGE SELECT',            // 街机招牌词保留像素英文（风格载体）
        'menu.subtitle':   '· 关 卡 选 择 ·',
        'menu.score':      'SCORE',
        'menu.insertCoin': 'INSERT COIN',
        'menu.page':       'PAGE %s',
        'menu.navHint':    '方向键选择 · Enter/空格进入 · Esc 返回标题',
        'home.title':      'GO PIG I',
        'home.start':      '开始游戏',
        'home.continue':   '继续游戏',
        'home.settings':   '设 置',
        'home.settingsTitle': '设 置',
        'home.sound':      '音效：%s',
        'home.hint':       '[↑↓] 选择   [Enter] 确认',
        'home.hintSettings': '[↑↓] 选择   [Enter] 确认   [Esc] 返回',
        'home.keysEntry':  '操作说明',
        'home.hintBack':   '[Esc] 返回',
        'home.keysTitle':  '—— 按键操作说明 ——',
        'home.keys.move':  '[方向键 / WASD] 移动 · [P] 暂停',
        'home.keys.flip':  '[J] 翻转地板（彩蛋关：翻牌）',
        'home.keys.grab':  '[K] 拾取眩晕怪 · 再按投掷（可砸 BOSS）',
        'home.keys.settle': '[空格] 重试 / 进入下一关 · [Esc] 返回',
        'home.keys.ads':   '[R] 看广告复活（游戏结束） · [D] 看广告双倍（通关时）',
        'home.keys.mobile': '手机端：使用屏幕下方控制台按键',
        'menu.testCard':   '测试地图',
        'menu.testSub':    '沙盒：自由生成',
        'menu.locked':     'LOCKED',
        'hud.time':        'TIME %s',
        'hud.round':       '回合 %s',
        'pause.title':     '暂 停',
        'pause.settingsTitle': '设 置',
        'pause.continue':  '继续游戏',
        'pause.exit':      '返回主界面',
        'pause.settings':  '设 置',
        'pause.sound':     '音效：%s',
        'sound.on':        '开',
        'sound.off':       '关',
        'pause.hint':      '[↑↓] 选择   [Enter] 确认   [P] 继续',
        'pause.settingsHint': '[Enter] 切换音效   [Esc] 返回',
        'clear.title':     'STAGE CLEAR!',
        'clear.sub':       'All Tiles Flipped!',
        'clear.detail.first':    '首次通关：+%s',
        'clear.detail.rating':   '评级 %s：+%s',
        'clear.detail.ratingKeep': '评级 %s',
        'clear.btnNext':   '下一关 [空格]',
        'clear.btnDouble': '双倍奖励 [D]',
        'clear.btnMenu':   '返回主界面 [ESC]',
        'over.title':      'GAME OVER',
        'over.cause.timeout':   "Time's Up!",
        'over.cause.defeated':  '你被击败了！',
        'over.retry':      '空格键重试本关',
        'over.adRevive':   'R: 看广告复活',
        'over.scoreLine':  '本关得分：%s · 累计总分：%s',
        'boss.title':      'THANK YOU!',
        'boss.thanks':     '感谢游戏体验',
        'boss.sub1':       '全部通关 · 幽灵王已被击败',
        'boss.sub2':       '二期 · PVP 对战模式 · 敬请期待',
        'boss.score':      '累计总分：%s',
        'bonus.flashTitle': 'BONUS ROUND!',
        'bonus.flashSub':  '找出隐藏的水果！',
        'bonus.next':      '按 空格 / 点击画面 进入下一关',
    },
};

// ---------- 主题常量 ----------
const UI_THEME = {
    color: {
        gold: '#ffd700',        // 主强调（分数/标题/选中）
        white: '#ffffff',
        danger: '#e94560',      // 游戏结束红
        alert: '#ff4444',       // 告警红（时间将尽/低命）
        love: '#ff6b9d',        // 生命爱心粉
        blue: '#7fd7ff',        // 信息蓝
        purple: '#c9a6ff',      // 次要紫
        dim: '#9fb3d9',         // 弱化提示灰蓝
        option: '#cfd8ea',      // 面板未选中项
        neonCyan: '#00e5ff',    // 霓虹青（跑马灯）
        panelBg: '#101426',     // 面板底
        panelLine: '#5ce1ff',   // 面板描边
        menuBg: '#0b0b1e',      // 菜单背景
        black: '#000000',
    },
    overlay: { light: 0.5, mid: 0.65, heavy: 0.78 },   // 遮罩三档（原 6 种归一）
    size: { title: 36, panel: 26, sub: 22, body: 16, hint: 14 },  // 字号五档
};

// ---------- 字体 ----------
const UI_FONT_PIXEL = '"Press Start 2P", "Courier New", monospace';
const UI_FONT_CN = 'Arial';

function uiFont(kind, px, bold) {
    return `${bold ? 'bold ' : ''}${px}px ${kind === 'pixel' ? UI_FONT_PIXEL : UI_FONT_CN}`;
}

// 机械防呆：文案含 CJK → Arial；纯英文/数字 → 像素字
function uiFontAuto(text, px, bold) {
    return uiFont(/[\u4e00-\u9fff]/.test(String(text)) ? 'cn' : 'pixel', px, bold);
}

// ---------- 描边文字（消化 strokeText+fillText 样板）----------
// opts: { size, bold, font(覆盖字体串), color, strokeColor, strokeWidth, stroke:false 关闭描边,
//        align, baseline, alpha }
// 默认规则：描边宽随字号缩放（≥30px→5 / ≥20px→4 / 其余→3）；
//          描边色大字用纯黑、小字用半透明黑；基线默认 alphabetic（显式传入覆盖）。
function drawOutlinedText(ctx, text, x, y, opts = {}) {
    const size = opts.size || UI_THEME.size.body;
    const strokeW = opts.strokeWidth !== undefined
        ? opts.strokeWidth
        : (size >= 30 ? 5 : size >= 20 ? 4 : 3);
    ctx.save();
    ctx.font = opts.font || uiFontAuto(text, size, opts.bold);
    ctx.textAlign = opts.align || 'center';
    ctx.textBaseline = opts.baseline || 'alphabetic';
    if (opts.alpha !== undefined && opts.alpha < 1) ctx.globalAlpha = opts.alpha;
    if (strokeW > 0 && opts.stroke !== false) {
        ctx.lineWidth = strokeW;
        ctx.strokeStyle = opts.strokeColor || (size >= 30 ? UI_THEME.color.black : 'rgba(0,0,0,0.6)');
        ctx.strokeText(text, x, y);
    }
    ctx.fillStyle = opts.color || UI_THEME.color.white;
    ctx.fillText(text, x, y);
    ctx.restore();
}

// ---------- 文案取值（%s 依序填充；缺键回退英文，再回退键名）----------
function T(key, ...args) {
    let s = (UI_STRINGS[UI_LANG] && UI_STRINGS[UI_LANG][key]) || UI_STRINGS.en[key] || key;
    for (const a of args) s = s.replace('%s', String(a));
    return s;
}
