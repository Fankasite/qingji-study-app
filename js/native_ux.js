/**
 * 原生安卓手感增强模块 (v2.2)
 * - 沉浸式状态栏同步（白底黑字 / 深色模式黑底白字，告别顶部生硬黑条）
 * - 轻柔触觉微震动反馈（Haptics，支持在「我的」开关）
 * - 拦截安卓物理/侧滑返回键（弹窗优先关闭 → 子页面保存进度返回 → 首页连按两次退出）
 * - 水平左右手势滑动切换上/下一题（自动避开横向滚动胶囊与长公式区域）
 */

let hapticsEnabled = true;

export function setHapticsEnabled(flag) {
  hapticsEnabled = flag !== false;
}

/** 同步安卓状态栏配色与图标亮暗 */
export async function syncNativeStatusBar(isDark) {
  const StatusBar = window.Capacitor?.Plugins?.StatusBar;
  if (!StatusBar) return;
  try {
    await StatusBar.setOverlaysWebView({ overlay: false });
    await StatusBar.setBackgroundColor({ color: isDark ? '#1E293B' : '#FFFFFF' });
    // Capacitor StatusBar: Style.Light = 深色文字图标（浅色背景用）；Style.Dark = 浅色文字图标（深色背景用）
    await StatusBar.setStyle({ style: isDark ? 'DARK' : 'LIGHT' });
  } catch {
    // 非原生或低版本系统静默忽略
  }
}

/** 轻柔触觉反馈：'light' | 'medium' | 'success' | 'error' */
export async function hapticTap(kind = 'light') {
  if (!hapticsEnabled) return;
  const Haptics = window.Capacitor?.Plugins?.Haptics;
  if (Haptics) {
    try {
      if (kind === 'success') {
        await Haptics.notification({ type: 'SUCCESS' });
      } else if (kind === 'error') {
        await Haptics.notification({ type: 'ERROR' });
      } else {
        await Haptics.impact({ style: kind === 'medium' ? 'MEDIUM' : 'LIGHT' });
      }
      return;
    } catch {
      // fall through
    }
  }
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate(kind === 'error' ? [18, 30, 18] : 10);
    } catch {}
  }
}

/** 注册安卓原生侧滑 / 返回键接管逻辑 */
export function registerAndroidBackHandler(handler) {
  const CapApp = window.Capacitor?.Plugins?.App;
  if (!CapApp || typeof CapApp.addListener !== 'function') return;
  try {
    CapApp.addListener('backButton', () => {
      const handled = handler();
      if (!handled && typeof CapApp.exitApp === 'function') {
        CapApp.exitApp();
      }
    });
  } catch {
    // ignore in browser
  }
}

/** 为刷题页/知识卡页绑定丝滑的左右手势滑动切换 */
export function bindHorizontalSwipe(el, { onSwipeLeft, onSwipeRight } = {}) {
  if (!el) return;
  let startX = 0;
  let startY = 0;
  let ignore = false;

  el.addEventListener(
    'touchstart',
    e => {
      if (e.touches.length !== 1) { ignore = true; return; }
      const target = e.target;
      // 如果手指落在横向滚动题号条、宽公式或输入框上，不触发切题手势
      if (target && target.closest('.q-pills-scroll, .katex-display, input, textarea, select')) {
        ignore = true;
        return;
      }
      ignore = false;
      startX = e.touches[0].clientX;
      startY = e.touches[0].clientY;
    },
    { passive: true }
  );

  el.addEventListener(
    'touchend',
    e => {
      if (ignore || e.changedTouches.length !== 1) return;
      const dx = e.changedTouches[0].clientX - startX;
      const dy = e.changedTouches[0].clientY - startY;
      // 必须明显是横向滑动（水平位移 >= 64px 且远大于垂直位移）
      if (Math.abs(dx) >= 64 && Math.abs(dx) > Math.abs(dy) * 1.45) {
        if (dx < 0 && onSwipeLeft) onSwipeLeft();
        else if (dx > 0 && onSwipeRight) onSwipeRight();
      }
    },
    { passive: true }
  );
}
