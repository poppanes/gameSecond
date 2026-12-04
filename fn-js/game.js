// ============================================
// 游戏配置
// ============================================
const ROWS = 7;           // 7行
const COLS = 8;           // 8列
// 电玩像素字体（crt.js 会预热加载；离线/未加载完自动降级等宽字体）
const ARCADE_FONT = '"Press Start 2P", "Courier New", monospace';
const MENU_PER_PAGE = 16;             // 菜单分页：每页卡片数（4 列 × 4 行）

const CELL_SIZE = 88;     // 每格大小（含边框）
const BORDER_WIDTH = 6;   // 边框宽度
const CELL_CONTENT = CELL_SIZE - BORDER_WIDTH * 2;

// 画布配置
const CANVAS_WIDTH = 1000;
const CANVAS_HEIGHT = 900;

// 格子区域
const GRID_WIDTH = COLS * CELL_SIZE;
const GRID_HEIGHT = ROWS * CELL_SIZE;

// 居中偏移
const OFFSET_X = (CANVAS_WIDTH - GRID_WIDTH) / 2;
const OFFSET_Y = (CANVAS_HEIGHT - GRID_HEIGHT) / 2;

// ============================================
// 游戏状态
// ============================================
let canvas = null;
let ctx = null;
let player = null;
let gameInput = null;
let map = null;

// 游戏总时长（毫秒）
const GAME_DURATION = 150 * 1000;

// 关卡评级（方案三条件制）：S=不死通关 / A=剩余≥30s / B=通关；只升不降，升级按新档全额给分
const RATING_RANK = { B: 1, A: 2, S: 3 };
const RATING_SCORE = { S: 50, A: 25, B: 5 };
const FIRST_CLEAR_SCORE = 25;         // 关卡首次通关奖励（30 个普通关；彩蛋/BOSS 不适用）
const RATING_TIME_MS = 30000;         // A 级时间线：通关时剩余 ≥30s
const RATINGS_KEY = 'gameSecond_ratings_v1';

// 奖励关卡配置
const BONUS_FLASH_DURATION = 5000;      // 闪烁阶段 5秒
const BONUS_PLAY_DURATION = 30000;      // 翻牌阶段 30秒
const BONUS_SETTLE_DURATION = 10000;    // 结算阶段 10秒
const BONUS_FRUIT_COUNT = 12;           // 水果数量
const BONUS_BOMB_COUNT = 12;            // 炸弹数量（2026-10-20 由 20 下调：密度 35.7%→21.4%，与水果对等）
const BONUS_FLASH_INTERVAL = 250;       // 闪烁间隔 ms

// 是否显示帧率（调试开关：上线关闭；沙盒测试模式 FPS 常显，见 render 调用处）
const SHOW_FPS = false;

// 测试地图工具名（显示用；与 ITEM_TYPES 定版对齐，避免出现 undefined）
const TEST_TOOL_NAMES = {
    Ghost: '幽灵', Spider: '蜘蛛', Snowman: '雪人', Octopus: '章鱼', Owl: '猫头鹰', BossMinion: 'BOSS小怪',
    stone: '石头', box: '箱子', wall: '墙', hole: '黑洞',
    clearObj: '清除物件', clearEnemy: '清除怪物',
    banana: '香蕉', orange: '橙子', dragonfruit: '火龙果', watermelon: '西瓜', icecream: '雪糕饮料',
    time: '沙漏', hammer: '铁锤', heart: '爱心', boom: '炸弹',
    flip1: '翻转卡·青', flip2: '翻转卡·粉', cube: '魔方', snowflake: '雪花',
};

// 测试地图道具循环顺序（[I] 键循环切换）
const TEST_ITEM_TYPES = ['banana', 'orange', 'dragonfruit', 'watermelon', 'icecream', 'time', 'hammer', 'heart', 'boom', 'flip1', 'flip2', 'cube', 'snowflake'];

// 奖励关卡水果类型（与道具系统水果统一，素材均在 fn-image/item/，已剔除 cherry/apple/peach）
// weight = 随机生成权重；雪糕为固定 1 个（weight:0 不参与随机抽取）
// 分值沿用原梯度：2 / 4 / 6 / 8 / 10
const BONUS_FRUIT_TYPES = {
    banana:     { name: '香蕉',   score: 10,  weight: 40, src: '../fn-image/item/banana.png' },
    orange:     { name: '橙子',   score: 15,  weight: 20, src: '../fn-image/item/orange.png' },
    dragonfruit:{ name: '火龙果', score: 25,  weight: 20, src: '../fn-image/item/dragonfruit.png' },
    watermelon: { name: '西瓜',   score: 80,  weight: 20, src: '../fn-image/item/watermelon.png' },
    icecream:   { name: '雪糕',   score: 150, weight: 0,  src: '../fn-image/item/icecream.png' },
};

// ============================================
// 游戏类
// ============================================
class Game {
    constructor() {
        this.canvas = document.getElementById('canvas1');

        this.canvas.width = CANVAS_WIDTH;
        this.canvas.height = CANVAS_HEIGHT;

        // CRT 电玩渲染层：ctx 重定向到 1/3 低分辨率缓冲（?crt=0 关闭；逻辑零改动）
        ctx = (window.CRT ? CRT.wrap(this.canvas) : this.canvas.getContext('2d'));
        this.ctx = ctx;

        // 通关画面/彩蛋结算：点击画布 → 命中按钮走 TouchUI（手机端主通道），未命中按钮时点击任意处兜底确认
        this.canvas.addEventListener('mousedown', (e) => {
            if (this.mode !== 'playing' || this.paused) return;
            const rect = this.canvas.getBoundingClientRect();
            const px = (e.clientX - rect.left) * (CANVAS_WIDTH / rect.width);
            const py = (e.clientY - rect.top) * (CANVAS_HEIGHT / rect.height);
            if (TouchUI.handleTap(px, py)) return;   // 命中按钮（下一关/双倍/主界面等）
            this.confirmSettle();                     // 无按钮可点 → 点击任意处确认进入下一关
        });
        
        // 剩余时间（ms）
        this.timeLeft = GAME_DURATION;
        this.gameOver = false;
        this.gameWin = false;
        this.score = this._loadScore();   // 累计总分（持久钱包）：页面刷新/重开游戏不清零，二期商城直接从此扣减
        // 暂停系统（P 键切换；面板：继续游戏/返回主界面/设置-音效开关）
        this.paused = false;
        this._pauseCursor = 0;
        this._pausePage = 'menu';   // 'menu'=主面板 | 'settings'=设置页
        this._hiScore = parseInt(UserAuth.loadKV('fn_hi', '0'), 10) || 0;   // 街机 HI-SCORE（经 UserAuth 持久化通道，账号登录后自动切云端）
        
        // 关卡进度状态
        this.mode = 'home';               // 'home'（主菜单标题页）| 'menu'（关卡选择）| 'playing'
        this.levelIndex = 0;              // 当前关卡在 LEVELS 中的索引
        this.roundLabel = 'ROUND 1';      // HUD 回合标签（loadLevel 时取关卡配置 name；彩蛋关不占号）
        this.unlockedIndex = UNLOCK_ALL ? LEVELS.length - 1 : loadProgress();  // 已解锁最大索引（UNLOCK_ALL 测试开关可全解锁）
        this.menuCursor = 0;              // 菜单光标位置
        this._homeCursor = 0;             // 主菜单光标（0 开始游戏 / 1 继续游戏 / 2 设置）
        this._homePage = 'main';          // 主菜单页（'main' | 'settings'）
        this._lastLevel = parseInt(UserAuth.loadKV('gameSecond_lastlevel_v1', '-1'), 10);   // 最近游玩关卡（继续游戏用）
        if (isNaN(this._lastLevel) || this._lastLevel < 0 || this._lastLevel >= LEVELS.length) this._lastLevel = -1;
        this.testMode = false;            // 测试地图模式（沙盒：自由生成怪物/物件）
        this._testMapVisible = SHOW_TEST_MAP;   // 菜单测试地图卡片显隐（` 键可临时切换）
        this._menuPage = 0;                   // 菜单分页（0 起；光标跨页自动翻页）
        this.fps = 0;                     // 当前帧率（SHOW_FPS 控制是否绘制）
        this._fpsFrames = 0;              // FPS 采样帧数
        this._fpsTimer = 0;               // FPS 采样累计时间(ms)
        this._testTool = null;            // 当前选中的测试工具（怪物类型 / 物件类型）
        this._testCanvasBound = false;    // canvas 鼠标点击事件是否已绑定
        this._toolToast = null;           // 工具切换弹窗反馈（画布中央大字，1.4s 淡出）
        this._portalPlacing = null;       // 传送门放置状态（null=无；{col,row,enter}=入口已放待出口）
        this._showHitboxes = false;       // 怪物碰撞盒显示开关（测试模式，P 键切换）
        
        // 奖励关卡状态
        this.bonusMode = false;
        this.bonusPhase = 'flashing';    // 'flashing' | 'playing' | 'settlement'
        this.bonusPhaseTimer = 0;
        this.bonusFruits = [];           // [{col, row, type, flipped}]
        this.bonusBombs = new Set();     // "col,row"
        this.bonusCollected = {};        // {cherry:0, apple:0, ...}
        this.bonusFlashTick = 0;
        this.bonusFlashOn = true;
        this._bonusImages = {};          // 预加载水果/炸弹图片缓存
        this._bonusEndTimer = null;       // 奖励关卡结束延迟器
    }
    
    start() {
        this.mode = 'home';
        // 菜单阶段也需要键盘监听（用于选择关卡）
        if (!gameInput) {
            gameInput = new GameInput(null);
        }
        requestAnimationFrame((t) => this.loop(t));
    }
    
    // 加载指定关卡（索引），自动区分正常关卡 / 特殊关卡（奖励关卡）
    loadLevel(index) {
        if (index >= LEVELS.length) {
            // 全部通关 → 回到菜单
            this._backToMenu();
            return;
        }
        this.levelIndex = index;
        this.mode = 'playing';
        this.testMode = false;   // 确保离开测试地图
        // 记录最近游玩关卡（持久化）：主菜单"继续游戏"据此回到退出时的回合
        this._lastLevel = index;
        UserAuth.saveKV('gameSecond_lastlevel_v1', String(index));
        const config = getLevelConfig(index);
        // ROUND 显示用关卡配置名（数据驱动）：普通关 'ROUND N' / 彩蛋 'BONUS N' / BOSS 关
        // 彩蛋关不占 ROUND 序号（levels.js 中 name 已按普通关序号编排），修复"第5关显 ROUND 6"
        this.roundLabel = (config && config.name) ? config.name : ('ROUND ' + (index + 1));
        this._resetRoundState();
        
        if (config.type === 'bonus') {
            this._startBonusRound();
        } else if (config.type === 'boss') {
            this._startBossRound();
        } else {
            this._startNormalRound(config);
        }
    }
    
    // 重置单局运行时状态（分数跨关累计，此处不清零）
    _resetRoundState() {
        this.gameOver = false;
        this.gameWin = false;
        this._gameOverCause = null;           // 死因标记（'timeout'/'defeated'），game over 时设置
        this._roundDetail = null;             // 本关结算明细（CLEAR 画面展示用）
        this.timeLeft = GAME_DURATION;
        this._roundScoreBase = this.score;    // 本关得分基线（广告双倍 + 重试/返回主界面回滚用）
        this._adDoubleUsed = false;           // 本关双倍奖励是否已领
        if (typeof AdManager !== 'undefined') AdManager.hideBanner();   // 进游戏收起菜单横幅
        this.bonusMode = false;
        this.bossMode = false;
        this.bonusFruits = [];
        this.bonusBombs = new Set();
        if (this._bonusEndTimer) { clearTimeout(this._bonusEndTimer); this._bonusEndTimer = null; }
        
        // 清空残留的延迟翻转和动画
        clearAllFlips();
        // 清空旧道具
        items.length = 0;
        // 清空敌人 / 复活队列 / 黑洞
        enemies.length = 0;
        respawnQueue.length = 0;
        blackHoles.length = 0;
    }
    
    // 开始一个正常关卡
    _startNormalRound(config) {
        this.timeLeft = getLevelTime(config);
        this._roundNoDeath = true;   // 评级 S 条件：本关不死通关（玩家进入死亡链即破）
        
        // 初始化地图
        map = new Map(this.ctx);
        
        // 应用关卡预设布局（石头/箱子），无布局则使用随机摆放
        const layout = parseLevelLayout(config);
        if (layout) {
            map.applyLayout(layout);
        }
        map.setPortals(config.portals);            // 传送门门对（关卡可选配置；15 回合内不配置）
        
        // 初始化玩家（位置：第4列第4行）——生命值跨关保留（损血后进新关不回满）
        const prevLives = (player && typeof player.lives === 'number' && player.lives > 0) ? player.lives : 2;
        player = new Player(3, 3);
        player.lives = prevLives;
        
        // 初始化/更新输入控制器（复用，不重复绑定事件）
        if (!gameInput) {
            gameInput = new GameInput(player);
        } else {
            gameInput.updatePlayer(player);
        }
        gameInput.enabled = true;
        
        // 按关卡配置生成指定怪物（进局小怪在出生点预警闪烁 3 秒后生效，见 _spawnEnemiesForLevel）
        this._spawnEnemiesForLevel(config);
        console.log(`[Level] 进入 ${config.name} (tier${config.tier}, ${this.timeLeft / 1000}s，小怪出生点闪烁 ${ENEMY_WARNING_TIME / 1000}s 后生效)`);
    }
    
    // 按关卡配置生成指定类型/数量的怪物，并设置复活上限
    // 进局小怪带 ENEMY_WARNING_TIME 预警：出生点频闪 3 秒（不可被晕/冻/撞/拾），倒计时归零原地生效——复用复活预警机制，无突现
    _spawnEnemiesForLevel(config) {
        const list = config.enemies || {};
        const spawners = {
            Ghost: () => spawnGhost(),
            Spider: () => spawnSpider(),
            Snowman: () => spawnSnowman(),
            Octopus: () => spawnOctopus(),
            Owl: () => spawnOwl(),
        };
        const from = enemies.length;   // 本局新增怪起点（生成后统一给预警闪烁）
        let total = 0;
        for (const [type, count] of Object.entries(list)) {
            if (!spawners[type]) { console.warn(`[Level] 未知怪物类型: ${type}`); continue; }
            for (let i = 0; i < count; i++) { spawners[type](); total++; }
        }
        for (let i = from; i < enemies.length; i++) enemies[i].warning = ENEMY_WARNING_TIME;
        MAX_ENEMIES = Math.max(1, total);  // 复活上限 = 本关初始怪物数
        console.log(`[Level] 生成怪物 ${total} 只: ${JSON.stringify(list)}（出生点闪烁 ${ENEMY_WARNING_TIME / 1000}s）`);
    }
    
    // ============================================
    // 测试地图（沙盒模式）
    // ============================================
    _startTestMap() {
        this.testMode = true;
        this.levelIndex = -1;          // 不占正常关卡索引
        this.roundLabel = 'TEST';      // 沙盒不显示 ROUND 序号（避免沿用上一关标签误导）
        this.mode = 'playing';
        this._testTool = null;         // 进入沙盒时清空工具
        this._portalPlacing = null;    // 清空传送门放置状态
        this._resetRoundState();
        this._bindTestCanvas();        // 绑定鼠标点击（防重复）
        
        // 空地图（无障碍）：skipDecor 跳过构造器默认的随机石头/箱子
        map = new Map(this.ctx, { skipDecor: true });
        map.initEmpty();
        
        // 玩家出生
        player = new Player(3, 3);
        if (!gameInput) {
            gameInput = new GameInput(player);
        } else {
            gameInput.updatePlayer(player);
        }
        gameInput.enabled = true;
        
        // 测试地图：怪物复活上限放宽
        MAX_ENEMIES = 99;
        
        console.log('[Test] 进入测试地图：先按键选工具，再鼠标点击格子放置/清除；Esc返回菜单');
    }
    
    // 绑定 canvas 鼠标点击事件（仅一次）
    _bindTestCanvas() {
        if (this._testCanvasBound) return;
        this._testCanvasBound = true;
        this.canvas.addEventListener('click', (e) => this._onTestCanvasClick(e));
        this.canvas.addEventListener('mousemove', (e) => this._onTestCanvasMove(e));
    }

    // 鼠标移动 → 悬停格跟踪（测试地图坐标显示）
    _onTestCanvasMove(e) {
        if (!this.testMode) { this._hoverCell = null; return; }
        const rect = this.canvas.getBoundingClientRect();
        const scaleX = CANVAS_WIDTH / rect.width;
        const scaleY = CANVAS_HEIGHT / rect.height;
        const mx = (e.clientX - rect.left) * scaleX;
        const my = (e.clientY - rect.top) * scaleY;
        const col = Math.floor((mx - OFFSET_X) / CELL_SIZE);
        const row = Math.floor((my - OFFSET_Y) / CELL_SIZE);
        this._hoverCell = (col >= 0 && col < COLS && row >= 0 && row < ROWS) ? { col, row } : null;
    }
    
    // 鼠标点击 → 网格坐标 → 应用当前工具
    _onTestCanvasClick(e) {
        if (!this.testMode) return;
        const rect = this.canvas.getBoundingClientRect();
        const scaleX = CANVAS_WIDTH / rect.width;
        const scaleY = CANVAS_HEIGHT / rect.height;
        const mx = (e.clientX - rect.left) * scaleX;
        const my = (e.clientY - rect.top) * scaleY;
        const col = Math.floor((mx - OFFSET_X) / CELL_SIZE);
        const row = Math.floor((my - OFFSET_Y) / CELL_SIZE);
        if (col < 0 || col >= COLS || row < 0 || row >= ROWS) return;
        this._applyTestTool(col, row);
    }
    
    // 在指定格应用当前选中的工具
    _applyTestTool(col, row) {
        const tool = this._testTool;
        if (!tool) {
            console.log('[test] 未选择工具：先按 1-6(怪物/BOSS)/Q/E/R/T(物件)/C(清物件)/G(清怪) 再点击');
            return;
        }
        const key = `${col},${row}`;
        
        switch (tool) {
            case 'Ghost': case 'Spider': case 'Snowman': case 'Octopus': case 'Owl': case 'BossMinion':
                spawnEnemyAt(tool, col, row);
                break;
            case 'stone':
                map.stoneGrid[row][col] = true;
                console.log(`[test] 放置石头 (${col},${row})`);
                break;
            case 'box':
                map.boxGrid[row][col] = true;
                map.boxNeverPushed.add(key);
                console.log(`[test] 放置箱子 (${col},${row})`);
                break;
            case 'wall':
                map.wallGrid[row][col] = true;
                console.log(`[test] 放置墙 (${col},${row})`);
                break;
            case 'hole':
                blackHoles.push({ col, row, owner: null });
                console.log(`[test] 放置黑洞 (${col},${row})`);
                break;
            case 'clearObj':
                map.stoneGrid[row][col] = false;
                map.boxGrid[row][col] = false;
                map.boxNeverPushed.delete(key);
                map.wallGrid[row][col] = false;
                blackHoles = blackHoles.filter(bh => !(bh.col === col && bh.row === row));
                console.log(`[test] 清除物件 (${col},${row})`);
                break;
            case 'clearEnemy': {
                // 命中判定：怪物显示区域与点击格重叠（兼容滑动中逻辑格已提前跳到目标格、
                // 视觉卡在两格之间的怪物——旧逻辑按 gridX/Y 精确匹配会点不中）
                const px = OFFSET_X + col * CELL_SIZE;
                const py = OFFSET_Y + row * CELL_SIZE;
                let removed = 0;
                for (let i = enemies.length - 1; i >= 0; i--) {
                    const en = enemies[i];
                    if (!en || !en.alive) continue;
                    const size = en.size || (CELL_SIZE - BORDER_WIDTH * 2);
                    const hit = en.pixelX < px + CELL_SIZE && en.pixelX + size > px &&
                                en.pixelY < py + CELL_SIZE && en.pixelY + size > py;
                    if (hit) {
                        console.log(`[test] 移除怪物 ${en.name} (逻辑格 ${en.gridX},${en.gridY})`);
                        en.alive = false;
                        en._killed = true;
                        enemies.splice(i, 1);
                        removed++;
                    }
                }
                if (removed === 0) console.log(`[test] 清除怪物：(${col},${row}) 处没有怪物`);
                break;
            }
            // 道具：直接放置指定类型
            case 'banana': case 'orange': case 'dragonfruit': case 'watermelon': case 'icecream':
            case 'time': case 'hammer': case 'heart': case 'boom': case 'flip1': case 'flip2': case 'cube': case 'snowflake':
                items.push(new Item(tool, col, row));
                console.log(`[test] 放置道具 ${ITEM_TYPES[tool].name} (${col},${row})`);
                break;
        }
    }
    
    // 测试地图按键：选择工具（再用鼠标点击放置）
    testKeyDown(code) {
        switch (code) {
            case 'Digit1': this._testTool = 'Ghost';   break;
            case 'Digit2': this._testTool = 'Spider';  break;
            case 'Digit3': this._testTool = 'Snowman'; break;
            case 'Digit4': this._testTool = 'Octopus'; break;
            case 'Digit5': this._testTool = 'Owl';     break;
            case 'Digit8': this._testTool = 'BossMinion'; break;   // BOSS 释放的小怪（优先追玩家/翻连续两格）
            case 'Digit7': {
                if (player) { player.godMode = !player.godMode; console.log('[test] 无敌模式：' + (player.godMode ? '开启（一切伤害免疫）' : '关闭')); }
                break;
            }
            case 'Digit6': {
                if (typeof bossKing !== 'undefined' && bossKing) { bossKing = null; console.log('[test] BOSS 幽灵王已移除'); }
                else { bossKing = new BossKing(); console.log('[test] BOSS 幽灵王已召唤（血量 100，飞行中）'); }
                break;
            }
            case 'KeyQ': this._testTool = 'stone';     break;
            case 'KeyE': this._testTool = 'box';       break;
            case 'KeyR': this._testTool = 'wall';      break;
            case 'KeyT': this._testTool = 'hole';      break;
            case 'KeyC': {
                // 一键清除全部物件：石头/箱子/墙/黑洞 + 全部传送门
                if (map) {
                    for (let r = 0; r < ROWS; r++) {
                        for (let c = 0; c < COLS; c++) {
                            map.stoneGrid[r][c] = false;
                            map.boxGrid[r][c] = false;
                            map.wallGrid[r][c] = false;
                        }
                    }
                    map.boxNeverPushed.clear();
                    // 黑洞：先恢复被 Owl 染黑的地板原色，再清空黑洞列表
                    if (typeof blackHoles !== 'undefined') {
                        blackHoles.forEach(bh => {
                            if (bh && bh.prevColor && map.tiles[bh.row] && map.tiles[bh.row][bh.col]) {
                                const t = map.tiles[bh.row][bh.col];
                                t.color = bh.prevColor;
                                if (bh.prevBorder) t.borderColor = bh.prevBorder;
                            }
                        });
                        blackHoles.length = 0;
                    }
                    // 传送门全部清空 + 放置状态重置
                    map.setPortals([]);
                    this._portalPlacing = null;
                    if (typeof bossKing !== 'undefined') bossKing = null;   // BOSS 一并清除
                }
                console.log('[test] 一键清除全部物件（石头/箱子/墙/黑洞/传送门）');
                break;
            }
            case 'KeyF': {
                // 一键全场怪物硬直（测试用：方便验证硬直相关逻辑/摆拍）；重生闪烁预警中的怪物无敌豁免
                let n = 0;
                enemies.forEach(e => {
                    if (e && e.alive && (e.warning || 0) <= 0) { e.stunned = ENEMY_STUN_DURATION; n++; }
                });
                console.log(`[test] 一键全场怪物硬直 ×${n}`);
                break;
            }
            case 'KeyG': {
                // 一键清除全部怪物（不进复活队列，清了就没了）
                let n = 0;
                for (let i = enemies.length - 1; i >= 0; i--) {
                    const en = enemies[i];
                    if (!en) continue;
                    en.alive = false;
                    en._killed = true;
                    enemies.splice(i, 1);
                    n++;
                }
                if (typeof bossKing !== 'undefined') bossKing = null;   // BOSS 一并清除
        console.log(`[test] 一键清除全部怪物 ×${n}`);
                break;
            }
            case 'KeyI': this._cycleTestItem();        break;
            case 'KeyP': {
                // 怪物碰撞盒显示开关（调试可视化：按状态配色）
                this._showHitboxes = !this._showHitboxes;
                console.log('[test] 怪物碰撞盒显示: ' + (this._showHitboxes ? '开' : '关'));
                break;
            }
            case 'KeyO': {
                // 传送门放置循环（原 P 键，让位碰撞盒开关）：入口 → 出口（配对生效）→ 入口 → 出口……多对共存；取消用 C 键
                if (!player || !map) break;
                const pc = player.gridX, pr = player.gridY;
                const edge = map._portalEdge({ col: pc, row: pr });
                if (!edge) { console.log('[test] 站到边缘格子（左右列/上下行）再按 O 放置传送门'); break; }
                if (this._portalPlacing) {
                    // 放出口：与待配对入口组成门对（第 N 对生效），下一轮继续放新入口
                    const pair = map._normalizePair({
                        a: { col: this._portalPlacing.col, row: this._portalPlacing.row, enter: this._portalPlacing.enter },
                        b: { col: pc, row: pr }
                    });
                    if (pair) { pair[0].peer = pair[1]; pair[1].peer = pair[0]; map.portals.push(...pair); }
                    console.log(`[test] 出口已放置 (${pc},${pr}) → 第${Math.floor(map.portals.length / 2)}对传送门生效（C键清除全部）`);
                    this._portalPlacing = null;
                } else {
                    // 放入口（当前边缘格，触发方向 = 该边缘朝外）
                    const enter = edge === 'left' ? [-1, 0] : edge === 'right' ? [1, 0]
                        : edge === 'top' ? [0, -1] : [0, 1];
                    this._portalPlacing = { col: pc, row: pr, enter };
                    console.log(`[test] 入口已放置 (${pc},${pr})——走到目标边缘再按 O 放置出口`);
                }
                break;
            }
            case 'Digit9': {
                // 测试辅助：清除累计总分（钱包归 0 并落盘；HI-SCORE 保留不受影响）
                this.score = 0;
                this._saveScore();
                console.log('[test] 累计总分已清除（HI-SCORE 保留）');
                break;
            }
            case 'Digit0': {
                // 测试辅助：清除全部关卡评级（评级存档清空并落盘；首通/评级奖励可重新触发）
                this._ratingsCache = {};
                UserAuth.saveKV(RATINGS_KEY, '{}');
                console.log('[test] 全部关卡评级已清除（首通/评级奖励可重新触发）');
                break;
            }
            case 'KeyU': {
                // 测试辅助：清除当前关卡的评级（普通关内使用；下次通关重新结算首通/评级）
                if (this.levelIndex < 0) { console.log('[test] 沙盒无关卡上下文——KeyU 请在普通关内使用'); break; }
                const r = this._ratings();
                if (r[this.levelIndex]) {
                    delete r[this.levelIndex];
                    UserAuth.saveKV(RATINGS_KEY, JSON.stringify(r));
                    console.log(`[test] 关卡 ${this.levelIndex} 的评级已清除（下次通关重新结算首通/评级）`);
                } else {
                    console.log(`[test] 关卡 ${this.levelIndex} 无评级记录`);
                }
                break;
            }
            case 'Escape': case 'Backspace':
                this._backToMenu();
                break;
        }
        if (this._testTool) {
            console.log(`[test] 当前工具: ${TEST_TOOL_NAMES[this._testTool] || this._testTool}（鼠标点击格子放置）`);
            this._showToolToast(this._testTool);   // 画布中央弹窗反馈（可视确认当前工具）
        }
    }

    // 工具切换弹窗反馈：画布中央大字，出现时放大 + 尾部 400ms 淡出
    _showToolToast(tool) {
        const name = TEST_TOOL_NAMES[tool] || tool || '';
        this._toolToast = { text: name, t: 1400, total: 1400 };
    }

    // 弹窗绘制（测试地图最上层；工具名中文用 Arial，金色光晕）
    _drawToolToast() {
        if (!this._toolToast) return;
        const ctx = this.ctx;
        const { text, t, total } = this._toolToast;
        const appear = 1 - t / total;                        // 0→1 出现进度
        const alpha = Math.min(1, t / 400);                  // 尾部淡出
        const scale = 1 + Math.max(0, 0.35 - appear) * 1.6;  // 出现瞬间放大回落
        ctx.save();
        ctx.translate(CANVAS_WIDTH / 2, CANVAS_HEIGHT / 2);
        ctx.scale(scale, scale);
        ctx.globalAlpha = alpha;
        ctx.font = 'bold 30px Arial';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.shadowColor = '#ffd700';
        ctx.shadowBlur = 16;
        ctx.fillStyle = 'rgba(255, 215, 0, 0.9)';
        ctx.fillText(text, 0, 0);
        ctx.shadowBlur = 0;
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 5;
        ctx.strokeText(text, 0, 0);
        ctx.fillStyle = '#ffd700';
        ctx.fillText(text, 0, 0);
        ctx.restore();
    }
    
    // 循环切换道具类型（[I] 键）
    _cycleTestItem() {
        const idx = TEST_ITEM_TYPES.indexOf(this._testTool);
        const next = (idx + 1) % TEST_ITEM_TYPES.length;
        this._testTool = TEST_ITEM_TYPES[next];
        console.log(`[test] 切换到道具: ${TEST_TOOL_NAMES[this._testTool] || this._testTool}`);
    }
    
    loop(timestamp) {
        const dt = getDeltaTime(timestamp);
        
        // FPS 统计（每 500ms 刷新一次）
        this._fpsFrames++;
        this._fpsTimer += dt;
        if (this._fpsTimer >= 500) {
            this.fps = Math.round(this._fpsFrames * 1000 / this._fpsTimer);
            this._fpsFrames = 0;
            this._fpsTimer = 0;
        }
        
        this.update(dt);
        
        // 每帧驱动持续移动：本帧走完一格后，立即续下一格（不再等 keydown repeat）
        if (gameInput && this.mode === 'playing') gameInput.update();
        
        this.render();
        if (window.CRT) CRT.present();   // CRT 层上屏：NEAREST 放大 + 扫描线
        requestAnimationFrame((t) => this.loop(t));
    }
    
    // ===== 暂停系统 =====
    togglePause() {
        if (this.mode === 'menu' || this.mode === 'home') return;   // 菜单无暂停
        this.paused = !this.paused;
        if (typeof Sfx !== 'undefined') Sfx.play('paused' ? 'pause' : 'resume');   // [C] 暂停/继续音
        this._pausePage = 'menu';
        console.log('[Game] 暂停：' + (this.paused ? '开' : '关'));
    }

    // 暂停面板按键（上下选择 / Enter 或空格确认 / Esc 设置页返回）
    pauseKeyDown(code) {
        if (this._pausePage === 'menu' && code === 'Escape') { this.paused = false; return true; }   // Esc 恢复游戏（与开关键一致）
        if (this._pausePage === 'settings') {
            if (code === 'Escape' || code === 'Backspace') { this._pausePage = 'menu'; this._pauseCursor = 2; return true; }
        }
        const opts = this._pausePage === 'settings' ? 1 : 3;
        if (code === 'ArrowUp' || code === 'KeyW') { this._pauseCursor = (this._pauseCursor + opts - 1) % opts; return true; }
        if (code === 'ArrowDown' || code === 'KeyS') { this._pauseCursor = (this._pauseCursor + 1) % opts; return true; }
        if (code === 'Enter' || code === 'Space') { this._pauseConfirm(); return true; }
        return false;
    }

    _pauseConfirm() {
        if (this._pausePage === 'settings') {
            // 设置页：切换音效开关
            if (typeof AUDIO_CONFIG !== 'undefined') {
                AUDIO_CONFIG.enabled = !AUDIO_CONFIG.enabled;
                console.log('[设置] 音效：' + (AUDIO_CONFIG.enabled ? '开' : '关'));
            }
            return;
        }
        if (this._pauseCursor === 0) {
            // 继续游戏：暂停在哪，就在哪开始
            this.paused = false;
            console.log('[Game] 继续游戏');
        } else if (this._pauseCursor === 1) {
            // 返回主界面：分数/血量不计入、不解锁下一关（防刷：分数回滚到本关开局值，兑现"不计入"语义）
            this.score = this._roundScoreBase;
            this._saveScore();
            this.paused = false;
            this.bossMode = false;
            this.bonusMode = false;
            this.testMode = false;
            this._bossVictory = false;
            this.gameOver = false;
            this.mode = 'home';
            this._homePage = 'main';
            enemies.length = 0;
            if (typeof blackHoles !== 'undefined') blackHoles.length = 0;
            if (typeof gameInput !== 'undefined' && gameInput) gameInput.enabled = true;
            if (player) { player.invTimer = 0; }
            console.log('[Game] 返回主界面（本局不计分）');
        } else {
            // 设置
            this._pausePage = 'settings';
            this._pauseCursor = 0;
        }
    }

    // 暂停面板渲染（半透明遮罩 + 方框 + 选项；设置页含音效开关）
    _renderPauseOverlay() {
        const ctx = this.ctx;
        ctx.save();
        ctx.fillStyle = `rgba(0,0,0,${UI_THEME.overlay.heavy})`;
        ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
        const isSettings = this._pausePage === 'settings';
        const soundText = (typeof AUDIO_CONFIG !== 'undefined' && AUDIO_CONFIG.enabled) ? T('sound.on') : T('sound.off');
        const items = isSettings ? [T('pause.sound', soundText)] : [T('pause.continue'), T('pause.exit'), T('pause.settings')];
        const boxW = 420, boxH = 118 + items.length * 64;
        const bx = (CANVAS_WIDTH - boxW) / 2, by = (CANVAS_HEIGHT - boxH) / 2;
        // 方框
        ctx.fillStyle = UI_THEME.color.panelBg;
        ctx.strokeStyle = UI_THEME.color.panelLine;
        ctx.lineWidth = 4;
        ctx.fillRect(bx, by, boxW, boxH);
        ctx.strokeRect(bx, by, boxW, boxH);
        drawOutlinedText(ctx, isSettings ? T('pause.settingsTitle') : T('pause.title'), CANVAS_WIDTH / 2, by + 44, {
            size: UI_THEME.size.panel, bold: true, font: uiFont('cn', UI_THEME.size.panel, true),
            color: UI_THEME.color.gold, stroke: false, baseline: 'middle',
        });
        for (let i = 0; i < items.length; i++) {
            const sel = i === this._pauseCursor;
            const iy = by + 108 + i * 64;
            const text = sel ? '▶ ' + items[i] + ' ◀' : items[i];
            drawOutlinedText(ctx, text, CANVAS_WIDTH / 2, iy, {
                size: UI_THEME.size.panel, bold: sel, font: uiFont('cn', UI_THEME.size.panel, sel),
                baseline: 'middle', color: sel ? UI_THEME.color.gold : UI_THEME.color.option, stroke: false,
            });
        }
        drawOutlinedText(ctx, isSettings ? T('pause.settingsHint') : T('pause.hint'), CANVAS_WIDTH / 2, by + boxH - 16, {
            size: UI_THEME.size.body, font: uiFont('cn', UI_THEME.size.body),
            color: UI_THEME.color.dim, stroke: false, baseline: 'middle',
        });
        ctx.restore();
    }

    update(dt) {
        // 防御 NaN：异常 dt 视为 0
        if (!isFinite(dt)) dt = 0;

        // 暂停中：一切内容停止（怪物/玩家/计时/特效全部冻结，仅渲染暂停面板）
        if (this.paused) return;

            // 菜单模式：不更新游戏逻辑
            if (this.mode === 'menu' || this.mode === 'home') return;
        
        // 奖励关卡模式
        if (this.bonusMode) {
            this._updateBonus(dt);
            return;
        }

        // BOSS 关卡模式：胜利演出独立处理；战斗系统复用下方普通主流程全量逻辑
        // （与测试地图完全同口径：敌人/碰撞/复活/特效/道具/面板一套代码）
        if (this.bossMode) {
            // 失败（超时/玩家死亡链走完）后冻结战斗，GAME OVER 画面接管——时间也停止
            if (this.gameOver) return;
            if (this._bossVictory) {
                this._bossVictoryTimer -= dt;
                if (this._bossVictoryTimer <= 0) {
                    this.bossMode = false;
                    this.mode = 'home';
                    this._homePage = 'main';
                }
                return;
            }
            // BOSS 专属倒计时（主流程通用倒计时对 bossMode 跳过，防双倍速）
            this.timeLeft -= dt;
            if (this.timeLeft <= 0 && !this.gameOver) {
                this.gameOver = true;
                gameInput.enabled = false;
                if (typeof Sfx !== 'undefined') Sfx.play('gameover');
                this.onBossRoundEnd(false);   // [PVP 预留] 超时失败结果
                return;
            }
            // 失败（超时/玩家死亡链走完）后冻结战斗，GAME OVER 画面接管
            if (this.gameOver) return;
        }
        
        // 工具切换弹窗衰减
        if (this._toolToast) {
            this._toolToast.t -= dt;
            if (this._toolToast.t <= 0) this._toolToast = null;
        }

        if (!this.gameOver && !this.gameWin) {
            // 倒计时（测试地图/BOSS 关卡走各自计时，普通关卡通用倒计时）
            if (this.timeLeft > 0 && !this.testMode && !this.bossMode) {
                this.timeLeft = Math.max(0, this.timeLeft - dt);
                // 最后 10 秒滴答警告（每秒一声，秒数变化才响）
                if (this.timeLeft <= 10000) {
                    const sec = Math.ceil(this.timeLeft / 1000);
                    if (this._lastTickSec !== sec) { this._lastTickSec = sec; if (typeof Sfx !== 'undefined') Sfx.play('tick'); }
                }
                if (this.timeLeft <= 0) {
                    this._gameOverCause = 'timeout';   // 死因标记（结算画面区分文案）
                    this.gameOver = true;
        if (typeof Sfx !== 'undefined') Sfx.play('gameover');   // [C] 失败音效
                    gameInput.enabled = false;
                }
            }
            // 更新延迟翻转队列
            updatePendingFlips(dt);
            // 更新翻转动画
            updateAnimations(dt);
            // 电玩特效层推进（浮动文字 / 爆裂粒子）
            if (typeof updateFloatTexts === 'function') updateFloatTexts();
            if (typeof updateBursts === 'function') updateBursts(dt);
            // 更新所有敌人
            enemies.forEach(e => e.update(dt));
            // [C] 统一同格碰撞攻击：所有怪物类型与玩家同格即攻击（玩家走进怪格 / 怪追到玩家格 / 被推到玩家格）
            // 排除：被拾取中（驯服不攻击）、硬直中（不攻击）、飞行中被投掷、复活预警未生成；节流靠 _hitPlayer 内的无敌帧
            enemies.forEach(e => {
                if (e && e.alive && !e.carried && !(e.stunned > 0) && !e.flying && !(e.warning > 0) &&
                    player && !player.isDead() &&
                    e.gridX === player.gridX && e.gridY === player.gridY) e._hitPlayer();
            });
        if (typeof bossKing !== 'undefined' && bossKing) {
            bossKing.update(dt);   // [Boss] BOSS 更新（测试地图召唤 / BOSS 关卡通用）
            // BOSS 死亡演出与胜利判定（hp 由投掷小怪命中结算）
            if (bossKing.hp <= 0 && bossKing.state !== 'dying' && bossKing.state !== 'dead') {
                bossKing.state = 'dying';   // 死亡演出（death 素材 1.2s 帧序）
                if (typeof Sfx !== 'undefined') Sfx.play('bossDefeat');   // [C] BOSS 击败：胜利琶音（原误播失败音）
                console.log('[Boss] 幽灵王被击败！');
            }
            if (bossKing.state === 'dead' && this.bossMode && !this._bossVictory) {
                this._bossVictory = true;   // 全通关胜利
                this._bossVictoryTimer = 6000;   // 感谢面板 6 秒
                gameInput.enabled = false;
                if (typeof Sfx !== 'undefined') Sfx.play('clear');
                this.onBossRoundEnd(true);   // [PVP 预留] 胜利结果
            }
        }
            // 清理已死亡敌人 → 加入复活队列
            for (let i = enemies.length - 1; i >= 0; i--) {
                if (!enemies[i].alive) killEnemy(enemies[i]);
            }
            // 更新玩家平滑移动
            if (player) player.update(dt);
            // 玩家碰撞敌人检测（硬直中/拾取中/预警中不触发）
            if (player && !player.isDead()) {
                for (const e of enemies) {
                    if (e && e.alive && e.warning <= 0 && e.stunned <= 0 && !e.carried && !e.flying &&
                        e.gridX === player.gridX && e.gridY === player.gridY) {
                        if (player.invTimer <= 0) e._hitPlayer();
                        break;
                    }
                }
            }
            // 处理复活队列
            processRespawn(dt);
            // 通关检测：所有地板已变灰 → 显示胜利画面 → 解锁并进入下一关（测试地图不判通关）
            if (!this.bossMode && !this.testMode && map && map.areAllFlipped()) {
                clearAllFlips();
                gameInput.enabled = false;
                // 评级结算（方案三条件制）：S=不死通关 / A=剩余≥30s / B=通关
                // 只升不降：升级/首通按新档全额给分，同档或降级不给；彩蛋/BOSS 不走此路径
                const rating = this._roundNoDeath ? 'S' : (this.timeLeft >= RATING_TIME_MS ? 'A' : 'B');
                const oldRating = this._getRating(this.levelIndex);
                const firstClear = !oldRating;   // 首次通关 = 无评级记录（首通分只发一次）
                const upgraded = firstClear || RATING_RANK[rating] > RATING_RANK[oldRating];
                const ratingGain = upgraded ? RATING_SCORE[rating] : 0;
                const firstGain = firstClear ? FIRST_CLEAR_SCORE : 0;
                if (firstGain) this.addScore(firstGain);
                if (ratingGain) this.addScore(ratingGain);
                this._setRating(this.levelIndex, upgraded ? rating : oldRating);
                this._roundDetail = {
                    firstGain, rating, ratingGain, upgraded,
                };
                this._lastRoundScore = this.score - this._roundScoreBase;   // 本关得分（广告双倍用，含首通/评级奖励）
                if (typeof Sfx !== 'undefined') Sfx.play('clear');   // [C] 通关音效
                this.gameWin = true;           // 主权交给玩家：CLEAR 画面停留，玩家按空格/Enter/点击才进入下一关
                this._unlockNext();            // 通关 → 解锁下一关
                console.log('[Game] 通关！等待玩家确认进入下一关 | 评级 ' + rating + ' | 评级分 +' + ratingGain + ' | 首通分 +' + firstGain);
            }
        }
        
    }
    
    // 解锁下一关（经 UserAuth 通道持久化）
    _unlockNext() {
        const next = Math.min(this.levelIndex + 1, LEVELS.length - 1);
        if (next > this.unlockedIndex) {
            this.unlockedIndex = next;
            saveProgress(next);
            const name = LEVELS[next] ? LEVELS[next].name : '全部通关';
            console.log(`[Level] 解锁: ${name} (索引${next})`);
        }
    }

    // 结算画面统一确认（空格/Enter/点击画布）：通关画面 → 下一关；彩蛋结算 → 下一回合
    confirmSettle() {
        if (this.gameWin) this._advanceFromClear();
        else if (this.bonusMode && this.bonusPhase === 'settlement') this._advanceFromBonusSettle();
    }

    // 通关画面 → 下一关（玩家按空格/Enter 或点击画布触发；主权交给玩家，无自动倒计时）
    _advanceFromClear() {
        if (!this.gameWin || this.paused) return;
        this.gameWin = false;
        this._advanceToNextLevel();
    }

    // 彩蛋结算画面 → 下一回合（玩家按空格/Enter 或点击画布触发；主权交给玩家）
    _advanceFromBonusSettle() {
        if (!this.bonusMode || this.bonusPhase !== 'settlement') return;
        if (this._bonusEndTimer) { clearTimeout(this._bonusEndTimer); this._bonusEndTimer = null; }
        this.bonusMode = false;
        this.bonusBombs = new Set();
        this.bonusFruits = [];
        this._advanceToNextLevel();
    }
    
    // 进入下一关（levelIndex + 1）
    _advanceToNextLevel() {
        if (typeof AdManager !== 'undefined') AdManager.showInterstitial('level_gap');   // 关卡间隙插屏（门面层自带频控）
        let next = this.levelIndex + 1;
        if (!SHOW_SPECIAL_LEVELS) {
            while (next < LEVELS.length && LEVELS[next].type === 'bonus') next++;   // 特殊关卡隐藏 → 跳过
        }
        this.loadLevel(next);
    }

    // ============================================
    // 广告位业务接入（AdManager 门面；开发模式 Mock 立即回调，可直接游玩测试）
    // ============================================
    // 看广告复活（GAME OVER 画面按 R）：恢复 1 命继续本关
    requestAdRevive() {
        if (!this.gameOver || this.testMode) return;
        if (typeof AdManager === 'undefined') return;
        if (!AdManager.isReady('rewarded')) { console.log('[Ad] 复活广告未就绪'); return; }
        AdManager.showRewarded('revive',
            () => this._applyAdRevive(),
            (ok) => { if (!ok) console.log('[Ad] 复活广告未完成，不复活'); });
    }

    _applyAdRevive() {
        if (!player) return;
        this.gameOver = false;
        player.lives = 1;                     // 恢复 1 命
        player._revive();                     // 解锁移动 + 重生点落位 + 无敌帧（复用受伤重生链）
        if (typeof Sfx !== 'undefined') Sfx.play('revive');   // [C] 复活音
        gameInput.enabled = true;
        if (this.timeLeft <= 0) this.timeLeft = 30000;   // 时间到死亡的复活缓冲
        if (typeof spawnFloatText === 'function') {
            spawnFloatText(player.gridX, player.gridY, 'REVIVE!', '#ffd700');
        }
        console.log('[Ad] 看广告复活：恢复 1 命继续本关');
    }

    // 看广告双倍奖励（CLEAR 画面按 D）：再得一次本关得分，每关限一次
    requestAdDoubleScore() {
        if (!this.gameWin || this._adDoubleUsed) return;
        if (typeof AdManager === 'undefined' || !(this._lastRoundScore > 0)) return;
        if (!AdManager.isReady('rewarded')) { console.log('[Ad] 双倍广告未就绪'); return; }
        AdManager.showRewarded('double_score',
            () => {
                this._adDoubleUsed = true;
                this.addScore(this._lastRoundScore);   // 复用加分（自动更新 HI-SCORE）
                if (typeof Sfx !== 'undefined') Sfx.play('revive');   // [C] 双倍奖励音
                console.log(`[Ad] 双倍奖励：+${this._lastRoundScore}`);
            },
            (ok) => { if (!ok) console.log('[Ad] 双倍广告未完成'); });
    }
    
    // 全部通关 → 回到菜单
    _backToMenu(dest = 'home') {
        this.mode = dest;             // 'home'（标题页）| 'menu'（选关界面）
        this._homePage = 'main';
        this.gameOver = false;
        this.gameWin = false;
        this.bonusMode = false;
        this.testMode = false;
        clearAllFlips();
        items.length = 0;
        enemies.length = 0;
        respawnQueue.length = 0;
        blackHoles.length = 0;
        if (typeof AdManager !== 'undefined') AdManager.showBanner('menu_banner');   // 回菜单展示横幅
        console.log('[Game] 返回菜单');
    }
    
    render() {
        // 清空画布
        this.ctx.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
        TouchUI.beginFrame();   // 触控按钮命中区每帧重建（防残帧误触）

        // 覆盖层动画起点检测（CLEAR / GAME OVER 首帧记录，非覆盖态自动复位）
        if (this.gameWin || this.gameOver) {
            if (!this._overlayAnimStart) this._overlayAnimStart = performance.now();
        } else {
            this._overlayAnimStart = 0;
        }
        
        // 帧率显示（玩家画面关闭；沙盒测试常显便于调参）
        if (SHOW_FPS || this.testMode) this.drawFps();
        
        // 主菜单（标题页）：绘制 GO PIG I + 选项框
        if (this.mode === 'home') {
            this._renderHome();
            return;
        }

        // 菜单模式：绘制关卡选择菜单
        if (this.mode === 'menu') {
            this._renderMenu();
            return;
        }
        
        // 绘制地图（箱子拆出分层：伪 3D 深度排序，修复"箱子在玩家下方时透视玩家"的 BUG）
        const pBottom = player ? (player.pixelY + player.height) : 0;   // 玩家 sprite 底部 y = 深度分割线
        if (map) {
            map.draw(false);                    // 地板+石头+墙（不含箱子）
            map.drawStampLayer();   // 猪头印平滑层：地板之上、实体之下（与 demo 两段渲染同口径）
            map.drawBoxesSplit(pBottom, false); // 箱子远景层：格底在玩家之上（被玩家遮挡）
            map.drawPortals(performance.now());        // 传送门（地图外门区：能量底光+光点+chevron）
        }
        
        // 奖励关卡模式
        if (this.bonusMode) {
            this._renderBonus();
            return;
        }

        // BOSS 关卡模式：不再单独渲染——与普通关卡共用下方全量渲染路径
        // （地图分层/翻板动画/物件/黑洞/敌人/BOSS/玩家/箱子近景/特效/HUD/面板一套代码）

        // 绘制翻转动画（覆盖在格子上层）
        drawFlipAnimations();
        
        // 绘制道具
        items.forEach(item => item.draw(this.ctx));
        
        // 绘制黑洞（黑色格子）
        if (typeof blackHoles !== 'undefined') {
            blackHoles.forEach(bh => {
                const bx = OFFSET_X + bh.col * CELL_SIZE;
                const by = OFFSET_Y + bh.row * CELL_SIZE;
                this.ctx.fillStyle = '#000';
                this.ctx.fillRect(bx, by, CELL_SIZE, CELL_SIZE);
                this.ctx.strokeStyle = '#222';
                this.ctx.lineWidth = BORDER_WIDTH;
                this.ctx.strokeRect(bx, by, CELL_SIZE, CELL_SIZE);
            });
        }
        
        // 绘制所有敌人
        enemies.forEach(e => e.draw(this.ctx));
        if (typeof bossKing !== 'undefined' && bossKing) { bossKing.draw(this.ctx); bossKing.drawHpBar(this.ctx); }   // [Boss] BOSS 绘制+血量条
        
        // 绘制玩家
        if (player) {
            player.draw(this.ctx);
        }

        // 箱子近景层：格底在玩家之下（伪 3D 中离镜头更近，遮挡玩家/怪物下半身）
        if (map) {
            map.drawBoxesSplit(pBottom, true);
        }

        // 电玩特效层（最上层：爆裂粒子 + 浮动文字）
        if (typeof drawBursts === 'function') drawBursts(this.ctx);
        if (typeof drawFloatTexts === 'function') drawFloatTexts(this.ctx);
        
        // 街机 HUD 信息栏（生命 ♥ / TIME / SCORE；测试地图中部留给测试标签）
        this.drawHud(this.testMode);
        if (this.testMode) {
            this.drawTestLabel();     // 测试模式 + 当前工具 + 玩家 POS
            this._drawTestHover();    // 悬停格高亮 + 坐标标签
            if (this._showHitboxes) this._drawEnemyHitboxes();   // 怪物碰撞盒可视化（P 键开关）
            this.drawTestHelp();      // 含待配对入口标记（传送门三态放置可视化）
            this._drawToolToast();    // 工具切换弹窗（最上层）
        }
        
        // 通关画面
        if (this.gameWin) {
            this.drawGameWin();
        }
        // 游戏结束画面
        if (this.gameOver) {
            this.drawGameOver();
        }
        // BOSS 全通关感谢面板（击败幽灵王 = 全部通关）
        if (this._bossVictory) {
            this._drawBossVictory();
        }
        // 暂停面板（最上层：暂停时一切内容冻结，仅此面板活跃）
        if (this.paused) {
            this._renderPauseOverlay();
        }
    }

    // BOSS 全通关感谢结算面板（THANK YOU + 倒计时自动回菜单）
    _drawBossVictory() {
        const ctx = this.ctx;
        ctx.save();
        ctx.fillStyle = `rgba(0,0,0,${UI_THEME.overlay.heavy})`;
        ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

        // 终局面板框（与暂停/彩蛋结算同一视觉母题：panelBg + 霓虹描边）
        const boxW = 560, boxH = 420;
        const bx = (CANVAS_WIDTH - boxW) / 2, by = (CANVAS_HEIGHT - boxH) / 2;
        ctx.fillStyle = UI_THEME.color.panelBg;
        ctx.strokeStyle = UI_THEME.color.panelLine;
        ctx.lineWidth = 4;
        ctx.fillRect(bx, by, boxW, boxH);
        ctx.strokeRect(bx, by, boxW, boxH);

        const cx = CANVAS_WIDTH / 2;
        // 标题（像素字 + 粗描边）
        drawOutlinedText(ctx, T('boss.title'), cx, by + 70, {
            size: 30, font: uiFont('pixel', 30), color: UI_THEME.color.gold,
            strokeColor: UI_THEME.color.black, strokeWidth: 6, baseline: 'middle',
        });
        // 感谢语
        drawOutlinedText(ctx, T('boss.thanks'), cx, by + 130, {
            size: 30, bold: true, font: uiFont('cn', 30, true), color: UI_THEME.color.white,
            strokeColor: 'rgba(0,0,0,0.7)', strokeWidth: 4, baseline: 'middle',
        });
        // 战报
        drawOutlinedText(ctx, T('boss.sub1'), cx, by + 190, {
            size: UI_THEME.size.body, font: uiFont('cn', UI_THEME.size.body), color: UI_THEME.color.blue,
            stroke: false, baseline: 'middle',
        });
        // 累计总分（钱包实时值，金色像素字）
        drawOutlinedText(ctx, T('boss.score', this.score), cx, by + 240, {
            size: 20, font: uiFont('pixel', 20), color: UI_THEME.color.gold,
            strokeColor: 'rgba(0,0,0,0.7)', strokeWidth: 4, baseline: 'middle',
        });
        // 下期预告
        drawOutlinedText(ctx, T('boss.sub2'), cx, by + 300, {
            size: 18, font: uiFont('cn', 18), color: UI_THEME.color.purple,
            stroke: false, baseline: 'middle',
        });
        ctx.restore();
    }
    _renderBonus() {
        if (this.bonusPhase === 'flashing') {
            this._drawFlashingNotice();
        }

        if (this.bonusPhase === 'playing') {
            // 炸弹：仅翻出后才显示图标（物件层，先画）
            this.bonusBombs.forEach(key => {
                const [c, r] = key.split(',').map(Number);
                const t = map.tiles[r][c];
                if (t.flipped && t.color === '#e94560') {
                    const img = this._bonusImages['boom'];
                    if (img && img.complete) {
                        const x = OFFSET_X + c * CELL_SIZE + BORDER_WIDTH;
                        const y = OFFSET_Y + r * CELL_SIZE + BORDER_WIDTH;
                        const sz = CELL_SIZE - BORDER_WIDTH * 2;
                        this.ctx.drawImage(img, x, y, sz, sz);
                    }
                }
            });
            // 水果：翻出后图标常驻（白底+水果图标；物件层，先画）
            this.bonusFruits.forEach(f => {
                if (f.flipped) {
                    const img = this._bonusImages[f.type];
                    if (img && img.complete) {
                        const x = OFFSET_X + f.col * CELL_SIZE + BORDER_WIDTH;
                        const y = OFFSET_Y + f.row * CELL_SIZE + BORDER_WIDTH;
                        const sz = CELL_SIZE - BORDER_WIDTH * 2;
                        this.ctx.drawImage(img, x, y, sz, sz);
                    }
                }
            });
            // 角色最后绘制（层级高于水果/炸弹物件，走格子时不会被物件盖住）
            drawFlipAnimations();          // 翻板动画（物件之上、角色之下；原奖励关路径缺失导致动画不可见）
            if (player) {
                player.draw(this.ctx);
            }
            this.drawHud(true);   // 翻牌阶段补 HUD（血量/回合/分数；TIME 让位给下方居中计时器）
            this.drawTimer();
        }

        if (this.bonusPhase === 'settlement') {
            this._drawSettlement();
        }
    }
    
    // 通关画面
    // 覆盖层砸落动画缓动：0 → 1（easeOutCubic）
    _overlayEase() {
        const elapsed = this._overlayAnimStart ? (performance.now() - this._overlayAnimStart) : 999;
        const t = Math.min(1, elapsed / 450);
        return 1 - Math.pow(1 - t, 3);
    }

    drawGameWin() {
        const ctx = this.ctx;
        ctx.save();

        // 半透明遮罩
        ctx.fillStyle = `rgba(0, 0, 0, ${UI_THEME.overlay.light})`;
        ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

        // 通关标题：砸落动画 + 霓虹光晕高亮 + 呼吸脉动（醒目大字）
        const ease = this._overlayEase();
        const settle = 1 + (1 - ease) * 1.6;
        const pulse = ease >= 1 ? 1 + Math.sin(performance.now() / 220) * 0.035 : settle;   // 落定后呼吸脉动
        const glow = 16 + Math.sin(performance.now() / 220) * 8;                            // 光晕随呼吸强弱
        const fade = ease > 0.6 ? (ease - 0.6) / 0.4 : 0;                                  // 提示渐显
        const blink = 0.5 + 0.5 * Math.sin(Date.now() / 400);                              // CTA 闪烁
        ctx.save();
        ctx.translate(CANVAS_WIDTH / 2, CANVAS_HEIGHT / 2 - 40);
        ctx.scale(pulse, pulse);
        ctx.globalAlpha = ease;
        ctx.font = uiFont('pixel', UI_THEME.size.title);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        // 光晕层（金色霓虹，双层叠加更醒目）
        ctx.shadowColor = UI_THEME.color.gold;
        ctx.shadowBlur = glow;
        ctx.fillStyle = 'rgba(255, 215, 0, 0.85)';
        ctx.fillText(T('clear.title'), 0, 0);
        ctx.shadowBlur = glow + 14;
        ctx.fillText(T('clear.title'), 0, 0);
        // 实体字层（黑描边 + 金色实心）
        ctx.shadowBlur = 0;
        ctx.strokeStyle = UI_THEME.color.black;
        ctx.lineWidth = 6;
        ctx.strokeText(T('clear.title'), 0, 0);
        ctx.fillStyle = UI_THEME.color.gold;
        ctx.fillText(T('clear.title'), 0, 0);
        ctx.restore();

        // 提示（标题落定后渐显）
        drawOutlinedText(ctx, T('clear.sub'), CANVAS_WIDTH / 2, CANVAS_HEIGHT / 2 + 25, {
            size: UI_THEME.size.hint, font: uiFont('pixel', UI_THEME.size.hint), baseline: 'middle',
            color: UI_THEME.color.white, strokeColor: 'rgba(0,0,0,0.5)', strokeWidth: 3, alpha: fade,
        });

        // 本关结算：评级盖章（标题上方大字）+ 得分明细（首次通关 / 评级；水果分不入明细——无箱关卡恒为 0 属噪音）
        if (this._roundDetail) {
            const d = this._roundDetail;
            const stampColor = d.rating === 'S' ? UI_THEME.color.gold
                : (d.rating === 'A' ? UI_THEME.color.blue : UI_THEME.color.white);
            drawOutlinedText(ctx, d.rating, CANVAS_WIDTH / 2, CANVAS_HEIGHT / 2 - 112, {
                size: 52, font: uiFont('pixel', 52), color: stampColor,
                strokeColor: UI_THEME.color.black, strokeWidth: 7, alpha: fade,
            });
            if (d.firstGain > 0) {
                const firstLine = T('clear.detail.first', d.firstGain);
                drawOutlinedText(ctx, firstLine, CANVAS_WIDTH / 2, CANVAS_HEIGHT / 2 + 52, {
                    size: UI_THEME.size.body, font: uiFontAuto(firstLine, UI_THEME.size.body), baseline: 'middle',
                    color: UI_THEME.color.gold, stroke: false, alpha: fade,
                });
            }
            const ratingLine = d.ratingGain > 0
                ? T('clear.detail.rating', d.rating, d.ratingGain)
                : T('clear.detail.ratingKeep', d.rating);
            drawOutlinedText(ctx, ratingLine, CANVAS_WIDTH / 2, CANVAS_HEIGHT / 2 + 74, {
                size: UI_THEME.size.body, font: uiFontAuto(ratingLine, UI_THEME.size.body), baseline: 'middle',
                color: d.ratingGain > 0 ? UI_THEME.color.gold : UI_THEME.color.dim, stroke: false, alpha: fade,
            });
        }

        // 操作按钮（触屏/鼠标可点，手机端主操作入口；键盘快捷键：空格/Enter 确认 · D 双倍 · Esc 主界面）
        const bw = 190, bh = 44, gap = 20;
        const rowY = CANVAS_HEIGHT / 2 + 150;
        const adReady = typeof AdManager !== 'undefined' && AdManager.isReady('rewarded') && this._lastRoundScore > 0;
        const rowX = adReady ? (CANVAS_WIDTH - (bw * 3 + gap * 2)) / 2 : (CANVAS_WIDTH - (bw * 2 + gap)) / 2;
        TouchUI.button(ctx, { x: rowX, y: rowY, w: bw, h: bh, label: T('clear.btnNext'), kind: 'primary', onTap: () => this._advanceFromClear() });
        if (adReady) {
            TouchUI.button(ctx, { x: rowX + bw + gap, y: rowY, w: bw, h: bh, label: T('clear.btnDouble'), kind: 'normal', onTap: () => this.requestAdDoubleScore() });
            TouchUI.button(ctx, { x: rowX + (bw + gap) * 2, y: rowY, w: bw, h: bh, label: T('clear.btnMenu'), kind: 'normal', onTap: () => this._backToMenu() });
        } else {
            TouchUI.button(ctx, { x: rowX + bw + gap, y: rowY, w: bw, h: bh, label: T('clear.btnMenu'), kind: 'normal', onTap: () => this._backToMenu() });
        }

        ctx.restore();
    }
    
    // 游戏结束覆盖层
    drawGameOver() {
        const ctx = this.ctx;

        // 半透明遮罩
        ctx.save();
        ctx.fillStyle = `rgba(0, 0, 0, ${UI_THEME.overlay.mid})`;
        ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

        // Game Over 标题：砸落动画（震感更强：落下 + 微弹）——保留在方框外
        const ease = this._overlayEase();
        const scale = 1 + (1 - ease) * 1.8;
        const shakeX = ease >= 1 ? Math.sin(performance.now() / 40) * 2 : 0;   // 落定后微颤
        const fade = ease > 0.6 ? (ease - 0.6) / 0.4 : 0;                     // 内容渐显
        const blink = 0.5 + 0.5 * Math.sin(Date.now() / 400);                 // 主推项闪烁
        ctx.save();
        ctx.translate(CANVAS_WIDTH / 2 + shakeX, CANVAS_HEIGHT / 2 - 150);
        ctx.scale(scale, scale);
        ctx.globalAlpha = ease;
        ctx.font = uiFont('pixel', UI_THEME.size.title);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = UI_THEME.color.danger;
        ctx.strokeStyle = UI_THEME.color.black;
        ctx.lineWidth = 6;
        ctx.strokeText(T('over.title'), 0, 0);
        ctx.fillText(T('over.title'), 0, 0);
        ctx.restore();

        // 电玩方框：全部内容收纳其中（顶部广告复活 → 得分明细 → 操作提示）
        const boxW = 520, boxH = 300;
        const bx = (CANVAS_WIDTH - boxW) / 2, by = CANVAS_HEIGHT / 2 - 80;
        ctx.fillStyle = UI_THEME.color.panelBg;
        ctx.strokeStyle = UI_THEME.color.panelLine;
        ctx.lineWidth = 4;
        ctx.fillRect(bx, by, boxW, boxH);
        ctx.strokeRect(bx, by, boxW, boxH);

        // 顶部：看广告复活（鼠标可点 TouchUI 按钮 + R 键；未就绪不显示）
        const adReady = typeof AdManager !== 'undefined' && AdManager.isReady('rewarded');
        if (adReady) {
            TouchUI.button(ctx, {
                x: bx + 20, y: by + 22, w: boxW - 40, h: 46,
                label: T('over.adRevive'), kind: 'primary',
                onTap: () => this.requestAdRevive(),
            });
        }

        // 得分明细（本关得分 / 累计总分钱包）
        const scoreLines = [
            { text: T('over.scoreRound', this.score - this._roundScoreBase), color: UI_THEME.color.option },
            { text: T('over.scoreTotal', this.score), color: UI_THEME.color.gold },
        ];
        const scoreY0 = adReady ? by + 96 : by + 44;
        scoreLines.forEach((r, i) => {
            drawOutlinedText(ctx, r.text, CANVAS_WIDTH / 2, scoreY0 + i * 44, {
                size: UI_THEME.size.body, font: uiFontAuto(r.text, UI_THEME.size.body), baseline: 'middle',
                color: r.color, stroke: false, alpha: fade,
            });
        });

        // 分隔线
        const divY = scoreY0 + 96;
        ctx.strokeStyle = 'rgba(207, 216, 234, 0.25)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(bx + 40, divY);
        ctx.lineTo(bx + boxW - 40, divY);
        ctx.stroke();

        // 操作提示（用户选择按键：空格重新开始 / Esc 返回选关界面）
        const hintLines = [
            { text: T('over.retry'), hot: true },    // 空格：主推（闪烁）
            { text: T('over.hintEsc'), hot: false },
        ];
        const hintY0 = divY + 34;
        hintLines.forEach((r, i) => {
            drawOutlinedText(ctx, r.text, CANVAS_WIDTH / 2, hintY0 + i * 44, {
                size: UI_THEME.size.sub, font: uiFont('cn', UI_THEME.size.sub), baseline: 'middle',
                color: r.hot ? `rgba(255, 255, 100, ${blink})` : UI_THEME.color.option,
                strokeColor: 'rgba(0,0,0,0.4)', strokeWidth: 2, alpha: fade,
            });
        });

        ctx.restore();
    }
    
    // 街机 HUD 信息栏：左生命 ♥ / 中 TIME（测试地图让位给测试标签）/ 右 SCORE
    drawHud(testMode = false) {
        const ctx = this.ctx;
        ctx.save();

        // 顶部信息栏（地图上方区域：半透明黑 + 霓虹底边）
        ctx.fillStyle = 'rgba(0, 0, 0, 0.4)';
        ctx.fillRect(0, 0, CANVAS_WIDTH, OFFSET_Y - 8);
        ctx.strokeStyle = 'rgba(0, 229, 255, 0.25)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(0, OFFSET_Y - 8);
        ctx.lineTo(CANVAS_WIDTH, OFFSET_Y - 8);
        ctx.stroke();

        const y = (OFFSET_Y - 8) / 2;

        // 左：生命 ♥（≤1 时红色告警）+ 回合数（hearts 右侧固定偏移，防遮挡）
        if (player) {
            const hearts = '♥'.repeat(Math.max(0, player.lives));
            drawOutlinedText(ctx, hearts, OFFSET_X, y, {
                size: 20, font: uiFont('cn', 20), align: 'left', baseline: 'middle',
                color: player.lives <= 1 ? UI_THEME.color.alert : UI_THEME.color.love,
                strokeColor: 'rgba(0,0,0,0.7)', strokeWidth: 4,
            });
            // 回合数（居 hearts 与 TIME 之间；固定 x 防止心数变化导致跳动）——用关卡配置名（彩蛋关不占号）
            const roundText = this.roundLabel || T('hud.round', this.levelIndex + 1);
            drawOutlinedText(ctx, roundText, OFFSET_X + 100, y, {
                size: 16, font: uiFont('cn', 16), align: 'left', baseline: 'middle',
                color: UI_THEME.color.blue, strokeColor: 'rgba(0,0,0,0.7)', strokeWidth: 4,
            });
        }

        // 中：TIME（testMode 时中部留给测试标签）
        if (!testMode) {
            const seconds = Math.ceil(this.timeLeft / 1000);
            drawOutlinedText(ctx, T('hud.time', seconds), CANVAS_WIDTH / 2, y, {
                size: 18, font: uiFont('pixel', 18), baseline: 'middle',
                color: seconds <= 10 ? UI_THEME.color.alert : UI_THEME.color.white,
                strokeColor: 'rgba(0,0,0,0.7)', strokeWidth: 5,
            });
        }

        // 右：SCORE（金色，右对齐到地图右缘）
        drawOutlinedText(ctx, '' + this.score, OFFSET_X + GRID_WIDTH, y, {
            size: 16, font: uiFont('pixel', 16), align: 'right', baseline: 'middle',
            color: UI_THEME.color.gold, strokeColor: 'rgba(0,0,0,0.7)', strokeWidth: 5,
        });

        ctx.restore();
    }

    // 顶部居中倒计时（Time：XXs）
    drawTimer() {
        const seconds = Math.ceil(this.timeLeft / 1000);
        const text = `TIME ${seconds}`;
        
        const ctx = this.ctx;
        ctx.save();
        ctx.font = `20px ${ARCADE_FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        
        // 时间紧迫时变红
        ctx.fillStyle = seconds <= 10 ? '#ff4444' : '#ffffff';
        ctx.strokeStyle = 'rgba(0,0,0,0.7)';
        ctx.lineWidth = 5;
        
        const x = CANVAS_WIDTH / 2;
        const y = OFFSET_Y / 2;   // 地图上方居中
        ctx.strokeText(text, x, y);
        ctx.fillText(text, x, y);
        ctx.restore();
    }
    
    // 测试地图标签（替代倒计时）
    drawTestLabel() {
        const ctx = this.ctx;
        ctx.save();
        ctx.font = 'bold 34px Arial';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#c9a6ff';
        ctx.strokeStyle = 'rgba(0,0,0,0.7)';
        ctx.lineWidth = 5;
        const x = CANVAS_WIDTH / 2;
        const y = OFFSET_Y / 2;
        ctx.strokeText('测试模式', x, y);
        ctx.fillText('测试模式', x, y);
        
        // 当前工具提示（命名表兜底：未知工具显示键名，避免 undefined）
        const toolName = this._testTool ? (TEST_TOOL_NAMES[this._testTool] || this._testTool) : '未选择工具';
        ctx.font = 'bold 24px Arial';
        ctx.fillStyle = this._testTool ? '#ffd700' : '#999';
        ctx.strokeStyle = 'rgba(0,0,0,0.6)';
        ctx.lineWidth = 3;
        ctx.strokeText('工具: ' + toolName + '（点击格子放置）', x, y + 38);
        ctx.fillText('工具: ' + toolName + '（点击格子放置）', x, y + 38);

        // 玩家坐标 + 无敌状态（测试对照）
        if (player) {
            if (player.godMode) {
                ctx.font = 'bold 18px Arial';
                ctx.fillStyle = '#ffd700';
                ctx.strokeStyle = 'rgba(0,0,0,0.6)';
                ctx.lineWidth = 3;
                ctx.strokeText('GOD MODE', x, y + 98);
                ctx.fillText('GOD MODE', x, y + 98);
            }
            ctx.font = 'bold 18px Arial';
            ctx.fillStyle = '#7fd7ff';
            ctx.strokeStyle = 'rgba(0,0,0,0.6)';
            ctx.lineWidth = 3;
            const posLabel = `POS: ${player.gridX},${player.gridY}`;
            ctx.strokeText(posLabel, x, y + 68);
            ctx.fillText(posLabel, x, y + 68);
        }
        ctx.restore();
    }

    // 悬停格高亮 + 坐标标签（测试地图鼠标位置可视化）
    _drawTestHover() {
        if (!this._hoverCell) return;
        const ctx = this.ctx;
        const { col, row } = this._hoverCell;
        const x = OFFSET_X + col * CELL_SIZE;
        const y = OFFSET_Y + row * CELL_SIZE;
        ctx.save();
        ctx.strokeStyle = 'rgba(0,229,255,0.9)';
        ctx.lineWidth = 2;
        ctx.strokeRect(x + 1, y + 1, CELL_SIZE - 2, CELL_SIZE - 2);
        ctx.font = 'bold 12px Arial';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
        const label = `${col},${row}`;
        ctx.strokeStyle = 'rgba(0,0,0,0.6)';
        ctx.lineWidth = 3;
        ctx.strokeText(label, x + 4, y + 16);
        ctx.fillStyle = 'rgba(0,229,255,0.95)';
        ctx.fillText(label, x + 4, y + 16);
        ctx.restore();
    }
    
    // 测试地图底部按键说明
    // 怪物碰撞盒可视化（测试模式，P 键开关）：按状态配色，框体=怪物实体区域（pixelX/Y + size）
    _drawEnemyHitboxes() {
        const ctx = this.ctx;
        ctx.save();
        ctx.font = 'bold 11px Arial';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'bottom';
        enemies.forEach(e => {
            if (!e || !e.alive) return;
            // 状态配色：红=正常追击 金=硬直 蓝=复活预警 绿=飞行/反弹 紫=被拾取
            let color = '#ff3b3b';
            if (e.carried) color = '#c93bff';
            else if (e.warning > 0) color = '#3b82ff';
            else if (e.stunned > 0) color = '#ffd700';
            else if (e.flying || e.bouncing) color = '#3bff7a';
            const size = e.size || (CELL_SIZE - BORDER_WIDTH * 2);
            // 半透明填充 + 实线边框
            ctx.fillStyle = color + '2a';
            ctx.fillRect(e.pixelX, e.pixelY, size, size);
            ctx.strokeStyle = color;
            ctx.lineWidth = 2;
            ctx.strokeRect(e.pixelX, e.pixelY, size, size);
            // 命中区域中心十字（精确可视化实体中心）
            const cx = e.pixelX + size / 2, cy = e.pixelY + size / 2;
            ctx.beginPath();
            ctx.moveTo(cx - 4, cy); ctx.lineTo(cx + 4, cy);
            ctx.moveTo(cx, cy - 4); ctx.lineTo(cx, cy + 4);
            ctx.stroke();
            // 标签：类型 + 逻辑格坐标
            ctx.fillStyle = color;
            ctx.fillText(e.name + '(' + e.gridX + ',' + e.gridY + ')', e.pixelX - 2, e.pixelY - 2);
        });
        ctx.restore();
    }

    drawTestHelp() {
        const ctx = this.ctx;
        const mapBottom = OFFSET_Y + GRID_HEIGHT;  // 地图下边缘
        const cx = CANVAS_WIDTH / 2;
        
        ctx.save();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = '16px Arial';
        ctx.lineWidth = 3;
        
        // 第一行：怪物
        let y = mapBottom + 22;
        ctx.fillStyle = '#9fb3d9';
        ctx.strokeStyle = 'rgba(0,0,0,0.6)';
        const line1 = '怪物: [1]幽灵  [2]蜘蛛  [3]雪人  [4]章鱼  [5]猫头鹰  [6]BOSS幽灵王  [8]BOSS小怪';
        ctx.strokeText(line1, cx, y);
        ctx.fillText(line1, cx, y);
        
        // 第二行：物件
        y += 26;
        ctx.fillStyle = '#a5d9a5';
        const line2 = '物件: [Q]石头 [E]箱子 [R]墙 [T]黑洞 [C]清物件 [G]清怪 [F]全硬直';
        ctx.strokeText(line2, cx, y);
        ctx.fillText(line2, cx, y);
        
        // 第三行：道具
        y += 26;
        ctx.fillStyle = '#f0a0c0';
        const line3 = '道具: [I]切换(香蕉/橙子/火龙果/西瓜/雪糕/沙漏/铁锤/爱心/炸弹/翻转卡·青/翻转卡·粉/魔方/雪花)';
        ctx.strokeText(line3, cx, y);
        ctx.fillText(line3, cx, y);
        
        // 第四行：其他
        y += 26;
        ctx.fillStyle = '#d9b98a';
        const line4 = '[Esc/Backspace]返回菜单  [空格]重开沙盒  [方向键/WASD]移动  [O]传送门(入口→出口→取消)  [P]怪物碰撞盒';
        ctx.strokeText(line4, cx, y);
        ctx.fillText(line4, cx, y);

        // 第五行：数据清除（测试辅助；普通关内同样可用）
        y += 26;
        ctx.fillStyle = '#d98a8a';
        const line5 = '数据清除: [9]清累计总分  [0]清全部评级  [U]清当前关评级（普通关内可用）';
        ctx.strokeText(line5, cx, y);
        ctx.fillText(line5, cx, y);

        // 传送门待配对入口标记：金色闪烁圈 + "入口"提示（三态放置的中间态可视化）
        if (this._portalPlacing) {
            const plx = OFFSET_X + this._portalPlacing.col * CELL_SIZE + CELL_SIZE / 2;
            const ply = OFFSET_Y + this._portalPlacing.row * CELL_SIZE + CELL_SIZE / 2;
            const plPulse = 0.5 + 0.5 * Math.sin(performance.now() / 200);
            ctx.save();
            ctx.globalAlpha = 0.5 + plPulse * 0.4;
            ctx.strokeStyle = '#ffd700';
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.arc(plx, ply, 14 + plPulse * 6, 0, Math.PI * 2);
            ctx.stroke();
            ctx.font = 'bold 12px Arial';
            ctx.fillStyle = '#ffd700';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText('入口', plx, ply - 26);
            ctx.restore();
        }

        ctx.restore();
    }
    
    // 绘制帧率（左上角）
    drawFps() {
        const ctx = this.ctx;
        ctx.save();
        ctx.font = 'bold 16px Arial';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        // 颜色按帧率档位区分：>=55 绿 / >=30 黄 / 否则红
        ctx.fillStyle = this.fps >= 55 ? '#4ade80' : (this.fps >= 30 ? '#facc15' : '#f87171');
        ctx.strokeStyle = 'rgba(0,0,0,0.75)';
        ctx.lineWidth = 3;
        const text = `${this.fps} FPS`;
        ctx.strokeText(text, 10, 10);
        ctx.fillText(text, 10, 10);
        ctx.restore();
    }
    
    // 增加分数（唯一加分入口）：普通关水果 / 彩蛋翻牌 / 广告双倍均走此函数
    // 测试沙盒不计入持久钱包（I 键可无限生成道具，防刷分）；广告双倍 / 彩蛋正常计入
    addScore(amount) {
        if (this.testMode) return;
        this.score += amount;
        this._saveScore();
        if (this.score > this._hiScore) {
            this._hiScore = this.score;
            UserAuth.saveKV('fn_hi', String(this._hiScore));
        }
    }

    // 累计总分持久化（钱包）：页面刷新/重开游戏不清零；重试/弃局回滚与二期商城扣减均经 _saveScore 落盘
    // 经 UserAuth 持久化通道读写（账号登录后自动切云端，游戏侧零改动）
    _loadScore() {
        return parseInt(UserAuth.loadKV('fn_score', '0'), 10) || 0;
    }
    _saveScore() {
        UserAuth.saveKV('fn_score', String(this.score));
    }

    // 关卡评级存取（JSON blob 经 UserAuth 通道持久化；结构 { 关卡索引: 'B'|'A'|'S' }，只升不降）
    _getRating(idx) {
        const r = this._ratings();
        return r[idx] || null;
    }
    _setRating(idx, rating) {
        const r = this._ratings();
        r[idx] = rating;
        UserAuth.saveKV(RATINGS_KEY, JSON.stringify(r));
    }
    _ratings() {
        if (!this._ratingsCache) {
            try { this._ratingsCache = JSON.parse(UserAuth.loadKV(RATINGS_KEY, '{}')) || {}; }
            catch (err) { this._ratingsCache = {}; }
        }
        return this._ratingsCache;
    }
    
    // ============================================
    // 奖励关卡系统
    // ============================================
    
    // 生成奖励关卡布局（12水果 + 20炸弹）
    _genBonusLayout() {
        const all = [];
        for (let r = 0; r < ROWS; r++)
            for (let c = 0; c < COLS; c++)
                all.push([c, r]);
        // 洗牌
        for (let i = all.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [all[i], all[j]] = [all[j], all[i]];
        }
        
        this.bonusFruits = [];
        // 1个雪糕（固定）
        const ic = all.pop();
        this.bonusFruits.push({ col: ic[0], row: ic[1], type: 'icecream', flipped: false });
        // 11个随机水果：按 BONUS_FRUIT_TYPES 的 weight 权重抽样（单一数据源，增删水果只改表）
        const types = [];
        const pool = Object.entries(BONUS_FRUIT_TYPES).filter(([, v]) => v.weight > 0);
        const weightSum = pool.reduce((s, [, v]) => s + v.weight, 0);
        for (let i = 0; i < 11; i++) {
            let r = Math.random() * weightSum;
            for (const [type, v] of pool) {
                r -= v.weight;
                if (r < 0) { types.push(type); break; }
            }
        }
        for (let i = 0; i < 11; i++) {
            const p = all.pop();
            this.bonusFruits.push({ col: p[0], row: p[1], type: types[i], flipped: false });
        }
        // 20个炸弹
        this.bonusBombs = new Set();
        for (let i = 0; i < BONUS_BOMB_COUNT; i++) {
            const p = all.pop();
            this.bonusBombs.add(`${p[0]},${p[1]}`);
        }
        // [LOG] 布局清单（排查翻牌/结算问题：对照玩家翻的格子与实际身份）
        console.log(`[Bonus][LOG] 布局生成: 水果 ${this.bonusFruits.map(f => `${BONUS_FRUIT_TYPES[f.type].name}@(${f.col},${f.row})`).join(' ')}`);
        console.log(`[Bonus][LOG] 布局生成: 炸弹 ${[...this.bonusBombs].join(' ')}`);
    }
    
    // 进入奖励关卡
    // ============================================
    // BOSS 关卡（全部关卡通关后进入；500 秒内击败幽灵王）
    // ============================================
    _startBossRound() {
        this.bossMode = true;
        this._bossVictory = false;       // 重置胜利状态（防上次通关残留）
        this._bossVictoryTimer = 0;
        this.gameOver = false;
        this.gameWin = false;
        map = new Map(this.ctx, { skipDecor: true });
        map.initEmpty();
        enemies.length = 0; blackHoles.length = 0; respawnQueue.length = 0;
        if (typeof items !== 'undefined') items.length = 0;
        // 生命值跨关保留（与 _startNormalRound 同规则）：BOSS 关损血不回满
        const prevLives = (player && typeof player.lives === 'number' && player.lives > 0) ? player.lives : 2;
        player = new Player(3, 3);
        player.lives = prevLives;
        gameInput.updatePlayer(player);
        gameInput.enabled = true;
        this.timeLeft = BOSS_CONFIG.roundTime;   // 500 秒
        bossKing = new BossKing();
        console.log('[Boss] BOSS 战开始：击败幽灵王（血量 100，限时 500 秒）');
    }

    // [PVP 预留] 二期对战模式接口：BOSS 战结束结果在此暴露，PVP 模式可替换/扩展结算流程
    onBossRoundEnd(victory) {
        // victory=true：玩家击败幽灵王（全部通关）；false：超时失败
        // 二期 PVP：此处可上报战绩、广播对战结果、切换 PVP 对战流程
        console.log('[Boss] BOSS 战结束 victory=' + victory + '（PVP 接口预留：二期对战模式可在此扩展）');
    }

    _startBonusRound() {
        console.log('[Bonus] 进入奖励关卡');
        this.bonusMode = true;
        this.bonusPhase = 'flashing';
        this.bonusPhaseTimer = BONUS_FLASH_DURATION;
        this.bonusFlashTick = 0;
        this.bonusFlashOn = true;
        this.bonusCollected = {};
        Object.keys(BONUS_FRUIT_TYPES).forEach(k => { this.bonusCollected[k] = 0; });   // 从类型表动态初始化（防键位错位）
        this._bonusFlipCount = 0;   // [LOG] 翻牌次数统计
        
        // 清除旧地图状态
        enemies.length = 0;
        respawnQueue.length = 0;
        blackHoles.length = 0;
        items.length = 0;
        clearAllFlips();
        
        // 空地图（无障碍）：skipDecor 跳过构造器默认的随机石头/箱子
        map = new Map(this.ctx, { skipDecor: true });
        map.initEmpty();
        
        // 闪烁期间不创建玩家（先保存 lives：彩蛋关不洗掉普通关损血，翻牌阶段恢复）
        this._bonusPrevLives = (player && typeof player.lives === 'number' && player.lives > 0) ? player.lives : 2;
        player = null;
        gameInput.enabled = false;
        
        this._genBonusLayout();
        this._preloadBonusImages();
        console.log(`[Bonus] 12 水果 + ${BONUS_BOMB_COUNT} 炸弹 已生成`);
    }
    
    _preloadBonusImages() {
        for (const [key, info] of Object.entries(BONUS_FRUIT_TYPES)) {
            if (!this._bonusImages[key]) {
                const img = new Image();
                img.src = info.src;
                this._bonusImages[key] = img;
            }
        }
        if (!this._bonusImages['boom']) {
            const img = new Image();
            img.src = '../fn-image/boom.png';
            this._bonusImages['boom'] = img;
        }
    }
    
    // 奖励关卡每帧更新
    _updateBonus(dt) {
        // 翻转/动画队列推进（onBonusFlip 的翻板动画依赖；原缺失导致动画卡首帧、回普通关后白板遮挡地板）
        updateAnimations(dt);
        updatePendingFlips(dt);

        this.bonusPhaseTimer -= dt;

        switch (this.bonusPhase) {
            case 'flashing':
                // 闪烁12个水果格
                this.bonusFlashTick += dt;
                if (this.bonusFlashTick >= BONUS_FLASH_INTERVAL) {
                    this.bonusFlashTick -= BONUS_FLASH_INTERVAL;
                    this.bonusFlashOn = !this.bonusFlashOn;
                    const tileColor = this.bonusFlashOn ? map.flippedColor : map.cellColor;
                    const borderColor = this.bonusFlashOn ? map.flippedBorderColor : map.borderColor;
                    this.bonusFruits.forEach(f => {
                        if (!f.flipped) {
                            const t = map.tiles[f.row][f.col];
                            t.color = tileColor;
                            t.borderColor = borderColor;
                        }
                    });
                }
                if (this.bonusPhaseTimer <= 0) {
                    // 进入玩牌阶段：生成玩家、恢复格子白色
                    this.bonusPhase = 'playing';
                    console.log('[Bonus][LOG] 翻牌阶段开始（限时30秒）：走格子按 J 翻脚下格');
                    this.bonusPhaseTimer = BONUS_PLAY_DURATION;
                    this.timeLeft = BONUS_PLAY_DURATION;
                    // 创建玩家（闪烁结束后才出现）——恢复普通关带来的生命值（跨关保留）
                    player = new Player(3, 3);
                    player.lives = (this._bonusPrevLives && this._bonusPrevLives > 0) ? this._bonusPrevLives : 2;
                    if (gameInput) gameInput.updatePlayer(player);
                    gameInput.enabled = true;
                    // 水果格恢复白色
                    this.bonusFruits.forEach(f => {
                        if (!f.flipped) {
                            const t = map.tiles[f.row][f.col];
                            t.color = map.cellColor;
                            t.borderColor = map.borderColor;
                        }
                    });
                    console.log('[Bonus] 开始翻牌');
                }
                break;
                
            case 'playing':
                this.timeLeft = Math.max(0, this.timeLeft - dt);
                // 更新玩家
                if (player) player.update(dt);
                if (this.bonusPhaseTimer <= 0 || this.timeLeft <= 0) {
                    this._endBonusRound(false);
                }
                break;
                
            case 'settlement':
                // 主权交给玩家：结算画面停留，等待玩家按空格/Enter/点击进入下一关（confirmSettle 统一路由）
                break;
        }
    }
    
    // 奖励关卡翻牌处理
    onBonusFlip(col, row) {
        if (this.bonusPhase !== 'playing') return;
        const key = `${col},${row}`;
        this._bonusFlipCount = (this._bonusFlipCount || 0) + 1;
        console.log(`[Bonus][LOG] 第${this._bonusFlipCount}次翻牌 (${col},${row}) 剩余${Math.ceil(this.timeLeft / 1000)}s 已翻水果${this.bonusFruits.filter(f => f.flipped).length}/12`);

        // 炸弹 → 立刻结束
        if (this.bonusBombs.has(key)) {
            const t = map.tiles[row][col];
            t.flipped = true;
            t.color = '#e94560';
            t.borderColor = '#8b0000';
            addFlipAnimation(col, row, map.cellColor, map.borderColor, '#e94560', '#8b0000');   // 翻转动画（与普通关一致）
            if (typeof Sfx !== 'undefined') Sfx.play('explode');   // [C] 爆炸音效
            if (typeof spawnFloatText === 'function') spawnFloatText(col, row, '炸弹!', '#ff4444');   // 即时反馈：浮动文字
            console.log(`[Bonus] 💣 翻到炸弹 (${col},${row}) → 结束`);
            this._endBonusRound(true);
            return;
        }

        // 水果 → 收集
        const fruit = this.bonusFruits.find(f => f.col === col && f.row === row && !f.flipped);
        if (fruit) {
            fruit.flipped = true;
            const info = BONUS_FRUIT_TYPES[fruit.type];
            this.addScore(info.score);   // 统一走唯一加分入口（补 HI-SCORE 更新与钱包落盘）
            this.bonusCollected[fruit.type] = (this.bonusCollected[fruit.type] || 0) + 1;
            // 背景保持白色 + 水果图标常驻，不翻成灰色
            const t = map.tiles[row][col];
            t.flipped = true;
            addFlipAnimation(col, row, map.cellColor, map.borderColor, map.cellColor, map.borderColor);   // 白→白翻板动作（图标其上常驻）
            if (typeof Sfx !== 'undefined') Sfx.play('pickup');   // [C] 水果收集音效
            console.log(`[Bonus] 🍎 翻到 ${info.name} +${info.score} (${col},${row})`);

            // 所有水果翻完 → 进入结算
            if (this.bonusFruits.every(f => f.flipped)) {
                this._endBonusRound(false);
            }
            return;
        }
        // 普通格子：翻成灰色
        const t = map.tiles[row][col];
        if (!t.flipped) {
            t.flipped = true;
            t.color = map.flippedColor;
            t.borderColor = map.flippedBorderColor;
            addFlipAnimation(col, row, map.cellColor, map.borderColor, map.flippedColor, map.flippedBorderColor);   // 翻转动画（修复"按 J 像没反应"）
            if (typeof Sfx !== 'undefined') Sfx.play('flip');   // [C] 翻牌音效
            console.log(`[Bonus][LOG] (${col},${row}) 普通格 → 灰`);
        } else {
            console.log(`[Bonus][LOG] (${col},${row}) 已翻开，本次忽略`);
        }
    }
    
    // 结束奖励关卡
    _endBonusRound(fromBomb) {
        // 幂等保护：结算进行中禁止重入（防"二次结算跳转"——settlement 到期直接推进，不走这里）
        if (this.bonusPhase === 'settlement') return;
        // 记录结束原因（结算面板区分文案）：炸弹 / 全收集 / 超时
        this._bonusEndReason = fromBomb ? 'bomb'
            : (this.bonusFruits.every(f => f.flipped) ? 'clear' : 'timeout');
        this.bonusPhase = 'settlement';
        if (this._bonusEndReason === 'timeout' && typeof Sfx !== 'undefined') Sfx.play('timeout');   // [C] 超时音效
        this._settleAnimStart = performance.now();   // 结算滚动动画起点
        this.bonusPhaseTimer = BONUS_SETTLE_DURATION;
        gameInput.enabled = false;
        // [LOG] 结束汇总（原因/翻牌次数/收集明细/得分）
        const collectedStr = Object.entries(this.bonusCollected).filter(([, n]) => n > 0)
            .map(([k, n]) => `${BONUS_FRUIT_TYPES[k] ? BONUS_FRUIT_TYPES[k].name : k}×${n}`).join(' ') || '无';
        const totalGain = Object.entries(this.bonusCollected)
            .reduce((s, [k, n]) => s + (BONUS_FRUIT_TYPES[k] ? BONUS_FRUIT_TYPES[k].score * n : 0), 0);
        console.log(`[Bonus][LOG] 结束: 原因=${this._bonusEndReason} 翻牌${this._bonusFlipCount || 0}次 收集[${collectedStr}] 得分+${totalGain}`);
        console.log(`[Bonus] 进入结算 (炸弹:${fromBomb})`);

        // 预加载图片
        this._preloadBonusImages();

        // 推进时机统一由 _updateBonus 的 settlement 到期处理（原 setTimeout 与结算计时器双轨并行，
        // 会因 settlement 分支重入 _endBonusRound 造成"两次跳转结算页面"）
    }
    
    // 绘制结算面板
    _drawSettlement() {
        const ctx = this.ctx;
        ctx.save();

        // 半透明遮罩
        ctx.fillStyle = `rgba(0, 0, 0, ${UI_THEME.overlay.heavy})`;
        ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

        // 结算滚动进度：elapsed ∈ [0, ∞)，项依次渐现、总分滚动累加
        const elapsed = this._settleAnimStart ? (performance.now() - this._settleAnimStart) : 0;
        const ease = t => 1 - Math.pow(1 - Math.min(1, t), 3);   // easeOutCubic

        // 标题（按结束原因区分：全收集 CLEAR / 超时 TIME UP / 炸弹 BOOM）
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = uiFont('pixel', 24);
        let title = 'BONUS ROUND CLEAR!', titleColor = '#ffd700';
        if (this._bonusEndReason === 'timeout') { title = 'TIME UP!'; titleColor = '#ff8a5c'; }
        else if (this._bonusEndReason === 'bomb') { title = 'BOOM!'; titleColor = '#e94560'; }
        ctx.fillStyle = titleColor;
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 5;
        ctx.strokeText(title, CANVAS_WIDTH / 2, 100);
        ctx.fillText(title, CANVAS_WIDTH / 2, 100);

        // 水果收集列表（按项渐现）——键位直接取自 BONUS_FRUIT_TYPES（单一数据源，杜绝错位）
        const fruitKeys = Object.keys(BONUS_FRUIT_TYPES);
        let totalBonus = 0;
        let y = 180;
        let idx = 0;

        fruitKeys.forEach(key => {
            const count = this.bonusCollected[key] || 0;
            if (count === 0) return;
            const info = BONUS_FRUIT_TYPES[key];
            const subTotal = info.score * count;
            totalBonus += subTotal;

            const showAt = 150 + idx * 220;              // 第 idx 项 220ms 后渐现
            const itemT = Math.max(0, Math.min(1, (elapsed - showAt) / 250));
            if (itemT > 0) {
                // 图标
                const img = this._bonusImages[key];
                if (img && img.complete) ctx.drawImage(img, CANVAS_WIDTH / 2 - 200, y - 18, 36, 36);

                // 数量×分数
                ctx.font = uiFont('cn', 28, true);
                ctx.globalAlpha = itemT;
                ctx.fillStyle = UI_THEME.color.white;
                ctx.strokeStyle = 'rgba(0,0,0,0.6)';
                ctx.lineWidth = 3;
                ctx.textAlign = 'left';
                ctx.strokeText(`${info.name}  ×${count}  +${subTotal}`, CANVAS_WIDTH / 2 - 150, y);
                ctx.fillText(`${info.name}  ×${count}  +${subTotal}`, CANVAS_WIDTH / 2 - 150, y);
                ctx.globalAlpha = 1;
            }
            idx++;
            y += 50;
        });

        // 总分（滚动累加：随时间从 0 滚到 totalBonus）
        const rollT = ease(Math.max(0, (elapsed - 400) / 1000));
        const shownTotal = Math.floor(totalBonus * rollT);
        ctx.textAlign = 'center';
        ctx.font = uiFont('pixel', 20);
        ctx.fillStyle = UI_THEME.color.gold;
        ctx.strokeStyle = UI_THEME.color.black;
        ctx.lineWidth = 4;
        ctx.strokeText(`TOTAL: +${shownTotal}`, CANVAS_WIDTH / 2, y + 30);
        ctx.fillText(`TOTAL: +${shownTotal}`, CANVAS_WIDTH / 2, y + 30);

        // 推进提示（滚动结束后出现；主权交给玩家）
        if (elapsed > 1500) {
            ctx.font = uiFont('cn', 24, true);
            ctx.strokeStyle = 'rgba(0,0,0,0.5)';
            ctx.lineWidth = 2;
            const tAlpha = 0.5 + 0.5 * Math.sin(Date.now() / 400);
            ctx.fillStyle = `rgba(255,255,255,${tAlpha})`;
            ctx.strokeText(T('bonus.next'), CANVAS_WIDTH / 2, y + 80);
            ctx.fillText(T('bonus.next'), CANVAS_WIDTH / 2, y + 80);
        }

        ctx.restore();
    }
    
    // 绘制闪烁阶段提示
    _drawFlashingNotice() {
        const ctx = this.ctx;
        ctx.save();
        drawOutlinedText(ctx, T('bonus.flashTitle'), CANVAS_WIDTH / 2, 80, {
            size: 22, font: uiFont('pixel', 22), color: UI_THEME.color.gold,
            strokeColor: UI_THEME.color.black, strokeWidth: 4, baseline: 'alphabetic',
        });
        drawOutlinedText(ctx, T('bonus.flashSub'), CANVAS_WIDTH / 2, 115, {
            size: 20, font: uiFontAuto(T('bonus.flashSub'), 20), color: UI_THEME.color.white,
            strokeColor: 'rgba(0,0,0,0.6)', baseline: 'alphabetic',
        });
        ctx.restore();
    }

    // 重新开始（重试本关 / 快进下一关）
    restart(reason = '未知') {
        if (this.mode === 'menu' || this.mode === 'home') return;
        
        // 测试地图：空格重开沙盒
        if (this.testMode) {
            console.log(`[Game] 重开测试地图 (来源: ${reason})`);
            this._startTestMap();
            return;
        }
        
        // 奖励关卡结算阶段按空格 → 直接进入下一关
        if (this.bonusMode) {
            if (this.bonusPhase === 'settlement') this._advanceFromBonusSettle();
            return;
        }
        
        // 通关画面停留期间按空格 → 直接进入下一关
        if (this.gameWin) {
            console.log(`[Game] 玩家确认 → 进入下一关 (来源: ${reason})`);
            this._advanceFromClear();
            return;
        }
        
        // 游戏结束 → 无限重试本关（防刷：分数回滚到本关开局值，本关得分作废——本关没通，本关的分不算）
        this.score = this._roundScoreBase;
        this._saveScore();
        console.log(`[Game] 重试本关 | 原因: ${reason} | levelIndex=${this.levelIndex} | 分数回滚至 ${this.score}`);
        this.loadLevel(this.levelIndex);
    }
    
    // ============================================
    // 关卡选择菜单
    // ============================================
    _renderMenu() {
        const ctx = this.ctx;
        ctx.fillStyle = UI_THEME.color.menuBg;
        ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

        // 标题（街机 STAGE SELECT：像素字 + 粗描边；基线显式 top——消除对 drawFps 基线继承的隐形依赖）
        drawOutlinedText(ctx, T('menu.title'), CANVAS_WIDTH / 2, 56, {
            size: UI_THEME.size.panel, font: uiFont('pixel', UI_THEME.size.panel),
            color: UI_THEME.color.gold, strokeColor: UI_THEME.color.black, strokeWidth: 6, baseline: 'top',
        });
        drawOutlinedText(ctx, T('menu.subtitle'), CANVAS_WIDTH / 2, 94, {
            size: 15, font: uiFont('cn', 15, true), color: '#8ea6ff', stroke: false, baseline: 'top',
        });
        // 累计总分（钱包，经 UserAuth 通道持久化）——全游戏唯一分数口径，与商城/结算/HUD 一致
        drawOutlinedText(ctx, T('menu.score') + ' ' + this.score, CANVAS_WIDTH / 2, 116, {
            size: 10, font: uiFont('pixel', 10), color: UI_THEME.color.gold, stroke: false, baseline: 'top',
        });

        // 卡片网格：4 列 × 4 行/页（分页；总卡 = LEVELS + 测试地图，光标跨页自动翻页）
        const cols = 4;
        const cardW = 210;
        const cardH = 110;
        const gapX = 16;
        const gapY = 18;
        const startX = (CANVAS_WIDTH - (cols * cardW + (cols - 1) * gapX)) / 2;
        // 网格垂直居中：在"标题区下缘（SCORE 行）"与"页码/提示行上缘"之间的剩余空间里居中
        // 多页共用同一 startY（按满页 4 行网格高度计算），翻页时网格位置稳定不跳动
        const gridH = 4 * cardH + 3 * gapY;                    // 满页 4 行网格总高 = 494
        const headerBottom = 128;                              // SCORE 行（y116 + 字号）下缘
        const footerTop = CANVAS_HEIGHT - 80;                  // PAGE/INSERT COIN 行（y826）上缘
        const startY = headerBottom + (footerTop - headerBottom - gridH) / 2;

        // 分页渲染：4 列 × 4 行/页（关卡 + 测试地图统一遍历，隐藏卡片跳过）
        const total = LEVELS.length + 1;
        const pages = Math.ceil(total / MENU_PER_PAGE);
        this._menuPage = Math.min(this._menuPage, pages - 1);   // 页码越界保护
        const pageStart = this._menuPage * MENU_PER_PAGE;
        const pageEnd = Math.min(pageStart + MENU_PER_PAGE, total);
        for (let i = pageStart; i < pageEnd; i++) {
            if (!this._menuCardVisible(i)) continue;   // 隐藏卡片不渲染
            const idx = i - pageStart;                 // 页内序号（网格位置）
            const c = idx % cols;
            const r = Math.floor(idx / cols);
            const x = startX + c * (cardW + gapX);
            const y = startY + r * (cardH + gapY);
            const isTest = i === LEVELS.length;        // 测试地图卡片
            const unlocked = isTest ? true : i <= this.unlockedIndex;
            const selected = i === this.menuCursor;

            // 卡片背景（电玩配色：暗紫底 + 霓虹选中；测试地图紫色调）
            ctx.fillStyle = isTest ? (selected ? '#2c1f4d' : '#1c1530')
                : (unlocked ? (selected ? '#1e2c55' : '#141b36') : '#10101f');
            ctx.strokeStyle = isTest ? (selected ? UI_THEME.color.gold : '#4a3a6e')
                : (selected ? UI_THEME.color.gold : (unlocked ? '#2c3a68' : '#262640'));
            ctx.lineWidth = selected ? 4 : 2;
            ctx.fillRect(x, y, cardW, cardH);
            ctx.strokeRect(x, y, cardW, cardH);

            // 选中效果：跑马灯虚线外框 + ▶ 光标闪烁
            if (selected) {
                ctx.save();
                ctx.strokeStyle = UI_THEME.color.neonCyan;
                ctx.lineWidth = 2;
                ctx.setLineDash([12, 8]);
                ctx.lineDashOffset = -performance.now() / 30;   // 流动
                ctx.strokeRect(x - 5, y - 5, cardW + 10, cardH + 10);
                ctx.setLineDash([]);
                ctx.restore();
                if (Math.sin(performance.now() / 180) > -0.3) {
                    drawOutlinedText(ctx, '▶', x - 24, y + cardH / 2, {
                        size: 16, font: uiFont('cn', 16), color: UI_THEME.color.gold,
                        stroke: false, baseline: 'top',
                    });
                }
            }

            if (isTest) {
                // 测试地图卡片：标题 + 沙盒说明（两行以卡片中心对称）
                drawOutlinedText(ctx, T('menu.testCard'), x + cardW / 2, y + cardH / 2 - 14, {
                    size: UI_THEME.size.panel, bold: true, font: uiFont('cn', UI_THEME.size.panel, true),
                    color: UI_THEME.color.white, stroke: false, baseline: 'top',
                });
                drawOutlinedText(ctx, T('menu.testSub'), x + cardW / 2, y + cardH / 2 + 14, {
                    size: 15, font: uiFont('cn', 15), color: UI_THEME.color.purple,
                    stroke: false, baseline: 'top',
                });
            } else {
                const lvl = LEVELS[i];
                // 关卡名（像素字水平垂直居中；BONUS 关金色；未解锁上移给锁图标让位）
                drawOutlinedText(ctx, lvl.name, x + cardW / 2, unlocked ? y + cardH / 2 : y + cardH / 2 - 22, {
                    size: UI_THEME.size.hint, font: uiFontAuto(lvl.name, UI_THEME.size.hint),
                    color: !unlocked ? '#555' : (lvl.type === 'boss' ? '#ff6b6b' : (lvl.type === 'bonus' ? UI_THEME.color.gold : UI_THEME.color.white)),
                    stroke: false, baseline: 'top',
                });

                // 锁定标识：挂锁图标 + LOCKED（三行内容以卡片中心对称）
                if (!unlocked) {
                    this._drawLockIcon(ctx, x + cardW / 2, y + cardH / 2 + 2, 13);
                    drawOutlinedText(ctx, T('menu.locked'), x + cardW / 2, y + cardH / 2 + 26, {
                        size: 9, font: uiFont('pixel', 9), color: '#666', stroke: false, baseline: 'top',
                    });
                }
            }
        }

        // INSERT COIN（街机待机闪烁）+ 页码（多页时显示）
        if (Math.sin(performance.now() / 300) > -0.2) {
            drawOutlinedText(ctx, T('menu.insertCoin'), CANVAS_WIDTH / 2 - 60, CANVAS_HEIGHT - 74, {
                size: 12, font: uiFont('pixel', 12), color: UI_THEME.color.gold, stroke: false, baseline: 'top',
            });
        }
        if (pages > 1) {
            drawOutlinedText(ctx, T('menu.page', (this._menuPage + 1) + '/' + pages), CANVAS_WIDTH / 2 + 80, CANVAS_HEIGHT - 74, {
                size: 10, font: uiFont('pixel', 10), color: '#8ea6ff', stroke: false, baseline: 'top',
            });
        }

        // 底部提示
        drawOutlinedText(ctx, T('menu.navHint'), CANVAS_WIDTH / 2, CANVAS_HEIGHT - 40, {
            size: 15, font: uiFont('cn', 15), color: UI_THEME.color.dim, stroke: false, baseline: 'top',
        });
    }
    
    // 菜单卡片可见性（特殊关卡/测试地图受上线开关控制）
    _menuCardVisible(i) {
        if (i === LEVELS.length) return this._testMapVisible;    // 测试地图卡片
        const lvl = LEVELS[i];
        if (lvl && lvl.type === 'bonus' && !SHOW_SPECIAL_LEVELS) return false;
        return true;
    }

    // 挂锁图标（关卡未解锁标识）：锁梁上半圆 + 锁体 + 锁孔
    _drawLockIcon(ctx, cx, cy, size = 13) {
        ctx.save();
        ctx.strokeStyle = '#8a8f9e';
        ctx.fillStyle = '#8a8f9e';
        ctx.lineWidth = Math.max(2, size * 0.18);
        // 锁梁（上半圆弧）
        ctx.beginPath();
        ctx.arc(cx, cy - size * 0.18, size * 0.34, Math.PI, 0);
        ctx.stroke();
        // 锁体
        ctx.fillRect(cx - size * 0.5, cy - size * 0.18, size, size * 0.68);
        // 锁孔
        ctx.fillStyle = '#10101f';
        ctx.beginPath();
        ctx.arc(cx, cy + size * 0.12, size * 0.11, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
    }

    // 菜单光标步进：自动跳过隐藏卡片 + 光标跨页自动翻页（delta 为 ±1 / ±cols）
    _menuStep(delta) {
        const total = LEVELS.length + 1;
        let cur = this.menuCursor;
        for (let k = 0; k < total; k++) {
            cur = (cur + delta + total) % total;
            if (this._menuCardVisible(cur)) break;
        }
        this.menuCursor = cur;
        this._menuPage = Math.floor(this.menuCursor / MENU_PER_PAGE);   // 光标跨页自动翻页
        if (typeof Sfx !== 'undefined') Sfx.play('menu');   // [C] 菜单光标音效
    }

    // ============================================
    // 主菜单（标题页：GO PIG I + 开始/继续/设置）
    // ============================================
    _homeItems() {
        // 继续游戏可用性：存在最近游玩关卡 且 该关已解锁（进度被清时禁用）
        const contOk = this._lastLevel >= 0 && this._lastLevel <= this.unlockedIndex;
        return [
            { key: 'home.start', act: 'start', enabled: true },
            { key: 'home.continue', act: 'continue', enabled: contOk },
            { key: 'home.settings', act: 'settings', enabled: true },
        ];
    }

    _renderHome() {
        const ctx = this.ctx;
        ctx.save();
        ctx.fillStyle = '#000000';   // 页面背景为黑色（定稿）
        ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

        if (this._homePage === 'settings' || this._homePage === 'keys') {
            if (this._homePage === 'keys') {
                // 操作说明子页：全量按键列表（Esc/Enter 返回设置）
                drawOutlinedText(ctx, T('home.keysTitle'), CANVAS_WIDTH / 2, 110, {
                    size: UI_THEME.size.panel, bold: true, font: uiFont('cn', UI_THEME.size.panel, true),
                    color: UI_THEME.color.blue, stroke: false, baseline: 'middle',
                });
                const keyLines = [
                    T('home.keys.move'),
                    T('home.keys.flip'),
                    T('home.keys.grab'),
                    T('home.keys.settle'),
                    T('home.keys.ads'),
                    T('home.keys.mobile'),
                ];
                keyLines.forEach((t, i) => {
                    drawOutlinedText(ctx, t, CANVAS_WIDTH / 2, 180 + i * 46, {
                        size: UI_THEME.size.body, font: uiFontAuto(t, UI_THEME.size.body),
                        color: UI_THEME.color.option, stroke: false, baseline: 'middle',
                    });
                });
                drawOutlinedText(ctx, T('home.hintBack'), CANVAS_WIDTH / 2, 560, {
                    size: UI_THEME.size.body, font: uiFont('cn', UI_THEME.size.body),
                    color: UI_THEME.color.dim, stroke: false, baseline: 'middle',
                });
                ctx.restore();
                return;
            }
            // 设置页：音效 / 操作说明 两项
            drawOutlinedText(ctx, T('home.settingsTitle'), CANVAS_WIDTH / 2, 150, {
                size: UI_THEME.size.panel, bold: true, font: uiFont('cn', UI_THEME.size.panel, true),
                color: UI_THEME.color.gold, stroke: false, baseline: 'middle',
            });
            const soundText = (typeof AUDIO_CONFIG !== 'undefined' && AUDIO_CONFIG.enabled) ? T('sound.on') : T('sound.off');
            const rows = [
                { text: T('home.sound', soundText), sel: this._homeCursor === 0 },
                { text: T('home.keysEntry'), sel: this._homeCursor === 1 },
            ];
            rows.forEach((r, i) => {
                drawOutlinedText(ctx, (r.sel ? '▶ ' : '') + r.text, CANVAS_WIDTH / 2, 250 + i * 84, {
                    size: UI_THEME.size.panel, bold: r.sel, font: uiFontAuto(r.text, UI_THEME.size.panel, r.sel),
                    color: r.sel ? UI_THEME.color.gold : UI_THEME.color.option, stroke: false, baseline: 'middle',
                });
            });
            drawOutlinedText(ctx, T('home.hintSettings'), CANVAS_WIDTH / 2, 500, {
                size: UI_THEME.size.body, font: uiFont('cn', UI_THEME.size.body),
                color: UI_THEME.color.dim, stroke: false, baseline: 'middle',
            });
            ctx.restore();
            return;
        }

        // 标题（★ GO PIG I ★ 霓虹往返滚动：红圈范围内弹球式往返，三层光晕 + 灯管闪烁）
        // 滚动范围（红圈标定，画布坐标）：x[227..810]
        const title = T('home.title');
        const star = '★';
        const t = performance.now();
        ctx.save();
        ctx.font = uiFont('pixel', 48);
        const tw = ctx.measureText(title).width;
        ctx.font = uiFont('cn', 40);
        const sw = ctx.measureText(star).width;
        const gap = 36;                                                       // 星星与名称间距
        const trackW = sw + gap + tw + gap + sw;
        const bandL = 227, bandR = 810, period = 6000;                        // 红圈范围 / 往返周期
        const travel = Math.max(0, bandR - bandL - trackW);
        const tri = Math.abs(((t % period) / period) * 2 - 1);                // 0→1→0 三角波（弹球式往返）
        const x0 = bandL + tri * travel;                                      // 轨道左缘
        const midY = 245;                                                     // 标题垂直居中（内容块整体下移平衡布局）
        const flicker = 0.86 + 0.14 * Math.sin(t / 90) * Math.sin(t / 23);    // 灯管轻微闪烁
        ctx.globalAlpha = flicker;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        const drawSeg = (txt, x, f) => {
            ctx.font = f;
            ctx.shadowColor = UI_THEME.color.gold;
            ctx.shadowBlur = 34;                                              // 远场环境光
            ctx.fillStyle = 'rgba(255, 200, 40, 0.35)';
            ctx.fillText(txt, x, midY);
            ctx.shadowBlur = 18;                                              // 中层光晕
            ctx.fillStyle = 'rgba(255, 215, 0, 0.75)';
            ctx.fillText(txt, x, midY);
            ctx.shadowBlur = 6;                                               // 内芯亮字
            ctx.fillStyle = '#ffe98a';
            ctx.fillText(txt, x, midY);
        };
        drawSeg(star, x0, uiFont('cn', 40));
        drawSeg(title, x0 + sw + gap, uiFont('pixel', 48));
        drawSeg(star, x0 + sw + gap + tw + gap, uiFont('cn', 40));
        ctx.restore();

        // 选项区（标题下方：三行选项，无边框——bx/by 仅作行定位基准）
        const items = this._homeItems();
        const rowH = 68, boxW = 620, boxH = 40 + items.length * rowH + 10;
        const bx = (CANVAS_WIDTH - boxW) / 2, by = 425;   // 选项区随标题下移，整体在画布内垂直居中
        const blinkOn = Math.sin(performance.now() / 180) > -0.3;   // ▶ 闪烁（与关卡选择同款节奏）
        const textX = CANVAS_WIDTH / 2 - 60;   // 未选中行左对齐基准（块体位置不变）
        for (let i = 0; i < items.length; i++) {
            const it = items[i];
            const sel = i === this._homeCursor;
            const iy = by + 40 + i * rowH;
            const text = T(it.key);
            const font = uiFontAuto(text, 30, sel);
            // 选中行：文字"后退"到闪烁箭头右侧（需求保留）；未选中行统一左对齐基准
            ctx.save();
            ctx.font = font;
            const pw = sel ? ctx.measureText('▶ ').width : 0;
            ctx.restore();
            if (sel && blinkOn) {
                drawOutlinedText(ctx, '▶', textX, iy, {
                    size: 30, font, color: UI_THEME.color.gold,
                    stroke: false, align: 'left', baseline: 'middle',
                });
            }
            drawOutlinedText(ctx, text, textX + pw, iy, {
                size: 30, bold: sel, font,
                color: !it.enabled ? UI_THEME.color.dim : (sel ? UI_THEME.color.gold : UI_THEME.color.option),
                stroke: false, align: 'left', baseline: 'middle',
            });
        }

        ctx.restore();
    }

    homeKeyDown(code) {
        // 操作说明子页：任意确认/返回键 → 回设置页（下行返回音）
        if (this._homePage === 'keys') {
            if (code === 'Escape' || code === 'Enter' || code === 'Space') {
                if (typeof Sfx !== 'undefined') Sfx.play('flipBack');
                this._homePage = 'settings';
            }
            return;
        }
        // 设置页：↑↓ 两项选择 / Enter 确认（音效切换·打开操作说明）/ Esc 返回标题页
        if (this._homePage === 'settings') {
            if (code === 'Escape') {
                if (typeof Sfx !== 'undefined') Sfx.play('flipBack');
                this._homeCloseSettings();
                return;
            }
            if (code === 'ArrowUp' || code === 'ArrowDown' || code === 'KeyW' || code === 'KeyS') {
                this._homeCursor = (this._homeCursor + 1) % 2;
                if (typeof Sfx !== 'undefined') Sfx.play('menu');
            } else if (code === 'Enter' || code === 'Space') {
                if (typeof Sfx !== 'undefined') Sfx.play('confirm');
                if (this._homeCursor === 0) {
                    if (typeof AUDIO_CONFIG !== 'undefined') AUDIO_CONFIG.enabled = !AUDIO_CONFIG.enabled;
                } else {
                    this._homePage = 'keys';
                }
            }
            return;
        }
        const avail = this._homeItems().map(it => it.enabled);
        const step = (dir) => {
            for (let i = 0; i < avail.length; i++) {
                this._homeCursor = (this._homeCursor + dir + avail.length) % avail.length;
                if (avail[this._homeCursor]) {
                    if (typeof Sfx !== 'undefined') Sfx.play('menu');   // [C] 光标移动：电玩短哔
                    return;
                }
            }
        };
        switch (code) {
            case 'ArrowUp': case 'KeyW': step(-1); break;
            case 'ArrowDown': case 'KeyS': step(1); break;
            case 'Enter': case 'Space': this._homeConfirm(); break;
        }
    }

    _homeConfirm() {
        const items = this._homeItems();
        const cur = items[this._homeCursor];
        if (!cur || !cur.enabled) return;
        if (typeof Sfx !== 'undefined') Sfx.play('confirm');   // [C] 确认：电玩上扬音
        if (cur.act === 'start') {
            // 开始游戏 → 关卡选择（光标落在最近游玩的关卡，并翻到其所在页——否则光标卡不在显示页，整页无选中框）
            this.mode = 'menu';
            this._homePage = 'main';
            this.menuCursor = (this._lastLevel >= 0 && this._lastLevel <= this.unlockedIndex) ? this._lastLevel : 0;
            this._menuPage = Math.floor(this.menuCursor / MENU_PER_PAGE);
        } else if (cur.act === 'continue') {
            // 继续游戏 → 直接进入上次退出时的回合
            this.loadLevel(this._lastLevel);
        } else {
            this._homeCursor = 0;             // 设置页光标复位（0 音效 / 1 操作说明）
            this._homePage = 'settings';
        }
    }

    // 关闭设置返回主菜单项：光标复位到"设置"条目
    _homeCloseSettings() {
        this._homePage = 'main';
        this._homeCursor = 2;
    }

    // 菜单按键处理（导航自动跳过隐藏卡片）
    menuKeyDown(code) {
        if (code === 'Escape') { this.mode = 'home'; this._homePage = 'main'; return; }   // 关卡选择 → 返回标题页
        const cols = 4;
        switch (code) {
            case 'ArrowLeft': case 'KeyA':
                this._menuStep(-1);
                break;
            case 'ArrowRight': case 'KeyD':
                this._menuStep(1);
                break;
            case 'ArrowUp': case 'KeyW':
                this._menuStep(-cols);
                break;
            case 'ArrowDown': case 'KeyS':
                this._menuStep(cols);
                break;
            case 'Backquote':
                // 隐藏入口：` 键呼出/关闭测试地图卡片（上线后开发者专用）
                this._testMapVisible = !this._testMapVisible;
                if (!this._testMapVisible && this.menuCursor === LEVELS.length) this._menuStep(-1);
                console.log(`[Menu] 测试地图入口 ${this._testMapVisible ? '已呼出' : '已隐藏'}`);
                break;
            case 'Enter': case 'Space': case 'KeyJ':
                if (typeof Sfx !== 'undefined') Sfx.play('confirm');   // [C] 确认音效
                if (this.menuCursor === LEVELS.length && this._testMapVisible) {
                    console.log('[Menu] 选择测试地图');
                    this._startTestMap();
                } else if (this.menuCursor < LEVELS.length && this._menuCardVisible(this.menuCursor) &&
                           this.menuCursor <= this.unlockedIndex) {
                    console.log(`[Menu] 选择关卡: ${LEVELS[this.menuCursor].name}`);
                    this.loadLevel(this.menuCursor);
                } else {
                    console.log('[Menu] 关卡未解锁');
                }
                break;
        }
    }
}

// ============================================
// 启动游戏
// ============================================
let game;  // 全局引用，供 input.js 重启用
window.addEventListener('load', function() {
    console.log('[Game] 页面加载完成 → 首次启动');
    game = new Game();
    game.start();
});