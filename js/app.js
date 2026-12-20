/**
 * 「轻记复习」极简手机端 PWA 主逻辑
 * 升级版（v4）：
 *   - 严格分科独立，一键切换《INSAR 原理与应用》《三维建模理论与技术》《数字摄影测量与无人机》
 *   - 100% 精编高质量考题（单选 / 多选 / 精确填空 / 判断改错 / 分析论述与计算大题），彻底杜绝乱拼假选项
 *   - 老师式结构化精讲（错选诊断 + 漏选诊断 + 为什么选对 + 干扰项排错 + 高清矢量图例）
 *   - 支持按「全部 / 我的资料 / 名校拓展」自由切换题源，支持标准 JSON/结构化题库包一键导入
 */

import {
  extractTextFromDocx,
  extractTextFromPdf,
  parseStudyMaterial,
  truncateOption,
  AI_EXPORT_PROMPT
} from './parser.js';

import {
  StudyStore,
  reviewCardSRS,
  isCardDue,
  isCardMastered,
  formatNextInterval
} from './srs.js';

import { DIAGRAMS } from './diagrams.js';
import { AI_PROVIDERS, generateQuizWithAI } from './ai_generator.js';

class FlashStudyApp {
  constructor() {
    this.store = new StudyStore();
    this.currentTab = 'decks';
    this.sourceFilter = 'all'; // 'all' | 'mine' | 'expanded'
    this.mistakeFilter = 'current'; // 'current' | 'all'
    this.session = null;
    this.toastTimer = null;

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

    this.applyTheme();
    this.bindTabs();
    this.render();
    this.registerPWA();
  }

  registerPWA() {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  }

  applyTheme() {
    document.body.classList.toggle('dark', !!this.store.data.settings.darkMode);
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
        <div class="empty-state">还没有课程题库，点击上方导入</div>
      `;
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

    this.dom.mainView.innerHTML = `
      <!-- 顶部当前课程一键切换栏 -->
      <div class="course-switcher" id="btn-switch-course">
        <div style="min-width:0;">
          <div class="course-switcher-label">当前复习课程（共 ${this.store.data.decks.length} 科 · 严格分科独立）</div>
          <div class="course-switcher-name">${escapeHtml(activeDeck.name)}</div>
        </div>
        <span class="course-switcher-arrow">切换课程 ▾</span>
      </div>

      <!-- 题源筛选：全部 / 我的资料 / 名校拓展 -->
      <div class="mode-pills">
        <button class="mode-pill ${this.sourceFilter === 'all' ? 'active' : ''}" data-sf="all">全部 (${allDeckCards.length})</button>
        <button class="mode-pill ${this.sourceFilter === 'mine' ? 'active' : ''}" data-sf="mine">我的资料 (${mineCount})</button>
        <button class="mode-pill ${this.sourceFilter === 'expanded' ? 'active' : ''}" data-sf="expanded">名校拓展 (${expCount})</button>
      </div>

      <!-- 本科进度与打散随机刷题入口 -->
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
          <div>
            <div class="summary-num">${st.todayReviewed || 0}</div>
            <div class="summary-label">今日已刷</div>
          </div>
        </div>
        <div class="progress-track" style="margin-bottom:14px;"><div class="progress-fill" style="width:${pct}%"></div></div>
        <button class="btn btn-primary btn-block" id="btn-random-mix" ${total === 0 ? 'disabled' : ''}>
          ${total === 0 ? '当前筛选暂无题目' : `随机打散综合刷题（全题型混合 · ${Math.min(batch, total)} 题）`}
        </button>
      </div>

      <!-- 四大专项训练（严格只出真实精编题，绝不瞎拼选项） -->
      <div class="section-label">
        <span>本课程四大专项（均为严格精编真题）</span>
        <span style="color:var(--primary);cursor:pointer;" id="btn-manage-active">题库清单 (${allDeckCards.length})</span>
      </div>

      <div class="module-grid">
        <button class="module-btn" data-module="choice" ${choiceCards.length === 0 ? 'disabled' : ''}>
          <span class="module-title">选择题专项</span>
          <span class="module-sub">单选 ${singleCnt} 题 · 多选 ${multiCnt} 题</span>
        </button>
        <button class="module-btn" data-module="cloze" ${clozeCnt === 0 ? 'disabled' : ''}>
          <span class="module-title">填空题专项</span>
          <span class="module-sub">核心定义与关键词 · ${clozeCnt} 题</span>
        </button>
        <button class="module-btn" data-module="judge" ${judgeCnt === 0 ? 'disabled' : ''}>
          <span class="module-title">判断 / 改错专项</span>
          <span class="module-sub">高频易错陷阱辨析 · ${judgeCnt} 题</span>
        </button>
        <button class="module-btn" data-module="essay" ${essayCnt === 0 ? 'disabled' : ''}>
          <span class="module-title">分析 / 论述 / 计算</span>
          <span class="module-sub">踩分点大题与手算 · ${essayCnt} 题</span>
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
    document.getElementById('btn-manage-active').onclick = () => this.openDeckManager(activeDeck.id);
    document.getElementById('btn-random-mix').onclick = () => this.startCourseSession(activeDeck.id, 'random');

    this.dom.mainView.querySelectorAll('[data-module]').forEach(btn => {
      btn.onclick = () => this.startCourseSession(activeDeck.id, btn.dataset.module);
    });
  }

  openCoursePicker() {
    const activeId = this.store.data.activeDeckId;
    const backdrop = document.createElement('div');
    backdrop.className = 'picker-backdrop';
    backdrop.innerHTML = `
      <div class="picker-sheet">
        <div style="display:flex;justify-content:space-between;align-items:center;padding-bottom:4px;">
          <strong style="font-size:16px;">切换课程（共 ${this.store.data.decks.length} 科）</strong>
          <button class="icon-btn" id="pk-close">关闭</button>
        </div>
        ${this.store.data.decks
          .map(d => {
            const mineN = d.cards.filter(c => (c.origin || 'mine') === 'mine').length;
            const expN = d.cards.filter(c => c.origin === 'expanded').length;
            const isAct = d.id === activeId;
            return `
              <button class="picker-item ${isAct ? 'active' : ''}" data-pick-deck="${d.id}">
                <div style="min-width:0;">
                  <div style="font-size:14px;font-weight:700;color:var(--text);">${escapeHtml(d.name)}</div>
                  <div style="font-size:12px;color:var(--text-sub);margin-top:2px;">我的资料 ${mineN} 题 · 名校拓展 ${expN} 题</div>
                </div>
                <span style="font-size:12px;font-weight:700;color:${isAct ? 'var(--primary)' : 'var(--text-sub)'};">${isAct ? '当前' : '切换'}</span>
              </button>
            `;
          })
          .join('')}
        <button class="btn btn-soft btn-block" id="pk-import">+ 导入新课程题库包 (.json / 规范题文本)</button>
      </div>
    `;

    this.dom.appShell.appendChild(backdrop);
    const close = () => backdrop.remove();
    backdrop.addEventListener('click', e => { if (e.target === backdrop) close(); });
    backdrop.querySelector('#pk-close').onclick = close;
    backdrop.querySelector('#pk-import').onclick = () => { close(); this.openImportSheet(); };
    backdrop.querySelectorAll('[data-pick-deck]').forEach(btn => {
      btn.onclick = () => {
        this.store.setActiveDeck(btn.dataset.pickDeck);
        close();
        this.render();
        const d = this.store.getActiveDeck();
        if (d) this.showToast(`已切换至：${d.name}`);
      };
    });
  }

  // ==================== Tab 2：错题本（点开看完整老师精讲与图例） ====================
  renderMistakesTab() {
    this.dom.topTitle.textContent = '错题本';
    const activeDeck = this.store.getActiveDeck();
    const mistakes =
      this.mistakeFilter === 'current' && activeDeck
        ? this.store.getDeckMistakes(activeDeck.id)
        : this.store.getAllMistakes();

    this.dom.topRight.innerHTML = mistakes.length > 0
      ? `<span style="font-size:12px;color:var(--text-sub);">${mistakes.length} 题</span>`
      : '';

    const filterHtml = `
      <div class="mode-pills">
        <button class="mode-pill ${this.mistakeFilter === 'current' ? 'active' : ''}" data-mf="current">
          当前课程${activeDeck ? `（${truncateOption(activeDeck.name, 10)}）` : ''}
        </button>
        <button class="mode-pill ${this.mistakeFilter === 'all' ? 'active' : ''}" data-mf="all">
          全部课程
        </button>
      </div>
    `;

    if (mistakes.length === 0) {
      this.dom.mainView.innerHTML = `
        ${filterHtml}
        <div class="empty-state">
          当前范围没有未掌握的错题<br/>
          刷题答错或点击「忘了」的题会自动收录在这里
        </div>
      `;
      this.bindMistakeFilter();
      return;
    }

    const itemsHtml = mistakes
      .map(
        ({ deckId, deckName, card }) => `
        <div class="preview-item" style="flex-direction:column;gap:8px;">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;width:100%;">
            <div class="preview-item-main" style="cursor:pointer;" data-inspect-mistake="${deckId}::${card.id}">
              <div style="font-size:11px;color:var(--primary);margin-bottom:3px;">${escapeHtml(deckName)} · [${typeLabel(card.type)}] · 点击看老师精讲</div>
              <div class="preview-item-q">${escapeHtml(card.prompt.replace(/\{\{([^}]+)\}\}/g, '$1'))}</div>
              <div class="preview-item-a">正解：${escapeHtml(formatAnswerText(card.answer))}</div>
            </div>
            <button class="btn btn-outline btn-sm" data-clear-mistake="${deckId}::${card.id}">已掌握</button>
          </div>
        </div>
      `
      )
      .join('');

    this.dom.mainView.innerHTML = `
      ${filterHtml}
      <button class="btn btn-primary btn-block" id="btn-study-mistakes">
        一键重刷错题（${mistakes.length} 题）
      </button>
      ${itemsHtml}
    `;

    this.bindMistakeFilter();
    document.getElementById('btn-study-mistakes').onclick = () => this.startMistakeSession(mistakes);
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
  }

  bindMistakeFilter() {
    this.dom.mainView.querySelectorAll('[data-mf]').forEach(btn => {
      btn.onclick = () => {
        this.mistakeFilter = btn.dataset.mf;
        this.renderMistakesTab();
      };
    });
  }

  openMistakeDetail(deckId, cardId) {
    const deck = this.store.data.decks.find(d => d.id === deckId);
    const card = deck?.cards.find(c => c.id === cardId);
    if (!card) return;

    const teacherHtml = this.buildTeacherAnalysisHtml({
      card,
      displayMode: card.type || 'choice',
      chosenOpts: card.lastWrongChoices || [],
      isUserCorrect: false
    });

    this.dom.sheetOverlay.innerHTML = `
      <div class="sheet-header">
        <button class="icon-btn" id="md-back">← 返回错题本</button>
        <strong style="font-size:15px;">老师错题精讲</strong>
        <span style="width:48px;"></span>
      </div>
      <div class="sheet-body">
        <div class="study-card">
          <div class="card-tags">
            <span>${escapeHtml(deck.name)} · ${escapeHtml(card.chapter || '重点')}</span>
            <span class="type-badge">${typeLabel(card.type)}</span>
          </div>
          <div class="study-prompt">${escapeHtml(card.prompt.replace(/\{\{([^}]+)\}\}/g, '$1'))}</div>
          ${teacherHtml}
        </div>
      </div>
      <div class="rating-bar" style="grid-template-columns:1fr;">
        <button class="btn btn-primary btn-block" id="md-ok">看懂了，返回继续复习</button>
      </div>
    `;
    this.dom.sheetOverlay.classList.remove('hidden');
    document.getElementById('md-back').onclick = () => this.closeSheet();
    document.getElementById('md-ok').onclick = () => this.closeSheet();
  }

  // ==================== Tab 3：我的（AI 接口设置、提示词、导入说明与备份） ====================
  renderSettingsTab() {
    this.dom.topTitle.textContent = '我的';
    this.dom.topRight.innerHTML = `<button class="btn btn-soft btn-sm" id="btn-top-guide">导入说明</button>`;
    document.getElementById('btn-top-guide').onclick = () => this.openImportGuideModal();

    const { batchSize, darkMode, ai } = this.store.data.settings;
    const prov = ai?.provider || 'gemini';
    const provInfo = AI_PROVIDERS[prov] || AI_PROVIDERS.gemini;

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
            <div style="font-size:14px;font-weight:600;">深色护眼模式</div>
            <div style="font-size:12px;color:var(--text-sub);">夜间背书柔和不刺眼</div>
          </div>
          <button class="btn ${darkMode ? 'btn-primary' : 'btn-outline'} btn-sm" id="btn-dark-toggle">
            ${darkMode ? '已开启' : '已关闭'}
          </button>
        </div>
      </div>

      <!-- 方案二：DeepSeek / 大模型 API 本地安全配置 -->
      <div class="card" style="display:flex;flex-direction:column;gap:10px;">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <strong style="font-size:14px;">AI 全自动出题配置（方案二）</strong>
          <span class="type-badge" style="${ai?.apiKey ? 'background:var(--green-soft);color:var(--green);' : ''}">
            ${ai?.apiKey ? '已配置 Key' : '未配置（可免费用方案一）'}
          </span>
        </div>
        <div style="font-size:12px;color:var(--text-sub);line-height:1.5;">
          Key 仅保存在你本机存储中，绝不上传服务器；导出备份分享给同学时会自动清空 Key。
        </div>
        <select class="select-input" id="ai-provider">
          ${Object.entries(AI_PROVIDERS)
            .map(([k, v]) => `<option value="${k}" ${prov === k ? 'selected' : ''}>${escapeHtml(v.name)}</option>`)
            .join('')}
        </select>
        <input class="text-input" id="ai-apikey" type="password" value="${escapeHtml(ai?.apiKey || '')}" placeholder="粘贴你的 API Key（如 sk-...）" />
        <input class="text-input" id="ai-url" value="${escapeHtml(ai?.apiUrl || provInfo.url)}" placeholder="接口地址 (https://...)" />
        <input class="text-input" id="ai-model" value="${escapeHtml(ai?.model || provInfo.model)}" placeholder="模型名称 (如 deepseek-chat)" />
        <button class="btn btn-primary btn-sm btn-block" id="btn-save-ai">保存 AI 配置</button>
      </div>

      <!-- 方案一：零费用免费 AI 专用提示词 -->
      <div class="card">
        <div style="font-size:14px;font-weight:700;">方案一 · 零费用 AI 出题提示词</div>
        <div style="font-size:12px;color:var(--text-sub);margin-top:4px;line-height:1.5;">
          没有 API 的同学：直接把 Word/PDF 发给豆包、DeepSeek 或 Kimi 手机 App 并附上这段话，把生成的试题复制粘贴进「+ 导入题库」即可：
        </div>
        <pre class="prompt-pre">${escapeHtml(AI_EXPORT_PROMPT)}</pre>
        <button class="btn btn-soft btn-block btn-sm" id="btn-copy-prompt">一键复制 AI 出题提示词</button>
      </div>

      <div class="card">
        <div style="font-size:14px;font-weight:700;margin-bottom:10px;">学习进度与题库分享备份</div>
        <div style="display:flex;gap:10px;">
          <button class="btn btn-outline btn-sm" style="flex:1" id="btn-export-json">导出备份/分享 (.json)</button>
          <button class="btn btn-outline btn-sm" style="flex:1" id="btn-import-json">恢复备份</button>
          <input type="file" id="input-import-json" accept=".json" class="hidden" />
        </div>
      </div>
    `;

    document.getElementById('sel-batch').onchange = e => {
      this.store.data.settings.batchSize = Number(e.target.value);
      this.store.save();
      this.showToast(`已调整为每轮 ${e.target.value} 题`);
    };

    document.getElementById('btn-dark-toggle').onclick = () => {
      this.store.data.settings.darkMode = !this.store.data.settings.darkMode;
      this.store.save();
      this.applyTheme();
      this.renderSettingsTab();
    };

    const provSel = document.getElementById('ai-provider');
    const urlInput = document.getElementById('ai-url');
    const modelInput = document.getElementById('ai-model');
    provSel.onchange = () => {
      const p = AI_PROVIDERS[provSel.value];
      if (p && provSel.value !== 'custom') {
        urlInput.value = p.url;
        modelInput.value = p.model;
      }
    };

    document.getElementById('btn-save-ai').onclick = () => {
      this.store.data.settings.ai = {
        provider: provSel.value,
        apiUrl: urlInput.value.trim(),
        model: modelInput.value.trim(),
        apiKey: document.getElementById('ai-apikey').value.trim()
      };
      this.store.save();
      this.showToast('AI 配置已保存在本机');
      this.renderSettingsTab();
    };

    document.getElementById('btn-copy-prompt').onclick = async () => {
      try {
        await navigator.clipboard.writeText(AI_EXPORT_PROMPT);
        this.showToast('AI 出题提示词已复制');
      } catch {
        this.showToast('请长按上方文字手动复制');
      }
    };

    document.getElementById('btn-export-json').onclick = () => {
      const blob = new Blob([this.store.exportJSON()], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `轻记复习题库备份_${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      this.showToast('已导出（已自动清除个人 Key）');
    };

    const jsonInput = document.getElementById('input-import-json');
    document.getElementById('btn-import-json').onclick = () => jsonInput.click();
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

  // ==================== 「如何导入复习资料？」双方案引导说明弹窗 ====================
  openImportGuideModal(onSelectMethod = null) {
    const backdrop = document.createElement('div');
    backdrop.className = 'guide-backdrop';
    backdrop.innerHTML = `
      <div class="guide-modal">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <strong style="font-size:16px;">如何添加新课程复习资料？</strong>
          <button class="icon-btn" id="gd-close">关闭</button>
        </div>
        <div style="font-size:12.5px;color:var(--text-sub);line-height:1.55;">
          为保证出题质量（绝不出现乱切公式、乱拼选项），本 APP 提供 <strong>两种高质量导入方式</strong>，请按需选用：
        </div>

        <div class="guide-method-card highlight">
          <span class="guide-tag">方案二 · AI 全自动导入（有 API Key 推荐）</span>
          <strong style="font-size:14px;">直接上传 Word / PDF，Gemini / 大模型自动精编考题</strong>
          <div class="guide-steps">
            1. 适用人群：有 Google Gemini（免费额度）、DeepSeek 或智谱 API Key 的同学；<br/>
            2. 操作步骤：填一次 API Key（仅存本机）→ 选择手机里的 <strong>.docx / .pdf</strong> 复习资料 → 点击「开始 AI 自动出题」；<br/>
            3. 效果：自动分章精编单选、多选、填空、判断改错、大题，并附带老师错因诊断！
          </div>
          ${onSelectMethod ? '<button class="btn btn-primary btn-sm" id="gd-go-auto">使用方案二（AI 全自动）</button>' : ''}
        </div>

        <div class="guide-method-card">
          <span class="guide-tag green">方案一 · 零费用手动法（所有同学免费通用）</span>
          <strong style="font-size:14px;">用免费豆包 / DeepSeek App 出题，复制粘进来</strong>
          <div class="guide-steps">
            1. 适用人群：没有 API Key、想完全零费用加课的同学；<br/>
            2. 操作步骤：① 点「一键复制提示词」→ ② 把 Word/PDF 发给手机里的豆包、DeepSeek 或 Kimi 并附上提示词 → ③ 复制生成的标准试题文本，粘贴到本页即可一键入库！<br/>
            3. 也可以直接导入同学分享的 <strong>.json 题库包</strong>。
          </div>
          ${onSelectMethod ? '<button class="btn btn-outline btn-sm" id="gd-go-manual">使用方案一（零费用粘贴）</button>' : ''}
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

  // ==================== 双方案导入页（方案二 AI全自动 Word/PDF + 方案一 零费用手动复制） ====================
  openImportSheet(initialTab = null) {
    const hasKey = !!(this.store.data.settings.ai?.apiKey);
    let activeTab = initialTab || (hasKey ? 'auto' : 'manual'); // 'auto' | 'manual'
    let parsedCards = [];
    let sourceLabel = 'AI 精编导入';
    let extractedDocText = '';
    let selectedFileName = '';
    let courseNameDraft = '';
    let targetDeckDraft = '__new__';
    let aiBusy = false;
    let aiProgressMsg = '';

    const renderSheet = () => {
      const existingOpts = this.store.data.decks
        .map(d => `<option value="${d.id}" ${targetDeckDraft === d.id ? 'selected' : ''}>追加到：${escapeHtml(d.name)}</option>`)
        .join('');

      const aiCfg = this.store.data.settings.ai || {};
      const keyReady = !!(aiCfg.apiKey && aiCfg.apiKey.trim());

      const methodPanelHtml =
        activeTab === 'auto'
          ? `
            <div class="card" style="display:flex;flex-direction:column;gap:10px;">
              <div style="display:flex;justify-content:space-between;align-items:center;">
                <strong style="font-size:13.5px;">Gemini / 大模型 API 状态</strong>
                <span class="type-badge" style="${keyReady ? 'background:var(--green-soft);color:var(--green);' : 'background:var(--amber-soft);color:var(--amber);'}">
                  ${keyReady ? '已就绪 · ' + escapeHtml(aiCfg.model || 'gemini-2.5-flash') : '待填写 API Key'}
                </span>
              </div>
              <input class="text-input" id="imp-apikey" type="password" value="${escapeHtml(aiCfg.apiKey || '')}" placeholder="粘贴 Gemini (AIza...) 或其他模型 API Key（仅存本机）" />
              <div style="display:flex;gap:8px;align-items:center;">
                <select class="select-input" id="imp-provider" style="flex:1;padding:8px 10px;font-size:12.5px;">
                  ${Object.entries(AI_PROVIDERS)
                    .map(([k, v]) => `<option value="${k}" ${(aiCfg.provider || 'gemini') === k ? 'selected' : ''}>${escapeHtml(v.name)}</option>`)
                    .join('')}
                </select>
                <button class="btn btn-outline btn-sm" id="btn-quick-save-key">保存 Key</button>
              </div>
            </div>

            <label class="upload-box" for="file-auto-doc">
              <strong>${selectedFileName ? `已选文件：${escapeHtml(selectedFileName)}` : '选择 Word (.docx) 或 PDF (.pdf) 复习资料'}</strong>
              <span>${extractedDocText ? `已本地提取 ${extractedDocText.length} 字 · 可直接启动 AI 精编` : '本地提取文字后交给 AI 分段精编高质量考题（也支持 .txt/.md）'}</span>
              <input type="file" id="file-auto-doc" accept=".docx,.pdf,.txt,.md" class="hidden" />
            </label>

            ${aiProgressMsg ? `<div class="ai-status-bar">${escapeHtml(aiProgressMsg)}</div>` : ''}

            <button class="btn btn-primary btn-block" id="btn-run-ai" ${!extractedDocText || aiBusy ? 'disabled' : ''}>
              ${aiBusy ? 'AI 正在按老师标准精编考题...' : '✨ 开始 AI 全自动精编考题（单选/多选/填空/判断/大题）'}
            </button>
          `
          : `
            <div class="card" style="display:flex;flex-direction:column;gap:8px;">
              <strong style="font-size:13.5px;color:var(--green);">方案一 · 零费用手动复制法（无需 API Key）</strong>
              <div style="font-size:12px;color:var(--text-sub);line-height:1.55;">
                ① 点下方复制提示词 → ② 把 Word/PDF 发给免费豆包/DeepSeek/Kimi 并附上提示词 → ③ 把 AI 生成的标准题粘贴到下面即可！
              </div>
              <div style="display:flex;gap:8px;">
                <button class="btn btn-soft btn-sm" style="flex:1" id="btn-imp-copy-prompt">① 一键复制出题提示词</button>
                <label class="btn btn-outline btn-sm" for="file-json-pack">导入 .json 包</label>
                <input type="file" id="file-json-pack" accept=".json,.txt,.md" class="hidden" />
              </div>
            </div>

            <div class="card" style="display:flex;flex-direction:column;gap:10px;">
              <label style="font-size:12px;font-weight:700;color:var(--text-sub);">粘贴豆包 / DeepSeek / Kimi 生成的标准试题文本</label>
              <textarea class="textarea-input" id="paste-input" placeholder="[单选] 题干...&#10;A. 选项一&#10;B. 选项二&#10;C. 选项三&#10;D. 选项四&#10;答案：A&#10;解析：原理解析...&#10;&#10;[多选] 下列哪些属于...？&#10;A. 项一&#10;B. 项二&#10;C. 项三&#10;D. 干扰项&#10;答案：ABC"></textarea>
              <button class="btn btn-soft btn-sm" id="btn-parse-text">解析上方试题并预览</button>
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
          <strong style="font-size:15px;">导入新课程资料</strong>
          <button class="btn btn-soft btn-sm" id="imp-guide-btn">导入说明</button>
        </div>

        <div class="sheet-body">
          <div class="mode-pills">
            <button class="mode-pill ${activeTab === 'auto' ? 'active' : ''}" data-imptab="auto">方案二 · AI全自动</button>
            <button class="mode-pill ${activeTab === 'manual' ? 'active' : ''}" data-imptab="manual">方案一 · 零费用复制</button>
          </div>

          ${methodPanelHtml}

          <div class="card" style="display:flex;flex-direction:column;gap:10px;">
            <label style="font-size:12px;font-weight:700;color:var(--text-sub);">保存到哪门课程（课程间严格独立）</label>
            <select class="select-input" id="imp-target">
              <option value="__new__" ${targetDeckDraft === '__new__' ? 'selected' : ''}>新建一门独立课程</option>
              ${existingOpts}
            </select>
            <input class="text-input ${targetDeckDraft !== '__new__' ? 'hidden' : ''}" id="imp-course-name" value="${escapeHtml(courseNameDraft)}" placeholder="输入课程名称（如：GNSS 原理与应用）" />
          </div>

          ${
            parsedCards.length > 0
              ? `
                <div class="section-label">
                  <span>已生成 ${parsedCards.length} 题（单${counts.single} 多${counts.multi} 填${counts.cloze} 判${counts.judge} 论${counts.essay}）</span>
                </div>
                ${parsedCards
                  .slice(0, 50)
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
          <button class="btn btn-primary btn-block" id="btn-save-import" ${parsedCards.length === 0 || aiBusy ? 'disabled' : ''}>
            确认导入 ${parsedCards.length} 道精编试题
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
        const keyEl = document.getElementById('imp-apikey');
        const provEl = document.getElementById('imp-provider');

        const saveInlineKey = () => {
          const pKey = provEl.value;
          const pDef = AI_PROVIDERS[pKey] || AI_PROVIDERS.gemini;
          const prev = this.store.data.settings.ai || {};
          this.store.data.settings.ai = {
            provider: pKey,
            apiUrl: pKey === 'custom' ? (prev.apiUrl || '') : pDef.url,
            model: pKey === 'custom' ? (prev.model || '') : pDef.model,
            apiKey: keyEl.value.trim()
          };
          this.store.save();
        };

        document.getElementById('btn-quick-save-key').onclick = () => {
          saveInlineKey();
          this.showToast('API Key 已保存在本机');
          renderSheet();
        };

        document.getElementById('file-auto-doc').onchange = async e => {
          const file = e.target.files?.[0];
          if (!file) return;
          selectedFileName = file.name;
          if (!courseNameDraft) courseNameDraft = file.name.replace(/\.[^.]+$/, '');
          aiProgressMsg = `正在手机本地提取「${file.name}」的文字内容...`;
          renderSheet();
          try {
            const ext = file.name.split('.').pop().toLowerCase();
            if (ext === 'docx') extractedDocText = await extractTextFromDocx(file);
            else if (ext === 'pdf') extractedDocText = await extractTextFromPdf(file);
            else extractedDocText = await file.text();

            sourceLabel = `AI精编 · ${file.name}`;
            aiProgressMsg = `文字提取完成（共 ${extractedDocText.length} 字），请点击下方按钮开始 AI 全自动精编考题。`;
            renderSheet();
          } catch (err) {
            aiProgressMsg = `文件提取失败：${err.message}`;
            extractedDocText = '';
            renderSheet();
          }
        };

        document.getElementById('btn-run-ai').onclick = async () => {
          saveInlineKey();
          const cfg = this.store.data.settings.ai;
          if (!cfg.apiKey) {
            this.showToast('请先粘贴你的 DeepSeek API Key，或切换到方案一零费用导入');
            return;
          }
          aiBusy = true;
          aiProgressMsg = '正在连接大模型按章节精编考题...';
          renderSheet();
          try {
            const cards = await generateQuizWithAI({
              rawText: extractedDocText,
              courseName: courseNameDraft || selectedFileName || '专业课',
              aiConfig: cfg,
              onProgress: (cur, tot, cnt) => {
                aiProgressMsg = `AI 正在精编第 ${cur}/${tot} 章节段落（已生成 ${cnt} 道高质量考题）...`;
                const bar = this.dom.sheetOverlay.querySelector('.ai-status-bar');
                if (bar) bar.textContent = aiProgressMsg;
              }
            });
            parsedCards = cards;
            aiProgressMsg = `精编完成！共生成 ${cards.length} 道标准考题（含老师错因诊断），核对下方预览后点底部保存即可。`;
            this.showToast(`AI 成功生成 ${cards.length} 道题`);
          } catch (err) {
            aiProgressMsg = `生成失败：${err.message}`;
            this.showToast('AI 生成失败，请检查 Key 或网络');
          } finally {
            aiBusy = false;
            renderSheet();
          }
        };
      }

      // ---- 方案一事件绑定 ----
      if (activeTab === 'manual') {
        document.getElementById('btn-imp-copy-prompt').onclick = async () => {
          try {
            await navigator.clipboard.writeText(AI_EXPORT_PROMPT);
            this.showToast('提示词已复制！发给豆包/DeepSeek即可出题');
          } catch {
            this.showToast('请前往「我的」页面手动复制提示词');
          }
        };

        document.getElementById('file-json-pack').onchange = async e => {
          const file = e.target.files?.[0];
          if (!file) return;
          try {
            const text = await file.text();
            if (file.name.endsWith('.json')) {
              const obj = JSON.parse(text);
              const arr = Array.isArray(obj) ? obj : obj.cards;
              if (!Array.isArray(arr)) throw new Error('JSON 需包含题目数组');
              parsedCards = arr;
              sourceLabel = `JSON · ${file.name}`;
            } else {
              parsedCards = parseStudyMaterial(text).filter(isValidStructuredCard);
              sourceLabel = `文本 · ${file.name}`;
            }
            if (!courseNameDraft) courseNameDraft = file.name.replace(/\.[^.]+$/, '');
            renderSheet();
            this.showToast(`已读取 ${parsedCards.length} 道标准试题`);
          } catch (err) {
            this.showToast(err.message || '读取失败');
          }
        };

        document.getElementById('btn-parse-text').onclick = () => {
          const raw = document.getElementById('paste-input').value;
          parsedCards = parseStudyMaterial(raw).filter(isValidStructuredCard);
          sourceLabel = '零费用 AI 精编粘贴';
          renderSheet();
          const pEl = document.getElementById('paste-input');
          if (pEl) pEl.value = raw;
          if (parsedCards.length === 0) {
            this.showToast('未检测到 [单选]/[多选]/[填空]/[判断]/[论述] 标准格式');
          } else {
            this.showToast(`解析成功：${parsedCards.length} 道精编试题`);
          }
        };
      }

      this.dom.sheetOverlay.querySelectorAll('[data-del-p]').forEach(btn => {
        btn.onclick = () => {
          parsedCards.splice(Number(btn.dataset.delP), 1);
          renderSheet();
        };
      });

      document.getElementById('btn-save-import').onclick = () => {
        if (parsedCards.length === 0) return;
        const tagged = parsedCards.map(c => ({ ...c, origin: 'mine', originLabel: '我的资料' }));
        if (targetDeckDraft === '__new__') {
          const name = (courseNameDraft || '').trim() || '新导入课程';
          this.store.addDeck(name, sourceLabel, tagged);
          this.showToast(`已新建并切换到「${name}」`);
        } else {
          this.store.appendCardsToDeck(targetDeckDraft, tagged);
          this.showToast(`已追加 ${tagged.length} 道题`);
        }
        this.sourceFilter = 'all';
        this.closeSheet();
        this.render();
      };
    };

    renderSheet();

    // 首次进入导入页自动弹出「如何导入复习资料？」双方案清晰引导弹窗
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
      if (confirm(`确定删除课程「${deck.name}」吗？`)) {
        this.store.deleteDeck(deck.id);
        this.showToast('课程已删除');
        this.closeSheet();
        this.render();
      }
    };
    this.dom.sheetOverlay.querySelectorAll('[data-del-card]').forEach(btn => {
      btn.onclick = () => {
        this.store.deleteCard(deck.id, btn.dataset.delCard);
        this.openDeckManager(deck.id);
      };
    });
  }

  // ==================== 5 大刷题模块（严格只抽对应真实题型，绝不造假题） ====================
  startCourseSession(deckId, moduleMode) {
    const deck = this.store.data.decks.find(d => d.id === deckId);
    if (!deck) return;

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
      card
    }));

    if (selected.length === 0) {
      this.showToast('当前题源下该专项暂无题目');
      return;
    }

    const modeTitles = {
      random: '随机综合刷题',
      choice: '选择题专项（单选/多选）',
      cloze: '填空题专项',
      judge: '判断 / 改错专项',
      essay: '分析 / 论述 / 计算专项'
    };

    this.session = {
      title: modeTitles[moduleMode] || '碎片复习',
      queue: selected,
      index: 0,
      doneCount: 0,
      rememberedCount: 0,
      revealed: false,
      selectedIndices: [], // 单选存 [idx]，多选存 [idx1, idx2, ...]
      userJudgePick: null,
      clozeResult: null,
      shuffledOpts: null
    };

    this.renderStudySheet();
  }

  startMistakeSession(mistakes) {
    const selected = shuffleArray(mistakes).map(m => ({
      deckId: m.deckId,
      deckName: m.deckName,
      card: m.card
    }));

    this.session = {
      title: '错题重刷',
      queue: selected,
      index: 0,
      doneCount: 0,
      rememberedCount: 0,
      revealed: false,
      selectedIndices: [],
      userJudgePick: null,
      clozeResult: null,
      shuffledOpts: null
    };

    this.renderStudySheet();
  }

  renderStudySheet() {
    const sess = this.session;
    if (!sess) return;

    if (sess.index >= sess.queue.length) {
      this.dom.sheetOverlay.innerHTML = `
        <div class="sheet-header">
          <button class="icon-btn" id="st-close">完成</button>
          <strong style="font-size:15px;">${escapeHtml(sess.title)} · 完成</strong>
          <span style="width:44px;"></span>
        </div>
        <div class="sheet-body" style="justify-content:center;align-items:center;text-align:center;">
          <div class="card" style="width:100%;padding:28px 20px;">
            <div style="font-size:32px;font-weight:800;color:var(--primary);margin-bottom:6px;">${sess.doneCount} 题</div>
            <div style="font-size:15px;font-weight:700;margin-bottom:6px;">本轮碎片复习完成</div>
            <div style="font-size:13px;color:var(--text-sub);margin-bottom:20px;">
              本次牢固掌握 ${sess.rememberedCount} 题 · 系统已按记忆曲线安排下次复习
            </div>
            <button class="btn btn-primary btn-block" id="st-finish-btn">返回课程首页</button>
          </div>
        </div>
      `;
      this.dom.sheetOverlay.classList.remove('hidden');
      document.getElementById('st-close').onclick = () => { this.closeSheet(); this.render(); };
      document.getElementById('st-finish-btn').onclick = () => { this.closeSheet(); this.render(); };
      return;
    }

    const item = sess.queue[sess.index];
    const card = item.card;
    const displayMode = card.type || 'choice';
    const pct = Math.round(((sess.index + (sess.revealed ? 1 : 0)) / sess.queue.length) * 100);

    let promptSectionHtml = '';
    let interactionHtml = '';
    let isUserCorrect = null;
    let chosenOpts = [];

    if (displayMode === 'choice' || displayMode === 'multi') {
      promptSectionHtml = `<div class="study-prompt">${escapeHtml(card.prompt.replace(/\{\{([^}]+)\}\}/g, '$1'))}</div>`;
      if (!sess.shuffledOpts) {
        sess.shuffledOpts = shuffleArray(card.options || []);
      }
      const correctSet = new Set(Array.isArray(card.answer) ? card.answer : [card.answer]);
      chosenOpts = sess.selectedIndices.map(i => sess.shuffledOpts[i]);

      if (sess.revealed && sess.selectedIndices.length > 0) {
        const chosenSet = new Set(chosenOpts);
        isUserCorrect = chosenSet.size === correctSet.size && [...correctSet].every(x => chosenSet.has(x));
        if (!isUserCorrect) card.lastWrongChoices = chosenOpts.filter(o => !correctSet.has(o));
      }

      const optsHtml = sess.shuffledOpts
        .map((opt, idx) => {
          const isPicked = sess.selectedIndices.includes(idx);
          const isRight = correctSet.has(opt);
          let cls = 'choice-btn';
          let mark = displayMode === 'multi' ? (isPicked ? '☑' : '☐') : `${String.fromCharCode(65 + idx)}.`;

          if (!sess.revealed && isPicked) {
            cls += ' selected';
          } else if (sess.revealed) {
            if (isRight && isPicked) { cls += ' correct'; mark = '✓'; }
            else if (isRight && !isPicked) { cls += displayMode === 'multi' ? ' missed' : ' correct'; mark = displayMode === 'multi' ? '漏' : '✓'; }
            else if (!isRight && isPicked) { cls += ' wrong'; mark = '✕'; }
          }

          return `
            <button class="${cls}" data-opt-idx="${idx}" ${sess.revealed ? 'disabled' : ''}>
              <span class="choice-letter">${mark}</span>
              <span>${escapeHtml(opt)}</span>
            </button>
          `;
        })
        .join('');

      interactionHtml = `
        <div class="choice-list">${optsHtml}</div>
        ${
          displayMode === 'multi' && !sess.revealed
            ? `<button class="btn btn-primary btn-block" id="btn-submit-multi" ${sess.selectedIndices.length === 0 ? 'disabled' : ''}>确认提交多选答案（已选 ${sess.selectedIndices.length} 项）</button>`
            : ''
        }
      `;
    } else if (displayMode === 'judge') {
      promptSectionHtml = `<div class="study-prompt">${escapeHtml(card.prompt.replace(/\{\{([^}]+)\}\}/g, '$1'))}</div>`;
      if (sess.revealed && sess.userJudgePick !== null) {
        isUserCorrect = sess.userJudgePick === card.judgeAnswer;
      }

      const clsTrue = sess.revealed
        ? card.judgeAnswer === true ? 'correct' : sess.userJudgePick === true ? 'wrong' : ''
        : '';
      const clsFalse = sess.revealed
        ? card.judgeAnswer === false ? 'correct' : sess.userJudgePick === false ? 'wrong' : ''
        : '';

      interactionHtml = `
        <div class="judge-grid">
          <button class="judge-btn ${clsTrue}" data-judge="true" ${sess.revealed ? 'disabled' : ''}>✓ 正确</button>
          <button class="judge-btn ${clsFalse}" data-judge="false" ${sess.revealed ? 'disabled' : ''}>✕ 错误</button>
        </div>
      `;
    } else if (displayMode === 'cloze') {
      const target = card.clozeTarget || String(card.answer || '');
      const cleanRaw = card.prompt.replace(/\{\{([^}]+)\}\}/g, '$1');
      const maskedHtml = sess.revealed
        ? escapeHtml(cleanRaw).replace(escapeHtml(target), `<span class="kw-mark">${escapeHtml(target)}</span>`)
        : escapeHtml(cleanRaw).replace(escapeHtml(target), `<span class="blank-slot">______</span>`);

      if (sess.revealed && sess.clozeResult) {
        isUserCorrect = sess.clozeResult === 'correct' ? true : sess.clozeResult === 'wrong' ? false : null;
      }

      interactionHtml = `
        <div style="font-size:15.5px;line-height:1.8;color:var(--text);">${maskedHtml}</div>
        ${
          !sess.revealed
            ? `
              <div class="cloze-input-row">
                <input class="text-input" id="cloze-input" placeholder="输入空缺专业词或公式..." autocomplete="off" />
                <button class="btn btn-primary btn-sm" id="btn-cloze-check" style="flex-shrink:0;">核对</button>
              </div>
              <div style="display:flex;gap:8px;">
                <button class="btn btn-outline btn-sm" id="btn-cloze-hint">提示首字</button>
                <button class="btn btn-soft btn-sm" id="btn-cloze-reveal" style="flex:1;">直接看答案与解析</button>
              </div>
            `
            : ''
        }
      `;
    } else {
      promptSectionHtml = `<div class="study-prompt">${escapeHtml(card.prompt.replace(/\{\{([^}]+)\}\}/g, '$1'))}</div>`;
      interactionHtml = !sess.revealed
        ? `
          <div style="font-size:13px;color:var(--text-sub);line-height:1.6;">
            先在脑中（或草稿纸上）按步骤整理答案与关键公式，准备好后点击下方核对采分点。
          </div>
          <button class="btn btn-primary btn-block" id="btn-essay-reveal">查看标准解答与采分点</button>
        `
        : '';
    }

    const answerHtml = sess.revealed
      ? this.buildTeacherAnalysisHtml({
          card,
          displayMode,
          chosenOpts,
          isUserCorrect
        })
      : '';

    const bottomBarHtml = sess.revealed
      ? `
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
      `
      : `
        <div class="rating-bar" style="grid-template-columns:1fr;">
          <button class="btn btn-outline btn-block" id="btn-skip-reveal">直接查看老师精讲</button>
        </div>
      `;

    this.dom.sheetOverlay.innerHTML = `
      <div class="sheet-header">
        <button class="icon-btn" id="st-back">← 返回</button>
        <strong style="font-size:14px;">${escapeHtml(sess.title)} · ${sess.index + 1}/${sess.queue.length}</strong>
        <span style="font-size:11px;color:var(--text-sub);max-width:96px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(item.deckName)}</span>
      </div>
      <div class="progress-track" style="border-radius:0;height:3px;"><div class="progress-fill" style="width:${pct}%"></div></div>

      <div class="sheet-body">
        <div class="study-card">
          <div class="card-tags">
            <span>${escapeHtml(card.chapter || '核心重点')}</span>
            <div style="display:flex;gap:6px;align-items:center;">
              <span class="type-badge" style="${card.origin === 'expanded' ? 'background:var(--primary-soft);color:var(--primary);' : ''}">${card.origin === 'expanded' ? '名校拓展' : '我的资料'}</span>
              <span class="type-badge">${typeLabel(displayMode)}</span>
            </div>
          </div>
          ${promptSectionHtml}
          ${interactionHtml}
          ${answerHtml}
        </div>
      </div>

      ${bottomBarHtml}
    `;

    this.dom.sheetOverlay.classList.remove('hidden');
    document.getElementById('st-back').onclick = () => { this.closeSheet(); this.render(); };

    // 单选 / 多选绑定
    this.dom.sheetOverlay.querySelectorAll('[data-opt-idx]').forEach(btn => {
      btn.onclick = () => {
        const idx = Number(btn.dataset.optIdx);
        if (displayMode === 'multi') {
          if (sess.selectedIndices.includes(idx)) {
            sess.selectedIndices = sess.selectedIndices.filter(i => i !== idx);
          } else {
            sess.selectedIndices = [...sess.selectedIndices, idx];
          }
          this.renderStudySheet();
        } else {
          sess.selectedIndices = [idx];
          sess.revealed = true;
          this.renderStudySheet();
        }
      };
    });

    const submitMulti = document.getElementById('btn-submit-multi');
    if (submitMulti) {
      submitMulti.onclick = () => {
        sess.revealed = true;
        this.renderStudySheet();
      };
    }

    // 判断题绑定
    this.dom.sheetOverlay.querySelectorAll('[data-judge]').forEach(btn => {
      btn.onclick = () => {
        sess.userJudgePick = btn.dataset.judge === 'true';
        sess.revealed = true;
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
        const val = normalizeAnswer(clozeInput.value);
        const std = normalizeAnswer(target);
        sess.clozeResult = val && (val === std || (std.includes(val) && val.length >= Math.max(2, std.length - 1))) ? 'correct' : 'wrong';
        sess.revealed = true;
        this.renderStudySheet();
      };
      clozeCheckBtn.onclick = doCheck;
      clozeInput.onkeydown = e => { if (e.key === 'Enter') doCheck(); };
    }
    if (clozeHintBtn && clozeInput) {
      const target = card.clozeTarget || String(card.answer || '');
      clozeHintBtn.onclick = () => {
        clozeInput.value = target.slice(0, Math.min(2, target.length));
        clozeInput.focus();
      };
    }
    if (clozeRevealBtn) {
      clozeRevealBtn.onclick = () => {
        sess.clozeResult = 'reveal';
        sess.revealed = true;
        this.renderStudySheet();
      };
    }

    const essayReveal = document.getElementById('btn-essay-reveal');
    if (essayReveal) essayReveal.onclick = () => { sess.revealed = true; this.renderStudySheet(); };

    const skipReveal = document.getElementById('btn-skip-reveal');
    if (skipReveal) skipReveal.onclick = () => { sess.revealed = true; this.renderStudySheet(); };

    // SM-2 记忆评分
    this.dom.sheetOverlay.querySelectorAll('[data-rate]').forEach(btn => {
      btn.onclick = () => {
        const rating = btn.dataset.rate;
        reviewCardSRS(card, rating);
        this.store.recordStudyTick();
        sess.doneCount += 1;

        if (rating === 'good') {
          sess.rememberedCount += 1;
        } else if (rating === 'again') {
          sess.queue.push(item);
        }

        sess.index += 1;
        sess.revealed = false;
        sess.selectedIndices = [];
        sess.userJudgePick = null;
        sess.clozeResult = null;
        sess.shuffledOpts = null;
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

function isValidStructuredCard(c) {
  if (!c || !c.prompt || !c.answer) return false;
  if (c.type === 'choice' || c.type === 'multi') return Array.isArray(c.options) && c.options.length >= 2;
  if (c.type === 'judge') return c.judgeAnswer === true || c.judgeAnswer === false;
  return true;
}

function resolveDiagramKey(card) {
  if (card.diagram && DIAGRAMS[card.diagram]) return card.diagram;
  const text = `${card.prompt || ''} ${formatAnswerText(card.answer)} ${card.explain || ''}`;
  if (/叠掩|阴影|透视收缩|Layover/i.test(text)) return 'insar_distortion';
  if (/解缠|解包裹|包裹相位|留数点|-\s*π/.test(text)) return 'insar_wrap';
  if (/垂直基线|临界基线|空间基线|平地相位|高程模糊度/.test(text)) return 'insar_geometry';
  if (/航向重叠|旁向重叠/.test(text)) return 'uav_overlap';
  if (/共线条件方程|空间后方交会|外方位元素|内方位元素/.test(text)) return 'photogrammetry_collinear';
  if (/TDOM|真正射|SfM.*MVS|泊松表面重建|实景三维.*流程/i.test(text)) return 'modeling_pipeline';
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
