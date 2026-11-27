// ============================================================
// touch_ui.js — 画布触控按钮层（手机端预留接口）
// ============================================================
// 【定位】Canvas 内的可点按按钮：绘制 + 命中检测 + 回调，一套代码同时服务
//   鼠标（PC 点击）与触屏（手机点按，mousedown 由触屏事件模拟）。
//   键盘快捷键仍由 input.js 承担（PC 友好）——按钮标签内注明对应按键。
//
// 【用法】
//   render() 帧首：TouchUI.beginFrame()          // 清空上一帧命中区（防残帧误触）
//   绘制阶段：TouchUI.button(ctx, { x, y, w, h, label, onTap, kind })
//             kind: 'primary'(金框金字) | 'normal'(面板底青描边) | 'danger'(红)
//   点击：Game 构造器把 canvas mousedown 换算成画布坐标后调 TouchUI.handleTap(px, py)，
//         命中即回调 onTap（后注册的按钮优先——上层覆盖下层）。
//
// 【手机端】PlatformEnv.isMobile() 为 true 的宿主无键盘——按钮就是唯一操作入口；
//   各平台适配器（微信/抖音）接入时触控事件同样走 mousedown 模拟，无需改动本层。
// ============================================================

const TouchUI = {
    _zones: [],   // 当前帧的命中区 [{ x, y, w, h, onTap }]

    // 帧首清空命中区（每帧 render 开始时调用）
    beginFrame() {
        this._zones = [];
    },

    // 注册并绘制一个按钮
    button(ctx, opts) {
        const { x, y, w, h, label, onTap, kind = 'normal' } = opts;
        this._zones.push({ x, y, w, h, onTap });

        const styles = {
            primary: { bg: '#1e2c55', line: UI_THEME.color.gold, text: UI_THEME.color.gold },
            normal:  { bg: UI_THEME.color.panelBg, line: UI_THEME.color.panelLine, text: UI_THEME.color.white },
            danger:  { bg: '#2c1420', line: UI_THEME.color.danger, text: UI_THEME.color.danger },
        };
        const st = styles[kind] || styles.normal;

        ctx.save();
        ctx.fillStyle = st.bg;
        ctx.strokeStyle = st.line;
        ctx.lineWidth = 2;
        ctx.fillRect(x, y, w, h);
        ctx.strokeRect(x, y, w, h);
        drawOutlinedText(ctx, label, x + w / 2, y + h / 2, {
            size: UI_THEME.size.body, font: uiFontAuto(label, UI_THEME.size.body, kind === 'primary'),
            color: st.text, stroke: false, baseline: 'middle',
        });
        ctx.restore();
    },

    // 点击命中检测：命中返回 true 并触发回调（后注册优先 = 上层按钮优先）
    handleTap(px, py) {
        for (let i = this._zones.length - 1; i >= 0; i--) {
            const z = this._zones[i];
            if (px >= z.x && px <= z.x + z.w && py >= z.y && py <= z.y + z.h) {
                z.onTap();
                return true;
            }
        }
        return false;
    },
};

globalThis.TouchUI = TouchUI;
