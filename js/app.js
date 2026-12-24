/**
 * 「轻记复习」极简手机端全专业复习助手主逻辑
 * - 严格分科独立，支持任意大学课程一键导入、切换与双重确认删除
 * - 支持方案一零费用（豆包/DeepSeek 文稿直导）与方案二 AI 全自动（原图识图 + 官方联网搜真题）
 * - 内置复习资料、3D 分组知识卡、五大专项刷题、整卷模拟考、收藏夹、搜题与 AI 老师追问
 */

import {
  extractFilesBatch,
  readImageFileAsDataUrl,
  renderPdfPagesAsOriginalImages,
  parseFullImportPackage,
  parseStructuredFileOffline,
  truncateOption,
  AI_EXPORT_PROMPT,
  AI_PROMPT_COURSEWARE,
  AI_PROMPT_PAST_EXAM,
  AI_PROMPT_IMAGE_NOTES,
  AI_PROMPT_WEB_EXPANDED
} from './parser.js';

import {
  StudyStore,
  reviewCardSRS,
  isCardDue,
  isCardMastered,
  formatNextInterval
} from './srs.js';

import { DIAGRAMS } from './diagrams.js';
import { AI_PROVIDERS, estimateImportCost, runSmartImportPipeline, generateUniversityExpandedBank } from './ai_generator.js';
import { openNotesSheet, openFlashcardSession } from './notes_flashcards.js';
import { openExamConfigSheet, getSavedExamForDeck } from './exam.js';
import { renderMathIn, exportOrShareFile } from './utils_export.js';
import { ICONS, buildProgressRingSvg } from './icons.js';
import { syncNativeStatusBar, hapticTap, setHapticsEnabled, registerAndroidBackHandler, bindHorizontalSwipe } from './native_ux.js';
import { openAiTutorModal } from './ai_tutor.js';
import { saveImageAsset, listDeckImages, deleteDeckImages, openImageLightbox, hydrateMediaContainers } from './media_store.js';
import { generateQrSvg } from './qrcode_gen.js';

const APP_VERSION = '2.3.6';
const APP_BUILD = 17;
const FEEDBACK_EMAIL = '3154474779@qq.com';
const GITHUB_REPO_URL = 'https://github.com/Fankasite/qingji-study-app';
const DIRECT_APK_URL = 'https://fankasite.github.io/qingji-study-app/downloads/qingji-study-app.apk';
const SAVED_SESSIONS_KEY = 'qingji_saved_sessions_v1';
const SEEN_CHANGELOG_KEY = 'qingji_seen_changelog_build';

const CHANGELOG_HISTORY = [
  {
    version: '2.3.6',
    build: 17,
    date: '2026-12-24',
    items: [
      '彻底根治理工科公式课程（如含 \\frac、\\varphi、\\omega、\\kappa、\\( ... \\) 等 LaTeX 公式）在全量拆卡/出题时的「Bad escaped character in JSON」报错：新增智能 LaTeX 反斜杠自动修复 + 尾部截断抢救机制',
      '全量重拆与导入升级「3 路并行提速 + 单段自动重试与容错」：20 多段超长复习资料拆解速度提升约 3 倍，且绝不会再因某一段偶发格式异常中断整门课的拆解进度'
    ]
  },
  {
    version: '2.3.5',
    build: 16,
    date: '2026-12-24',
    items: [
      '彻底重构「知识卡」为全书 100% 原子化全覆盖拆解：修复旧版复习资料只截取前两段、只出 5~8 张卡的问题，现逐章逐段把全部概念、定义、1/2/3/4 分点列举、公式与对比完整拆卡（背面支持清晰序号分条排版 + 重点高亮）',
      '知识卡大厅新增「按章节顺序 / 打乱全书背诵」一键洗牌切换，打破按 PDF 位置死记的假象，真正独立强化记忆',
      '老课程免重导福利：在「背知识卡」分组大厅新增「从本课复习资料全量重拆知识卡」按钮，直接基于已存讲义一键补齐全书知识卡（完整保留原有题库与错题本）',
      '升级四大专项出题为「多维度一鱼多吃强化记忆」模式（同步升级豆包零费用提示词）：围绕全量必背考点从单/多选、填空、判断改错、分析论述多角度反复巩固，真实考卷题型继续在「整卷模拟考」中自由自定义'
    ]
  },
  {
    version: '2.3.4',
    build: 15,
    date: '2026-12-23',
    items: [
      '全新安卓平板（小米平板 / 华为平板等）横竖屏自适应大屏布局：彻底消除横屏左右黑框与大留白，横屏自动 4 列展示四大专项、3 列展示知识卡分组，刷题与讲义按黄金阅读宽度居中舒展排版（仅支持安卓手机与安卓平板，暂不支持苹果 iOS）'
    ]
  },
  {
    version: '2.3.3',
    build: 14,
    date: '2026-12-23',
    items: [
      '在分享弹窗、分享文案、使用声明与「我的」页面中醒目标注：目前仅支持 Android（安卓）手机使用，暂不支持苹果 iOS，避免分享给苹果手机同学时白跑一趟'
    ]
  },
  {
    version: '2.3.2',
    build: 13,
    date: '2026-12-22',
    items: [
      '新增「分享轻记复习给同学」三合一弹窗（在「我的」顶部或推荐卡片打开）：支持一键调起安卓系统原生分享发微信/QQ、一键复制推荐文案或直连链接、以及离线生成高清扫码下载二维码（图书馆/宿舍面对面扫码即下，绝不含个人课程与隐私数据）'
    ]
  },
  {
    version: '2.3.1',
    build: 12,
    date: '2026-12-22',
    items: [
      '修复 DeepSeek V4.1 Flash（deepseek-flash）与硅基流动的原生多模态识图支持：可直接识别自动提取的高清 PDF 页图与 PPT 流程图（按官方每图封顶 384 Tokens 校准费用预估）',
      '全面校准 5 大平台（DeepSeek / 智谱 / Gemini / GPT-6 / 硅基流动）官网最新定价与能力标注，明示 Gemini 联网搜索仅付费层可用',
      '「切换课程」新增「管理 / 删除」开关与防误删双重确认弹窗：支持安全删除已考完课程并同步清理本地原图库与断点进度',
      '纯净通用版上线：彻底移除早期个人课程内置题库，新安装仅带 4 题通用上手演示课（你手机原有的课程、进度与 API Key 100% 完整保留）'
    ]
  },
  {
    version: '2.3.0',
    build: 11,
    date: '2026-12-22',
    items: [
      '自动原画质提取课件图片：导入 .pptx / .docx 自动无损抠出课件原图（智能过滤重复校徽）；导入多图/扫描版 .pdf 支持一键 2x 高清提取页图，告别手动逐页截屏',
      '题目与复习资料支持「原图配图」：支持零压缩上传相册截图或直接选用本课 PPT/PDF 原图，点击支持 1x / 2x / 3x 全屏高清放大查看小字公式',
      '「追问 AI 老师」零费用升级：未填 API Key 也能用，点击快捷追问或输入疑问即可一键复制完整题目上下文提示词，粘贴给豆包 / 免费 DeepSeek 秒得老师解答',
      '导入页新增已选文件清单：支持单个 × 删除、一键清空与重复文件自动去重',
      '彻底透明计费 + 官方联网搜名校真题：「名校拓展」与「🌐 DeepSeek/Gemini 官方联网搜真题」均默认关闭，显式标注收费/免费与实时预估 Token/人民币费用，并附零费用豆包联网搜题提示词'
    ]
  },
  {
    version: '2.2.1',
    build: 10,
    date: '2026-12-22',
    items: [
      '全新「APP 内直连热更新」：日常更新无需开梯子、无需跳浏览器、无需反复点系统安装，在 APP 内 1 秒下完约 150 KB 增量包后自动重启进入最新版（自带防白屏自动回滚保护）',
      '大版本新增「APP 内原生安装包下载」：带实时进度条，下载完直接拉起安卓系统覆盖安装，彻底告别浏览器卡死',
      '安装包默认切换至国内可直连的官方 GitHub Pages 高速直链，没梯子的同学也能顺畅下载与更新'
    ]
  },
  {
    version: '2.2.0',
    build: 9,
    date: '2026-12-22',
    items: [
      '背知识卡升级「按组背诵」：可自由定义每组张数（如 15 张一组），分组大厅收录已完成/进行中组，每组背完可选「继续下一组」或「复习本组」',
      '首页「今日已刷 ›」变为可点入口：随时回看今天与历史刷过的全部题目与老师解析，支持一键重刷今日题与查看模拟考成绩记录',
      '新增参考粉笔/考试宝的「★ 收藏夹」与「课程内关键词搜题」，以及解析底部「追问 AI 老师」多轮答疑抽屉（支持原生公式）',
      '方案一（无 API 豆包法）支持直接导入豆包生成的 Word (.docx) / .md / .pdf 文稿文件，1 秒解析入库免复制',
      '视觉美感与原生手感升级：沉浸式状态栏、统一极简 SVG 图标、四大专项淡雅微色块、接管安卓侧滑返回防误退、左右滑切题与轻柔震动反馈'
    ]
  },
  {
    version: '2.1.0',
    build: 8,
    date: '2026-12-22',
    items: [
      '知识卡升级「3D 对折纸卡」翻转展开动画：点卡片沿中间折痕流畅展开背面答案，再次轻点可重新折起自测',
      '内置离线 KaTeX 公式渲染引擎：所有复习资料、知识卡、刷题与模拟考里的数学公式自动渲染为高清印刷体公式（同时修复 #### 标题显示）',
      '新增「名校拓展」全自动生成：AI 导入新课程时自动附带生成国内名校期末拓展真题，已有课程名校拓展为 0 时也可在首页一键补齐',
      '导入页「复习资料」标为「★推荐」默认模式，优先推荐用外部 Agent（如 Antigravity）汇总完再导入',
      '彻底修复手机导出找不到文件的问题：支持直接导出真 Word (.docx) 与可打印 PDF，自动保存至「Documents/轻记复习/」并唤起安卓原生分享（可直接用 WPS 打开或发微信/QQ）',
      'API Key 升级独立持久存储并支持输入即保存，后续覆盖更新永久继承不丢失；启动更新日志弹窗仅展示最新一版'
    ]
  },
  {
    version: '2.0.1',
    build: 7,
    date: '2026-12-21',
    items: [
      '新增「版本更新日志」弹窗：每次升级后首次打开自动告知本次更新亮点，也可在「我的 → 更新日志」随时查看历次更新清单'
    ]
  },
  {
    version: '2.0.0',
    build: 6,
    date: '2026-12-21',
    items: [
      '新增独立保存的「复习资料」（电子讲义，支持章节阅读、复制与导出 .md）',
      '新增「背知识卡」每日翻卡打卡模块（先背再做题，艾宾浩斯自动调度）',
      '新增全自定义「整卷模拟考试」：满分（100/60/任意）、四大题型自由开关与题量配分、自动均分、限时/不限时、答题卡、断点续考与错题一键入库',
      '导入页升级三模式：支持多选 .pptx 课件先总结再出题、老师试卷原题提取+补解析、默认原图高清识图（兼顾豆包零费用提示词与老版 .ppt 转换弹窗）',
      '「我的」新增意见反馈（直发邮箱 3154474779@qq.com / GitHub Issues / 一键复制）、一键清空本机 Key 与 GitHub 点星入口'
    ]
  },
  {
    version: '1.3.2',
    build: 5,
    date: '2026-12-20',
    items: [
      '锁定固定 30 年安卓签名证书并加入云端签名自动校验，彻底解决覆盖更新报错 (-7)',
      '新增打开 APP 时的「复习参考与使用声明」弹窗'
    ]
  },
  {
    version: '1.3.0',
    build: 3,
    date: '2026-12-20',
    items: [
      '刷题新增顶部「上题 / 题号胶囊 / 下题」导航条，随时往前翻看已做题目与老师解析',
      '新增刷题进度自动保存与断点续刷（中途退出再进可选「继续上次进度」或「重新开始」）',
      '全平台 AI 默认模型升级至最新稳定版（DeepSeek V4.1 Flash / GPT-6 Luna / Gemini 4 Hydrogen / GLM-4.7-Flash）'
    ]
  }
];
const VERSION_CHECK_ENDPOINTS = [
  'https://fankasite.github.io/qingji-study-app/version.json',
  'https://raw.githubusercontent.com/Fankasite/qingji-study-app/main/version.json'
];

class FlashStudyApp {
  constructor() {
    this.store = new StudyStore();
    this.currentTab = 'decks';
    this.sourceFilter = 'all'; // 'all' | 'mine' | 'expanded'
    this.mistakeTab = 'mistakes'; // 'mistakes' | 'starred'
    this.mistakeFilter = 'current'; // 'current' | 'all'
    this.session = null;
    this.toastTimer = null;
    this.disclaimerOpen = false;
    this.pendingUpdate = null;
    this.lastBackPressTs = 0;

    this.dom = {
      appShell: document.getElementById('app-shell'),
      topTitle: document.getElementById('top-title'),
      topRight: document.getElementById('top-right'),
      mainView: document.getElementById('main-view'),
      tabBar: document.getElementById('tab-bar'),
      mistakeDot: document.getElementById('mistake-dot'),
      sheetOverlay: document.getElementById('sheet-overlay'),
      toast: document.getElementById('toast')
    };

    setHapticsEnabled(this.store.data.settings.haptics !== false);
    this.applyTheme();
    this.bindTabs();
    this.render();
    this.registerPWA();
    this.confirmNativeOtaBundle();
    this.setupAndroidBackButton();
    // 每次打开 APP 弹出学习参考与免责声明
    this.openDisclaimerModal();
    // 启动后静默检测一次新版本（断网无任何打扰，有新版则待声明关闭后弹窗提醒一键覆盖安装）
    setTimeout(() => this.checkForUpdates(true), 1600);
  }

  setupAndroidBackButton() {
    registerAndroidBackHandler(() => {
      // 0. 若有全屏图片放大器打开，优先关闭
      const lb = document.querySelector('.img-lightbox-backdrop');
      if (lb) { lb.remove(); return true; }
      // 1. 若有居中弹窗/底部抽屉打开，先关闭最上层弹窗
      const overlays = this.dom.appShell.querySelectorAll('.guide-backdrop, .picker-backdrop');
      if (overlays.length > 0) {
        const top = overlays[overlays.length - 1];
        if (top.classList.contains('disclaimer-backdrop')) {
          this.disclaimerOpen = false;
        }
        top.remove();
        return true;
      }
      // 2. 若在全屏子页面（刷题/模考/知识卡/导入/看资料），优先触发其返回按钮以保存进度
      if (!this.dom.sheetOverlay.classList.contains('hidden')) {
        const backBtn = this.dom.sheetOverlay.querySelector(
          '#st-back, #ex-pause-back, #fc-back, #fcg-back, #nr-back, #nt-back, #imp-back, #ex-cfg-back, #md-back, #dm-back, #hs-back, #sr-back, #st-close, #fc-close, #er-home'
        );
        if (backBtn) backBtn.click();
        else { this.closeSheet(); this.render(); }
        return true;
      }
      // 3. 若在「错题本」或「我的」，先回到首页「课程」
      if (this.currentTab !== 'decks') {
        this.currentTab = 'decks';
        this.dom.tabBar.querySelectorAll('.tab-item').forEach(b => b.classList.toggle('active', b.dataset.tab === 'decks'));
        this.render();
        return true;
      }
      // 4. 在首页连按两次返回才退出，防误触
      const now = Date.now();
      if (now - this.lastBackPressTs < 2000) return false;
      this.lastBackPressTs = now;
      this.showToast('再返回一次退出轻记复习');
      return true;
    });
  }

  openDisclaimerModal() {
    const existing = this.dom.appShell.querySelector('.disclaimer-backdrop');
    if (existing) existing.remove();
    this.disclaimerOpen = true;

    const backdrop = document.createElement('div');
    backdrop.className = 'guide-backdrop disclaimer-backdrop';
    backdrop.innerHTML = `
      <div class="guide-modal">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <strong style="font-size:16px;">复习参考与使用声明</strong>
        </div>
        <div class="guide-method-card highlight">
          <span class="guide-tag">请务必先阅读</span>
          <div class="guide-steps" style="line-height:1.7;">
            1. <strong>仅供复习参考</strong>：本 APP 仅用于辅助碎片化刷题、加深核心知识记忆点，<strong>请勿将其完全当作应付考试的绝对或唯一手段</strong>。<br/>
            2. <strong>务必结合本校资料</strong>：复习时请一定要结合<strong>你自己的课堂笔记、教材以及本校任课老师发放的复习资料 / PPT</strong> 共同学习，切勿单独只看本 APP 内的题目。<br/>
            3. <strong>以教材与老师为准</strong>：内置题库及 AI 生成的解析仅供参考，如与课本定义、公式符号或任课老师要求存在差异，请一律以教材和本校老师讲解为准。<br/>
            4. <strong>平台说明</strong>：本 APP 目前<strong>仅支持 Android（安卓手机 / 安卓平板横竖屏自适应）</strong>，暂不支持苹果 iOS。
          </div>
        </div>
        <button class="btn btn-primary btn-block" id="disc-ok">我已知晓，开始复习</button>
      </div>
    `;
    this.dom.appShell.appendChild(backdrop);

    backdrop.querySelector('#disc-ok').onclick = () => {
      this.disclaimerOpen = false;
      backdrop.remove();
      if (this.pendingUpdate) {
        const upd = this.pendingUpdate;
        this.pendingUpdate = null;
        this.openUpdateModal(upd);
      } else {
        const seenBuild = Number(localStorage.getItem(SEEN_CHANGELOG_KEY) || 0);
        if (seenBuild < APP_BUILD) {
          this.openChangelogModal(true);
        }
      }
    };
  }

  openChangelogModal(onlyLatest = false) {
    const existing = this.dom.appShell.querySelector('.changelog-backdrop');
    if (existing) existing.remove();

    const list = onlyLatest ? CHANGELOG_HISTORY.slice(0, 1) : CHANGELOG_HISTORY;
    const cardsHtml = list
      .map(
        (rel, idx) => `
        <div class="guide-method-card ${idx === 0 ? 'highlight' : ''}">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <span class="guide-tag ${idx === 0 ? '' : 'green'}">v${escapeHtml(rel.version)}${idx === 0 ? ' · 当前最新' : ''}</span>
            <span style="font-size:11.5px;color:var(--text-sub);">${escapeHtml(rel.date)}</span>
          </div>
          <div class="guide-steps">
            ${rel.items.map(it => `• ${escapeHtml(it)}`).join('<br/>')}
          </div>
        </div>
      `
      )
      .join('');

    const backdrop = document.createElement('div');
    backdrop.className = 'guide-backdrop changelog-backdrop';
    backdrop.innerHTML = `
      <div class="guide-modal">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <strong style="font-size:16px;">${onlyLatest ? `🎉 已更新至 v${APP_VERSION}` : '版本更新清单'}</strong>
          <button class="icon-btn" id="cl-close">关闭</button>
        </div>
        <div style="font-size:12.5px;color:var(--text-sub);line-height:1.5;">
          ${onlyLatest ? '以下为最近版本的核心新增与优化内容（之后可在「我的 → 更新日志」随时回顾）：' : '以下为「轻记复习」历次版本更新记录：'}
        </div>
        ${cardsHtml}
        <button class="btn btn-primary btn-block" id="cl-ok">知道了，开始学习</button>
      </div>
    `;
    this.dom.appShell.appendChild(backdrop);

    const close = () => {
      localStorage.setItem(SEEN_CHANGELOG_KEY, String(APP_BUILD));
      backdrop.remove();
    };
    backdrop.addEventListener('click', e => { if (e.target === backdrop) close(); });
    backdrop.querySelector('#cl-close').onclick = close;
    backdrop.querySelector('#cl-ok').onclick = close;
  }

  async checkForUpdates(silent = false) {
    if (!silent) this.showToast('正在检查新版本...');
    let remote = null;
    for (const base of VERSION_CHECK_ENDPOINTS) {
      try {
        const res = await fetch(`${base}?t=${Date.now()}`, { cache: 'no-store' });
        if (res.ok) {
          const data = await res.json();
          if (data && typeof data.build === 'number') {
            remote = data;
            break;
          }
        }
      } catch {
        // 尝试下一个更新源
      }
    }

    if (!remote) {
      if (!silent) this.showToast('暂未连接到更新服务器（离线不影响正常刷题）');
      return;
    }

    if (remote.build > APP_BUILD) {
      const skipped = Number(localStorage.getItem('qingji_skipped_build') || 0);
      if (silent && skipped === remote.build) return;
      if (this.disclaimerOpen) {
        this.pendingUpdate = remote;
      } else {
        this.openUpdateModal(remote);
      }
    } else if (!silent) {
      this.showToast(`当前已是最新版本 v${APP_VERSION}`);
    }
  }

  async confirmNativeOtaBundle() {
    const updater = window.Capacitor?.Plugins?.QingjiUpdater;
    if (!updater || typeof updater.confirmBundle !== 'function') return;
    try {
      await updater.confirmBundle();
    } catch {
      // ignore
    }
  }

  async openUpdateModal(remote) {
    const existing = this.dom.appShell.querySelector('.update-backdrop');
    if (existing) existing.remove();

    const notesList = Array.isArray(remote.notes) && remote.notes.length
      ? remote.notes.map(n => `• ${escapeHtml(n)}`).join('<br/>')
      : '• 题库与功能体验优化';
    const verParam = encodeURIComponent(remote.version || remote.build || Date.now());
    const baseApkUrl = remote.apkUrl || 'https://fankasite.github.io/qingji-study-app/downloads/qingji-study-app.apk';
    const apkUrl = `${baseApkUrl}${baseApkUrl.includes('?') ? '&' : '?'}v=${verParam}`;
    const fallbackApkUrl = remote.fallbackApkUrl || 'https://github.com/Fankasite/qingji-study-app/releases/download/apk-latest/qingji-study-app.apk';
    const baseBundleUrl = remote.webBundleUrl || '';
    const webBundleUrl = baseBundleUrl
      ? `${baseBundleUrl}${baseBundleUrl.includes('?') ? '&' : '?'}v=${verParam}`
      : '';

    const updater = window.Capacitor?.Plugins?.QingjiUpdater || null;
    let nativeInfo = null;
    if (updater && typeof updater.getUpdateInfo === 'function') {
      try {
        nativeInfo = await updater.getUpdateInfo();
      } catch {
        nativeInfo = null;
      }
    }
    const minNativeBuild = Number(remote.minNativeBuild || 0);
    const nativeCode = Number(nativeInfo?.nativeVersionCode || 0);
    const canHotOta = !!(updater && updater.applyWebBundle && webBundleUrl && nativeCode > 0 && nativeCode >= minNativeBuild);
    const canNativeApk = !!(updater && updater.downloadAndInstallApk);

    const modeBadge = canHotOta
      ? '<span class="guide-tag green">APP 内极速热更新 · 自动重启</span>'
      : canNativeApk
        ? '<span class="guide-tag">APP 内直连下载 · 免跳浏览器</span>'
        : '<span class="guide-tag">国内直连安装包 · 覆盖更新</span>';

    const tipText = canHotOta
      ? '无需跳转浏览器或重新安装，约 150 KB 增量更新，下载完成后 APP 自动重启生效，所有刷题进度与 API Key 完整保留。'
      : canNativeApk
        ? '在 APP 内直接下载国内直连安装包，完成后自动调起系统覆盖安装，不会清除你的刷题进度、错题本和 API Key。'
        : '提示：下载完成后直接点击安装包<strong>覆盖安装</strong>即可，不会清除你的刷题进度、错题本和 API Key。';

    const primaryActionHtml = canHotOta
      ? `<button class="btn btn-primary btn-block" id="upd-primary-btn">⚡ 立即应用内更新（自动重启）</button>`
      : canNativeApk
        ? `<button class="btn btn-primary btn-block" id="upd-primary-btn">立即应用内下载并更新</button>`
        : `<a class="btn btn-primary btn-block" href="${escapeHtml(apkUrl)}" target="_blank" rel="noopener" id="upd-download" style="text-decoration:none;text-align:center;">立即下载新版 APK（免梯子直连）</a>`;

    const backdrop = document.createElement('div');
    backdrop.className = 'guide-backdrop update-backdrop';
    backdrop.innerHTML = `
      <div class="guide-modal">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
          <strong style="font-size:16px;">发现新版本 v${escapeHtml(remote.version || '')}</strong>
          <button class="icon-btn" id="upd-close">关闭</button>
        </div>
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;font-size:12px;color:var(--text-sub);">
          <span>v${APP_VERSION} (Build ${APP_BUILD}) → <strong>v${escapeHtml(remote.version || '')}</strong> (Build ${remote.build})</span>
          ${modeBadge}
        </div>
        <div class="guide-method-card highlight">
          <span class="guide-tag">本次更新内容</span>
          <div class="guide-steps">${notesList}</div>
        </div>
        <div class="upd-progress-box hidden" id="upd-progress-box">
          <div style="display:flex;justify-content:space-between;align-items:center;font-size:12.5px;margin-bottom:6px;">
            <span id="upd-progress-text" style="font-weight:600;color:var(--text);">正在准备更新...</span>
            <span id="upd-progress-pct" style="font-weight:700;color:var(--primary);">0%</span>
          </div>
          <div class="upd-progress-bar"><div class="upd-progress-fill" id="upd-progress-fill" style="width:0%"></div></div>
          <div id="upd-progress-sub" style="font-size:11.5px;color:var(--text-sub);margin-top:5px;">请保持页面在前台，片刻即可完成</div>
        </div>
        <div id="upd-tip" style="font-size:12px;color:var(--text-sub);line-height:1.55;">
          ${tipText}
        </div>
        <div id="upd-actions" style="display:flex;flex-direction:column;gap:8px;">
          ${primaryActionHtml}
          <div style="display:flex;gap:8px;">
            <button class="btn btn-outline btn-sm" style="flex:1" id="upd-copy">复制直连地址</button>
            <a class="btn btn-soft btn-sm" style="flex:1;text-align:center;text-decoration:none;" href="${escapeHtml(fallbackApkUrl)}" target="_blank" rel="noopener">GitHub 备用源</a>
            <button class="btn btn-soft btn-sm" style="flex:1" id="upd-skip">暂不更新</button>
          </div>
        </div>
      </div>
    `;
    this.dom.appShell.appendChild(backdrop);

    let busy = false;
    let progressHandle = null;
    const cleanupListener = () => {
      if (progressHandle && typeof progressHandle.remove === 'function') {
        try { progressHandle.remove(); } catch {}
      }
      progressHandle = null;
    };

    const close = () => {
      if (busy) {
        this.showToast('正在下载更新，请稍候片刻');
        return;
      }
      cleanupListener();
      backdrop.remove();
    };
    backdrop.addEventListener('click', e => { if (e.target === backdrop) close(); });
    backdrop.querySelector('#upd-close').onclick = close;
    backdrop.querySelector('#upd-skip').onclick = () => {
      if (busy) return;
      localStorage.setItem('qingji_skipped_build', String(remote.build));
      close();
    };
    backdrop.querySelector('#upd-copy').onclick = async () => {
      try {
        await navigator.clipboard.writeText(apkUrl);
        this.showToast('国内直连 APK 下载地址已复制');
      } catch {
        this.showToast('复制失败，请点击主按钮或备用源下载');
      }
    };

    const primaryBtn = backdrop.querySelector('#upd-primary-btn');
    if (primaryBtn && updater) {
      const pBox = backdrop.querySelector('#upd-progress-box');
      const pText = backdrop.querySelector('#upd-progress-text');
      const pPct = backdrop.querySelector('#upd-progress-pct');
      const pFill = backdrop.querySelector('#upd-progress-fill');
      const pSub = backdrop.querySelector('#upd-progress-sub');
      const tipEl = backdrop.querySelector('#upd-tip');

      const fmtSize = bytes => {
        if (!bytes || bytes <= 0) return '';
        if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
        return `${Math.round(bytes / 1024)} KB`;
      };

      const startProgressListener = async () => {
        cleanupListener();
        if (typeof updater.addListener === 'function') {
          try {
            progressHandle = await updater.addListener('updateProgress', info => {
              const pct = Math.max(0, Math.min(100, Number(info.percent || 0)));
              pFill.style.width = `${pct}%`;
              pPct.textContent = `${pct}%`;
              if (info.message) pText.textContent = info.message;
              if (info.stage === 'downloading' && info.downloaded > 0) {
                const dl = fmtSize(info.downloaded);
                const tot = fmtSize(info.total);
                pSub.textContent = tot ? `已下载 ${dl} / ${tot}` : `已下载 ${dl}`;
              } else if (info.stage === 'restarting') {
                pSub.textContent = '马上进入新版本，请稍候...';
              }
            });
          } catch {
            // ignore
          }
        }
      };

      let waitingPermissionInstall = false;
      primaryBtn.onclick = async () => {
        if (busy) return;

        // 用户从系统「允许安装未知应用」页面返回后再次点击
        if (waitingPermissionInstall) {
          try {
            const r = await updater.installDownloadedApk();
            if (r?.status === 'installer_opened') {
              this.showToast('已打开系统安装界面，请点击「更新」');
            } else if (r?.status === 'need_permission') {
              this.showToast('请先开启「允许来自此来源的应用」开关');
            }
          } catch (err) {
            this.showToast(err?.message || '拉起安装失败，请点击备用源下载');
          }
          return;
        }

        busy = true;
        primaryBtn.disabled = true;
        pBox.classList.remove('hidden');
        pFill.style.width = '4%';
        pPct.textContent = '4%';
        pText.textContent = canHotOta ? '正在连接国内更新源...' : '正在下载新版安装包...';
        pSub.textContent = '无需离开 APP，请稍候';
        await startProgressListener();

        try {
          if (canHotOta) {
            await updater.applyWebBundle({
              url: webBundleUrl,
              build: remote.build,
              version: String(remote.version || '')
            });
            pFill.style.width = '100%';
            pPct.textContent = '100%';
            pText.textContent = '更新完成，正在自动重启...';
            // Native plugin triggers bridge.setServerBasePath() and reloads automatically
          } else {
            const res = await updater.downloadAndInstallApk({
              url: apkUrl,
              version: String(remote.version || '')
            });
            busy = false;
            primaryBtn.disabled = false;
            cleanupListener();
            if (res?.status === 'need_permission') {
              waitingPermissionInstall = true;
              pText.textContent = '安装包已就绪，需要开启一次安装权限';
              pSub.textContent = '请在刚打开的系统页面开启「允许来自此来源的应用」，再返回点下方按钮即可安装';
              primaryBtn.textContent = '已开启权限，立即覆盖安装';
              tipEl.innerHTML = '提示：首次使用 APP 内覆盖更新需在安卓系统授权一次「安装未知应用」，后续更新将直接弹出安装框。';
            } else {
              pText.textContent = '已调起系统覆盖安装';
              pSub.textContent = '请在系统弹窗中点击「更新 / 继续安装」即可完成';
              primaryBtn.textContent = '重新调起安装界面';
              waitingPermissionInstall = true;
            }
          }
        } catch (err) {
          busy = false;
          primaryBtn.disabled = false;
          cleanupListener();
          const msg = err?.message || '网络连接波动';
          pText.textContent = '本次应用内更新未成功';
          pSub.textContent = msg;
          primaryBtn.textContent = '重试应用内更新';
          tipEl.innerHTML = `遇到网络波动：可直接点击<strong>重试</strong>，或点下方「复制直连地址 / GitHub 备用源」手动下载覆盖安装。`;
          this.showToast(msg);
        }
      };
    }
  }

  registerPWA() {
    if (!('serviceWorker' in navigator)) return;
    const isNative = !!(window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform());
    if (isNative) {
      // 原生 APK 已内置离线资源；清理旧版 Service Worker 防止拦截 APP 内 OTA 热更新
      navigator.serviceWorker.getRegistrations().then(regs => {
        regs.forEach(r => r.unregister().catch(() => {}));
      }).catch(() => {});
      if (typeof caches !== 'undefined' && caches.keys) {
        caches.keys().then(keys => {
          keys.forEach(k => {
            if (k.startsWith('qingji-study-pwa')) caches.delete(k).catch(() => {});
          });
        }).catch(() => {});
      }
      return;
    }
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  applyTheme() {
    const isDark = !!this.store.data.settings.darkMode;
    document.body.classList.toggle('dark', isDark);
    syncNativeStatusBar(isDark);
  }

  showToast(msg) {
    this.dom.toast.textContent = msg;
    this.dom.toast.classList.remove('hidden');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => {
      this.dom.toast.classList.add('hidden');
    }, 2400);
  }

  bindTabs() {
    this.dom.tabBar.querySelectorAll('.tab-item').forEach(btn => {
      btn.addEventListener('click', () => {
        this.currentTab = btn.dataset.tab;
        this.dom.tabBar.querySelectorAll('.tab-item').forEach(b => b.classList.toggle('active', b === btn));
        this.render();
      });
    });
  }

  updateMistakeDot() {
    const count = this.store.getAllMistakes().length;
    this.dom.mistakeDot.textContent = count > 99 ? '99+' : String(count);
    this.dom.mistakeDot.classList.toggle('hidden', count === 0);
  }

  render() {
    this.updateMistakeDot();
    if (this.currentTab === 'decks') this.renderDecksTab();
    else if (this.currentTab === 'mistakes') this.renderMistakesTab();
    else this.renderSettingsTab();
  }

  filterBySource(cards) {
    if (this.sourceFilter === 'mine') return cards.filter(c => (c.origin || 'mine') === 'mine');
    if (this.sourceFilter === 'expanded') return cards.filter(c => c.origin === 'expanded');
    return cards;
  }

  // ==================== Tab 1：当前课程切换 + 5 大专项模块 ====================
  renderDecksTab() {
    this.dom.topTitle.textContent = '轻记复习';
    this.dom.topRight.innerHTML = `<button class="btn btn-soft btn-sm" id="btn-top-import">+ 导入题库</button>`;
    document.getElementById('btn-top-import').onclick = () => this.openImportSheet();

    const activeDeck = this.store.getActiveDeck();
    const st = this.store.data.stats;
    const batch = this.store.data.settings.batchSize || 10;

    if (!activeDeck) {
      this.dom.mainView.innerHTML = `
        <div class="card" style="padding:26px 18px;text-align:center;display:flex;flex-direction:column;align-items:center;gap:12px;">
          <div style="font-size:34px;line-height:1;">📚</div>
          <strong style="font-size:16.5px;color:var(--text);">还没有课程题库，开始导入第一门课吧！</strong>
          <div style="font-size:12.5px;color:var(--text-sub);line-height:1.65;">
            支持导入任意专业的 <strong>PPT (.pptx) / Word / PDF / 手写笔记原图 / 老师试卷</strong>；<br/>
            没有 API Key 也可走「方案一 · 豆包」零费用 1 秒导入。
          </div>
          <button class="btn btn-primary btn-block" id="btn-empty-import">+ 导入我的第一门课程</button>
        </div>
      `;
      document.getElementById('btn-empty-import').onclick = () => this.openImportSheet();
      return;
    }

    const allDeckCards = activeDeck.cards;
    const cards = this.filterBySource(allDeckCards);
    const mineCount = allDeckCards.filter(c => (c.origin || 'mine') === 'mine').length;
    const expCount = allDeckCards.filter(c => c.origin === 'expanded').length;

    const total = cards.length;
    const due = cards.filter(c => isCardDue(c)).length;
    const mastered = cards.filter(c => isCardMastered(c)).length;
    const pct = total > 0 ? Math.round((mastered / total) * 100) : 0;

    const choiceCards = cards.filter(c => c.type === 'choice' || c.type === 'multi');
    const singleCnt = cards.filter(c => c.type === 'choice').length;
    const multiCnt = cards.filter(c => c.type === 'multi').length;
    const clozeCnt = cards.filter(c => c.type === 'cloze').length;
    const judgeCnt = cards.filter(c => c.type === 'judge').length;
    const essayCnt = cards.filter(c => c.type === 'essay').length;

    const savedRandom = this.getValidSavedSession(activeDeck.id, 'random');
    const savedChoice = this.getValidSavedSession(activeDeck.id, 'choice');
    const savedCloze = this.getValidSavedSession(activeDeck.id, 'cloze');
    const savedJudge = this.getValidSavedSession(activeDeck.id, 'judge');
    const savedEssay = this.getValidSavedSession(activeDeck.id, 'essay');
    const savedExam = getSavedExamForDeck(activeDeck.id);
    const resumeTag = s => (s ? `<span class="resume-pill">上次 ${Math.min(s.index + 1, s.items.length)}/${s.items.length}</span>` : '');

    const notesCnt = Array.isArray(activeDeck.notes) ? activeDeck.notes.length : 0;
    const fcList = Array.isArray(activeDeck.flashcards) ? activeDeck.flashcards : [];
    const fcGroupSize = Math.max(5, Number(activeDeck.fcGroupSize || this.store.data.settings.dailyCardGoal || 15));
    const totalFcGroups = fcList.length > 0 ? Math.ceil(fcList.length / fcGroupSize) : 0;
    const doneFcGroups = Object.values(activeDeck.fcGroups || {}).filter(g => g?.status === 'done').length;

    this.dom.mainView.innerHTML = `
      <!-- 顶部当前课程一键切换栏 -->
      <div class="course-switcher" id="btn-switch-course">
        <div style="min-width:0;">
          <div class="course-switcher-label">当前课程（共 ${this.store.data.decks.length} 科 · 严格分科独立）</div>
          <div class="course-switcher-name">${escapeHtml(activeDeck.name)}</div>
        </div>
        <span class="course-switcher-arrow">切换 ▾</span>
      </div>

      <!-- 极简课程内搜题入口 -->
      <button class="search-bar-trigger" id="btn-course-search">
        ${ICONS.search}<span>搜索本科题目、知识卡或复习资料关键词...</span>
      </button>

      <!-- 第一层：先看讲义 + 按组背知识卡（统一图标，绝不折行） -->
      <div class="learn-dual-grid">
        <button class="learn-entry-card notes-accent" id="btn-open-notes">
          <span class="module-title"><span style="display:inline-flex;align-items:center;gap:6px;">${ICONS.book}<span>复习资料</span></span><span class="type-badge">${notesCnt} 份</span></span>
          <span class="module-sub">电子讲义 · 导 Word</span>
        </button>
        <button class="learn-entry-card fc-accent" id="btn-open-flashcards">
          <span class="module-title"><span style="display:inline-flex;align-items:center;gap:6px;">${ICONS.cards}<span>背知识卡</span></span><span class="type-badge" style="background:var(--green-soft);color:var(--green);">${doneFcGroups}/${totalFcGroups} 组</span></span>
          <span class="module-sub">${fcGroupSize}张/组 · 对折背诵</span>
        </button>
      </div>

      <!-- 题源筛选：全部 / 我的资料 / 名校拓展 -->
      <div class="mode-pills">
        <button class="mode-pill ${this.sourceFilter === 'all' ? 'active' : ''}" data-sf="all">全部 (${allDeckCards.length})</button>
        <button class="mode-pill ${this.sourceFilter === 'mine' ? 'active' : ''}" data-sf="mine">我的资料 (${mineCount})</button>
        <button class="mode-pill ${this.sourceFilter === 'expanded' ? 'active' : ''}" data-sf="expanded">名校拓展 (${expCount})</button>
      </div>

      <!-- 本科进度与刷题 / 整卷模拟考双主入口（今日已刷可点击回看历史！） -->
      <div class="card">
        <div class="summary-grid">
          <div>
            <div class="summary-num primary">${due}</div>
            <div class="summary-label">待复习</div>
          </div>
          <div>
            <div class="summary-num">${mastered}/${total}</div>
            <div class="summary-label">已掌握</div>
          </div>
          <button class="summary-clickable" id="btn-open-history" type="button">
            <div class="summary-num" style="color:var(--green);">${st.todayReviewed || 0}</div>
            <div class="summary-label" style="color:var(--primary);font-weight:600;">今日已刷 ›</div>
          </button>
        </div>
        <div class="progress-track" style="margin-bottom:12px;"><div class="progress-fill" style="width:${pct}%"></div></div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
          <button class="btn btn-primary" id="btn-random-mix" ${total === 0 ? 'disabled' : ''} style="display:inline-flex;align-items:center;justify-content:center;gap:5px;white-space:nowrap;">
            ${ICONS.shuffle}<span>${savedRandom ? `继续随机 (${Math.min(savedRandom.index + 1, savedRandom.items.length)}/${savedRandom.items.length})` : `随机刷题 (${Math.min(batch, total)})`}</span>
          </button>
          <button class="btn btn-soft" id="btn-mock-exam" ${allDeckCards.length === 0 ? 'disabled' : ''} style="display:inline-flex;align-items:center;justify-content:center;gap:5px;white-space:nowrap;">
            ${ICONS.exam}<span>${savedExam ? '继续模拟考' : '整卷模拟考'}</span>
          </button>
        </div>
        ${
          this.sourceFilter === 'expanded' && expCount === 0
            ? `
              <div style="margin-top:12px;padding-top:12px;border-top:1px dashed var(--border);display:flex;flex-direction:column;gap:8px;">
                <div style="font-size:12px;color:var(--text-sub);line-height:1.5;">
                  本课程还没有「名校拓展」真题？点击下方按钮，自动调用你配置的 AI 模型为《${escapeHtml(activeDeck.name)}》拓展生成 12~16 道国内名校高频期末真题！
                </div>
                <button class="btn btn-primary btn-block btn-sm" id="btn-gen-expanded">一键 AI 生成本课程「名校拓展」真题库</button>
              </div>
            `
            : ''
        }
      </div>

      <!-- 四大专项训练：淡雅低饱和马卡龙微色块 + 统一 SVG 图标 -->
      <div class="section-label" style="margin-bottom:4px;">
        <span>本课程四大专项 · 多角度强化记忆</span>
        <span style="color:var(--primary);cursor:pointer;" id="btn-manage-active">题库清单 (${allDeckCards.length})</span>
      </div>
      <div style="font-size:11.5px;color:var(--text-sub);margin:-2px 2px 8px;line-height:1.45;">
        建议先背「知识卡」再刷四大专项反复巩固（真实考卷题型请在「整卷模拟考」自定义）
      </div>

      <div class="module-grid">
        <button class="module-btn mod-choice" data-module="choice" ${choiceCards.length === 0 ? 'disabled' : ''}>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
            <span class="ico-badge">${ICONS.choice}</span>
            ${resumeTag(savedChoice)}
          </div>
          <span class="module-title">选择题专项</span>
          <span class="module-sub">单选 ${singleCnt} · 多选 ${multiCnt}</span>
        </button>
        <button class="module-btn mod-cloze" data-module="cloze" ${clozeCnt === 0 ? 'disabled' : ''}>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
            <span class="ico-badge">${ICONS.cloze}</span>
            ${resumeTag(savedCloze)}
          </div>
          <span class="module-title">填空题专项</span>
          <span class="module-sub">核心词填空 · ${clozeCnt} 题</span>
        </button>
        <button class="module-btn mod-judge" data-module="judge" ${judgeCnt === 0 ? 'disabled' : ''}>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
            <span class="ico-badge">${ICONS.judge}</span>
            ${resumeTag(savedJudge)}
          </div>
          <span class="module-title">判断 / 改错</span>
          <span class="module-sub">易错辨析 · ${judgeCnt} 题</span>
        </button>
        <button class="module-btn mod-essay" data-module="essay" ${essayCnt === 0 ? 'disabled' : ''}>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
            <span class="ico-badge">${ICONS.essay}</span>
            ${resumeTag(savedEssay)}
          </div>
          <span class="module-title">分析 / 论述</span>
          <span class="module-sub">踩分大题 · ${essayCnt} 题</span>
        </button>
      </div>
    `;

    this.dom.mainView.querySelectorAll('[data-sf]').forEach(btn => {
      btn.onclick = () => {
        this.sourceFilter = btn.dataset.sf;
        this.renderDecksTab();
      };
    });

    document.getElementById('btn-switch-course').onclick = () => this.openCoursePicker();
    document.getElementById('btn-course-search').onclick = () => this.openCourseSearchSheet(activeDeck.id);
    document.getElementById('btn-open-history').onclick = () => this.openStudyHistorySheet();
    document.getElementById('btn-open-notes').onclick = () => openNotesSheet(this, activeDeck.id);
    document.getElementById('btn-open-flashcards').onclick = () => openFlashcardSession(this, activeDeck.id, resolveDiagramKey);
    document.getElementById('btn-manage-active').onclick = () => this.openDeckManager(activeDeck.id);
    document.getElementById('btn-random-mix').onclick = () => this.startCourseSession(activeDeck.id, 'random');
    document.getElementById('btn-mock-exam').onclick = () => openExamConfigSheet(this, activeDeck.id);
    const genExpBtn = document.getElementById('btn-gen-expanded');
    if (genExpBtn) genExpBtn.onclick = () => this.generateExpandedForDeck(activeDeck);

    this.dom.mainView.querySelectorAll('[data-module]').forEach(btn => {
      btn.onclick = () => this.startCourseSession(activeDeck.id, btn.dataset.module);
    });
  }

  async generateExpandedForDeck(deck) {
    const cfg = this.store.data.settings.ai || {};
    const hasKey = Boolean(cfg.apiKey && cfg.apiKey.trim());
    let useWebSearch = false;

    const backdrop = document.createElement('div');
    backdrop.className = 'guide-backdrop';

    const renderConfirm = () => {
      const est = estimateImportCost({
        textChars: 0,
        imageCount: 0,
        includeExpanded: true,
        useWebSearch,
        aiConfig: cfg
      });
      backdrop.innerHTML = `
        <div class="guide-modal">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <strong style="font-size:16px;">补充《${escapeHtml(deck.name)}》名校拓展真题</strong>
            <button class="icon-btn" id="exp-close">取消</button>
          </div>
          ${
            hasKey
              ? `
                <div class="cost-estimate-card">
                  <strong>计费透明说明</strong><span class="fee-badge ${est.isFree ? 'free' : 'paid'}">${est.expandedFeeTag}</span><br/>
                  当前模型：<strong>${escapeHtml(cfg.model || est.provider.model)}</strong><br/>
                  预计消耗：${useWebSearch ? '约 8,500 Tokens + 官方联网搜索费' : '约 5,000 Tokens'}（${est.isFree ? '免费额度 ¥0' : `约 ¥${Math.max(0.005, est.expCny).toFixed(3)}，以平台实际账单为准`}）
                </div>
                <label class="card" style="display:flex;align-items:flex-start;gap:10px;padding:10px 12px;cursor:pointer;">
                  <input type="checkbox" id="exp-web-chk" ${useWebSearch ? 'checked' : ''} style="width:17px;height:17px;margin-top:2px;accent-color:var(--primary);flex-shrink:0;" />
                  <span style="font-size:12.5px;line-height:1.5;">
                    <strong>🌐 开启官方实时联网搜索真实名校真题</strong>
                    <span class="fee-badge ${est.isFree ? 'free' : 'paid'}">${est.webSearchFeeTag}</span><br/>
                    <small style="color:var(--text-sub);">调用 DeepSeek / Gemini / 智谱官方联网搜索检索高校公开真题（默认关闭，开启会叠加搜索 Token / 工具费）</small>
                  </span>
                </label>
                <button class="btn btn-primary btn-block" id="exp-start-btn">确认并开始生成（12~16 题）</button>
              `
              : `
                <div class="guide-method-card highlight">
                  <span class="guide-tag green">零费用 · 无需 API Key</span>
                  <div class="guide-steps">
                    你尚未配置 API Key，无法在 APP 内直连大模型联网搜题。<br/>
                    点下方按钮即可复制<strong>「豆包联网搜名校真题提示词」</strong>，发给免费的<strong>豆包 App / 免费 DeepSeek</strong>（开启联网搜索），再把结果导入「方案一」即可零费用补齐名校真题！
                  </div>
                </div>
              `
          }
          <button class="btn btn-outline btn-sm btn-block" id="exp-copy-free">📋 零费用：复制豆包联网搜名校真题提示词</button>
        </div>
      `;

      backdrop.querySelector('#exp-close').onclick = () => backdrop.remove();
      const webChk = backdrop.querySelector('#exp-web-chk');
      if (webChk) webChk.onchange = () => { useWebSearch = webChk.checked; renderConfirm(); };

      backdrop.querySelector('#exp-copy-free').onclick = async () => {
        const prompt = AI_PROMPT_WEB_EXPANDED.replace('请在这里填你的课程名称', deck.name || '本课程');
        try {
          await navigator.clipboard.writeText(prompt);
          this.showToast('已复制豆包联网搜真题提示词！发给豆包后从「方案一」导入即可');
        } catch {
          this.showToast('复制失败，请前往「导入题库 → 方案一」复制');
        }
        backdrop.remove();
      };

      const startBtn = backdrop.querySelector('#exp-start-btn');
      if (startBtn) {
        startBtn.onclick = async () => {
          backdrop.remove();
          const btn = document.getElementById('btn-gen-expanded');
          if (btn) {
            btn.disabled = true;
            btn.textContent = useWebSearch ? '🌐 正在官方联网检索名校真题（约 20~40 秒）...' : '正在生成名校期末拓展真题（约 15~30 秒）...';
          }
          try {
            const chapSummary = [...new Set((deck.cards || []).map(c => c.chapter).filter(Boolean))].slice(0, 15).join('、');
            const noteSnippet = (deck.notes?.[0]?.content || '').slice(0, 900);
            const expCards = await generateUniversityExpandedBank({
              courseName: deck.name,
              chaptersSummary: `${chapSummary ? '课程章节：' + chapSummary + '\n' : ''}${noteSnippet}`,
              useWebSearch,
              aiConfig: cfg
            });
            if (expCards.length === 0) {
              this.showToast('未生成有效题目，请稍后重试');
            } else {
              this.store.appendCardsToDeck(deck.id, expCards);
              this.showToast(`成功生成 ${expCards.length} 道「${useWebSearch ? '名校联网真题' : '名校拓展'}」！`);
            }
          } catch (err) {
            this.showToast(`生成失败：${err.message || '请检查 Key 或网络'}`);
          }
          this.renderDecksTab();
        };
      }
    };

    backdrop.addEventListener('click', e => { if (e.target === backdrop) backdrop.remove(); });
    this.dom.appShell.appendChild(backdrop);
    renderConfirm();
  }

  /** 红色防误删双重确认弹窗：明示即将清空的资料/知识卡/题目/原图数量，确认后彻底删除 */
  async openDeleteDeckConfirmModal(deck, onDeleted) {
    if (!deck) return;
    const imgAssets = await listDeckImages(deck.id).catch(() => []);
    const noteCnt = (deck.notes || []).length;
    const fcCnt = (deck.flashcards || []).length;
    const cardCnt = (deck.cards || []).length;
    const imgCnt = imgAssets.length;

    const backdrop = document.createElement('div');
    backdrop.className = 'guide-backdrop';
    backdrop.style.zIndex = '160';
    backdrop.innerHTML = `
      <div class="guide-modal">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <strong style="font-size:16px;color:var(--red);">⚠️ 确认删除这门课程吗？</strong>
          <button class="icon-btn" id="dd-close">取消</button>
        </div>
        <div class="guide-method-card" style="border-color:rgba(220,38,38,0.35);background:var(--red-soft);">
          <strong style="font-size:14.5px;color:var(--text);">《${escapeHtml(deck.name)}》</strong>
          <div class="guide-steps" style="color:var(--text);margin-top:4px;">
            即将从本机<strong>永久删除</strong>以下内容（删除后无法恢复）：<br/>
            • 复习资料 <strong>${noteCnt}</strong> 份 · 知识卡 <strong>${fcCnt}</strong> 张<br/>
            • 题库与错题记录 <strong>${cardCnt}</strong> 题 · 离线原图 <strong>${imgCnt}</strong> 张
          </div>
        </div>
        <div style="display:flex;gap:8px;">
          <button class="btn btn-outline btn-block" style="flex:1;" id="dd-cancel">我点错了，取消</button>
          <button class="btn btn-block" style="flex:1;background:var(--red);color:#fff;border:none;" id="dd-confirm">确认永久删除</button>
        </div>
      </div>
    `;
    this.dom.appShell.appendChild(backdrop);

    const close = () => backdrop.remove();
    backdrop.addEventListener('click', e => { if (e.target === backdrop) close(); });
    backdrop.querySelector('#dd-close').onclick = close;
    backdrop.querySelector('#dd-cancel').onclick = close;
    backdrop.querySelector('#dd-confirm').onclick = () => {
      this.store.deleteDeck(deck.id);
      deleteDeckImages(deck.id).catch(() => {});
      this.clearSavedSessionsForDeck(deck.id);
      hapticTap('medium');
      close();
      this.showToast(`已永久删除课程「${deck.name}」`);
      if (onDeleted) onDeleted();
    };
  }

  openCoursePicker() {
    let manageMode = false;
    const backdrop = document.createElement('div');
    backdrop.className = 'picker-backdrop';
    const close = () => backdrop.remove();

    const renderPicker = () => {
      const activeId = this.store.data.activeDeckId;
      const decks = this.store.data.decks || [];
      backdrop.innerHTML = `
        <div class="picker-sheet">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding-bottom:4px;">
            <strong style="font-size:16px;">切换课程（共 ${decks.length} 科）</strong>
            <div style="display:flex;align-items:center;gap:8px;">
              ${
                decks.length > 0
                  ? `<button class="btn ${manageMode ? 'btn-primary' : 'btn-soft'} btn-sm" id="pk-manage" style="padding:4px 9px;font-size:12px;">${manageMode ? '完成管理' : '管理 / 删除'}</button>`
                  : ''
              }
              <button class="icon-btn" id="pk-close">关闭</button>
            </div>
          </div>
          ${
            manageMode
              ? `<div style="font-size:11.5px;color:var(--red);background:var(--red-soft);padding:7px 10px;border-radius:9px;">当前为管理模式：点右侧红色「删除」将弹出二次确认框，防手滑误删。</div>`
              : ''
          }
          ${
            decks.length === 0
              ? `<div class="empty-state" style="padding:20px 10px;">当前暂无课程，点下方导入你的第一门课</div>`
              : decks
                  .map(d => {
                    const mineN = d.cards.filter(c => (c.origin || 'mine') === 'mine').length;
                    const expN = d.cards.filter(c => c.origin === 'expanded').length;
                    const isAct = d.id === activeId;
                    return `
                      <div class="picker-item ${isAct ? 'active' : ''}" data-pick-deck="${d.id}" style="cursor:${manageMode ? 'default' : 'pointer'};">
                        <div style="min-width:0;flex:1;text-align:left;">
                          <div style="font-size:14px;font-weight:700;color:var(--text);">${escapeHtml(d.name)}</div>
                          <div style="font-size:12px;color:var(--text-sub);margin-top:2px;">我的资料 ${mineN} 题${expN > 0 ? ` · 名校拓展 ${expN} 题` : ''} · ${(d.flashcards || []).length} 张卡</div>
                        </div>
                        ${
                          manageMode
                            ? `<button class="btn btn-sm" data-del-deck="${d.id}" style="background:var(--red-soft);color:var(--red);border:1px solid rgba(220,38,38,0.28);padding:5px 11px;font-size:12px;flex-shrink:0;">删除</button>`
                            : `<span style="font-size:12px;font-weight:700;color:${isAct ? 'var(--primary)' : 'var(--text-sub)'};flex-shrink:0;">${isAct ? '当前' : '切换'}</span>`
                        }
                      </div>
                    `;
                  })
                  .join('')
          }
          <button class="btn btn-soft btn-block" id="pk-import">+ 导入新课程资料（PPT / PDF / 豆包）</button>
        </div>
      `;

      backdrop.querySelector('#pk-close').onclick = close;
      const mgBtn = backdrop.querySelector('#pk-manage');
      if (mgBtn) {
        mgBtn.onclick = () => {
          manageMode = !manageMode;
          renderPicker();
        };
      }
      backdrop.querySelector('#pk-import').onclick = () => { close(); this.openImportSheet(); };

      if (!manageMode) {
        backdrop.querySelectorAll('[data-pick-deck]').forEach(row => {
          row.onclick = () => {
            this.store.setActiveDeck(row.dataset.pickDeck);
            close();
            this.render();
            const d = this.store.getActiveDeck();
            if (d) this.showToast(`已切换至：${d.name}`);
          };
        });
      } else {
        backdrop.querySelectorAll('[data-del-deck]').forEach(btn => {
          btn.onclick = e => {
            e.stopPropagation();
            const target = this.store.data.decks.find(x => x.id === btn.dataset.delDeck);
            if (!target) return;
            this.openDeleteDeckConfirmModal(target, () => {
              this.render();
              if (this.store.data.decks.length === 0) close();
              else renderPicker();
            });
          };
        });
      }
    };

    backdrop.addEventListener('click', e => { if (e.target === backdrop) close(); });
    this.dom.appShell.appendChild(backdrop);
    renderPicker();
  }

  // ==================== 刷题记录回看（点击首页「今日已刷 ›」进入） ====================
  openStudyHistorySheet(initialTab = 'today') {
    let tab = initialTab; // 'today' | 'all' | 'exams'
    const renderHist = () => {
      const todayList = this.store.getStudyHistory({ todayOnly: true });
      const allList = this.store.getStudyHistory({ todayOnly: false });
      const examList = Array.isArray(this.store.data.examHistory) ? this.store.data.examHistory : [];

      const ratingTag = r => {
        if (r === 'good') return `<span class="type-badge" style="background:var(--green-soft);color:var(--green);">记住了</span>`;
        if (r === 'hard') return `<span class="type-badge" style="background:var(--amber-soft);color:var(--amber);">模糊</span>`;
        return `<span class="type-badge" style="background:var(--red-soft);color:var(--red);">忘了</span>`;
      };

      let bodyHtml = '';
      if (tab === 'exams') {
        bodyHtml = examList.length === 0
          ? `<div class="empty-state">还没有模拟考试交卷记录<br/>完成一次「整卷模拟考」后会自动归档成绩在这里</div>`
          : examList
              .map(ex => {
                const dt = new Date(ex.ts).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
                const pct = ex.totalPoints > 0 ? Math.round((ex.score / ex.totalPoints) * 100) : 0;
                return `
                  <div class="card" style="display:flex;justify-content:space-between;align-items:center;gap:10px;">
                    <div style="min-width:0;">
                      <strong style="font-size:14px;">${escapeHtml(ex.deckName)}</strong>
                      <div style="font-size:12px;color:var(--text-sub);margin-top:3px;">${dt} · 共 ${ex.questionCount} 题 · 用时 ${Math.max(1, Math.round((ex.elapsedSec || 0) / 60))} 分钟</div>
                    </div>
                    <div style="text-align:right;flex-shrink:0;">
                      <strong style="font-size:18px;color:${pct >= 80 ? 'var(--green)' : pct >= 60 ? 'var(--primary)' : 'var(--red)'};">${ex.score}/${ex.totalPoints}</strong>
                      <div style="font-size:11px;color:var(--text-sub);">正确率约 ${pct}%</div>
                    </div>
                  </div>
                `;
              })
              .join('');
      } else {
        const list = tab === 'today' ? todayList : allList;
        // 去重供一键重刷今日题目
        const uniqueMap = new Map();
        for (const h of list) {
          const k = `${h.deckId}::${h.card.id}`;
          if (!uniqueMap.has(k)) uniqueMap.set(k, { deckId: h.deckId, deckName: h.deckName, card: h.card });
        }
        const uniqueItems = [...uniqueMap.values()];

        bodyHtml = list.length === 0
          ? `<div class="empty-state">${tab === 'today' ? '今天还没有刷题记录' : '还没有刷题历史记录'}<br/>在专项或随机刷题里完成评分后，每道题都会自动留档在这里随时回看</div>`
          : `
            ${
              uniqueItems.length > 0
                ? `<button class="btn btn-primary btn-block" id="hs-replay">一键重刷${tab === 'today' ? '今日' : '最近'}题目（共 ${uniqueItems.length} 题）</button>`
                : ''
            }
            ${list
              .slice(0, 80)
              .map(h => {
                const tm = new Date(h.ts).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
                return `
                  <div class="preview-item" style="cursor:pointer;" data-hs-open="${h.deckId}::${h.card.id}">
                    <div class="preview-item-main">
                      <div style="display:flex;align-items:center;gap:6px;margin-bottom:3px;flex-wrap:wrap;">
                        ${ratingTag(h.rating)}
                        <span style="font-size:11px;color:var(--text-sub);">${escapeHtml(h.deckName)} · [${typeLabel(h.card.type)}] · ${tm}</span>
                      </div>
                      <div class="preview-item-q">${escapeHtml(h.card.prompt.replace(/\{\{([^}]+)\}\}/g, '$1'))}</div>
                      <div class="preview-item-a">正解：${escapeHtml(truncateOption(formatAnswerText(h.card.answer)))}</div>
                    </div>
                    <span style="color:var(--primary);font-size:12px;font-weight:700;flex-shrink:0;">解析 ›</span>
                  </div>
                `;
              })
              .join('')}
          `;
      }

      this.dom.sheetOverlay.innerHTML = `
        <div class="sheet-header">
          <button class="icon-btn" id="hs-back">← 返回</button>
          <strong class="sheet-title">刷题记录与复盘</strong>
          <span style="width:44px;flex-shrink:0;"></span>
        </div>
        <div class="sheet-body sheet-anim">
          <div class="mode-pills">
            <button class="mode-pill ${tab === 'today' ? 'active' : ''}" data-htab="today">今天 (${todayList.length})</button>
            <button class="mode-pill ${tab === 'all' ? 'active' : ''}" data-htab="all">全部 (${allList.length})</button>
            <button class="mode-pill ${tab === 'exams' ? 'active' : ''}" data-htab="exams">模拟考 (${examList.length})</button>
          </div>
          ${bodyHtml}
        </div>
      `;
      this.dom.sheetOverlay.classList.remove('hidden');

      document.getElementById('hs-back').onclick = () => { this.closeSheet(); this.render(); };
      this.dom.sheetOverlay.querySelectorAll('[data-htab]').forEach(b => {
        b.onclick = () => { tab = b.dataset.htab; renderHist(); };
      });
      const replayBtn = document.getElementById('hs-replay');
      if (replayBtn) {
        replayBtn.onclick = () => {
          const list = tab === 'today' ? todayList : allList;
          const uniqueMap = new Map();
          for (const h of list) {
            const k = `${h.deckId}::${h.card.id}`;
            if (!uniqueMap.has(k)) uniqueMap.set(k, { deckId: h.deckId, deckName: h.deckName, card: h.card });
          }
          this.startMistakeSession([...uniqueMap.values()], tab === 'today' ? '今日题重刷' : '历史题重刷');
        };
      }
      this.dom.sheetOverlay.querySelectorAll('[data-hs-open]').forEach(el => {
        el.onclick = () => {
          const [deckId, cardId] = el.dataset.hsOpen.split('::');
          this.openMistakeDetail(deckId, cardId, () => this.openStudyHistorySheet(tab), '刷题记录精讲');
        };
      });
    };
    renderHist();
  }

  // ==================== 课程内关键词搜题 / 查知识卡 / 查复习资料（参考粉笔/考试宝） ====================
  openCourseSearchSheet(deckId) {
    const deck = this.store.data.decks.find(d => d.id === deckId);
    if (!deck) return;
    let query = '';

    const renderSearch = () => {
      const q = query.trim().toLowerCase();
      const matchedCards = q
        ? (deck.cards || []).filter(c => `${c.chapter || ''} ${c.prompt || ''} ${formatAnswerText(c.answer)} ${c.explain || ''}`.toLowerCase().includes(q))
        : [];
      const matchedFcs = q
        ? (deck.flashcards || []).filter(f => `${f.chapter || ''} ${f.front || ''} ${f.back || ''}`.toLowerCase().includes(q))
        : [];
      const matchedNotes = q
        ? (deck.notes || []).filter(n => `${n.title || ''} ${n.content || ''}`.toLowerCase().includes(q))
        : [];

      const resultsHtml = !q
        ? `<div class="empty-state">输入任意专业词、公式名或章节关键字<br/>例如：<strong>核心定义</strong>、<strong>必背公式</strong>、<strong>第一章</strong></div>`
        : matchedCards.length + matchedFcs.length + matchedNotes.length === 0
          ? `<div class="empty-state">在《${escapeHtml(deck.name)}》中未搜到「${escapeHtml(query)}」相关内容</div>`
          : `
            ${
              matchedCards.length > 0
                ? `<div class="section-label"><span>匹配考题 (${matchedCards.length})</span></div>` +
                  matchedCards
                    .slice(0, 30)
                    .map(c => `
                      <div class="preview-item" style="cursor:pointer;" data-sr-card="${c.id}">
                        <div class="preview-item-main">
                          <div style="font-size:11px;color:var(--primary);">[${typeLabel(c.type)}] ${escapeHtml(c.chapter || '核心重点')}</div>
                          <div class="preview-item-q">${escapeHtml(c.prompt.replace(/\{\{([^}]+)\}\}/g, '$1'))}</div>
                          <div class="preview-item-a">答案：${escapeHtml(truncateOption(formatAnswerText(c.answer)))}</div>
                        </div>
                        <span style="color:var(--primary);font-size:12px;font-weight:700;flex-shrink:0;">精讲 ›</span>
                      </div>
                    `)
                    .join('')
                : ''
            }
            ${
              matchedFcs.length > 0
                ? `<div class="section-label"><span>匹配知识卡 (${matchedFcs.length})</span></div>` +
                  matchedFcs
                    .slice(0, 15)
                    .map(f => `
                      <div class="preview-item">
                        <div class="preview-item-main">
                          <div style="font-size:11px;color:var(--green);">[知识卡] ${escapeHtml(f.chapter || '')}</div>
                          <div class="preview-item-q">${escapeHtml(f.front)}</div>
                          <div class="preview-item-a">${escapeHtml(truncateOption(f.back, 68))}</div>
                        </div>
                      </div>
                    `)
                    .join('')
                : ''
            }
            ${
              matchedNotes.length > 0
                ? `<div class="section-label"><span>匹配复习资料 (${matchedNotes.length})</span></div>` +
                  matchedNotes
                    .map(n => `
                      <div class="preview-item" style="cursor:pointer;" data-sr-note="${n.id}">
                        <div class="preview-item-main">
                          <div class="preview-item-q">${escapeHtml(n.title)}</div>
                          <div class="preview-item-a">点击打开全文阅读</div>
                        </div>
                        <span style="color:var(--primary);font-size:12px;font-weight:700;">打开 ›</span>
                      </div>
                    `)
                    .join('')
                : ''
            }
          `;

      this.dom.sheetOverlay.innerHTML = `
        <div class="sheet-header">
          <button class="icon-btn" id="sr-back">← 返回</button>
          <strong class="sheet-title">搜题 · ${escapeHtml(deck.name)}</strong>
          <span style="width:44px;flex-shrink:0;"></span>
        </div>
        <div class="sheet-body sheet-anim">
          <div style="display:flex;gap:8px;">
            <input class="text-input" id="sr-input" value="${escapeHtml(query)}" placeholder="输入关键词瞬时搜索本科题目/知识卡/讲义..." autocomplete="off" />
            ${query ? `<button class="btn btn-outline btn-sm" id="sr-clear" style="flex-shrink:0;white-space:nowrap;">清空</button>` : ''}
          </div>
          <div id="sr-results" style="display:flex;flex-direction:column;gap:10px;">
            ${resultsHtml}
          </div>
        </div>
      `;
      this.dom.sheetOverlay.classList.remove('hidden');
      renderMathIn(document.getElementById('sr-results'));

      const inp = document.getElementById('sr-input');
      inp.focus();
      inp.setSelectionRange(inp.value.length, inp.value.length);
      inp.oninput = () => { query = inp.value; renderSearch(); };
      const clr = document.getElementById('sr-clear');
      if (clr) clr.onclick = () => { query = ''; renderSearch(); };
      document.getElementById('sr-back').onclick = () => { this.closeSheet(); this.render(); };

      this.dom.sheetOverlay.querySelectorAll('[data-sr-card]').forEach(el => {
        el.onclick = () => this.openMistakeDetail(deck.id, el.dataset.srCard, () => this.openCourseSearchSheet(deck.id), '搜题详情精讲');
      });
      this.dom.sheetOverlay.querySelectorAll('[data-sr-note]').forEach(el => {
        el.onclick = () => openNotesSheet(this, deck.id, el.dataset.srNote);
      });
    };

    renderSearch();
  }

  // ==================== Tab 2：错题本 | ★ 收藏夹（参考粉笔/考试宝二合一清爽切换） ====================
  renderMistakesTab() {
    const activeDeck = this.store.getActiveDeck();
    const isStarTab = this.mistakeTab === 'starred';
    this.dom.topTitle.textContent = isStarTab ? '★ 收藏夹' : '错题本';

    const mistakes =
      this.mistakeFilter === 'current' && activeDeck
        ? this.store.getDeckMistakes(activeDeck.id)
        : this.store.getAllMistakes();
    const starred =
      this.mistakeFilter === 'current' && activeDeck
        ? this.store.getStarredCards(activeDeck.id)
        : this.store.getStarredCards(null);

    const activeList = isStarTab ? starred : mistakes;
    this.dom.topRight.innerHTML = activeList.length > 0
      ? `<span style="font-size:12px;color:var(--text-sub);">${activeList.length} 题</span>`
      : '';

    const primaryTabsHtml = `
      <div class="mode-pills">
        <button class="mode-pill ${!isStarTab ? 'active' : ''}" data-mtab="mistakes">错题本 (${mistakes.length})</button>
        <button class="mode-pill ${isStarTab ? 'active' : ''}" data-mtab="starred">★ 收藏夹 (${starred.length})</button>
      </div>
    `;

    const filterHtml = `
      <div class="mode-pills" style="background:transparent;padding:0;">
        <button class="btn ${this.mistakeFilter === 'current' ? 'btn-soft' : 'btn-outline'} btn-sm" style="flex:1;" data-mf="current">
          仅当前课${activeDeck ? `（${truncateOption(activeDeck.name, 8)}）` : ''}
        </button>
        <button class="btn ${this.mistakeFilter === 'all' ? 'btn-soft' : 'btn-outline'} btn-sm" style="flex:1;" data-mf="all">
          全部课程
        </button>
      </div>
    `;

    if (activeList.length === 0) {
      this.dom.mainView.innerHTML = `
        ${primaryTabsHtml}
        ${filterHtml}
        <div class="empty-state">
          ${
            isStarTab
              ? '当前范围还没有收藏的题目<br/>刷题或模考复盘时点右上角「☆」即可把必考母题收入收藏夹'
              : '当前范围没有未掌握的错题<br/>刷题答错或点击「忘了」的题会自动收录在这里'
          }
        </div>
      `;
      this.bindMistakeFilter();
      return;
    }

    const itemsHtml = activeList
      .map(
        ({ deckId, deckName, card }) => `
        <div class="preview-item" style="flex-direction:column;gap:8px;">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;width:100%;">
            <div class="preview-item-main" style="cursor:pointer;" data-inspect-mistake="${deckId}::${card.id}">
              <div style="font-size:11px;color:var(--primary);margin-bottom:3px;">${escapeHtml(deckName)} · [${typeLabel(card.type)}] · 点击看老师精讲</div>
              <div class="preview-item-q">${escapeHtml(card.prompt.replace(/\{\{([^}]+)\}\}/g, '$1'))}</div>
              <div class="preview-item-a">正解：${escapeHtml(truncateOption(formatAnswerText(card.answer), 60))}</div>
            </div>
            ${
              isStarTab
                ? `<button class="btn btn-outline btn-sm" data-unstar-item="${deckId}::${card.id}">取消收藏</button>`
                : `<button class="btn btn-outline btn-sm" data-clear-mistake="${deckId}::${card.id}">已掌握</button>`
            }
          </div>
        </div>
      `
      )
      .join('');

    this.dom.mainView.innerHTML = `
      ${primaryTabsHtml}
      ${filterHtml}
      <button class="btn btn-primary btn-block" id="btn-study-mistakes">
        ${isStarTab ? `一键重刷收藏重点题（${starred.length} 题）` : `一键重刷错题（${mistakes.length} 题）`}
      </button>
      ${itemsHtml}
    `;

    this.bindMistakeFilter();
    document.getElementById('btn-study-mistakes').onclick = () =>
      this.startMistakeSession(activeList, isStarTab ? '收藏题重刷' : '错题重刷');
    this.dom.mainView.querySelectorAll('[data-inspect-mistake]').forEach(el => {
      el.onclick = () => {
        const [deckId, cardId] = el.dataset.inspectMistake.split('::');
        this.openMistakeDetail(deckId, cardId);
      };
    });
    this.dom.mainView.querySelectorAll('[data-clear-mistake]').forEach(btn => {
      btn.onclick = () => {
        const [deckId, cardId] = btn.dataset.clearMistake.split('::');
        const deck = this.store.data.decks.find(d => d.id === deckId);
        const card = deck?.cards.find(c => c.id === cardId);
        if (card) {
          reviewCardSRS(card, 'good');
          this.store.save();
          this.showToast('已标记掌握并移出错题本');
          this.render();
        }
      };
    });
    this.dom.mainView.querySelectorAll('[data-unstar-item]').forEach(btn => {
      btn.onclick = () => {
        const [deckId, cardId] = btn.dataset.unstarItem.split('::');
        this.store.toggleStarCard(deckId, cardId);
        this.showToast('已移出收藏夹');
        this.renderMistakesTab();
      };
    });
  }

  bindMistakeFilter() {
    this.dom.mainView.querySelectorAll('[data-mtab]').forEach(btn => {
      btn.onclick = () => {
        this.mistakeTab = btn.dataset.mtab;
        this.renderMistakesTab();
      };
    });
    this.dom.mainView.querySelectorAll('[data-mf]').forEach(btn => {
      btn.onclick = () => {
        this.mistakeFilter = btn.dataset.mf;
        this.renderMistakesTab();
      };
    });
  }

  openMistakeDetail(deckId, cardId, onBack = null, headerTitle = '老师题目精讲') {
    const deck = this.store.data.decks.find(d => d.id === deckId);
    const card = deck?.cards.find(c => c.id === cardId);
    if (!card) return;

    const teacherHtml = this.buildTeacherAnalysisHtml({
      card,
      displayMode: card.type || 'choice',
      chosenOpts: card.lastWrongChoices || [],
      isUserCorrect: null
    });

    this.dom.sheetOverlay.innerHTML = `
      <div class="sheet-header">
        <button class="icon-btn" id="md-back">← 返回</button>
        <strong class="sheet-title">${escapeHtml(headerTitle)}</strong>
        <button class="star-btn ${card.starred ? 'is-starred' : ''}" id="md-star" title="收藏本题">${card.starred ? ICONS.starFilled : ICONS.star}</button>
      </div>
      <div class="sheet-body sheet-anim">
        <div class="study-card">
          <div class="card-tags">
            <span>${escapeHtml(deck.name)} · ${escapeHtml(card.chapter || '重点')}</span>
            <span class="type-badge">${typeLabel(card.type)}</span>
          </div>
          <div class="study-prompt">${escapeHtml(card.prompt.replace(/\{\{([^}]+)\}\}/g, '$1'))}</div>
          <div class="card-media-gallery ${card.imageIds?.length ? '' : 'hidden'}" data-media-ids="${escapeHtml((card.imageIds || []).join(','))}"></div>
          ${teacherHtml}
          <div style="display:flex;gap:8px;">
            <button class="btn btn-soft btn-sm" id="md-attach-img" style="flex-shrink:0;">🖼️ 原图配图</button>
            <button class="btn btn-outline btn-sm" id="md-ask-ai" style="flex:1;display:flex;align-items:center;justify-content:center;gap:6px;">
              ${ICONS.ai}<span>还有点懵？追问 AI 老师</span>
            </button>
          </div>
        </div>
      </div>
      <div class="rating-bar" style="grid-template-columns:1fr;">
        <button class="btn btn-primary btn-block" id="md-ok">看懂了，返回</button>
      </div>
    `;
    this.dom.sheetOverlay.classList.remove('hidden');
    renderMathIn(this.dom.sheetOverlay);
    hydrateMediaContainers(this.dom.sheetOverlay, {
      removable: true,
      onRemove: imgId => {
        this.store.removeImageFromCard(deck.id, card.id, imgId);
        this.showToast('已移除该题配图');
        this.openMistakeDetail(deckId, cardId, onBack, headerTitle);
      }
    });
    const goBack = () => { if (onBack) onBack(); else { this.closeSheet(); this.render(); } };
    document.getElementById('md-back').onclick = goBack;
    document.getElementById('md-ok').onclick = goBack;
    document.getElementById('md-star').onclick = () => {
      const starred = this.store.toggleStarCard(deck.id, card.id);
      hapticTap('light');
      this.showToast(starred ? '已加入 ★ 收藏夹' : '已取消收藏');
      this.openMistakeDetail(deckId, cardId, onBack, headerTitle);
    };
    document.getElementById('md-attach-img').onclick = () => {
      this.openAttachCardImageModal(deck.id, card.id, () => this.openMistakeDetail(deckId, cardId, onBack, headerTitle));
    };
    document.getElementById('md-ask-ai').onclick = () => {
      openAiTutorModal(this, {
        deckName: deck.name,
        prompt: card.prompt,
        options: card.options,
        answer: card.answer,
        userAnswer: (card.lastWrongChoices || []).join('；'),
        explain: card.explain || ''
      });
    };
  }

  // ==================== Tab 3：我的（AI 接口设置、反馈、GitHub点星与备份） ====================
  renderSettingsTab() {
    this.dom.topTitle.textContent = '我的';
    this.dom.topRight.innerHTML = `
      <div style="display:flex;gap:6px;align-items:center;">
        <button class="btn btn-primary btn-sm" id="btn-top-share" style="padding:6px 10px;">分享 APP</button>
        <button class="btn btn-soft btn-sm" id="btn-top-guide">导入说明</button>
      </div>
    `;
    document.getElementById('btn-top-share').onclick = () => this.openShareAppModal();
    document.getElementById('btn-top-guide').onclick = () => this.openImportGuideModal();

    const { batchSize, dailyCardGoal = 15, darkMode, haptics = true, ai } = this.store.data.settings;
    const prov = ai?.provider || 'deepseek';
    const provInfo = AI_PROVIDERS[prov] || AI_PROVIDERS.deepseek;

    this.dom.mainView.innerHTML = `
      <div class="card">
        <div class="setting-row">
          <div>
            <div style="font-size:14px;font-weight:600;">每轮碎片刷题数量</div>
            <div style="font-size:12px;color:var(--text-sub);">一次刷一小轮，适合通勤/睡前复习</div>
          </div>
          <select class="select-input" id="sel-batch" style="width:96px;padding:7px 10px;">
            ${[5, 10, 15, 20].map(n => `<option value="${n}" ${batchSize === n ? 'selected' : ''}>${n} 题</option>`).join('')}
          </select>
        </div>
        <div class="setting-row">
          <div>
            <div style="font-size:14px;font-weight:600;">默认每组背知识卡数量</div>
            <div style="font-size:12px;color:var(--text-sub);">按组背诵，也可在分组大厅按课程单独改</div>
          </div>
          <select class="select-input" id="sel-fc-goal" style="width:96px;padding:7px 10px;">
            ${[10, 15, 20, 30].map(n => `<option value="${n}" ${dailyCardGoal === n ? 'selected' : ''}>${n} 张</option>`).join('')}
          </select>
        </div>
        <div class="setting-row">
          <div>
            <div style="font-size:14px;font-weight:600;">深色护眼模式</div>
            <div style="font-size:12px;color:var(--text-sub);">夜间背书柔和不刺眼，状态栏同步沉浸</div>
          </div>
          <button class="btn ${darkMode ? 'btn-primary' : 'btn-outline'} btn-sm" id="btn-dark-toggle">
            ${darkMode ? '已开启' : '已关闭'}
          </button>
        </div>
        <div class="setting-row">
          <div>
            <div style="font-size:14px;font-weight:600;">触觉微震动反馈</div>
            <div style="font-size:12px;color:var(--text-sub);">展开对折知识卡与判题时给予轻微手感反馈</div>
          </div>
          <button class="btn ${haptics !== false ? 'btn-primary' : 'btn-outline'} btn-sm" id="btn-haptics-toggle">
            ${haptics !== false ? '已开启' : '已关闭'}
          </button>
        </div>
      </div>

      <!-- 方案二：DeepSeek / 多模态大模型 API 本地安全配置 -->
      <div class="card" style="display:flex;flex-direction:column;gap:10px;">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <strong style="font-size:14px;">AI 全自动总结与识图配置（方案二）</strong>
          <span class="type-badge" style="${ai?.apiKey ? 'background:var(--green-soft);color:var(--green);' : ''}">
            ${ai?.apiKey ? '已配置 Key' : '未配置（可免费用方案一）'}
          </span>
        </div>
        <div style="font-size:12px;color:var(--text-sub);line-height:1.55;">
          🔒 <strong>隐私与安全保障</strong>：本 APP 无后端服务器，Key 仅保存在你手机私有沙盒中、直连官方接口，<strong>作者完全无法查看</strong>；导出分享备份时会自动清空 Key。建议在 API 平台设置小额消费限额（如 5 元）更安心。
        </div>
        <select class="select-input" id="ai-provider">
          ${Object.entries(AI_PROVIDERS)
            .map(([k, v]) => `<option value="${k}" ${prov === k ? 'selected' : ''}>${escapeHtml(v.name)}</option>`)
            .join('')}
        </select>
        <input class="text-input" id="ai-apikey" type="password" value="${escapeHtml(ai?.apiKey || '')}" placeholder="粘贴你的 API Key（如 sk-... 或 AIza...）" />
        <input class="text-input" id="ai-url" value="${escapeHtml(ai?.apiUrl || provInfo.url)}" placeholder="接口地址 (https://...)" />
        <input class="text-input" id="ai-model" value="${escapeHtml(ai?.model || provInfo.model)}" placeholder="模型名称 (如 deepseek-flash)" />
        <div style="display:flex;gap:8px;">
          <button class="btn btn-primary btn-sm" style="flex:1" id="btn-save-ai">保存 AI 配置</button>
          <button class="btn btn-outline btn-sm" id="btn-clear-ai-key" style="color:var(--red);">清空本机 Key</button>
        </div>
      </div>

      <!-- 分享给同学 + 意见反馈 + 给作者点颗 GitHub 小星星 -->
      <div class="star-card">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
          <strong style="font-size:14.5px;color:var(--text);">⭐ 觉得好用？分享给同学 & 点颗小星星！</strong>
        </div>
        <div style="font-size:12.5px;color:var(--text-sub);line-height:1.55;">
          本 APP 完全免费开源、无广告、无会员。欢迎分享给室友和同班同学一起期末备考，也欢迎去 GitHub 点一颗 <strong>⭐ Star</strong> 或提建议！
        </div>
        <button class="btn btn-primary btn-sm btn-block" id="btn-open-share-app">📤 分享「轻记复习」给同学（微信 / QQ / 当面扫码）</button>
        <div style="display:flex;gap:8px;">
          <a class="btn btn-outline btn-sm" style="flex:1;text-decoration:none;text-align:center;" href="${GITHUB_REPO_URL}" target="_blank" rel="noopener">⭐ 去 GitHub 点小星星</a>
          <button class="btn btn-outline btn-sm" style="flex:1" id="btn-open-feedback">💬 给我提建议 / 反馈</button>
        </div>
      </div>

      <div class="card">
        <div style="font-size:14px;font-weight:700;margin-bottom:10px;">学习进度与题库分享备份</div>
        <div style="display:flex;gap:10px;">
          <button class="btn btn-outline btn-sm" style="flex:1" id="btn-export-json">导出备份/分享 (.json)</button>
          <button class="btn btn-outline btn-sm" style="flex:1" id="btn-import-json">恢复备份</button>
          <input type="file" id="input-import-json" accept=".json" class="hidden" />
        </div>
      </div>

      <div class="card">
        <div class="setting-row">
          <div>
            <div style="font-size:14px;font-weight:600;">复习参考与使用声明</div>
            <div style="font-size:12px;color:var(--text-sub);">本 APP 仅供辅助记忆，务必结合本校老师资料</div>
          </div>
          <button class="btn btn-outline btn-sm" id="btn-show-disclaimer">查看声明</button>
        </div>
        <div class="setting-row" style="border-bottom:none;padding-bottom:2px;">
          <div>
            <div style="font-size:14px;font-weight:600;">应用版本 · v${APP_VERSION}（安卓手机 / 平板）</div>
            <div style="font-size:12px;color:var(--text-sub);">横竖屏大屏自适应 · 暂不支持苹果 iOS</div>
          </div>
          <div style="display:flex;gap:6px;flex-shrink:0;">
            <button class="btn btn-outline btn-sm" id="btn-show-changelog">更新日志</button>
            <button class="btn btn-soft btn-sm" id="btn-check-update">检查更新</button>
          </div>
        </div>
      </div>
    `;

    document.getElementById('sel-batch').onchange = e => {
      this.store.data.settings.batchSize = Number(e.target.value);
      this.store.save();
      this.showToast(`已调整为每轮 ${e.target.value} 题`);
    };

    document.getElementById('sel-fc-goal').onchange = e => {
      this.store.data.settings.dailyCardGoal = Number(e.target.value);
      this.store.save();
      this.showToast(`已调整为每日背 ${e.target.value} 张知识卡`);
    };

    document.getElementById('btn-dark-toggle').onclick = () => {
      this.store.data.settings.darkMode = !this.store.data.settings.darkMode;
      this.store.save();
      this.applyTheme();
      this.renderSettingsTab();
    };

    document.getElementById('btn-haptics-toggle').onclick = () => {
      const next = this.store.data.settings.haptics === false;
      this.store.data.settings.haptics = next;
      setHapticsEnabled(next);
      if (next) hapticTap('light');
      this.store.save();
      this.renderSettingsTab();
    };

    const provSel = document.getElementById('ai-provider');
    const keyInput = document.getElementById('ai-apikey');
    const urlInput = document.getElementById('ai-url');
    const modelInput = document.getElementById('ai-model');
    const persistAiSettings = () => {
      this.store.data.settings.ai = {
        provider: provSel.value,
        apiUrl: urlInput.value.trim(),
        model: modelInput.value.trim(),
        apiKey: keyInput.value.trim()
      };
      this.store.save();
    };
    provSel.onchange = () => {
      const p = AI_PROVIDERS[provSel.value];
      if (p && provSel.value !== 'custom') {
        urlInput.value = p.url;
        modelInput.value = p.model;
      }
      persistAiSettings();
    };
    keyInput.oninput = persistAiSettings;
    urlInput.oninput = persistAiSettings;
    modelInput.oninput = persistAiSettings;

    document.getElementById('btn-save-ai').onclick = () => {
      persistAiSettings();
      this.showToast('AI 配置已保存在本机');
      this.renderSettingsTab();
    };

    document.getElementById('btn-clear-ai-key').onclick = () => {
      this.store.data.settings.ai.apiKey = '';
      this.store.save();
      this.showToast('已彻底清除本机保存的 API Key');
      this.renderSettingsTab();
    };

    document.getElementById('btn-open-share-app').onclick = () => this.openShareAppModal();
    document.getElementById('btn-open-feedback').onclick = () => this.openFeedbackModal();

    document.getElementById('btn-export-json').onclick = async () => {
      try {
        const res = await exportOrShareFile({
          filename: `轻记复习题库备份_${new Date().toISOString().slice(0, 10)}.json`,
          mimeType: 'application/json',
          textData: this.store.exportJSON(),
          dialogTitle: '分享或保存轻记复习题库备份 (.json)'
        });
        this.showToast(`备份已导出（已清除个人 Key）：${res.savedLocation}`);
      } catch (err) {
        this.showToast(`导出失败：${err.message || '请重试'}`);
      }
    };

    const jsonInput = document.getElementById('input-import-json');
    document.getElementById('btn-import-json').onclick = () => jsonInput.click();
    document.getElementById('btn-show-disclaimer').onclick = () => this.openDisclaimerModal();
    document.getElementById('btn-show-changelog').onclick = () => this.openChangelogModal(false);
    document.getElementById('btn-check-update').onclick = () => this.checkForUpdates(false);
    jsonInput.onchange = async e => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        this.store.importJSON(text);
        this.applyTheme();
        this.showToast('备份已恢复');
        this.render();
      } catch (err) {
        this.showToast(err.message || '恢复失败');
      }
      jsonInput.value = '';
    };
  }

  // ==================== 意见反馈 / 给我提建议弹窗（邮箱 + GitHub Issues + 一键复制 + 求点星） ====================
  /** 📤 三合一「分享轻记复习给同学」弹窗：原生系统分享 + 一键复制文案/直链 + 离线高清当面扫码二维码 */
  openShareAppModal() {
    const shareText = [
      '推荐一个超好用的免费期末/考研刷题 APP「轻记复习」（无广告、无会员、纯离线，⚠️目前仅支持安卓手机/安卓平板，暂不支持苹果 iOS）：',
      '直接导入老师 PPT / Word / PDF 或拍笔记原图，自动生成复习讲义、3D 知识卡和整卷模拟考，没有 API Key 也能零费用配合豆包用！',
      '',
      `📱 安卓手机/平板免梯子直连下载：${DIRECT_APK_URL}`,
      `⭐ GitHub 开源主页（求 Star）：${GITHUB_REPO_URL}`
    ].join('\n');

    const qrSvg = generateQrSvg(DIRECT_APK_URL, { cellSize: 4, margin: 8 });
    const backdrop = document.createElement('div');
    backdrop.className = 'guide-backdrop';
    backdrop.innerHTML = `
      <div class="guide-modal">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <strong style="font-size:16px;">📤 分享「轻记复习」给同学</strong>
          <button class="icon-btn" id="sh-close">关闭</button>
        </div>

        <!-- 1. 当面扫码下载（离线高清矢量二维码） -->
        <div class="share-qr-card">
          <div class="share-qr-box" id="sh-qr-box">${qrSvg}</div>
          <strong style="font-size:13.5px;color:var(--text);">📱 宿舍 / 图书馆面对面扫码下载</strong>
          <div style="font-size:11.5px;color:#C2410C;background:var(--amber-soft);padding:4px 10px;border-radius:99px;font-weight:700;">
            ⚠️ 仅支持安卓手机 / 安卓平板（暂不支持苹果 iOS）
          </div>
          <div style="font-size:11.5px;color:var(--text-sub);line-height:1.5;text-align:center;">
            免梯子国内直连 · 安卓纯净版 APK<br/>
            <span style="color:var(--primary);">小贴士：微信扫码后点右上角「在浏览器打开」即可直接下载</span>
          </div>
        </div>

        <!-- 2. 一键调起手机原生系统分享（微信 / QQ / 群聊） -->
        <button class="btn btn-primary btn-block" id="sh-native">📤 立即分享给微信 / QQ 好友</button>

        <!-- 3. 一键复制推荐文案 / 仅复制直链 -->
        <div style="display:flex;gap:8px;">
          <button class="btn btn-outline btn-sm" style="flex:1;" id="sh-copy-all">📋 复制推荐文案</button>
          <button class="btn btn-soft btn-sm" style="flex:1;" id="sh-copy-link">🔗 仅复制下载链接</button>
        </div>

        <div style="font-size:11.5px;color:var(--text-sub);line-height:1.5;text-align:center;">
          🔒 隐私放心：仅分享纯净通用版下载链接，绝不包含你的个人课程、刷题记录与 API Key。
        </div>
      </div>
    `;
    this.dom.appShell.appendChild(backdrop);

    const close = () => backdrop.remove();
    backdrop.addEventListener('click', e => { if (e.target === backdrop) close(); });
    backdrop.querySelector('#sh-close').onclick = close;

    const copyReliable = async (txt, okMsg) => {
      try {
        await navigator.clipboard.writeText(txt);
        hapticTap('success');
        this.showToast(okMsg);
      } catch {
        try {
          const ta = document.createElement('textarea');
          ta.value = txt;
          ta.style.position = 'fixed';
          ta.style.opacity = '0';
          document.body.appendChild(ta);
          ta.select();
          document.execCommand('copy');
          ta.remove();
          hapticTap('success');
          this.showToast(okMsg);
        } catch {
          this.showToast('复制失败，请手动截屏上方二维码分享');
        }
      }
    };

    backdrop.querySelector('#sh-copy-all').onclick = () => copyReliable(shareText, '推荐文案与免梯子下载链接已复制！去微信/QQ粘贴即可');
    backdrop.querySelector('#sh-copy-link').onclick = () => copyReliable(DIRECT_APK_URL, '免梯子直连 APK 下载链接已复制！');

    backdrop.querySelector('#sh-native').onclick = async () => {
      hapticTap('light');
      const CapShare = window.Capacitor?.Plugins?.Share;
      if (CapShare && typeof CapShare.share === 'function') {
        try {
          await CapShare.share({
            title: '轻记复习 · 免费期末/考研刷题神器',
            text: shareText,
            url: DIRECT_APK_URL,
            dialogTitle: '分享「轻记复习」给同学'
          });
          return;
        } catch {
          // 用户取消或系统不支持，降级为复制文案
        }
      }
      if (navigator.share) {
        try {
          await navigator.share({
            title: '轻记复习 · 免费期末/考研刷题神器',
            text: shareText,
            url: DIRECT_APK_URL
          });
          return;
        } catch {
          // 用户取消
        }
      }
      await copyReliable(shareText, '已复制分享文案与下载链接！去微信/QQ直接粘贴发送');
    };
  }

  openFeedbackModal() {
    const activeDeck = this.store.getActiveDeck();
    const backdrop = document.createElement('div');
    backdrop.className = 'guide-backdrop';
    backdrop.innerHTML = `
      <div class="guide-modal">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <strong style="font-size:16px;">意见反馈 / 给我提建议</strong>
          <button class="icon-btn" id="fb-close">关闭</button>
        </div>
        <div style="font-size:12.5px;color:var(--text-sub);line-height:1.55;">
          用着哪里不顺手、发现某道题有误、或者想加新功能，欢迎随时告诉我！觉得好用的话，也欢迎帮我的 GitHub 项目点一颗 <strong>⭐ 小星星</strong> 哦～
        </div>
        <select class="select-input" id="fb-type">
          <option value="功能建议">功能建议（希望新增/优化的功能）</option>
          <option value="题目纠错">题目纠错（某道题答案或解析有误）</option>
          <option value="Bug 反馈">Bug 反馈（闪退/排版异常/导入报错）</option>
        </select>
        <textarea class="textarea-input" id="fb-content" style="min-height:110px;" placeholder="写下你的想法、遇到的问题或改进建议..."></textarea>

        <button class="btn btn-primary btn-block" id="fb-send-email">📧 发邮件给作者 (${FEEDBACK_EMAIL})</button>
        <div style="display:flex;gap:8px;">
          <button class="btn btn-soft btn-sm" style="flex:1" id="fb-github">去 GitHub 提 Issue</button>
          <button class="btn btn-outline btn-sm" style="flex:1" id="fb-copy">一键复制反馈</button>
        </div>
        <div style="display:flex;gap:8px;align-items:center;justify-content:space-between;font-size:12px;color:var(--text-sub);padding-top:4px;border-top:1px solid var(--border);">
          <span>作者邮箱：<strong>${FEEDBACK_EMAIL}</strong></span>
          <button class="btn btn-outline btn-sm" id="fb-copy-mail" style="padding:4px 8px;font-size:11.5px;">复制邮箱</button>
        </div>
        <a class="btn btn-soft btn-block btn-sm" href="${GITHUB_REPO_URL}" target="_blank" rel="noopener" style="text-decoration:none;text-align:center;">
          ⭐ 顺手去 GitHub 帮项目点颗小星星
        </a>
      </div>
    `;
    this.dom.appShell.appendChild(backdrop);

    const close = () => backdrop.remove();
    backdrop.addEventListener('click', e => { if (e.target === backdrop) close(); });
    backdrop.querySelector('#fb-close').onclick = close;

    const buildPayload = () => {
      const kind = backdrop.querySelector('#fb-type').value;
      const body = backdrop.querySelector('#fb-content').value.trim() || '（请在此补充你的具体建议或截图）';
      const title = `[${kind}] 轻记复习 v${APP_VERSION} 反馈`;
      const full = `【反馈类型】${kind}\n【APP 版本】v${APP_VERSION} (Build ${APP_BUILD})\n【当前课程】${activeDeck?.name || '无'}\n【具体内容】\n${body}`;
      return { title, full };
    };

    backdrop.querySelector('#fb-send-email').onclick = () => {
      const { title, full } = buildPayload();
      window.location.href = `mailto:${FEEDBACK_EMAIL}?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(full)}`;
      this.showToast('正在唤起邮件应用（也可点复制邮箱手动发送）');
    };

    backdrop.querySelector('#fb-github').onclick = () => {
      const { title, full } = buildPayload();
      const url = `${GITHUB_REPO_URL}/issues/new?title=${encodeURIComponent(title)}&body=${encodeURIComponent(full)}`;
      window.open(url, '_blank', 'noopener');
    };

    backdrop.querySelector('#fb-copy').onclick = async () => {
      const { full } = buildPayload();
      try {
        await navigator.clipboard.writeText(full);
        this.showToast('反馈内容已复制，可直接发邮件或 QQ/微信给作者');
      } catch {
        this.showToast('复制失败，请手动复制输入框文字');
      }
    };

    backdrop.querySelector('#fb-copy-mail').onclick = async () => {
      try {
        await navigator.clipboard.writeText(FEEDBACK_EMAIL);
        this.showToast(`已复制邮箱 ${FEEDBACK_EMAIL}`);
      } catch {
        this.showToast(`作者邮箱：${FEEDBACK_EMAIL}`);
      }
    };
  }

  // ==================== 老版 .ppt 与纯图片扫描 PDF 友好弹窗提醒 ====================
  openLegacyPptWarningModal(fileNames = []) {
    const backdrop = document.createElement('div');
    backdrop.className = 'guide-backdrop';
    backdrop.innerHTML = `
      <div class="guide-modal">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <strong style="font-size:16px;">检测到老版本 .ppt 文件</strong>
          <button class="icon-btn" id="lp-close">关闭</button>
        </div>
        <div class="guide-method-card highlight">
          <span class="guide-tag">如何 10 秒转换</span>
          <div class="guide-steps">
            检测到老式二进制 PPT：<strong>${escapeHtml(fileNames.join('、'))}</strong>。<br/>
            老版 <code>.ppt</code> 格式无法在手机端直接提取文字，请按以下步骤转换后再选：<br/>
            1. 用手机 <strong>WPS Office</strong>（或电脑 PowerPoint）打开该文件；<br/>
            2. 点菜单「另存为」选择 <strong>.pptx</strong> 格式，或者直接选<strong>「输出为 PDF」</strong>；<br/>
            3. 回到本页重新选中转换后的 <strong>.pptx / .pdf</strong> 即可自动总结并出题！
          </div>
        </div>
        <button class="btn btn-primary btn-block" id="lp-ok">我知道了</button>
      </div>
    `;
    this.dom.appShell.appendChild(backdrop);
    const close = () => backdrop.remove();
    backdrop.addEventListener('click', e => { if (e.target === backdrop) close(); });
    backdrop.querySelector('#lp-close').onclick = close;
    backdrop.querySelector('#lp-ok').onclick = close;
  }

  openScannedPdfWarningModal(fileNames = [], { onAutoExtract = null } = {}) {
    const backdrop = document.createElement('div');
    backdrop.className = 'guide-backdrop';
    backdrop.innerHTML = `
      <div class="guide-modal">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <strong style="font-size:16px;">检测到多图 / 扫描版 PDF</strong>
          <button class="icon-btn" id="sp-close">关闭</button>
        </div>
        <div class="guide-method-card highlight">
          <span class="guide-tag green">免手动截屏 · 自动高清提图</span>
          <div class="guide-steps">
            文件 <strong>${escapeHtml(fileNames.join('、'))}</strong> 图片较多或文字较少：<br/>
            1. <strong>一键自动提取 PDF 原图（推荐）</strong>：APP 可直接在手机本地将 PDF 页面渲染为 <strong>2x 无损高清原图</strong>（免手动截屏），既可交给视觉模型（如免费智谱 GLM-4.6V / Gemini）识图出题，也可直接存入课程图库放大回看；<br/>
            2. <strong>零费用豆包识图</strong>：若没有视觉 API，也可切到「方案一 · 豆包」复制【拍照识图提示词】连同 PDF 发给豆包！
          </div>
        </div>
        ${onAutoExtract ? '<button class="btn btn-primary btn-block" id="sp-auto-extract">🖼️ 一键自动高清提取本 PDF 页面为原图</button>' : ''}
        <button class="btn ${onAutoExtract ? 'btn-soft' : 'btn-primary'} btn-block" id="sp-ok">${onAutoExtract ? '稍后再说，先看已提取文字' : '我知道了'}</button>
      </div>
    `;
    this.dom.appShell.appendChild(backdrop);
    const close = () => backdrop.remove();
    backdrop.addEventListener('click', e => { if (e.target === backdrop) close(); });
    backdrop.querySelector('#sp-close').onclick = close;
    backdrop.querySelector('#sp-ok').onclick = close;
    const autoBtn = backdrop.querySelector('#sp-auto-extract');
    if (autoBtn && onAutoExtract) {
      autoBtn.onclick = () => { close(); onAutoExtract(); };
    }
  }

  /** PDF 本地高清转原图选页弹窗（免手动截屏！） */
  openPdfPageExtractModal(pdfItem, onExtracted) {
    if (!pdfItem?.file) return;
    const total = pdfItem.numPages || 1;
    const smartPages = (pdfItem.lowTextPages && pdfItem.lowTextPages.length > 0)
      ? pdfItem.lowTextPages.slice(0, 20)
      : Array.from({ length: Math.min(total, 12) }, (_, i) => i + 1);

    let customRange = smartPages.join(', ');
    let busy = false;

    const parsePageRange = str => {
      const set = new Set();
      String(str || '').split(/[,，\s]+/).forEach(tok => {
        const m = tok.match(/^(\d+)\s*[-~—]\s*(\d+)$/);
        if (m) {
          const a = Math.max(1, Number(m[1]));
          const b = Math.min(total, Number(m[2]));
          for (let p = Math.min(a, b); p <= Math.max(a, b); p++) set.add(p);
        } else if (/^\d+$/.test(tok)) {
          const p = Number(tok);
          if (p >= 1 && p <= total) set.add(p);
        }
      });
      return [...set].sort((a, b) => a - b);
    };

    const backdrop = document.createElement('div');
    backdrop.className = 'guide-backdrop';
    const render = () => {
      const picked = parsePageRange(customRange);
      backdrop.innerHTML = `
        <div class="guide-modal">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <strong style="font-size:15.5px;">🖼️ PDF 自动转高清原图</strong>
            <button class="icon-btn" id="pe-close" ${busy ? 'disabled' : ''}>关闭</button>
          </div>
          <div style="font-size:12px;color:var(--text-sub);line-height:1.5;">
            文件：<strong>${escapeHtml(pdfItem.name)}</strong>（共 ${total} 页）<br/>
            本地 2x 无损 PNG 渲染，免手动一张张截屏。建议单次提取 ≤ 15 页。
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <button class="btn btn-soft btn-sm" id="pe-smart" ${busy ? 'disabled' : ''}>自动选图多页 (${smartPages.length}页)</button>
            <button class="btn btn-soft btn-sm" id="pe-first10" ${busy ? 'disabled' : ''}>前 ${Math.min(total, 10)} 页</button>
            <button class="btn btn-soft btn-sm" id="pe-all" ${busy ? 'disabled' : ''}>全部 ${Math.min(total, 24)} 页</button>
          </div>
          <div>
            <label style="font-size:12px;font-weight:700;color:var(--text-sub);display:block;margin-bottom:5px;">要提取的页码（支持 1-8, 12, 15）：</label>
            <input class="text-input" id="pe-input" value="${escapeHtml(customRange)}" ${busy ? 'disabled' : ''} />
          </div>
          <div id="pe-status" style="font-size:12px;color:var(--primary);min-height:18px;">
            当前已选 <strong>${picked.length}</strong> 页${picked.length > 24 ? '（最多取前 24 页以保证内存流畅）' : ''}
          </div>
          <button class="btn btn-primary btn-block" id="pe-go" ${busy || picked.length === 0 ? 'disabled' : ''}>
            ${busy ? '正在高清渲染原图，请稍候...' : `开始高清提取这 ${Math.min(picked.length, 24)} 页原图`}
          </button>
        </div>
      `;

      backdrop.querySelector('#pe-close').onclick = () => { if (!busy) backdrop.remove(); };
      backdrop.querySelector('#pe-smart').onclick = () => { customRange = smartPages.join(', '); render(); };
      backdrop.querySelector('#pe-first10').onclick = () => { customRange = `1-${Math.min(total, 10)}`; render(); };
      backdrop.querySelector('#pe-all').onclick = () => { customRange = `1-${Math.min(total, 24)}`; render(); };
      const inp = backdrop.querySelector('#pe-input');
      inp.oninput = () => {
        customRange = inp.value;
        const n = parsePageRange(customRange).length;
        const st = backdrop.querySelector('#pe-status');
        if (st) st.innerHTML = `当前已选 <strong>${n}</strong> 页`;
        const go = backdrop.querySelector('#pe-go');
        if (go) { go.disabled = n === 0; go.textContent = `开始高清提取这 ${Math.min(n, 24)} 页原图`; }
      };

      backdrop.querySelector('#pe-go').onclick = async () => {
        const pages = parsePageRange(customRange).slice(0, 24);
        if (!pages.length || busy) return;
        busy = true;
        render();
        try {
          const imgs = await renderPdfPagesAsOriginalImages(pdfItem.file, pages, {
            scale: 2.0,
            onProgress: (cur, tot, pg) => {
              const st = backdrop.querySelector('#pe-status');
              if (st) st.textContent = `正在高清渲染第 ${cur}/${tot} 页（PDF 第 ${pg} 页）...`;
            }
          });
          backdrop.remove();
          if (onExtracted) onExtracted(imgs);
        } catch (err) {
          busy = false;
          this.showToast(err.message || '渲染 PDF 原图失败');
          render();
        }
      };
    };

    backdrop.addEventListener('click', e => { if (e.target === backdrop && !busy) backdrop.remove(); });
    this.dom.appShell.appendChild(backdrop);
    render();
  }

  /** 为任意题目手动附加「零压缩原画质截图」或选用本课已提取的 PPT/PDF 原图 */
  async openAttachCardImageModal(deckId, cardId, onUpdated) {
    const deckImgs = await listDeckImages(deckId);
    const backdrop = document.createElement('div');
    backdrop.className = 'guide-backdrop';

    const deckGalleryHtml = deckImgs.length > 0
      ? `
        <div style="font-size:12px;font-weight:700;color:var(--text-sub);margin-top:4px;">或直接从本课原图库选用（共 ${deckImgs.length} 张）：</div>
        <div class="img-thumb-grid" style="max-height:210px;overflow-y:auto;">
          ${deckImgs
            .map(
              im => `
              <div class="img-thumb-item" style="cursor:pointer;" data-pick-vault="${escapeHtml(im.id)}">
                <img src="${escapeHtml(im.url)}" alt="${escapeHtml(im.caption)}" />
                <div class="img-thumb-meta">${escapeHtml(im.pageLabel || im.name)}</div>
              </div>
            `
            )
            .join('')}
        </div>
      `
      : `<div style="font-size:12px;color:var(--text-sub);">提示：导入 .pptx/.docx 或提取 PDF 页面原图后，本课原图也会自动出现在这里供一键挂载。</div>`;

    backdrop.innerHTML = `
      <div class="guide-modal">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <strong style="font-size:16px;">🖼️ 为本题添加原画质配图</strong>
          <button class="icon-btn" id="ai-img-close">关闭</button>
        </div>
        <div style="font-size:12px;color:var(--text-sub);line-height:1.5;">
          支持上传手机截图、PPT 流程图或公式照片，<strong>100% 原画质零压缩离线保存</strong>，刷题时点图可 3x 全屏放大！
        </div>
        <label class="btn btn-primary btn-block" for="card-orig-img-input" style="text-align:center;">
          + 从手机相册选原图 / 截图（零压缩）
        </label>
        <input type="file" id="card-orig-img-input" accept="image/*" multiple class="hidden" />
        ${deckGalleryHtml}
      </div>
    `;
    this.dom.appShell.appendChild(backdrop);

    const close = () => backdrop.remove();
    backdrop.addEventListener('click', e => { if (e.target === backdrop) close(); });
    backdrop.querySelector('#ai-img-close').onclick = close;

    backdrop.querySelector('#card-orig-img-input').onchange = async e => {
      const files = Array.from(e.target.files || []);
      if (!files.length) return;
      let added = 0;
      for (const f of files) {
        try {
          const saved = await saveImageAsset({
            deckId,
            blob: f,
            name: f.name,
            pageLabel: '手动原图',
            caption: f.name.replace(/\.[^.]+$/, ''),
            mimeType: f.type || 'image/png'
          });
          this.store.attachImageToCard(deckId, cardId, saved.id);
          added++;
        } catch {}
      }
      close();
      this.showToast(added > 0 ? `已零压缩挂载 ${added} 张原图（点击可 3x 放大）` : '添加图片失败');
      if (onUpdated) onUpdated();
    };

    backdrop.querySelectorAll('[data-pick-vault]').forEach(el => {
      el.onclick = () => {
        this.store.attachImageToCard(deckId, cardId, el.dataset.pickVault);
        close();
        this.showToast('已挂载本课高清原图');
        if (onUpdated) onUpdated();
      };
    });
  }

  // ==================== 「如何导入资料？」新版三模式+原图识图引导弹窗 ====================
  openImportGuideModal(onSelectMethod = null) {
    const backdrop = document.createElement('div');
    backdrop.className = 'guide-backdrop';
    backdrop.innerHTML = `
      <div class="guide-modal">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <strong style="font-size:16px;">如何添加新课程资料？</strong>
          <button class="icon-btn" id="gd-close">关闭</button>
        </div>
        <div style="font-size:12.5px;color:var(--text-sub);line-height:1.55;">
          支持导入 <strong>老师课件 PPT（.pptx）、教材 PDF/Word、现成往年试卷、手写笔记拍照原图</strong>，自动产出复习讲义 + 背诵知识卡 + 题库：
        </div>

        <div class="guide-method-card highlight">
          <span class="guide-tag">方案二 · AI 全自动（支持 PPT 总结 + 原图识图）</span>
          <strong style="font-size:14px;">多选 PPT / 传手写笔记原图，一步总结并出题</strong>
          <div class="guide-steps">
            1. 填一次 API Key（支持 DeepSeek、免费智谱 GLM-4.7/4.6V、Gemini 4、GPT-6，<strong>仅存本机作者不可见</strong>）；<br/>
            2. 选资料类型：<strong>课件 PPT（先总结复习资料再出题）</strong> / <strong>老师试卷（保留原题+补解析）</strong> / <strong>复习资料</strong>；<br/>
            3. 支持直接选手机<strong>高清原图（默认不压缩）</strong>识别手写笔记、公式与纸质试卷！
          </div>
          ${onSelectMethod ? '<button class="btn btn-primary btn-sm" id="gd-go-auto">使用方案二（AI 全自动）</button>' : ''}
        </div>

        <div class="guide-method-card">
          <span class="guide-tag green">方案一 · 零费用（豆包 / DeepSeek App 通用）</span>
          <strong style="font-size:14px;">没有 API？配合手机里的豆包 App 零成本识图出题</strong>
          <div class="guide-steps">
            1. 不会玩 API 的同学最推荐！可先用本页「本地提取 PPT 文字」一键合并多份课件，或直接拍手写笔记照片；<br/>
            2. 复制对应的<strong>豆包专用提示词</strong>发给豆包 App → 把生成结果粘贴回来，即可同时入库<strong>复习资料 + 知识卡 + 试题</strong>！
          </div>
          ${onSelectMethod ? '<button class="btn btn-outline btn-sm" id="gd-go-manual">使用方案一（零费用配合豆包）</button>' : ''}
        </div>

        ${!onSelectMethod ? '<button class="btn btn-primary btn-block" id="gd-ok">我知道了</button>' : ''}
      </div>
    `;

    this.dom.appShell.appendChild(backdrop);
    const close = () => {
      this.store.data.settings.seenImportGuide = true;
      this.store.save();
      backdrop.remove();
    };
    backdrop.addEventListener('click', e => { if (e.target === backdrop) close(); });
    backdrop.querySelector('#gd-close').onclick = close;
    const okBtn = backdrop.querySelector('#gd-ok');
    if (okBtn) okBtn.onclick = close;
    const goAuto = backdrop.querySelector('#gd-go-auto');
    if (goAuto) goAuto.onclick = () => { close(); onSelectMethod('auto'); };
    const goManual = backdrop.querySelector('#gd-go-manual');
    if (goManual) goManual.onclick = () => { close(); onSelectMethod('manual'); };
  }

  // ==================== 升级版导入页 (v2.3.0)：自动提取原图 + 文件列表删改 + 透明计费 + 官方联网搜真题 ====================
  openImportSheet(initialTab = null, initialMode = 'review_doc') {
    const hasKey = !!(this.store.data.settings.ai?.apiKey);
    let activeTab = initialTab || (hasKey ? 'auto' : 'manual'); // 'auto' | 'manual'
    let importMode = initialMode || 'review_doc'; // 'review_doc'(推荐) | 'courseware' | 'past_exam'
    let keepOriginalImg = true; // 默认原图不压缩，保证黑板/密密麻麻手写笔记看得清！
    let saveMediaToVault = true; // 默认把自动抠出的原图/截图无损存入课程图库
    let includeExpanded = false; // v2.3.0：默认关闭！明码标价，用户自主决定是否额外消耗额度
    let useWebSearch = false; // v2.3.0：默认关闭！联网搜真题需显式勾选并了解费用
    let showApiConfigBox = !hasKey; // 已配好 Key 时默认折叠为 1 行清爽状态栏

    let parsedNotes = [];
    let parsedFlashcards = [];
    let parsedCards = [];
    let sourceLabel = 'AI 智能导入';
    let selectedFiles = []; // [{ id, file, name, size, ext, chars, numPages, lowTextPages, isLikelyScanned, extractedText, images }]
    let selectedImages = []; // [{ name, pageLabel, caption, mimeType, sizeBytes, blob, dataUrl, isOriginal, sourceType, sourceFileName }]
    let courseNameDraft = '';
    let targetDeckDraft = '__new__';
    let aiBusy = false;
    let aiProgressMsg = '';

    const getCombinedDocText = () =>
      selectedFiles
        .map(f => f.extractedText)
        .filter(Boolean)
        .join('\n\n====================\n\n');

    const modeDescMap = {
      review_doc: '★ 推荐：先用外部 Agent（如 Antigravity / 桌面 AI）汇总全部 PPT 与教材生成权威复习资料再导入，最全最准！',
      courseware: '原始 PPT / 教材 / 手写笔记 → 自动去噪总结《复习资料》+ 自动提取课件原图 + 生成【知识卡】与考题',
      past_exam: '老师现成试卷 / 往年题库（文档或拍照）→ 严格保留原题与选项 + 自动补全老师解析'
    };

    const renderSheet = () => {
      const existingOpts = this.store.data.decks
        .map(d => `<option value="${d.id}" ${targetDeckDraft === d.id ? 'selected' : ''}>追加到：${escapeHtml(d.name)}</option>`)
        .join('');

      const aiCfg = this.store.data.settings.ai || {};
      const keyReady = !!(aiCfg.apiKey && aiCfg.apiKey.trim());
      const extractedDocText = getCombinedDocText();
      const hasInput = Boolean(extractedDocText.trim() || selectedImages.length > 0);
      const totalItems = parsedCards.length + parsedNotes.length + parsedFlashcards.length;

      const costEst = estimateImportCost({
        textChars: extractedDocText.length,
        imageCount: selectedImages.length,
        importMode,
        includeExpanded,
        useWebSearch,
        aiConfig: aiCfg
      });

      const selectedFilesHtml = selectedFiles.length > 0
        ? `
          <div class="selected-files-card">
            <div style="display:flex;justify-content:space-between;align-items:center;">
              <strong style="font-size:12.5px;color:var(--text);">已选文件清单（${selectedFiles.length} 份 · 共 ${extractedDocText.length} 字）</strong>
              <button class="btn btn-soft btn-sm" id="btn-clear-all-files" style="padding:3px 8px;font-size:11px;color:var(--red);" ${aiBusy ? 'disabled' : ''}>清空全部</button>
            </div>
            ${selectedFiles
              .map(
                (f, idx) => `
                <div class="selected-file-row">
                  <div class="selected-file-meta">
                    <div class="selected-file-name">${escapeHtml(f.name)}</div>
                    <div class="selected-file-sub">
                      ${f.chars > 0 ? `已提 ${f.chars} 字` : '纯图/极少文字'}${f.numPages ? ` · ${f.numPages} 页` : ''}${f.images?.length ? ` · <span style="color:var(--green);font-weight:700;">已自动抠出 ${f.images.length} 张原图</span>` : ''}
                    </div>
                  </div>
                  ${
                    f.ext === 'pdf'
                      ? `<button class="btn btn-outline btn-sm" data-extract-pdf-idx="${idx}" style="padding:4px 8px;font-size:11px;flex-shrink:0;" ${aiBusy ? 'disabled' : ''}>提页图</button>`
                      : ''
                  }
                  <button class="file-del-btn" data-del-file-idx="${idx}" title="移除此文件" ${aiBusy ? 'disabled' : ''}>×</button>
                </div>
              `
              )
              .join('')}
          </div>
        `
        : '';

      const imgThumbsHtml = selectedImages.length > 0
        ? `
          <div style="display:flex;justify-content:space-between;align-items:center;font-size:11.5px;color:var(--text-sub);">
            <span>共 ${selectedImages.length} 张原图（点击缩略图可 3x 全屏放大）</span>
            <button class="icon-btn" id="btn-clear-all-imgs" style="font-size:11.5px;color:var(--red);" ${aiBusy ? 'disabled' : ''}>清空图片</button>
          </div>
          <div class="img-thumb-grid">
            ${selectedImages
              .map(
                (im, idx) => `
                <div class="img-thumb-item" data-preview-img="${idx}" style="cursor:pointer;">
                  <img src="${im.dataUrl}" alt="${escapeHtml(im.name)}" />
                  <button class="img-thumb-del" data-del-img="${idx}" ${aiBusy ? 'disabled' : ''}>×</button>
                  <div class="img-thumb-meta">${escapeHtml(im.pageLabel || (im.isOriginal ? '原图' : '压缩'))} · ${im.sizeBytes >= 1024 * 1024 ? `${(im.sizeBytes / 1024 / 1024).toFixed(1)}M` : `${Math.max(1, Math.round(im.sizeBytes / 1024))}K`}</div>
                </div>
              `
              )
              .join('')}
          </div>
        `
        : '';

      const visionWarnHtml = selectedImages.length > 0 && !costEst.supportsVision
        ? `
          <div style="font-size:11.5px;color:#B45309;background:var(--amber-soft);padding:8px 10px;border-radius:10px;line-height:1.5;">
            <strong>识图提示：</strong>当前所选 <strong>${escapeHtml(aiCfg.model || 'deepseek-flash')}</strong> 为纯文本模型，无法直接识别图片内容（导入时仍会帮你把这 ${selectedImages.length} 张原图无损存入本课程图库，并按文字出题）。<br/>
            如需 AI 直接看懂流程图/公式图片，可在上方切换免费 <strong>智谱清言（自动切免费 GLM-4.6V 识图）</strong> 或 <strong>Google Gemini</strong>，或切「方案一 · 豆包」零费用识图！
          </div>
        `
        : '';

      const methodPanelHtml =
        activeTab === 'auto'
          ? `
            <div class="card" style="display:flex;flex-direction:column;gap:10px;padding:${showApiConfigBox ? '14px' : '11px 14px'};">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
                <span style="font-size:13px;font-weight:700;display:inline-flex;align-items:center;gap:6px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
                  ${keyReady ? `<span style="color:var(--green);">✓</span><span>${escapeHtml(aiCfg.model || 'deepseek-flash')} 已就绪</span>` : '<span>请填写大模型 API Key</span>'}
                </span>
                <button class="btn btn-soft btn-sm" id="btn-toggle-api-box" style="padding:4px 9px;font-size:11.5px;flex-shrink:0;">
                  ${showApiConfigBox ? '收起' : '更换 / 配置'}
                </button>
              </div>
              ${
                showApiConfigBox
                  ? `
                    <input class="text-input" id="imp-apikey" type="password" value="${escapeHtml(aiCfg.apiKey || '')}" placeholder="粘贴 DeepSeek / 智谱 / Gemini / GPT Key（仅存本机）" />
                    <div style="display:flex;gap:8px;align-items:center;">
                      <select class="select-input" id="imp-provider" style="flex:1;padding:8px 10px;font-size:12.5px;">
                        ${Object.entries(AI_PROVIDERS)
                          .map(([k, v]) => `<option value="${k}" ${(aiCfg.provider || 'deepseek') === k ? 'selected' : ''}>${escapeHtml(v.name)}</option>`)
                          .join('')}
                      </select>
                      <button class="btn btn-outline btn-sm" id="btn-quick-save-key">保存 Key</button>
                    </div>
                  `
                  : ''
              }
            </div>

            <!-- 1. 文档多选（.pptx/.docx 自动提取无损原图，.pdf 支持一键高清提页图） -->
            <label class="upload-box" for="file-auto-doc">
              <strong style="display:inline-flex;align-items:center;gap:6px;">${ICONS.upload}<span>${selectedFiles.length ? `继续追加课件 / 文档（当前已选 ${selectedFiles.length} 份）` : '选择课程 PPT (.pptx) / Word / PDF'}</span></strong>
              <span>支持多选 .pptx（自动无损抠图）/ .docx / .pdf（支持一键转高清原图），老版 .ppt 自动弹转换指引</span>
              <input type="file" id="file-auto-doc" accept=".pptx,.ppt,.docx,.pdf,.txt,.md" multiple class="hidden" />
            </label>

            ${selectedFilesHtml}

            <!-- 2. 原图池（自动抠出的课件原图 + 手动拍照/相册原图，零压缩！） -->
            <div class="card" style="display:flex;flex-direction:column;gap:10px;">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
                <strong style="font-size:13.5px;display:inline-flex;align-items:center;gap:6px;">${ICONS.camera}<span>课件原图 / 拍照识图</span></strong>
                <button class="btn ${keepOriginalImg ? 'btn-primary' : 'btn-outline'} btn-sm" id="btn-toggle-orig" style="padding:4px 9px;font-size:11.5px;">
                  ${keepOriginalImg ? '✓ 原图高清（不压缩）' : '省流量压缩模式'}
                </button>
              </div>
              <div style="font-size:11.5px;color:var(--text-sub);line-height:1.5;">
                ${keepOriginalImg ? '当前为<strong>零压缩原画质</strong>：PPTX/DOCX 会自动抠图入池，PDF 可点上方「提页图」自动转原图，也可手动补传手机截图/板书。' : '当前为省流量压缩模式，若拍的范围很大字迹较小建议切回原图高清。'}
              </div>
              <label class="btn btn-soft btn-block btn-sm" for="file-auto-img" style="text-align:center;">
                + 拍照或从相册补选原图（当前池内 ${selectedImages.length} 张）
              </label>
              <input type="file" id="file-auto-img" accept="image/*" multiple class="hidden" />
              ${imgThumbsHtml}
              ${
                selectedImages.length > 0
                  ? `
                    <label style="display:flex;align-items:center;gap:8px;font-size:12px;color:var(--text);cursor:pointer;">
                      <input type="checkbox" id="chk-save-media" ${saveMediaToVault ? 'checked' : ''} style="width:16px;height:16px;accent-color:var(--primary);" />
                      <span>将以上原图无损存入本课程离线图库（复习资料和题目随时 3x 放大看）</span>
                    </label>
                  `
                  : ''
              }
              ${visionWarnHtml}
            </div>

            ${aiProgressMsg ? `<div class="ai-status-bar">${escapeHtml(aiProgressMsg)}</div>` : ''}

            <!-- 3. 透明计费扩展项（全部默认关闭，清晰标明收费/免费！） -->
            <div class="card" style="display:flex;flex-direction:column;gap:10px;padding:12px 13px;">
              <label style="display:flex;align-items:flex-start;gap:10px;cursor:pointer;">
                <input type="checkbox" id="chk-auto-expanded" ${includeExpanded ? 'checked' : ''} style="width:17px;height:17px;margin-top:2px;accent-color:var(--primary);flex-shrink:0;" />
                <span style="font-size:12.5px;line-height:1.5;">
                  <strong>同时生成「名校拓展」期末真题（12~16题）</strong>
                  <span class="fee-badge ${costEst.isFree ? 'free' : 'paid'}">${costEst.expandedFeeTag}</span><br/>
                  <small style="color:var(--text-sub);">默认关闭。开启后会多发起 1 次大模型请求补充名校高频考点真题。</small>
                </span>
              </label>
              ${
                includeExpanded
                  ? `
                    <label style="display:flex;align-items:flex-start;gap:10px;cursor:pointer;padding-top:8px;border-top:1px dashed var(--border);">
                      <input type="checkbox" id="chk-web-search" ${useWebSearch ? 'checked' : ''} style="width:17px;height:17px;margin-top:2px;accent-color:var(--primary);flex-shrink:0;" />
                      <span style="font-size:12.5px;line-height:1.5;">
                        <strong>🌐 开启官方实时联网搜索真实名校真题</strong>
                        <span class="fee-badge ${costEst.isFree ? 'free' : 'paid'}">${costEst.webSearchFeeTag}</span><br/>
                        <small style="color:var(--text-sub);">调用 DeepSeek / Gemini / 智谱官方联网搜索检索高校公开真题（${costEst.supportsWebSearch ? '当前平台支持' : '当前平台若不支持会自动降级'}；无 API 的同学请切方案一免费用豆包联网搜题）。</small>
                      </span>
                    </label>
                  `
                  : ''
              }
            </div>

            ${
              hasInput
                ? `<div class="cost-estimate-card"><strong>💰 本次消耗透明预估：</strong>${escapeHtml(costEst.summaryText)}</div>`
                : ''
            }

            <button class="btn btn-primary btn-block" id="btn-run-ai" ${!hasInput || aiBusy ? 'disabled' : ''}>
              ${
                aiBusy
                  ? 'AI 正在处理中，请稍候...'
                  : importMode === 'courseware'
                    ? '开始 AI 自动总结复习资料 + 生成知识卡与题库'
                    : importMode === 'past_exam'
                      ? '开始 AI 提取老师原题 + 补全详细解析'
                      : '开始 AI 保存复习资料 + 生成知识卡与题库'
              }
            </button>
          `
          : `
            <!-- 方案一重磅升级：直接导入豆包生成的 Word (.docx) / Markdown (.md) / PDF 文稿，不用复制几万字！ -->
            <label class="upload-box" for="file-doubao-doc" style="border-color:var(--green);background:var(--green-soft);">
              <strong style="color:var(--green);display:inline-flex;align-items:center;gap:6px;">${ICONS.upload}<span>直接导入豆包 / DeepSeek 生成的文件（推荐）</span></strong>
              <span>豆包回复太长生成了文稿？直接点下载保存后，在这里选 <strong>.docx (Word) / .md / .pdf / .txt / .json</strong>，1 秒全量解析免复制！</span>
              <input type="file" id="file-doubao-doc" accept=".docx,.md,.txt,.pdf,.json" class="hidden" />
            </label>

            <div class="card" style="display:flex;flex-direction:column;gap:10px;">
              <strong style="font-size:13.5px;color:var(--text);">还没让豆包整理？先复制专用提示词（全免费）</strong>
              <div style="font-size:12px;color:var(--text-sub);line-height:1.5;">
                把对应提示词连同老师 PPT / 手写笔记照片发给免费<strong>豆包 App</strong>，收到文字就粘贴到下面，收到 Word/.md 文件直接点上面绿框导入！
              </div>
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
                <button class="btn btn-soft btn-sm" id="btn-cp-cw">① PPT 总结提示词</button>
                <button class="btn btn-soft btn-sm" id="btn-cp-img">② 拍照识图提示词</button>
                <button class="btn btn-soft btn-sm" id="btn-cp-exam">③ 试卷原题提示词</button>
                <button class="btn btn-soft btn-sm" id="btn-cp-web">④ 联网搜名校真题</button>
              </div>
              <label class="btn btn-outline btn-sm btn-block" for="file-manual-merge" style="text-align:center;">本地提取合并多份 PPT / PDF 文字给豆包</label>
              <input type="file" id="file-manual-merge" accept=".pptx,.ppt,.docx,.pdf,.txt,.md" multiple class="hidden" />
            </div>

            <div class="card" style="display:flex;flex-direction:column;gap:10px;">
              <label style="font-size:12px;font-weight:700;color:var(--text-sub);">或直接粘贴豆包回复的文字（支持 [复习资料]/[知识卡]/[试题]）</label>
              <textarea class="textarea-input" id="paste-input" placeholder="[复习资料] 本章核心重点&#10;- 要点1...&#10;&#10;[知识卡] 核心概念？&#10;背面：必背要点...&#10;&#10;[单选] 题干...&#10;A. 选项一&#10;B. 选项二&#10;答案：A&#10;解析：..."></textarea>
              <button class="btn btn-soft btn-sm" id="btn-parse-text">解析上方文字并预览</button>
            </div>
          `;

      const counts = {
        single: parsedCards.filter(c => c.type === 'choice').length,
        multi: parsedCards.filter(c => c.type === 'multi').length,
        cloze: parsedCards.filter(c => c.type === 'cloze').length,
        judge: parsedCards.filter(c => c.type === 'judge').length,
        essay: parsedCards.filter(c => c.type === 'essay').length
      };

      this.dom.sheetOverlay.innerHTML = `
        <div class="sheet-header">
          <button class="icon-btn" id="imp-back">← 返回</button>
          <strong class="sheet-title">导入新课程资料</strong>
          <button class="btn btn-soft btn-sm" id="imp-guide-btn">导入说明</button>
        </div>

        <div class="sheet-body">
          <!-- 资料类型三模式切换开关 -->
          <div class="card" style="display:flex;flex-direction:column;gap:8px;padding:12px;">
            <strong style="font-size:12.5px;color:var(--text-sub);">选择你要导入的资料类型</strong>
            <div class="mode-pills">
              <button class="mode-pill ${importMode === 'courseware' ? 'active' : ''}" data-impmode="courseware">课件 / PPT</button>
              <button class="mode-pill ${importMode === 'past_exam' ? 'active' : ''}" data-impmode="past_exam">老师试卷</button>
              <button class="mode-pill ${importMode === 'review_doc' ? 'active' : ''}" data-impmode="review_doc">复习资料★推荐</button>
            </div>
            <div style="font-size:11.5px;color:var(--primary);line-height:1.45;">${modeDescMap[importMode]}</div>
          </div>

          <div class="mode-pills">
            <button class="mode-pill ${activeTab === 'auto' ? 'active' : ''}" data-imptab="auto">方案二 · AI全自动</button>
            <button class="mode-pill ${activeTab === 'manual' ? 'active' : ''}" data-imptab="manual">方案一 · 零费用(豆包)</button>
          </div>

          ${methodPanelHtml}

          <div class="card" style="display:flex;flex-direction:column;gap:10px;">
            <label style="font-size:12px;font-weight:700;color:var(--text-sub);">保存到哪门课程（课程间严格独立）</label>
            <select class="select-input" id="imp-target">
              <option value="__new__" ${targetDeckDraft === '__new__' ? 'selected' : ''}>新建一门独立课程</option>
              ${existingOpts}
            </select>
            <input class="text-input ${targetDeckDraft !== '__new__' ? 'hidden' : ''}" id="imp-course-name" value="${escapeHtml(courseNameDraft)}" placeholder="输入课程名称（如：高等数学 / 考研英语 / 计算机网络）" />
          </div>

          ${
            totalItems > 0
              ? `
                <div class="card" style="display:flex;flex-direction:column;gap:6px;background:var(--green-soft);border-color:rgba(22,163,74,0.28);">
                  <strong style="font-size:13px;color:var(--green);">待入库成果预览</strong>
                  <div style="font-size:12px;color:var(--text);">
                    📘 复习资料：<strong>${parsedNotes.length}</strong> 份 · 🃏 知识卡：<strong>${parsedFlashcards.length}</strong> 张 · 📝 考题：<strong>${parsedCards.length}</strong> 道（单${counts.single} 多${counts.multi} 填${counts.cloze} 判${counts.judge} 论${counts.essay}）
                  </div>
                </div>
                ${parsedCards
                  .slice(0, 40)
                  .map(
                    (c, idx) => `
                    <div class="preview-item">
                      <div class="preview-item-main">
                        <div style="font-size:11px;color:var(--primary);">[${typeLabel(c.type)}] ${escapeHtml(c.chapter || '核心重点')}</div>
                        <div class="preview-item-q">${escapeHtml(truncateOption(c.prompt))}</div>
                        <div class="preview-item-a">答案：${escapeHtml(truncateOption(formatAnswerText(c.answer)))}</div>
                      </div>
                      <button class="icon-btn" style="color:var(--red);font-size:12px;" data-del-p="${idx}">删</button>
                    </div>
                  `
                  )
                  .join('')}
              `
              : ''
          }
        </div>

        <div class="rating-bar" style="grid-template-columns:1fr;">
          <button class="btn btn-primary btn-block" id="btn-save-import" ${totalItems === 0 || aiBusy ? 'disabled' : ''}>
            确认导入（${parsedNotes.length} 资料 · ${parsedFlashcards.length} 知识卡 · ${parsedCards.length} 题）
          </button>
        </div>
      `;

      this.dom.sheetOverlay.classList.remove('hidden');
      document.getElementById('imp-back').onclick = () => this.closeSheet();
      document.getElementById('imp-guide-btn').onclick = () =>
        this.openImportGuideModal(chosen => {
          activeTab = chosen;
          renderSheet();
        });

      this.dom.sheetOverlay.querySelectorAll('[data-impmode]').forEach(btn => {
        btn.onclick = () => {
          if (aiBusy) return;
          importMode = btn.dataset.impmode;
          renderSheet();
        };
      });

      this.dom.sheetOverlay.querySelectorAll('[data-imptab]').forEach(btn => {
        btn.onclick = () => {
          if (aiBusy) return;
          activeTab = btn.dataset.imptab;
          renderSheet();
        };
      });

      const targetSelect = document.getElementById('imp-target');
      const nameInput = document.getElementById('imp-course-name');
      targetSelect.onchange = () => {
        targetDeckDraft = targetSelect.value;
        nameInput.classList.toggle('hidden', targetDeckDraft !== '__new__');
      };
      nameInput.oninput = () => { courseNameDraft = nameInput.value; };

      // ---- 方案二事件绑定 ----
      if (activeTab === 'auto') {
        const toggleApiBtn = document.getElementById('btn-toggle-api-box');
        if (toggleApiBtn) {
          toggleApiBtn.onclick = () => {
            showApiConfigBox = !showApiConfigBox;
            renderSheet();
          };
        }

        const keyEl = document.getElementById('imp-apikey');
        const provEl = document.getElementById('imp-provider');

        const saveInlineKey = () => {
          if (!provEl || !keyEl) return;
          const pKey = provEl.value;
          const pDef = AI_PROVIDERS[pKey] || AI_PROVIDERS.deepseek;
          const prev = this.store.data.settings.ai || {};
          this.store.data.settings.ai = {
            provider: pKey,
            apiUrl: pKey === 'custom' ? (prev.apiUrl || '') : pDef.url,
            model: pKey === 'custom' ? (prev.model || '') : pDef.model,
            apiKey: keyEl.value.trim()
          };
          this.store.save();
        };

        if (provEl) provEl.onchange = () => { saveInlineKey(); renderSheet(); };
        if (keyEl) keyEl.oninput = () => saveInlineKey();
        const quickSaveBtn = document.getElementById('btn-quick-save-key');
        if (quickSaveBtn) {
          quickSaveBtn.onclick = () => {
            saveInlineKey();
            showApiConfigBox = false;
            this.showToast('API Key 已保存在本机（仅本地可见）');
            renderSheet();
          };
        }

        document.getElementById('btn-toggle-orig').onclick = () => {
          keepOriginalImg = !keepOriginalImg;
          this.showToast(keepOriginalImg ? '已切换为原图高清（不压缩）' : '已切换为省流量压缩模式');
          renderSheet();
        };

        document.getElementById('file-auto-doc').onchange = async e => {
          const files = e.target.files;
          if (!files || files.length === 0) return;
          aiProgressMsg = `正在手机本地提取 ${files.length} 份课件文字与原画质图片...`;
          renderSheet();
          const res = await extractFilesBatch(files);
          if (res.legacyPptFiles.length > 0) this.openLegacyPptWarningModal(res.legacyPptFiles);

          let addedCount = 0;
          let dupCount = 0;
          let autoImgCount = 0;
          let firstScannedPdfItem = null;

          for (const pf of res.processedFiles) {
            const exists = selectedFiles.some(x => x.name === pf.name && x.size === pf.size);
            if (exists) {
              dupCount++;
              continue;
            }
            selectedFiles.push(pf);
            addedCount++;
            if (pf.images && pf.images.length > 0) {
              selectedImages.push(...pf.images);
              autoImgCount += pf.images.length;
            }
            if (pf.isLikelyScanned && pf.ext === 'pdf' && !firstScannedPdfItem) {
              firstScannedPdfItem = pf;
            }
          }

          if (!courseNameDraft && selectedFiles[0]) {
            courseNameDraft = selectedFiles[0].name.replace(/\.[^.]+$/, '');
          }
          if (selectedFiles[0]) {
            sourceLabel = `AI · ${selectedFiles[0].name}`;
          }

          const totalChars = getCombinedDocText().length;
          if (addedCount > 0) {
            aiProgressMsg = `已加载 ${selectedFiles.length} 份文件（共 ${totalChars} 字${autoImgCount > 0 ? `，并自动抠出 ${autoImgCount} 张课件原图` : ''}）${dupCount > 0 ? `，自动跳过 ${dupCount} 份重复文件` : ''}${res.errors.length ? '；提示：' + res.errors.join('；') : ''}。`;
          } else if (dupCount > 0) {
            aiProgressMsg = `所选文件已在列表中，已自动跳过 ${dupCount} 份重复文件。`;
            this.showToast('该文件已在列表中，已跳过重复');
          } else if (res.errors.length > 0) {
            aiProgressMsg = res.errors.join('；');
          } else {
            aiProgressMsg = '未提取到文字（若为老版 .ppt 请先按弹窗指引转换）。';
          }
          renderSheet();

          if (res.scannedPdfFiles.length > 0) {
            this.openScannedPdfWarningModal(res.scannedPdfFiles, {
              onAutoExtract: firstScannedPdfItem
                ? () =>
                    this.openPdfPageExtractModal(firstScannedPdfItem, imgs => {
                      selectedImages.push(...imgs);
                      aiProgressMsg = `已自动高清渲染 ${imgs.length} 页 PDF 原图（零压缩 PNG），已放入下方原图池！`;
                      this.showToast(`成功提取 ${imgs.length} 张高清 PDF 页图`);
                      renderSheet();
                    })
                : null
            });
          }
        };

        // 单个删除已选文件 & 一键清空 & PDF 单文件提页图
        this.dom.sheetOverlay.querySelectorAll('[data-del-file-idx]').forEach(btn => {
          btn.onclick = () => {
            const idx = Number(btn.dataset.delFileIdx);
            const removed = selectedFiles[idx];
            selectedFiles.splice(idx, 1);
            if (removed) {
              // 同步移除该文件自动抠出的原图，避免残留
              selectedImages = selectedImages.filter(im => im.sourceFileName !== removed.name);
              this.showToast(`已移除「${removed.name}」`);
            }
            aiProgressMsg = selectedFiles.length
              ? `已更新文件列表：剩余 ${selectedFiles.length} 份（共 ${getCombinedDocText().length} 字）`
              : '';
            renderSheet();
          };
        });
        const clearFilesBtn = document.getElementById('btn-clear-all-files');
        if (clearFilesBtn) {
          clearFilesBtn.onclick = () => {
            const names = new Set(selectedFiles.map(f => f.name));
            selectedFiles = [];
            selectedImages = selectedImages.filter(im => !names.has(im.sourceFileName));
            aiProgressMsg = '';
            this.showToast('已清空全部已选文件');
            renderSheet();
          };
        }
        this.dom.sheetOverlay.querySelectorAll('[data-extract-pdf-idx]').forEach(btn => {
          btn.onclick = () => {
            const pf = selectedFiles[Number(btn.dataset.extractPdfIdx)];
            if (!pf) return;
            this.openPdfPageExtractModal(pf, imgs => {
              selectedImages.push(...imgs);
              aiProgressMsg = `已自动高清提取 ${imgs.length} 页 PDF 原图，放入原图池！`;
              this.showToast(`成功提取 ${imgs.length} 张 PDF 高清原图`);
              renderSheet();
            });
          };
        });

        document.getElementById('file-auto-img').onchange = async e => {
          const files = e.target.files;
          if (!files || files.length === 0) return;
          aiProgressMsg = `正在读取 ${files.length} 张${keepOriginalImg ? '高清原图（不压缩）' : '压缩图片'}...`;
          renderSheet();
          try {
            let oversizeWarn = false;
            for (const f of Array.from(files)) {
              const im = await readImageFileAsDataUrl(f, { keepOriginal: keepOriginalImg });
              im.pageLabel = im.isOriginal ? '相册原图' : '压缩图';
              im.caption = f.name.replace(/\.[^.]+$/, '');
              im.blob = keepOriginalImg ? f : null;
              if (im.sizeBytes > 15 * 1024 * 1024) oversizeWarn = true;
              selectedImages.push(im);
            }
            if (!courseNameDraft) courseNameDraft = '拍照笔记复习课';
            aiProgressMsg = `已添加 ${selectedImages.length} 张${keepOriginalImg ? '高清原图' : '图片'}${oversizeWarn ? '（注意：有图片超过 15MB，若接口拒收可切省流量模式）' : ''}，可点击下方开始处理。`;
          } catch (err) {
            aiProgressMsg = err.message || '图片读取失败';
          }
          renderSheet();
        };

        this.dom.sheetOverlay.querySelectorAll('[data-del-img]').forEach(b => {
          b.onclick = e => {
            e.stopPropagation();
            selectedImages.splice(Number(b.dataset.delImg), 1);
            renderSheet();
          };
        });
        this.dom.sheetOverlay.querySelectorAll('[data-preview-img]').forEach(el => {
          el.onclick = e => {
            if (e.target.closest('[data-del-img]')) return;
            const im = selectedImages[Number(el.dataset.previewImg)];
            if (im) openImageLightbox(im.dataUrl, im.caption || im.pageLabel || im.name);
          };
        });
        const clearImgsBtn = document.getElementById('btn-clear-all-imgs');
        if (clearImgsBtn) {
          clearImgsBtn.onclick = () => {
            selectedImages = [];
            this.showToast('已清空原图池');
            renderSheet();
          };
        }

        const chkSaveMedia = document.getElementById('chk-save-media');
        if (chkSaveMedia) chkSaveMedia.onchange = () => { saveMediaToVault = chkSaveMedia.checked; };

        const chkExp = document.getElementById('chk-auto-expanded');
        if (chkExp) chkExp.onchange = () => {
          includeExpanded = chkExp.checked;
          if (!includeExpanded) useWebSearch = false;
          renderSheet();
        };
        const chkWeb = document.getElementById('chk-web-search');
        if (chkWeb) chkWeb.onchange = () => {
          useWebSearch = chkWeb.checked;
          renderSheet();
        };

        document.getElementById('btn-run-ai').onclick = async () => {
          saveInlineKey();
          const cfg = this.store.data.settings.ai;
          if (!cfg.apiKey) {
            this.showToast('请先粘贴 API Key，或切换到方案一零费用配合豆包导入');
            return;
          }
          const docTextNow = getCombinedDocText();
          const estNow = estimateImportCost({
            textChars: docTextNow.length,
            imageCount: selectedImages.length,
            importMode,
            includeExpanded,
            useWebSearch,
            aiConfig: cfg
          });
          // 纯文本模型（如 DeepSeek）若没有提取到文字且只有图片，友好提示切换免费视觉模型
          const imgsForAi = estNow.supportsVision ? selectedImages : [];
          if (!docTextNow.trim() && imgsForAi.length === 0) {
            this.showToast('当前模型不支持直接看图，请先切免费「智谱清言」识图或切方案一用豆包！');
            return;
          }

          aiBusy = true;
          aiProgressMsg = '正在连接大模型启动智能分析流水线...';
          renderSheet();
          try {
            const result = await runSmartImportPipeline({
              importMode,
              rawText: docTextNow,
              images: imgsForAi,
              courseName: courseNameDraft || selectedFiles[0]?.name?.replace(/\.[^.]+$/, '') || '专业课',
              sourceLabel,
              includeExpanded,
              useWebSearch,
              aiConfig: cfg,
              onProgress: msg => {
                aiProgressMsg = msg;
                const bar = this.dom.sheetOverlay.querySelector('.ai-status-bar');
                if (bar) bar.textContent = aiProgressMsg;
              }
            });
            parsedNotes = result.notes || [];
            parsedFlashcards = result.flashcards || [];
            parsedCards = result.cards || [];
            const expN = parsedCards.filter(c => c.origin === 'expanded').length;
            aiProgressMsg = `全部完成！生成 ${parsedNotes.length} 份复习资料、${parsedFlashcards.length} 张知识卡、${parsedCards.length - expN} 道资料题${expN > 0 ? ` + ${expN} 道${useWebSearch ? '名校联网真题' : '名校拓展题'}` : ''}${selectedImages.length && saveMediaToVault ? `（确认导入时将自动无损存入 ${selectedImages.length} 张原图）` : ''}。`;
            this.showToast(`AI 成功生成 ${parsedCards.length} 题 + ${parsedFlashcards.length} 知识卡`);
          } catch (err) {
            aiProgressMsg = `处理失败：${err.message}`;
            this.showToast('AI 处理失败，请查看上方提示');
          } finally {
            aiBusy = false;
            renderSheet();
          }
        };
      }

      // ---- 方案一事件绑定（豆包 / DeepSeek App 零费用） ----
      if (activeTab === 'manual') {
        const copyPrompt = async (txt, msg) => {
          try {
            await navigator.clipboard.writeText(txt);
            this.showToast(msg);
          } catch {
            this.showToast('复制失败，请手动复制');
          }
        };

        document.getElementById('btn-cp-cw').onclick = () => copyPrompt(AI_PROMPT_COURSEWARE, '已复制【课件/PPT 总结出题提示词】，发给豆包即可！');
        document.getElementById('btn-cp-img').onclick = () => copyPrompt(AI_PROMPT_IMAGE_NOTES, '已复制【手写/拍照识图提示词】，连同照片发给豆包即可！');
        document.getElementById('btn-cp-exam').onclick = () => copyPrompt(AI_PROMPT_PAST_EXAM, '已复制【老师试卷原题提取提示词】，发给豆包即可！');
        document.getElementById('btn-cp-web').onclick = () => {
          const courseHint = courseNameDraft || this.store.getActiveDeck()?.name || '请在这里填你的课程名称';
          copyPrompt(AI_PROMPT_WEB_EXPANDED.replace('请在这里填你的课程名称', courseHint), '已复制【豆包联网搜名校真题提示词】，开启豆包联网发送即可！');
        };

        document.getElementById('file-manual-merge').onchange = async e => {
          const files = e.target.files;
          if (!files || files.length === 0) return;
          const res = await extractFilesBatch(files);
          if (res.legacyPptFiles.length > 0) this.openLegacyPptWarningModal(res.legacyPptFiles);
          if (res.scannedPdfFiles.length > 0) this.openScannedPdfWarningModal(res.scannedPdfFiles);
          if (res.combinedText) {
            const promptHead = importMode === 'past_exam' ? AI_PROMPT_PAST_EXAM : AI_PROMPT_COURSEWARE;
            const merged = `${promptHead}\n\n以下是我的原始课程资料：\n\n${res.combinedText}`;
            try {
              await navigator.clipboard.writeText(merged);
              this.showToast(`已提取 ${res.processedFiles.length} 份课件并连同提示词复制！直接去豆包粘贴发送`);
            } catch {
              const pEl = document.getElementById('paste-input');
              if (pEl) pEl.value = merged;
              this.showToast('已提取课件文本到下方框内，请全选复制发给豆包');
            }
          }
        };

        document.getElementById('file-doubao-doc').onchange = async e => {
          const file = e.target.files?.[0];
          if (!file) return;
          this.showToast(`正在离线解析「${file.name}」...`);
          try {
            const { rawText, pkg } = await parseStructuredFileOffline(file);
            parsedNotes = pkg.notes || [];
            parsedFlashcards = pkg.flashcards || [];
            parsedCards = (pkg.cards || []).filter(isValidStructuredCard);
            // 如果选中的是纯总结 Word/MD（没有 [单选] 等标签），也能直接存为课程电子复习资料！
            if (parsedNotes.length === 0 && parsedCards.length === 0 && parsedFlashcards.length === 0 && rawText.trim().length > 40) {
              parsedNotes = [{
                id: 'note_' + Date.now().toString(36),
                title: file.name.replace(/\.[^.]+$/, ''),
                content: rawText.trim(),
                source: `文稿直导 · ${file.name}`,
                createdAt: Date.now()
              }];
            }
            sourceLabel = `豆包/文稿 · ${file.name}`;
            if (!courseNameDraft) courseNameDraft = file.name.replace(/\.[^.]+$/, '').replace(/_?(期末复习|题库|重点).*/, '');
            renderSheet();
            this.showToast(`解析成功：${parsedNotes.length} 资料 · ${parsedFlashcards.length} 知识卡 · ${parsedCards.length} 题`);
          } catch (err) {
            this.showToast(err.message || '文件解析失败');
          }
        };

        document.getElementById('btn-parse-text').onclick = () => {
          const raw = document.getElementById('paste-input').value;
          const pkg = parseFullImportPackage(raw);
          parsedNotes = pkg.notes || [];
          parsedFlashcards = pkg.flashcards || [];
          parsedCards = (pkg.cards || []).filter(isValidStructuredCard);
          sourceLabel = '零费用 AI（豆包/DeepSeek）整理';
          renderSheet();
          const pEl = document.getElementById('paste-input');
          if (pEl) pEl.value = raw;
          if (parsedCards.length + parsedNotes.length + parsedFlashcards.length === 0) {
            this.showToast('未检测到 [复习资料]/[知识卡]/[单选]/[多选]/[填空]/[判断]/[论述] 标准格式');
          } else {
            this.showToast(`解析成功：${parsedNotes.length} 资料 · ${parsedFlashcards.length} 知识卡 · ${parsedCards.length} 题`);
          }
        };
      }

      this.dom.sheetOverlay.querySelectorAll('[data-del-p]').forEach(btn => {
        btn.onclick = () => {
          parsedCards.splice(Number(btn.dataset.delP), 1);
          renderSheet();
        };
      });

      document.getElementById('btn-save-import').onclick = async () => {
        if (parsedCards.length + parsedNotes.length + parsedFlashcards.length === 0) return;
        const tagged = parsedCards.map(c =>
          c.origin === 'expanded'
            ? { ...c, origin: 'expanded', originLabel: c.originLabel || '名校拓展' }
            : { ...c, origin: 'mine', originLabel: '我的资料' }
        );

        let targetDeck = null;
        if (targetDeckDraft === '__new__') {
          const name = (courseNameDraft || '').trim() || '新导入课程';
          targetDeck = this.store.addDeck(name, sourceLabel, tagged, parsedNotes, parsedFlashcards);
        } else {
          targetDeck = this.store.appendCardsToDeck(targetDeckDraft, tagged, parsedNotes, parsedFlashcards);
        }

        // 无损保存自动提取/手动选择的原图至 IndexedDB，并自动关联至复习资料和对应页码题目！
        let savedImgCount = 0;
        if (targetDeck && saveMediaToVault && selectedImages.length > 0) {
          const savedAssets = [];
          for (const im of selectedImages) {
            try {
              const saved = await saveImageAsset({
                deckId: targetDeck.id,
                blob: im.blob || null,
                dataUrl: im.dataUrl,
                name: im.name,
                pageLabel: im.pageLabel || '',
                caption: im.caption || im.pageLabel || im.name,
                mimeType: im.mimeType
              });
              savedAssets.push(saved);
              savedImgCount++;
            } catch {}
          }
          if (savedAssets.length > 0) {
            const allIds = savedAssets.map(a => a.id);
            if (parsedNotes.length > 0) {
              const firstNote = targetDeck.notes.find(n => n.id === parsedNotes[0].id);
              if (firstNote) {
                firstNote.imageIds = [...new Set([...(firstNote.imageIds || []), ...allIds])];
              }
            }
            // 按页码自动把课件原图挂载到引用了该页的题目上
            for (const c of tagged) {
              if (!c.refPage) continue;
              const numMatch = String(c.refPage).match(/\d+/);
              const matched = savedAssets.filter(a => {
                if (a.pageLabel && a.pageLabel === c.refPage) return true;
                if (numMatch && a.pageLabel && a.pageLabel.includes(numMatch[0])) return true;
                return false;
              });
              if (matched.length > 0) {
                const liveCard = targetDeck.cards.find(x => x.id === c.id);
                if (liveCard) {
                  liveCard.imageIds = [...new Set([...(liveCard.imageIds || []), ...matched.map(m => m.id)])];
                }
              }
            }
            this.store.save();
          }
        }

        this.showToast(
          targetDeckDraft === '__new__'
            ? `已新建「${targetDeck?.name}」${savedImgCount ? `（含 ${savedImgCount} 张无损原图）` : ''}`
            : `已追加 ${parsedNotes.length} 资料 · ${parsedFlashcards.length} 知识卡 · ${tagged.length} 题${savedImgCount ? ` · ${savedImgCount} 张原图` : ''}`
        );
        this.sourceFilter = 'all';
        this.closeSheet();
        this.render();
      };
    };

    renderSheet();

    if (!this.store.data.settings.seenImportGuide) {
      this.openImportGuideModal(chosen => {
        activeTab = chosen;
        renderSheet();
      });
    }
  }

  // ==================== 课程题库清单管理页 ====================
  openDeckManager(deckId) {
    const deck = this.store.data.decks.find(d => d.id === deckId);
    if (!deck) return;

    const listHtml = deck.cards
      .map(
        c => `
        <div class="preview-item">
          <div class="preview-item-main">
            <div style="font-size:11px;color:var(--primary);margin-bottom:2px;">[${c.origin === 'expanded' ? '名校拓展' : '我的资料'}] · [${typeLabel(c.type)}] ${escapeHtml(c.chapter || '')}</div>
            <div class="preview-item-q">${escapeHtml(c.prompt.replace(/\{\{([^}]+)\}\}/g, '$1'))}</div>
            <div class="preview-item-a">答案：${escapeHtml(truncateOption(formatAnswerText(c.answer)))}</div>
          </div>
          <button class="icon-btn" style="color:var(--red);font-size:12px;" data-del-card="${c.id}">删</button>
        </div>
      `
      )
      .join('');

    this.dom.sheetOverlay.innerHTML = `
      <div class="sheet-header">
        <button class="icon-btn" id="dm-back">← 返回</button>
        <strong style="font-size:15px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(deck.name)}</strong>
        <button class="icon-btn" style="color:var(--red);font-size:13px;" id="dm-delete">删课程</button>
      </div>
      <div class="sheet-body">
        <div class="section-label"><span>共 ${deck.cards.length} 道精编题</span><span>${escapeHtml(deck.source)}</span></div>
        ${listHtml}
      </div>
    `;
    this.dom.sheetOverlay.classList.remove('hidden');

    document.getElementById('dm-back').onclick = () => { this.closeSheet(); this.render(); };
    document.getElementById('dm-delete').onclick = () => {
      this.openDeleteDeckConfirmModal(deck, () => {
        this.closeSheet();
        this.render();
      });
    };
    this.dom.sheetOverlay.querySelectorAll('[data-del-card]').forEach(btn => {
      btn.onclick = () => {
        this.store.deleteCard(deck.id, btn.dataset.delCard);
        this.openDeckManager(deck.id);
      };
    });
  }

  // ==================== 刷题进度自动保存与断点续刷 ====================
  loadSavedSessionsMap() {
    try {
      const raw = localStorage.getItem(SAVED_SESSIONS_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  }

  writeSavedSessionsMap(map) {
    try {
      localStorage.setItem(SAVED_SESSIONS_KEY, JSON.stringify(map));
    } catch {
      // ignore storage quota
    }
  }

  getValidSavedSession(deckId, moduleMode) {
    const key = `${deckId}::${moduleMode}`;
    const map = this.loadSavedSessionsMap();
    const saved = map[key];
    if (!saved || !Array.isArray(saved.items) || saved.items.length === 0) return null;
    const deck = this.store.data.decks.find(d => d.id === deckId);
    if (!deck) return null;
    const cardIds = new Set(deck.cards.map(c => c.id));
    const validItems = saved.items.filter(it => cardIds.has(it.cardId));
    if (validItems.length === 0) return null;
    // 如果所有题都已评完，说明上次其实已经做完了，不再提示继续
    if (validItems.every(it => it.state?.rated)) return null;
    return { ...saved, items: validItems };
  }

  saveActiveSession() {
    const sess = this.session;
    if (!sess || !sess.sessionKey || sess.finished) return;
    const hasProgress =
      sess.doneCount > 0 ||
      sess.index > 0 ||
      sess.queue.some(it => it.state?.revealed || it.state?.rated || (it.state?.selectedIndices?.length || 0) > 0);
    if (!hasProgress) return;

    const map = this.loadSavedSessionsMap();
    map[sess.sessionKey] = {
      sessionKey: sess.sessionKey,
      deckId: sess.deckId,
      moduleMode: sess.moduleMode,
      title: sess.title,
      index: Math.min(sess.index, sess.queue.length - 1),
      doneCount: sess.doneCount,
      rememberedCount: sess.rememberedCount,
      updatedAt: Date.now(),
      items: sess.queue.map(it => ({
        deckId: it.deckId,
        deckName: it.deckName,
        cardId: it.card.id,
        state: it.state
      }))
    };
    this.writeSavedSessionsMap(map);
  }

  clearSavedSession(sessionKey) {
    if (!sessionKey) return;
    const map = this.loadSavedSessionsMap();
    if (map[sessionKey]) {
      delete map[sessionKey];
      this.writeSavedSessionsMap(map);
    }
  }

  clearSavedSessionsForDeck(deckId) {
    if (!deckId) return;
    const map = this.loadSavedSessionsMap();
    let changed = false;
    for (const key of Object.keys(map)) {
      if (key.startsWith(`${deckId}::`)) {
        delete map[key];
        changed = true;
      }
    }
    if (changed) this.writeSavedSessionsMap(map);
  }

  openResumeModal(saved, onContinue, onRestart) {
    const ratedCnt = saved.items.filter(it => it.state?.rated).length;
    const curPos = Math.min(saved.index + 1, saved.items.length);
    const backdrop = document.createElement('div');
    backdrop.className = 'guide-backdrop';
    backdrop.innerHTML = `
      <div class="guide-modal">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <strong style="font-size:16px;">发现上次未完成的进度</strong>
          <button class="icon-btn" id="rs-close">取消</button>
        </div>
        <div class="guide-method-card highlight">
          <span class="guide-tag">${escapeHtml(saved.title || '专项复习')}</span>
          <strong style="font-size:14.5px;">上次做到第 ${curPos} / ${saved.items.length} 题（已评 ${ratedCnt} 题）</strong>
          <div class="guide-steps">
            选择「继续上次进度」会无缝恢复你离开时的位置，前面做过的题与老师解析也可以随时往前翻看。
          </div>
        </div>
        <button class="btn btn-primary btn-block" id="rs-continue">继续上次进度（第 ${curPos}/${saved.items.length} 题）</button>
        <button class="btn btn-outline btn-block" id="rs-restart">重新开始新的一轮</button>
      </div>
    `;
    this.dom.appShell.appendChild(backdrop);

    const close = () => backdrop.remove();
    backdrop.addEventListener('click', e => { if (e.target === backdrop) close(); });
    backdrop.querySelector('#rs-close').onclick = close;
    backdrop.querySelector('#rs-continue').onclick = () => { close(); onContinue(); };
    backdrop.querySelector('#rs-restart').onclick = () => { close(); onRestart(); };
  }

  restoreSavedSession(saved) {
    const deckMap = new Map(this.store.data.decks.map(d => [d.id, d]));
    const queue = [];
    for (const it of saved.items) {
      const deck = deckMap.get(it.deckId);
      const card = deck?.cards.find(c => c.id === it.cardId);
      if (card) {
        queue.push({
          deckId: deck.id,
          deckName: deck.name,
          card,
          state: { ...createEmptyItemState(), ...(it.state || {}) }
        });
      }
    }
    if (queue.length === 0) {
      this.showToast('原进度题目已变动，已为你开启新的一轮');
      this.startCourseSession(saved.deckId, saved.moduleMode, true);
      return;
    }

    this.session = {
      sessionKey: saved.sessionKey,
      deckId: saved.deckId,
      moduleMode: saved.moduleMode,
      title: saved.title || '碎片复习',
      queue,
      index: Math.max(0, Math.min(saved.index || 0, queue.length - 1)),
      doneCount: saved.doneCount || 0,
      rememberedCount: saved.rememberedCount || 0,
      finished: false
    };
    this.renderStudySheet();
  }

  // ==================== 5 大刷题模块（支持随时回看已做题目 + 退出保存断点续刷） ====================
  startCourseSession(deckId, moduleMode, forceRestart = false) {
    const deck = this.store.data.decks.find(d => d.id === deckId);
    if (!deck) return;

    const sessionKey = `${deckId}::${moduleMode}`;
    if (!forceRestart) {
      const saved = this.getValidSavedSession(deckId, moduleMode);
      if (saved) {
        this.openResumeModal(
          saved,
          () => this.restoreSavedSession(saved),
          () => this.startCourseSession(deckId, moduleMode, true)
        );
        return;
      }
    } else {
      this.clearSavedSession(sessionKey);
    }

    const batch = this.store.data.settings.batchSize || 10;
    const pool = this.filterBySource(deck.cards);
    let filtered = [];

    if (moduleMode === 'random') {
      filtered = shuffleArray(pool);
    } else if (moduleMode === 'choice') {
      filtered = shuffleArray(pool.filter(c => c.type === 'choice' || c.type === 'multi'));
    } else if (moduleMode === 'cloze') {
      filtered = shuffleArray(pool.filter(c => c.type === 'cloze'));
    } else if (moduleMode === 'judge') {
      filtered = shuffleArray(pool.filter(c => c.type === 'judge'));
    } else if (moduleMode === 'essay') {
      filtered = shuffleArray(pool.filter(c => c.type === 'essay'));
    }

    // 优先排到期复习和未掌握的题
    const now = Date.now();
    const dueFirst = [
      ...filtered.filter(c => c.srs?.isMistake),
      ...filtered.filter(c => !c.srs?.isMistake && isCardDue(c, now)),
      ...filtered.filter(c => !c.srs?.isMistake && !isCardDue(c, now))
    ];

    const selected = dueFirst.slice(0, batch).map(card => ({
      deckId: deck.id,
      deckName: deck.name,
      card,
      state: createEmptyItemState()
    }));

    if (selected.length === 0) {
      this.showToast('当前题源下该专项暂无题目');
      return;
    }

    const modeTitles = {
      random: '随机综合',
      choice: '选择题专项',
      cloze: '填空题专项',
      judge: '判断改错',
      essay: '分析论述'
    };

    this.session = {
      sessionKey,
      deckId: deck.id,
      moduleMode,
      title: modeTitles[moduleMode] || '碎片复习',
      queue: selected,
      index: 0,
      doneCount: 0,
      rememberedCount: 0,
      finished: false
    };

    this.renderStudySheet();
  }

  startMistakeSession(mistakes, customTitle = '错题重刷') {
    const selected = shuffleArray(mistakes).map(m => ({
      deckId: m.deckId,
      deckName: m.deckName,
      card: m.card,
      state: createEmptyItemState()
    }));

    this.session = {
      sessionKey: null,
      deckId: null,
      moduleMode: 'mistakes',
      title: customTitle,
      queue: selected,
      index: 0,
      doneCount: 0,
      rememberedCount: 0,
      finished: false
    };

    this.renderStudySheet();
  }

  findNextUnratedIndex(fromIdx = 0) {
    const sess = this.session;
    if (!sess) return -1;
    for (let i = fromIdx; i < sess.queue.length; i++) {
      if (!sess.queue[i].state?.rated) return i;
    }
    for (let i = 0; i < Math.min(fromIdx, sess.queue.length); i++) {
      if (!sess.queue[i].state?.rated) return i;
    }
    return -1;
  }

  renderStudySheet() {
    const sess = this.session;
    if (!sess) return;

    if (sess.finished) {
      this.clearSavedSession(sess.sessionKey);
      const ratePct = sess.doneCount > 0 ? Math.round((sess.rememberedCount / sess.doneCount) * 100) : 100;
      const streak = this.store.data.stats.streakDays || 1;
      this.dom.sheetOverlay.innerHTML = `
        <div class="sheet-header">
          <button class="icon-btn" id="st-close">完成</button>
          <strong class="sheet-title">${escapeHtml(sess.title)} · 完成</strong>
          <span style="width:44px;flex-shrink:0;"></span>
        </div>
        <div class="sheet-body sheet-anim" style="justify-content:center;align-items:center;text-align:center;">
          <div class="card" style="width:100%;padding:26px 20px;display:flex;flex-direction:column;align-items:center;gap:12px;">
            ${buildProgressRingSvg(ratePct, '牢固掌握', 'var(--primary)')}
            <div style="font-size:16px;font-weight:800;">本轮完成 ${sess.doneCount} 题！</div>
            <div style="font-size:13px;color:var(--text-sub);margin-bottom:4px;line-height:1.55;">
              本次牢固掌握 ${sess.rememberedCount} 题 · 已自动记入「今日已刷」<br/>
              连续坚持复习第 <strong>${streak}</strong> 天
            </div>
            <button class="btn btn-primary btn-block" id="st-finish-btn">返回课程首页</button>
            <button class="btn btn-outline btn-block" id="st-review-done">翻看本轮做过的题</button>
          </div>
        </div>
      `;
      this.dom.sheetOverlay.classList.remove('hidden');
      hapticTap('success');
      document.getElementById('st-close').onclick = () => { this.closeSheet(); this.render(); };
      document.getElementById('st-finish-btn').onclick = () => { this.closeSheet(); this.render(); };
      document.getElementById('st-review-done').onclick = () => {
        sess.finished = false;
        sess.index = 0;
        this.renderStudySheet();
      };
      return;
    }

    const item = sess.queue[sess.index];
    const st = item.state || (item.state = createEmptyItemState());
    const card = item.card;
    const displayMode = card.type || 'choice';
    const ratedTotal = sess.queue.filter(it => it.state?.rated).length;
    const pct = Math.round((ratedTotal / sess.queue.length) * 100);
    const nextUnratedIdx = this.findNextUnratedIndex(sess.index + 1);

    let promptSectionHtml = '';
    let interactionHtml = '';
    let isUserCorrect = null;
    let chosenOpts = [];

    if (displayMode === 'choice' || displayMode === 'multi') {
      promptSectionHtml = `<div class="study-prompt">${escapeHtml(card.prompt.replace(/\{\{([^}]+)\}\}/g, '$1'))}</div>`;
      if (!st.shuffledOpts) {
        st.shuffledOpts = shuffleArray(card.options || []);
      }
      const correctSet = new Set(Array.isArray(card.answer) ? card.answer : [card.answer]);
      chosenOpts = (st.selectedIndices || []).map(i => st.shuffledOpts[i]).filter(Boolean);

      if (st.revealed && st.selectedIndices.length > 0) {
        const chosenSet = new Set(chosenOpts);
        isUserCorrect = chosenSet.size === correctSet.size && [...correctSet].every(x => chosenSet.has(x));
        if (!isUserCorrect) card.lastWrongChoices = chosenOpts.filter(o => !correctSet.has(o));
      }

      const optsHtml = st.shuffledOpts
        .map((opt, idx) => {
          const isPicked = st.selectedIndices.includes(idx);
          const isRight = correctSet.has(opt);
          let cls = 'choice-btn';
          let mark = displayMode === 'multi' ? (isPicked ? '☑' : '☐') : `${String.fromCharCode(65 + idx)}.`;

          if (!st.revealed && isPicked) {
            cls += ' selected';
          } else if (st.revealed) {
            if (isRight && isPicked) { cls += ' correct'; mark = '✓'; }
            else if (isRight && !isPicked) { cls += displayMode === 'multi' ? ' missed' : ' correct'; mark = displayMode === 'multi' ? '漏' : '✓'; }
            else if (!isRight && isPicked) { cls += ' wrong'; mark = '✕'; }
          }

          return `
            <button class="${cls}" data-opt-idx="${idx}" ${st.revealed ? 'disabled' : ''}>
              <span class="choice-letter">${mark}</span>
              <span>${escapeHtml(opt)}</span>
            </button>
          `;
        })
        .join('');

      interactionHtml = `
        <div class="choice-list">${optsHtml}</div>
        ${
          displayMode === 'multi' && !st.revealed
            ? `<button class="btn btn-primary btn-block" id="btn-submit-multi" ${st.selectedIndices.length === 0 ? 'disabled' : ''}>确认提交多选答案（已选 ${st.selectedIndices.length} 项）</button>`
            : ''
        }
      `;
    } else if (displayMode === 'judge') {
      promptSectionHtml = `<div class="study-prompt">${escapeHtml(card.prompt.replace(/\{\{([^}]+)\}\}/g, '$1'))}</div>`;
      if (st.revealed && st.userJudgePick !== null) {
        isUserCorrect = st.userJudgePick === card.judgeAnswer;
      }

      const clsTrue = st.revealed
        ? card.judgeAnswer === true ? 'correct' : st.userJudgePick === true ? 'wrong' : ''
        : '';
      const clsFalse = st.revealed
        ? card.judgeAnswer === false ? 'correct' : st.userJudgePick === false ? 'wrong' : ''
        : '';

      interactionHtml = `
        <div class="judge-grid">
          <button class="judge-btn ${clsTrue}" data-judge="true" ${st.revealed ? 'disabled' : ''}>✓ 正确</button>
          <button class="judge-btn ${clsFalse}" data-judge="false" ${st.revealed ? 'disabled' : ''}>✕ 错误</button>
        </div>
      `;
    } else if (displayMode === 'cloze') {
      const target = card.clozeTarget || String(card.answer || '');
      const cleanRaw = card.prompt.replace(/\{\{([^}]+)\}\}/g, '$1');
      const maskedHtml = st.revealed
        ? escapeHtml(cleanRaw).replace(escapeHtml(target), `<span class="kw-mark">${escapeHtml(target)}</span>`)
        : escapeHtml(cleanRaw).replace(escapeHtml(target), `<span class="blank-slot">______</span>`);

      if (st.revealed && st.clozeResult) {
        isUserCorrect = st.clozeResult === 'correct' ? true : st.clozeResult === 'wrong' ? false : null;
      }

      interactionHtml = `
        <div style="font-size:15.5px;line-height:1.8;color:var(--text);">${maskedHtml}</div>
        ${
          !st.revealed
            ? `
              <div class="cloze-input-row">
                <input class="text-input" id="cloze-input" value="${escapeHtml(st.clozeInputVal || '')}" placeholder="输入空缺专业词或公式..." autocomplete="off" />
                <button class="btn btn-primary btn-sm" id="btn-cloze-check" style="flex-shrink:0;">核对</button>
              </div>
              <div style="display:flex;gap:8px;">
                <button class="btn btn-outline btn-sm" id="btn-cloze-hint">提示首字</button>
                <button class="btn btn-soft btn-sm" id="btn-cloze-reveal" style="flex:1;">直接看答案与解析</button>
              </div>
            `
            : st.clozeInputVal
              ? `<div style="font-size:12.5px;color:var(--text-sub);">你刚才填写的答案：<strong>${escapeHtml(st.clozeInputVal)}</strong></div>`
              : ''
        }
      `;
    } else {
      promptSectionHtml = `<div class="study-prompt">${escapeHtml(card.prompt.replace(/\{\{([^}]+)\}\}/g, '$1'))}</div>`;
      interactionHtml = !st.revealed
        ? `
          <div style="font-size:13px;color:var(--text-sub);line-height:1.6;">
            先在脑中（或草稿纸上）按步骤整理答案与关键公式，准备好后点击下方核对采分点。
          </div>
          <button class="btn btn-primary btn-block" id="btn-essay-reveal">查看标准解答与采分点</button>
        `
        : '';
    }

    const answerHtml = st.revealed
      ? this.buildTeacherAnalysisHtml({
          card,
          displayMode,
          chosenOpts,
          isUserCorrect
        })
      : '';

    const ratingLabelMap = {
      good: '已评：记住了 ✓',
      hard: '已评：模糊',
      again: '已评：忘了（已入错题本 & 排到本轮末尾重刷）'
    };

    const ratedBannerHtml = st.rated
      ? `
        <div class="rated-banner">
          <span>${ratingLabelMap[st.rating] || '本题已完成'}</span>
          ${
            nextUnratedIdx !== -1
              ? `<button class="btn btn-soft btn-sm" id="btn-jump-unrated" style="padding:4px 9px;font-size:11.5px;">跳到未做第 ${nextUnratedIdx + 1} 题</button>`
              : ''
          }
        </div>
      `
      : '';

    let bottomBarHtml = '';
    if (st.rated) {
      const hasPrev = sess.index > 0;
      const hasNext = sess.index < sess.queue.length - 1;
      const allDone = nextUnratedIdx === -1;
      bottomBarHtml = `
        <div class="rating-bar" style="grid-template-columns:1fr 1fr;">
          <button class="btn btn-outline btn-block" id="btn-btm-prev" ${!hasPrev ? 'disabled' : ''}>← 上一题</button>
          ${
            allDone
              ? `<button class="btn btn-primary btn-block" id="btn-btm-finish">查看本轮总结</button>`
              : `<button class="btn btn-primary btn-block" id="btn-btm-next">${hasNext ? '下一题 →' : `去未做第 ${nextUnratedIdx + 1} 题 →`}</button>`
          }
        </div>
      `;
    } else if (st.revealed) {
      bottomBarHtml = `
        <div class="rating-bar">
          <button class="rate-btn rate-again" data-rate="again">
            <span>忘了（进错题本）</span>
            <small>${formatNextInterval('again', card)}</small>
          </button>
          <button class="rate-btn rate-hard" data-rate="hard">
            <span>模糊</span>
            <small>${formatNextInterval('hard', card)}</small>
          </button>
          <button class="rate-btn rate-good" data-rate="good">
            <span>记住了</span>
            <small>${formatNextInterval('good', card)}</small>
          </button>
        </div>
      `;
    } else {
      bottomBarHtml = `
        <div class="rating-bar" style="grid-template-columns:1fr;">
          <button class="btn btn-outline btn-block" id="btn-skip-reveal">直接查看老师精讲</button>
        </div>
      `;
    }

    const qPillsHtml = sess.queue
      .map((qIt, idx) => {
        const qSt = qIt.state || {};
        let cls = 'q-pill';
        if (qSt.rated) cls += ` rated-${qSt.rating}`;
        else if (qSt.revealed) cls += ' answered-unrated';
        if (idx === sess.index) cls += ' current';
        return `<button class="${cls}" data-goto-idx="${idx}">${idx + 1}</button>`;
      })
      .join('');

    this.dom.sheetOverlay.innerHTML = `
      <div class="sheet-header">
        <button class="icon-btn" id="st-back">← 返回</button>
        <strong class="sheet-title">${escapeHtml(sess.title)} · ${sess.index + 1}/${sess.queue.length}</strong>
        <span style="font-size:11px;color:var(--text-sub);max-width:86px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex-shrink:0;">${escapeHtml(item.deckName)}</span>
      </div>
      <div class="progress-track" style="border-radius:0;height:3px;"><div class="progress-fill" style="width:${pct}%"></div></div>

      <div class="study-nav-bar">
        <button class="nav-step-btn" id="nav-prev" ${sess.index === 0 ? 'disabled' : ''}>‹ 上题</button>
        <div class="q-pills-scroll" id="q-pills-scroll">${qPillsHtml}</div>
        <button class="nav-step-btn" id="nav-next" ${sess.index >= sess.queue.length - 1 ? 'disabled' : ''}>下题 ›</button>
      </div>

      <div class="sheet-body sheet-anim" id="st-swipe-area">
        <div class="study-card">
          ${ratedBannerHtml}
          <div class="card-tags">
            <span>${escapeHtml(card.chapter || '核心重点')}${st.isRetryCopy ? ' · 重刷' : ''}</span>
            <div style="display:flex;gap:5px;align-items:center;">
              <span class="type-badge" style="${card.origin === 'expanded' ? 'background:var(--primary-soft);color:var(--primary);' : ''}">${card.origin === 'expanded' ? '名校拓展' : '我的资料'}</span>
              <span class="type-badge">${typeLabel(displayMode)}</span>
              <button class="star-btn ${card.starred ? 'is-starred' : ''}" id="st-star-btn" title="收藏本题">${card.starred ? ICONS.starFilled : ICONS.star}</button>
            </div>
          </div>
          ${promptSectionHtml}
          <div class="card-media-gallery ${card.imageIds?.length ? '' : 'hidden'}" data-media-ids="${escapeHtml((card.imageIds || []).join(','))}"></div>
          ${interactionHtml}
          ${answerHtml}
          ${
            st.revealed
              ? `
                <div style="display:flex;gap:8px;">
                  <button class="btn btn-soft btn-sm" id="st-attach-img" style="flex-shrink:0;">🖼️ 原图配图</button>
                  <button class="btn btn-outline btn-sm" id="st-ask-ai" style="flex:1;display:flex;align-items:center;justify-content:center;gap:6px;">${ICONS.ai}<span>还有点懵？追问 AI 老师</span></button>
                </div>
              `
              : `<div style="display:flex;justify-content:flex-end;"><button class="icon-btn" id="st-attach-img" style="font-size:11.5px;color:var(--text-sub);">🖼️ 挂载原图</button></div>`
          }
        </div>
      </div>

      ${bottomBarHtml}
    `;

    this.dom.sheetOverlay.classList.remove('hidden');
    renderMathIn(this.dom.sheetOverlay);
    hydrateMediaContainers(this.dom.sheetOverlay, {
      removable: true,
      onRemove: imgId => {
        this.store.removeImageFromCard(item.deckId, card.id, imgId);
        this.showToast('已移除本题配图');
        this.renderStudySheet();
      }
    });

    // 自动把当前题号胶囊滚入视野中央
    const curPill = this.dom.sheetOverlay.querySelector('.q-pill.current');
    if (curPill && curPill.scrollIntoView) {
      curPill.scrollIntoView({ behavior: 'auto', inline: 'center', block: 'nearest' });
    }

    // 收藏星标 + 手动原图配图 + 追问 AI 老师
    const attachImgBtn = document.getElementById('st-attach-img');
    if (attachImgBtn) {
      attachImgBtn.onclick = () => {
        this.openAttachCardImageModal(item.deckId, card.id, () => this.renderStudySheet());
      };
    }
    const starBtn = document.getElementById('st-star-btn');
    if (starBtn) {
      starBtn.onclick = () => {
        const isStarred = this.store.toggleStarCard(item.deckId, card.id);
        hapticTap('light');
        this.showToast(isStarred ? '已加入 ★ 收藏夹' : '已取消收藏');
        this.renderStudySheet();
      };
    }
    const askAiBtn = document.getElementById('st-ask-ai');
    if (askAiBtn) {
      askAiBtn.onclick = () => {
        openAiTutorModal(this, {
          deckName: item.deckName,
          prompt: card.prompt,
          options: card.options,
          answer: card.answer,
          userAnswer: chosenOpts.join('；') || st.clozeInputVal || (st.userJudgePick === null ? '' : st.userJudgePick ? '正确' : '错误'),
          explain: card.explain || ''
        });
      };
    }

    // 返回时自动保存未完成进度
    document.getElementById('st-back').onclick = () => {
      const hadProgress =
        sess.sessionKey &&
        !sess.finished &&
        (sess.doneCount > 0 || sess.index > 0 || sess.queue.some(q => q.state?.revealed || q.state?.rated));
      if (hadProgress) {
        this.saveActiveSession();
        this.showToast(`进度已自动保存（第 ${sess.index + 1}/${sess.queue.length} 题），下次进入可继续`);
      }
      this.closeSheet();
      this.render();
    };

    // 上一题 / 下一题 / 点击题号自由回看 + 左右手势滑切
    const goTo = targetIdx => {
      if (targetIdx < 0 || targetIdx >= sess.queue.length) return;
      hapticTap('light');
      sess.index = targetIdx;
      this.saveActiveSession();
      this.renderStudySheet();
    };
    bindHorizontalSwipe(document.getElementById('st-swipe-area'), {
      onSwipeLeft: () => goTo(sess.index + 1),
      onSwipeRight: () => goTo(sess.index - 1)
    });
    document.getElementById('nav-prev').onclick = () => goTo(sess.index - 1);
    document.getElementById('nav-next').onclick = () => goTo(sess.index + 1);
    this.dom.sheetOverlay.querySelectorAll('[data-goto-idx]').forEach(btn => {
      btn.onclick = () => goTo(Number(btn.dataset.gotoIdx));
    });

    const jumpUnrated = document.getElementById('btn-jump-unrated');
    if (jumpUnrated && nextUnratedIdx !== -1) jumpUnrated.onclick = () => goTo(nextUnratedIdx);
    const btmPrev = document.getElementById('btn-btm-prev');
    if (btmPrev) btmPrev.onclick = () => goTo(sess.index - 1);
    const btmNext = document.getElementById('btn-btm-next');
    if (btmNext) btmNext.onclick = () => goTo(sess.index < sess.queue.length - 1 ? sess.index + 1 : nextUnratedIdx);
    const btmFinish = document.getElementById('btn-btm-finish');
    if (btmFinish) btmFinish.onclick = () => { sess.finished = true; this.renderStudySheet(); };

    // 单选 / 多选绑定
    this.dom.sheetOverlay.querySelectorAll('[data-opt-idx]').forEach(btn => {
      btn.onclick = () => {
        if (st.revealed) return;
        const idx = Number(btn.dataset.optIdx);
        if (displayMode === 'multi') {
          if (st.selectedIndices.includes(idx)) {
            st.selectedIndices = st.selectedIndices.filter(i => i !== idx);
          } else {
            st.selectedIndices = [...st.selectedIndices, idx];
          }
          this.saveActiveSession();
          this.renderStudySheet();
        } else {
          st.selectedIndices = [idx];
          st.revealed = true;
          this.saveActiveSession();
          this.renderStudySheet();
        }
      };
    });

    const submitMulti = document.getElementById('btn-submit-multi');
    if (submitMulti) {
      submitMulti.onclick = () => {
        st.revealed = true;
        this.saveActiveSession();
        this.renderStudySheet();
      };
    }

    // 判断题绑定
    this.dom.sheetOverlay.querySelectorAll('[data-judge]').forEach(btn => {
      btn.onclick = () => {
        if (st.revealed) return;
        st.userJudgePick = btn.dataset.judge === 'true';
        st.revealed = true;
        this.saveActiveSession();
        this.renderStudySheet();
      };
    });

    // 填空题绑定
    const clozeInput = document.getElementById('cloze-input');
    const clozeCheckBtn = document.getElementById('btn-cloze-check');
    const clozeHintBtn = document.getElementById('btn-cloze-hint');
    const clozeRevealBtn = document.getElementById('btn-cloze-reveal');

    if (clozeCheckBtn && clozeInput) {
      const target = card.clozeTarget || String(card.answer || '');
      const doCheck = () => {
        st.clozeInputVal = clozeInput.value.trim();
        const val = normalizeAnswer(clozeInput.value);
        const std = normalizeAnswer(target);
        st.clozeResult = val && (val === std || (std.includes(val) && val.length >= Math.max(2, std.length - 1))) ? 'correct' : 'wrong';
        st.revealed = true;
        this.saveActiveSession();
        this.renderStudySheet();
      };
      clozeCheckBtn.onclick = doCheck;
      clozeInput.onkeydown = e => { if (e.key === 'Enter') doCheck(); };
    }
    if (clozeHintBtn && clozeInput) {
      const target = card.clozeTarget || String(card.answer || '');
      clozeHintBtn.onclick = () => {
        clozeInput.value = target.slice(0, Math.min(2, target.length));
        st.clozeInputVal = clozeInput.value;
        clozeInput.focus();
      };
    }
    if (clozeRevealBtn) {
      clozeRevealBtn.onclick = () => {
        st.clozeResult = 'reveal';
        st.revealed = true;
        this.saveActiveSession();
        this.renderStudySheet();
      };
    }

    const essayReveal = document.getElementById('btn-essay-reveal');
    if (essayReveal) essayReveal.onclick = () => { st.revealed = true; this.saveActiveSession(); this.renderStudySheet(); };

    const skipReveal = document.getElementById('btn-skip-reveal');
    if (skipReveal) skipReveal.onclick = () => { st.revealed = true; this.saveActiveSession(); this.renderStudySheet(); };

    // SM-2 记忆评分 + 记入「今日已刷」刷题历史 + 触觉反馈
    this.dom.sheetOverlay.querySelectorAll('[data-rate]').forEach(btn => {
      btn.onclick = () => {
        if (st.rated) return;
        const rating = btn.dataset.rate;
        hapticTap(rating === 'good' ? 'success' : rating === 'again' ? 'error' : 'light');
        reviewCardSRS(card, rating);
        this.store.recordStudyTick();
        this.store.recordStudyHistory({
          deckId: item.deckId,
          deckName: item.deckName,
          cardId: card.id,
          rating,
          chosenOpts,
          isCorrect: isUserCorrect
        });
        st.rated = true;
        st.rating = rating;
        sess.doneCount += 1;

        if (rating === 'good') {
          sess.rememberedCount += 1;
        } else if (rating === 'again') {
          sess.queue.push({
            deckId: item.deckId,
            deckName: item.deckName,
            card: item.card,
            state: createEmptyItemState(true)
          });
        }

        const nextIdx = this.findNextUnratedIndex(sess.index + 1);
        if (nextIdx === -1) {
          sess.finished = true;
          this.clearSavedSession(sess.sessionKey);
        } else {
          sess.index = nextIdx;
          this.saveActiveSession();
        }
        this.renderStudySheet();
      };
    });
  }

  closeSheet() {
    this.session = null;
    this.dom.sheetOverlay.classList.add('hidden');
    this.dom.sheetOverlay.innerHTML = '';
  }

  /** 老师式结构化错题精讲（逐项排错 + 漏选诊断 + 为什么选对 + 高清矢量图例） */
  buildTeacherAnalysisHtml({ card, displayMode, chosenOpts = [], isUserCorrect }) {
    const parts = [];
    const correctList = Array.isArray(card.answer) ? card.answer : [card.answer];
    const correctSet = new Set(correctList);

    // 1. 错因诊断（答错时点名指出错选与漏选）
    if (isUserCorrect === false) {
      const diagLines = [];
      if (displayMode === 'choice' || displayMode === 'multi') {
        const wronglyPicked = chosenOpts.filter(o => !correctSet.has(o));
        const missedRight = displayMode === 'multi' ? correctList.filter(o => !chosenOpts.includes(o)) : [];

        for (const w of wronglyPicked) {
          const reason = card.optionReasons?.[w] || '与本题核心定义或适用条件不符。';
          diagLines.push(`• 错选「${truncateOption(w, 28)}」：${reason}`);
        }
        if (missedRight.length > 0) {
          diagLines.push(`• 漏选了正确项：${missedRight.map(m => `「${truncateOption(m, 24)}」`).join('、')}。`);
        }
      } else if (displayMode === 'judge') {
        diagLines.push(`这题判断反了！正确结论应为「${card.judgeAnswer ? '正确 ✓' : '错误 ✕'}」。`);
      } else if (displayMode === 'cloze') {
        diagLines.push(`填空有偏差，核心关键词/公式应为「${card.clozeTarget || card.answer}」。`);
      }

      if (diagLines.length > 0) {
        parts.push(`
          <div class="teacher-wrong-diag">
            <strong style="color:var(--red);">老师错题诊断 · 错在哪：</strong><br/>
            ${diagLines.map(l => escapeHtml(l)).join('<br/>')}
          </div>
        `);
      }
    }

    // 2. 为什么选对 / 标准答案与原理精讲
    const correctTitle =
      displayMode === 'essay'
        ? '老师划重点 · 标准解答与踩分点：'
        : isUserCorrect === true
          ? '回答正确！老师帮你巩固为什么对：'
          : '正确选项解析 · 为什么选对：';

    let coreBody = '';
    if (displayMode === 'judge') {
      coreBody = `<strong>结论：${card.judgeAnswer ? '正确 ✓' : '错误 ✕'}</strong><br/>${escapeHtml(card.explain || '')}`;
    } else if (displayMode === 'multi') {
      coreBody = `<div><strong>全部正确项（共 ${correctList.length} 项）：</strong><br/>${correctList.map(x => `✓ ${escapeHtml(x)}`).join('<br/>')}</div>` +
        (card.explain ? `<div style="margin-top:6px;"><strong>原理解析：</strong>${escapeHtml(card.explain)}</div>` : '');
    } else {
      coreBody = `<div><strong>正确答案：</strong>${highlightKeywords(String(card.answer || ''), card.keywords)}</div>` +
        (card.explain ? `<div style="margin-top:6px;"><strong>原理解析：</strong>${escapeHtml(card.explain)}</div>` : '');
    }

    parts.push(`
      <div class="teacher-right-diag">
        <strong style="color:var(--green);">${correctTitle}</strong><br/>
        <div style="margin-top:4px;">${coreBody}</div>
      </div>
    `);

    // 3. 其余干扰项逐项排错
    if ((displayMode === 'choice' || displayMode === 'multi') && card.optionReasons) {
      const restWrong = Object.entries(card.optionReasons).filter(([k]) => !chosenOpts.includes(k));
      if (restWrong.length > 0) {
        parts.push(`
          <div class="teacher-sub-list">
            <strong style="color:var(--text);">其他干扰项为什么错：</strong>
            ${restWrong
              .map(([opt, reason]) => `<div>• <strong>${escapeHtml(truncateOption(opt, 24))}</strong>：${escapeHtml(reason)}</div>`)
              .join('')}
          </div>
        `);
      }
    }

    // 4. 高清矢量图例（仅在有对应图解时展示，无图保持纯文字清爽）
    const diagKey = resolveDiagramKey(card);
    if (diagKey && DIAGRAMS[diagKey]) {
      const d = DIAGRAMS[diagKey];
      parts.push(`
        <div class="diagram-card">
          ${d.svg}
          <div class="diagram-caption">${escapeHtml(d.caption)}</div>
        </div>
      `);
    }

    return `<div class="teacher-box">${parts.join('')}</div>`;
  }
}

function createEmptyItemState(isRetryCopy = false) {
  return {
    revealed: false,
    selectedIndices: [],
    userJudgePick: null,
    clozeResult: null,
    clozeInputVal: '',
    shuffledOpts: null,
    rated: false,
    rating: null,
    isRetryCopy
  };
}

function isValidStructuredCard(c) {
  if (!c || !c.prompt || !c.answer) return false;
  if (c.type === 'choice' || c.type === 'multi') return Array.isArray(c.options) && c.options.length >= 2;
  if (c.type === 'judge') return c.judgeAnswer === true || c.judgeAnswer === false;
  return true;
}

function resolveDiagramKey(card) {
  if (card.diagram && DIAGRAMS[card.diagram]) return card.diagram;
  return null;
}

function formatAnswerText(ans) {
  return Array.isArray(ans) ? ans.join('；') : String(ans || '');
}

function shuffleArray(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function typeLabel(t) {
  return { choice: '单选题', multi: '多选题', cloze: '填空题', judge: '判断改错', essay: '分析 / 论述 / 计算' }[t] || '记忆卡';
}

function normalizeAnswer(str) {
  return (str || '').trim().toLowerCase().replace(/[\s,，。.;；:：!！?？]/g, '');
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function highlightKeywords(answer, keywords = []) {
  let html = escapeHtml(answer);
  for (const kw of keywords || []) {
    if (!kw || kw.length < 2) continue;
    const safeKw = escapeHtml(kw);
    html = html.replace(safeKw, `<span class="kw-mark">${safeKw}</span>`);
  }
  return html;
}

window.addEventListener('DOMContentLoaded', () => {
  window.__STUDY_APP__ = new FlashStudyApp();
});
