/**
 * 全自定义「整卷模拟考试」引擎 (v2.0)
 * - 适配所有课程差异：满分可改（100 / 60 / 任意值）、四大题型自由开关与配题配分（支持纯选择、纯大题、水课/专业课）、限时/不限时自由切
 * - 附带「按目标满分自动均分」按钮，按课程自动记住上次组卷习惯
 * - 仿真整卷界面：一卷到底分大题排版、倒计时、答题卡一键跳转、退出自动保存考场进度
 * - 交卷统一判分：客观题自动批改、大题按标准踩分点交互自评得分、错题一键收入错题本
 */

import { buildDefaultExamConfig } from './srs.js';
import { renderMathIn } from './utils_export.js';
import { ICONS } from './icons.js';
import { openAiTutorModal } from './ai_tutor.js';
import { hapticTap } from './native_ux.js';

const SAVED_EXAM_KEY = 'qingji_saved_exam_v1';

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function shuffle(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function normalizeAns(str) {
  return (str || '').trim().toLowerCase().replace(/[\s,，。.;；:：!！?？]/g, '');
}

function formatClock(sec) {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

function loadSavedExams() {
  try {
    return JSON.parse(localStorage.getItem(SAVED_EXAM_KEY) || '{}');
  } catch {
    return {};
  }
}

function saveExamState(deckId, payload) {
  try {
    const map = loadSavedExams();
    if (!payload) delete map[deckId];
    else map[deckId] = payload;
    localStorage.setItem(SAVED_EXAM_KEY, JSON.stringify(map));
  } catch {
    // ignore quota
  }
}

export function getSavedExamForDeck(deckId) {
  const map = loadSavedExams();
  const s = map[deckId];
  if (!s || !Array.isArray(s.questions) || s.questions.length === 0 || s.submitted) return null;
  return s;
}

/** 根据题型池过滤题目 */
function filterCardsBySource(cards, sourceFilter) {
  if (sourceFilter === 'mine') return cards.filter(c => (c.origin || 'mine') === 'mine');
  if (sourceFilter === 'expanded') return cards.filter(c => c.origin === 'expanded');
  return cards;
}

/** 按目标满分自动分配每题分值（大题权重默认 2.5 倍，单题型则完全均分） */
function autoDistributePoints(cfg) {
  const target = Math.max(10, Number(cfg.targetScore) || 100);
  const keys = ['choice', 'judge', 'cloze', 'essay'];
  const active = keys.filter(k => cfg.types[k].enabled && cfg.types[k].count > 0);
  if (active.length === 0) return;

  const weights = { choice: 1, judge: 1, cloze: 1, essay: active.length > 1 ? 3 : 1 };
  let totalWeight = 0;
  for (const k of active) totalWeight += cfg.types[k].count * weights[k];
  if (totalWeight <= 0) return;

  // 计算每类基础分（保留 0.5 分步进，整洁直观）
  const unit = target / totalWeight;
  for (const k of active) {
    const raw = unit * weights[k];
    cfg.types[k].pointsEach = Math.max(0.5, Math.round(raw * 2) / 2);
  }

  // 把差额微调到分值最大的题型（或题数最少的启用的题型），尽量精确凑齐目标满分
  const calcTotal = () => active.reduce((s, k) => s + cfg.types[k].count * cfg.types[k].pointsEach, 0);
  const diff = Number((target - calcTotal()).toFixed(1));
  if (Math.abs(diff) > 0.01) {
    // 优先找能整除 diff 的题型，使每题分值保持整齐
    const adjuster =
      active.find(k => Math.abs((diff / cfg.types[k].count) * 2 - Math.round((diff / cfg.types[k].count) * 2)) < 0.01) ||
      active[active.length - 1];
    const perQ = Number((cfg.types[adjuster].pointsEach + diff / cfg.types[adjuster].count).toFixed(2));
    if (perQ > 0) cfg.types[adjuster].pointsEach = perQ;
  }
}

/** ==================== 1. 自定义模拟考试组卷配置页 ==================== */
export function openExamConfigSheet(app, deckId, forceNew = false) {
  const deck = app.store.data.decks.find(d => d.id === deckId);
  if (!deck) return;

  if (!forceNew) {
    const saved = getSavedExamForDeck(deck.id);
    if (saved) {
      openExamResumeModal(
        app,
        saved,
        () => launchExamPaper(app, deck, saved),
        () => {
          saveExamState(deck.id, null);
          openExamConfigSheet(app, deck.id, true);
        }
      );
      return;
    }
  }

  const baseCfg = deck.examConfig ? JSON.parse(JSON.stringify(deck.examConfig)) : buildDefaultExamConfig(deck.cards);
  const cfg = {
    targetScore: baseCfg.targetScore || 100,
    timeLimitMin: typeof baseCfg.timeLimitMin === 'number' ? baseCfg.timeLimitMin : 60,
    sourceFilter: baseCfg.sourceFilter || 'all',
    types: {
      choice: { enabled: true, count: 10, pointsEach: 4, ...(baseCfg.types?.choice || {}) },
      judge: { enabled: true, count: 5, pointsEach: 4, ...(baseCfg.types?.judge || {}) },
      cloze: { enabled: true, count: 5, pointsEach: 4, ...(baseCfg.types?.cloze || {}) },
      essay: { enabled: true, count: 2, pointsEach: 10, ...(baseCfg.types?.essay || {}) }
    }
  };

  const renderConfig = () => {
    const pool = filterCardsBySource(deck.cards, cfg.sourceFilter);
    const avail = {
      choice: pool.filter(c => c.type === 'choice' || c.type === 'multi').length,
      judge: pool.filter(c => c.type === 'judge').length,
      cloze: pool.filter(c => c.type === 'cloze').length,
      essay: pool.filter(c => c.type === 'essay').length
    };

    // 约束各题型抽题数不超过当前题源可用数
    for (const k of ['choice', 'judge', 'cloze', 'essay']) {
      if (avail[k] === 0) {
        cfg.types[k].enabled = false;
        cfg.types[k].count = 0;
      } else if (cfg.types[k].count > avail[k]) {
        cfg.types[k].count = avail[k];
      } else if (cfg.types[k].enabled && cfg.types[k].count === 0) {
        cfg.types[k].count = Math.min(5, avail[k]);
      }
    }

    const totalQuestions = ['choice', 'judge', 'cloze', 'essay'].reduce(
      (s, k) => s + (cfg.types[k].enabled ? cfg.types[k].count : 0),
      0
    );
    const configuredScore = Number(
      ['choice', 'judge', 'cloze', 'essay']
        .reduce((s, k) => s + (cfg.types[k].enabled ? cfg.types[k].count * cfg.types[k].pointsEach : 0), 0)
        .toFixed(1)
    );
    const scoreMatched = Math.abs(configuredScore - cfg.targetScore) < 0.05;

    const typeMeta = [
      { key: 'choice', name: '选择题（单选/多选）' },
      { key: 'judge', name: '判断 / 改错题' },
      { key: 'cloze', name: '填空题' },
      { key: 'essay', name: '分析 / 论述 / 计算大题' }
    ];

    app.dom.sheetOverlay.innerHTML = `
      <div class="sheet-header">
        <button class="icon-btn" id="ex-cfg-back">← 返回</button>
        <strong class="sheet-title">模拟考试组卷 · ${escapeHtml(deck.name)}</strong>
        <span style="width:44px;flex-shrink:0;"></span>
      </div>

      <div class="sheet-body">
        <!-- 1. 满分设置 -->
        <div class="card" style="display:flex;flex-direction:column;gap:10px;">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <strong style="font-size:14px;">试卷满分（按本科实际考试改）</strong>
            <span class="type-badge" style="${scoreMatched ? 'background:var(--green-soft);color:var(--green);' : 'background:var(--amber-soft);color:var(--amber);'}">
              当前已配 ${configuredScore} / ${cfg.targetScore} 分
            </span>
          </div>
          <div style="display:flex;gap:8px;align-items:center;">
            <button class="btn ${cfg.targetScore === 100 ? 'btn-primary' : 'btn-outline'} btn-sm" data-set-score="100">100 分</button>
            <button class="btn ${cfg.targetScore === 60 ? 'btn-primary' : 'btn-outline'} btn-sm" data-set-score="60">60 分</button>
            <input class="text-input" id="ex-custom-score" type="number" min="10" max="300" value="${cfg.targetScore}" style="flex:1;padding:7px 10px;" placeholder="自定义满分" />
            <button class="btn btn-soft btn-sm" id="ex-auto-dist">自动配分</button>
          </div>
        </div>

        <!-- 2. 考试计时（限时 / 不限时） -->
        <div class="card" style="display:flex;flex-direction:column;gap:10px;">
          <strong style="font-size:14px;">考试限时设置</strong>
          <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
            <button class="btn ${cfg.timeLimitMin === 0 ? 'btn-primary' : 'btn-outline'} btn-sm" data-set-time="0">不限时</button>
            <button class="btn ${cfg.timeLimitMin === 45 ? 'btn-primary' : 'btn-outline'} btn-sm" data-set-time="45">45 分钟</button>
            <button class="btn ${cfg.timeLimitMin === 60 ? 'btn-primary' : 'btn-outline'} btn-sm" data-set-time="60">60 分钟</button>
            <button class="btn ${cfg.timeLimitMin === 90 ? 'btn-primary' : 'btn-outline'} btn-sm" data-set-time="90">90 分钟</button>
            <input class="text-input" id="ex-custom-time" type="number" min="0" max="240" value="${cfg.timeLimitMin}" style="width:82px;padding:7px 8px;" placeholder="分钟" />
          </div>
        </div>

        <!-- 3. 题型自由开关与题量/分值 -->
        <div class="card" style="display:flex;flex-direction:column;gap:10px;">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <strong style="font-size:14px;">自由选择题型与题量</strong>
            <span style="font-size:11.5px;color:var(--text-sub);">支持纯选择 / 纯大题 / 任意组合</span>
          </div>
          ${typeMeta
            .map(m => {
              const t = cfg.types[m.key];
              const maxN = avail[m.key];
              const subScore = t.enabled ? Number((t.count * t.pointsEach).toFixed(1)) : 0;
              return `
                <div class="exam-type-row ${!t.enabled ? 'is-off' : ''}">
                  <label class="exam-type-check">
                    <input type="checkbox" data-et-toggle="${m.key}" ${t.enabled ? 'checked' : ''} ${maxN === 0 ? 'disabled' : ''} />
                    <span>
                      <strong>${m.name}</strong>
                      <small style="color:var(--text-sub);display:block;">可用 ${maxN} 题${t.enabled ? ` · 小计 ${subScore} 分` : ' · 已关闭'}</small>
                    </span>
                  </label>
                  ${
                    t.enabled
                      ? `
                        <div class="exam-type-inputs">
                          <label>题数 <input type="number" min="1" max="${maxN}" value="${t.count}" data-et-count="${m.key}" /></label>
                          <label>分/题 <input type="number" min="0.5" max="100" step="0.5" value="${t.pointsEach}" data-et-pts="${m.key}" /></label>
                        </div>
                      `
                      : ''
                  }
                </div>
              `;
            })
            .join('')}
        </div>

        <!-- 4. 题源筛选 -->
        <div class="card" style="display:flex;flex-direction:column;gap:8px;">
          <strong style="font-size:13.5px;">抽题范围</strong>
          <div class="mode-pills">
            <button class="mode-pill ${cfg.sourceFilter === 'all' ? 'active' : ''}" data-esf="all">全部 (${deck.cards.length})</button>
            <button class="mode-pill ${cfg.sourceFilter === 'mine' ? 'active' : ''}" data-esf="mine">我的资料</button>
            <button class="mode-pill ${cfg.sourceFilter === 'expanded' ? 'active' : ''}" data-esf="expanded">名校拓展</button>
          </div>
        </div>
      </div>

      <div class="rating-bar" style="grid-template-columns:1fr;">
        <button class="btn btn-primary btn-block" id="ex-start-btn" ${totalQuestions === 0 ? 'disabled' : ''}>
          开始整卷模拟考（共 ${totalQuestions} 题 · 总分 ${configuredScore} 分${cfg.timeLimitMin > 0 ? ` · ${cfg.timeLimitMin}分钟` : ' · 不限时'}）
        </button>
      </div>
    `;
    app.dom.sheetOverlay.classList.remove('hidden');

    document.getElementById('ex-cfg-back').onclick = () => { app.closeSheet(); app.render(); };
    app.dom.sheetOverlay.querySelectorAll('[data-set-score]').forEach(b => {
      b.onclick = () => {
        cfg.targetScore = Number(b.dataset.setScore);
        autoDistributePoints(cfg);
        renderConfig();
      };
    });
    document.getElementById('ex-custom-score').onchange = e => {
      cfg.targetScore = Math.max(10, Math.min(300, Number(e.target.value) || 100));
      renderConfig();
    };
    document.getElementById('ex-auto-dist').onclick = () => {
      autoDistributePoints(cfg);
      app.showToast(`已按 ${cfg.targetScore} 分自动分配各题分值`);
      renderConfig();
    };

    app.dom.sheetOverlay.querySelectorAll('[data-set-time]').forEach(b => {
      b.onclick = () => { cfg.timeLimitMin = Number(b.dataset.setTime); renderConfig(); };
    });
    document.getElementById('ex-custom-time').onchange = e => {
      cfg.timeLimitMin = Math.max(0, Math.min(240, Number(e.target.value) || 0));
      renderConfig();
    };

    app.dom.sheetOverlay.querySelectorAll('[data-et-toggle]').forEach(cb => {
      cb.onchange = () => {
        const k = cb.dataset.etToggle;
        cfg.types[k].enabled = cb.checked;
        if (cb.checked && cfg.types[k].count === 0) cfg.types[k].count = Math.min(5, avail[k]);
        renderConfig();
      };
    });
    app.dom.sheetOverlay.querySelectorAll('[data-et-count]').forEach(inp => {
      inp.onchange = () => {
        const k = inp.dataset.etCount;
        cfg.types[k].count = Math.max(1, Math.min(avail[k], Number(inp.value) || 1));
        renderConfig();
      };
    });
    app.dom.sheetOverlay.querySelectorAll('[data-et-pts]').forEach(inp => {
      inp.onchange = () => {
        const k = inp.dataset.etPts;
        cfg.types[k].pointsEach = Math.max(0.5, Number(inp.value) || 1);
        renderConfig();
      };
    });
    app.dom.sheetOverlay.querySelectorAll('[data-esf]').forEach(b => {
      b.onclick = () => { cfg.sourceFilter = b.dataset.esf; renderConfig(); };
    });

    document.getElementById('ex-start-btn').onclick = () => {
      app.store.saveDeckExamConfig(deck.id, cfg);
      const exam = generateExamPaper(deck, cfg);
      if (exam.questions.length === 0) {
        app.showToast('当前配置下没有抽到题目，请检查题型设置');
        return;
      }
      saveExamState(deck.id, exam);
      launchExamPaper(app, deck, exam);
    };
  };

  renderConfig();
}

function openExamResumeModal(app, saved, onContinue, onNew) {
  const answered = saved.questions.filter(q => isQuestionAnswered(q)).length;
  const backdrop = document.createElement('div');
  backdrop.className = 'guide-backdrop';
  backdrop.innerHTML = `
    <div class="guide-modal">
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <strong style="font-size:16px;">发现未交卷的模拟考试</strong>
        <button class="icon-btn" id="er-close">取消</button>
      </div>
      <div class="guide-method-card highlight">
        <span class="guide-tag">模拟考场断点续考</span>
        <strong style="font-size:14.5px;">已作答 ${answered} / ${saved.questions.length} 题（总分 ${saved.totalPoints} 分）</strong>
        <div class="guide-steps">
          上次暂存退出时的作答内容与剩余时间已完整保留，你可以继续做完交卷，或重新自定义组一张新试卷。
        </div>
      </div>
      <button class="btn btn-primary btn-block" id="er-continue">继续上次模拟考试</button>
      <button class="btn btn-outline btn-block" id="er-new">重新自定义组卷</button>
    </div>
  `;
  app.dom.appShell.appendChild(backdrop);
  const close = () => backdrop.remove();
  backdrop.addEventListener('click', e => { if (e.target === backdrop) close(); });
  backdrop.querySelector('#er-close').onclick = close;
  backdrop.querySelector('#er-continue').onclick = () => { close(); onContinue(); };
  backdrop.querySelector('#er-new').onclick = () => { close(); onNew(); };
}

function generateExamPaper(deck, cfg) {
  const pool = filterCardsBySource(deck.cards, cfg.sourceFilter);
  const sections = [
    { key: 'choice', title: '选择题', filter: c => c.type === 'choice' || c.type === 'multi' },
    { key: 'judge', title: '判断题', filter: c => c.type === 'judge' },
    { key: 'cloze', title: '填空题', filter: c => c.type === 'cloze' },
    { key: 'essay', title: '分析 / 论述 / 计算题', filter: c => c.type === 'essay' }
  ];

  const questions = [];
  let sectionOrder = 0;
  const cnNums = ['一', '二', '三', '四'];

  for (const sec of sections) {
    const tCfg = cfg.types[sec.key];
    if (!tCfg?.enabled || tCfg.count <= 0) continue;
    const picked = shuffle(pool.filter(sec.filter)).slice(0, tCfg.count);
    if (picked.length === 0) continue;

    const secHeading = `${cnNums[sectionOrder] || sectionOrder + 1}、${sec.title}（共 ${picked.length} 题，每题 ${tCfg.pointsEach} 分）`;
    sectionOrder++;

    for (const card of picked) {
      questions.push({
        qNum: questions.length + 1,
        sectionKey: sec.key,
        sectionHeading: secHeading,
        cardId: card.id,
        points: tCfg.pointsEach,
        shuffledOpts: card.type === 'choice' || card.type === 'multi' ? shuffle(card.options || []) : null,
        selectedIndices: [],
        judgePick: null,
        textAnswer: '',
        selfScore: null
      });
    }
  }

  const totalPoints = Number(questions.reduce((s, q) => s + q.points, 0).toFixed(1));
  return {
    deckId: deck.id,
    deckName: deck.name,
    timeLimitSec: (cfg.timeLimitMin || 0) * 60,
    elapsedSec: 0,
    totalPoints,
    submitted: false,
    questions
  };
}

function isQuestionAnswered(q) {
  if (q.sectionKey === 'choice') return (q.selectedIndices?.length || 0) > 0;
  if (q.sectionKey === 'judge') return q.judgePick === true || q.judgePick === false;
  return Boolean((q.textAnswer || '').trim());
}

/** ==================== 2. 仿真整卷考场页面 ==================== */
function launchExamPaper(app, deck, exam) {
  const cardMap = new Map(deck.cards.map(c => [c.id, c]));
  let timerId = null;

  const stopTimer = () => {
    if (timerId) {
      clearInterval(timerId);
      timerId = null;
    }
  };

  const updateClockDom = () => {
    const el = document.getElementById('ex-clock');
    if (!el) return;
    if (exam.timeLimitSec > 0) {
      const left = Math.max(0, exam.timeLimitSec - exam.elapsedSec);
      el.textContent = `⏱ ${formatClock(left)}`;
      el.style.color = left <= 300 ? 'var(--red)' : 'var(--primary)';
      if (left === 0 && !exam.submitted) {
        stopTimer();
        app.showToast('考试时间到，已自动交卷判分！');
        submitExam();
      }
    } else {
      el.textContent = `不限时 · ${formatClock(exam.elapsedSec)}`;
    }
  };

  const updateAnsweredCounter = () => {
    const cnt = exam.questions.filter(isQuestionAnswered).length;
    const btn = document.getElementById('ex-sheet-btn');
    if (btn) btn.textContent = `答题卡 ${cnt}/${exam.questions.length}`;
  };

  const submitExam = () => {
    stopTimer();
    exam.submitted = true;
    saveExamState(deck.id, null);
    renderExamResult(app, deck, exam, cardMap);
  };

  // 构建整张连贯试卷 HTML
  let lastHeading = '';
  const paperHtml = exam.questions
    .map(q => {
      const card = cardMap.get(q.cardId);
      if (!card) return '';
      const headingHtml = q.sectionHeading !== lastHeading
        ? `<div class="exam-sec-heading">${escapeHtml(q.sectionHeading)}</div>`
        : '';
      lastHeading = q.sectionHeading;

      let inputBody = '';
      if (card.type === 'choice' || card.type === 'multi') {
        const opts = q.shuffledOpts || card.options || [];
        inputBody = `
          <div class="choice-list">
            ${opts
              .map((opt, idx) => {
                const picked = (q.selectedIndices || []).includes(idx);
                const mark = card.type === 'multi' ? (picked ? '☑' : '☐') : `${String.fromCharCode(65 + idx)}.`;
                return `
                  <button class="choice-btn ${picked ? 'selected' : ''}" data-ex-q="${q.qNum}" data-ex-opt="${idx}">
                    <span class="choice-letter">${mark}</span>
                    <span>${escapeHtml(opt)}</span>
                  </button>
                `;
              })
              .join('')}
          </div>
        `;
      } else if (card.type === 'judge') {
        inputBody = `
          <div class="judge-grid">
            <button class="judge-btn ${q.judgePick === true ? 'selected-judge' : ''}" data-ex-q="${q.qNum}" data-ex-judge="true">✓ 正确</button>
            <button class="judge-btn ${q.judgePick === false ? 'selected-judge' : ''}" data-ex-q="${q.qNum}" data-ex-judge="false">✕ 错误</button>
          </div>
        `;
      } else if (card.type === 'cloze') {
        const target = card.clozeTarget || String(card.answer || '');
        const cleanRaw = card.prompt.replace(/\{\{([^}]+)\}\}/g, '$1');
        const masked = escapeHtml(cleanRaw).replace(escapeHtml(target), '<span class="blank-slot">______</span>');
        inputBody = `
          <div style="font-size:14.5px;line-height:1.75;margin-bottom:8px;">${masked}</div>
          <input class="text-input" data-ex-text="${q.qNum}" value="${escapeHtml(q.textAnswer || '')}" placeholder="填写空缺关键词或公式..." />
        `;
      } else {
        inputBody = `
          <textarea class="textarea-input" style="min-height:90px;" data-ex-text="${q.qNum}" placeholder="可在此输入答题要点，或在草稿纸作答（交卷后对照采分点自评得分）...">${escapeHtml(q.textAnswer || '')}</textarea>
        `;
      }

      const promptHtml = card.type === 'cloze'
        ? ''
        : `<div class="exam-q-prompt">${escapeHtml(card.prompt.replace(/\{\{([^}]+)\}\}/g, '$1'))}</div>`;

      return `
        ${headingHtml}
        <div class="card exam-q-card" id="exam-q-${q.qNum}">
          <div class="card-tags">
            <strong>第 ${q.qNum} 题（${q.points} 分）${card.type === 'multi' ? ' · 多选' : ''}</strong>
            <span class="type-badge">${escapeHtml(card.chapter || '重点')}</span>
          </div>
          ${promptHtml}
          ${inputBody}
        </div>
      `;
    })
    .join('');

  app.dom.sheetOverlay.innerHTML = `
    <div class="sheet-header">
      <button class="icon-btn" id="ex-pause-back">← 暂存退出</button>
      <strong class="sheet-title" id="ex-clock" style="color:var(--primary);"></strong>
      <button class="btn btn-soft btn-sm" id="ex-sheet-btn">答题卡</button>
    </div>

    <div class="sheet-body" id="exam-paper-scroll">
      <div class="card" style="text-align:center;padding:14px;">
        <div style="font-size:16px;font-weight:800;">《${escapeHtml(deck.name)}》期末模拟试卷</div>
        <div style="font-size:12px;color:var(--text-sub);margin-top:4px;">
          满分 ${exam.totalPoints} 分 · 共 ${exam.questions.length} 题 · ${exam.timeLimitSec > 0 ? `限时 ${Math.round(exam.timeLimitSec / 60)} 分钟` : '不限时'}
        </div>
      </div>
      ${paperHtml}
    </div>

    <div class="rating-bar" style="grid-template-columns:1fr;">
      <button class="btn btn-primary btn-block" id="ex-submit-btn">交卷并统一判分</button>
    </div>
  `;
  app.dom.sheetOverlay.classList.remove('hidden');
  renderMathIn(app.dom.sheetOverlay);

  updateClockDom();
  updateAnsweredCounter();
  timerId = setInterval(() => {
    exam.elapsedSec += 1;
    updateClockDom();
    if (exam.elapsedSec % 5 === 0) saveExamState(deck.id, exam);
  }, 1000);

  document.getElementById('ex-pause-back').onclick = () => {
    stopTimer();
    saveExamState(deck.id, exam);
    app.showToast('模拟考场进度已保存，下次进入可继续做');
    app.closeSheet();
    app.render();
  };

  // 选择题交互（原地局部刷新，绝不跳滚动条！）
  app.dom.sheetOverlay.querySelectorAll('[data-ex-opt]').forEach(btn => {
    btn.onclick = () => {
      const qNum = Number(btn.dataset.exQ);
      const idx = Number(btn.dataset.exOpt);
      const q = exam.questions.find(x => x.qNum === qNum);
      const card = cardMap.get(q.cardId);
      if (!q || !card) return;

      if (card.type === 'multi') {
        if (q.selectedIndices.includes(idx)) q.selectedIndices = q.selectedIndices.filter(i => i !== idx);
        else q.selectedIndices = [...q.selectedIndices, idx];
      } else {
        q.selectedIndices = [idx];
      }

      const cardEl = document.getElementById(`exam-q-${qNum}`);
      cardEl.querySelectorAll('[data-ex-opt]').forEach(b => {
        const bIdx = Number(b.dataset.exOpt);
        const picked = q.selectedIndices.includes(bIdx);
        b.classList.toggle('selected', picked);
        if (card.type === 'multi') {
          b.querySelector('.choice-letter').textContent = picked ? '☑' : '☐';
        }
      });
      saveExamState(deck.id, exam);
      updateAnsweredCounter();
    };
  });

  // 判断题交互
  app.dom.sheetOverlay.querySelectorAll('[data-ex-judge]').forEach(btn => {
    btn.onclick = () => {
      const qNum = Number(btn.dataset.exQ);
      const pick = btn.dataset.exJudge === 'true';
      const q = exam.questions.find(x => x.qNum === qNum);
      if (!q) return;
      q.judgePick = pick;
      const cardEl = document.getElementById(`exam-q-${qNum}`);
      cardEl.querySelectorAll('[data-ex-judge]').forEach(b => {
        b.classList.toggle('selected-judge', (b.dataset.exJudge === 'true') === pick);
      });
      saveExamState(deck.id, exam);
      updateAnsweredCounter();
    };
  });

  // 填空 / 大题文本交互
  app.dom.sheetOverlay.querySelectorAll('[data-ex-text]').forEach(inp => {
    inp.oninput = () => {
      const q = exam.questions.find(x => x.qNum === Number(inp.dataset.exText));
      if (!q) return;
      q.textAnswer = inp.value;
      saveExamState(deck.id, exam);
      updateAnsweredCounter();
    };
  });

  // 答题卡弹窗
  document.getElementById('ex-sheet-btn').onclick = () => {
    const backdrop = document.createElement('div');
    backdrop.className = 'guide-backdrop';
    backdrop.innerHTML = `
      <div class="guide-modal">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <strong style="font-size:15.5px;">答题卡（点击题号跳转）</strong>
          <button class="icon-btn" id="as-close">关闭</button>
        </div>
        <div class="answer-card-grid">
          ${exam.questions
            .map(q => `<button class="ac-pill ${isQuestionAnswered(q) ? 'done' : ''}" data-ac-jump="${q.qNum}">${q.qNum}</button>`)
            .join('')}
        </div>
        <div style="font-size:12px;color:var(--text-sub);">蓝色 = 已作答 · 灰色 = 未作答</div>
      </div>
    `;
    app.dom.appShell.appendChild(backdrop);
    const close = () => backdrop.remove();
    backdrop.addEventListener('click', e => { if (e.target === backdrop) close(); });
    backdrop.querySelector('#as-close').onclick = close;
    backdrop.querySelectorAll('[data-ac-jump]').forEach(b => {
      b.onclick = () => {
        close();
        const target = document.getElementById(`exam-q-${b.dataset.acJump}`);
        if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      };
    });
  };

  // 交卷确认
  document.getElementById('ex-submit-btn').onclick = () => {
    const unanswered = exam.questions.filter(q => !isQuestionAnswered(q)).length;
    if (unanswered > 0 && !confirm(`还有 ${unanswered} 道题未填写，确定现在交卷判分吗？`)) {
      return;
    }
    submitExam();
  };
}

/** ==================== 3. 交卷判分报告与整卷红笔复盘 ==================== */
function renderExamResult(app, deck, exam, cardMap) {
  // 自动批改所有客观题，大题初始化待自评
  const graded = exam.questions.map(q => {
    const card = cardMap.get(q.cardId);
    if (!card) return { q, card: null, isObjective: true, isCorrect: false, earned: 0, wrongChoices: [] };

    if (card.type === 'choice' || card.type === 'multi') {
      const opts = q.shuffledOpts || card.options || [];
      const chosen = (q.selectedIndices || []).map(i => opts[i]).filter(Boolean);
      const correctList = Array.isArray(card.answer) ? card.answer : [card.answer];
      const cSet = new Set(correctList);
      const uSet = new Set(chosen);
      const ok = uSet.size === cSet.size && [...cSet].every(x => uSet.has(x));
      return {
        q,
        card,
        isObjective: true,
        isCorrect: ok,
        earned: ok ? q.points : 0,
        chosenOpts: chosen,
        wrongChoices: chosen.filter(o => !cSet.has(o))
      };
    }

    if (card.type === 'judge') {
      const ok = q.judgePick === card.judgeAnswer;
      return { q, card, isObjective: true, isCorrect: ok, earned: ok ? q.points : 0, chosenOpts: [], wrongChoices: [] };
    }

    if (card.type === 'cloze') {
      const target = card.clozeTarget || String(card.answer || '');
      const val = normalizeAns(q.textAnswer);
      const std = normalizeAns(target);
      const ok = Boolean(val && (val === std || (std.includes(val) && val.length >= Math.max(2, std.length - 1))));
      return { q, card, isObjective: true, isCorrect: ok, earned: ok ? q.points : 0, chosenOpts: [], wrongChoices: [] };
    }

    // 主观大题默认先按 0 分计，待学生对照采分点点按钮自评
    if (q.selfScore === null) q.selfScore = 0;
    return { q, card, isObjective: false, isCorrect: q.selfScore >= q.points * 0.6, earned: q.selfScore, chosenOpts: [], wrongChoices: [] };
  });

  let addedMistakes = false;
  let recordedHistory = false;

  const renderReport = () => {
    let objEarned = 0;
    let objMax = 0;
    let essayEarned = 0;
    let essayMax = 0;
    const wrongItems = [];

    for (const g of graded) {
      if (!g.card) continue;
      if (g.isObjective) {
        objMax += g.q.points;
        objEarned += g.earned;
        if (!g.isCorrect) wrongItems.push(g);
      } else {
        essayMax += g.q.points;
        essayEarned += Number(g.q.selfScore || 0);
        if (Number(g.q.selfScore || 0) < g.q.points * 0.6) wrongItems.push(g);
      }
    }

    const totalEarned = Number((objEarned + essayEarned).toFixed(1));
    if (!recordedHistory) {
      recordedHistory = true;
      app.store.recordExamHistory({
        deckId: deck.id,
        deckName: deck.name,
        score: totalEarned,
        totalPoints: exam.totalPoints,
        elapsedSec: exam.elapsedSec,
        questionCount: exam.questions.length
      });
      hapticTap('success');
    }
    const passLine = Number((exam.totalPoints * 0.6).toFixed(1));
    const scoreColor = totalEarned >= exam.totalPoints * 0.85 ? 'var(--green)' : totalEarned >= passLine ? 'var(--primary)' : 'var(--red)';

    const reviewCardsHtml = graded
      .map(g => {
        if (!g.card) return '';
        const { q, card } = g;
        const statusBadge = g.isObjective
          ? g.isCorrect
            ? `<span class="type-badge" style="background:var(--green-soft);color:var(--green);">✓ 得 ${q.points} 分</span>`
            : `<span class="type-badge" style="background:var(--red-soft);color:var(--red);">✕ 得 0 / ${q.points} 分</span>`
          : `<span class="type-badge" style="background:var(--primary-soft);color:var(--primary);">大题自评 ${q.selfScore} / ${q.points} 分</span>`;

        const userSummary = g.isObjective
          ? card.type === 'choice' || card.type === 'multi'
            ? `你的作答：${g.chosenOpts.length ? escapeHtml(g.chosenOpts.join('；')) : '未作答'}`
            : card.type === 'judge'
              ? `你的作答：${q.judgePick === null ? '未作答' : q.judgePick ? '正确 ✓' : '错误 ✕'}`
              : `你的作答：${q.textAnswer ? escapeHtml(q.textAnswer) : '未作答'}`
          : q.textAnswer
            ? `你的作答：${escapeHtml(q.textAnswer)}`
            : '（草稿纸作答 / 未填）';

        const essaySelfBar = !g.isObjective
          ? `
            <div class="essay-self-bar">
              <span style="font-size:12px;font-weight:700;">对照下方踩分点自评：</span>
              <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px;">
                <button class="btn ${q.selfScore === 0 ? 'btn-primary' : 'btn-outline'} btn-sm" data-self-q="${q.qNum}" data-self-val="0">没答出 (0分)</button>
                <button class="btn ${q.selfScore === Number((q.points * 0.5).toFixed(1)) ? 'btn-primary' : 'btn-outline'} btn-sm" data-self-q="${q.qNum}" data-self-val="${Number((q.points * 0.5).toFixed(1))}">答出一半 (${Number((q.points * 0.5).toFixed(1))}分)</button>
                <button class="btn ${q.selfScore === q.points ? 'btn-primary' : 'btn-outline'} btn-sm" data-self-q="${q.qNum}" data-self-val="${q.points}">全对 (${q.points}分)</button>
              </div>
            </div>
          `
          : '';

        const analysisHtml = app.buildTeacherAnalysisHtml({
          card,
          displayMode: card.type || 'choice',
          chosenOpts: g.chosenOpts || [],
          isUserCorrect: g.isObjective ? g.isCorrect : null
        });

        return `
          <div class="card" style="display:flex;flex-direction:column;gap:10px;">
            <div class="card-tags">
              <strong>第 ${q.qNum} 题（${q.points} 分）</strong>
              <div style="display:flex;align-items:center;gap:6px;">
                ${statusBadge}
                <button class="star-btn ${card.starred ? 'is-starred' : ''}" data-ex-star="${card.id}" title="收藏本题">${card.starred ? ICONS.starFilled : ICONS.star}</button>
              </div>
            </div>
            <div style="font-size:14.5px;font-weight:600;line-height:1.6;">${escapeHtml(card.prompt.replace(/\{\{([^}]+)\}\}/g, '______'))}</div>
            <div style="font-size:12.5px;color:var(--text-sub);">${userSummary}</div>
            ${essaySelfBar}
            <details ${!g.isCorrect || !g.isObjective ? 'open' : ''}>
              <summary style="font-size:12.5px;font-weight:700;color:var(--primary);cursor:pointer;">展开 / 收起老师解析与标准答案</summary>
              <div style="margin-top:8px;">${analysisHtml}</div>
              <button class="btn btn-outline btn-sm btn-block" data-ex-ask="${q.qNum}" style="margin-top:8px;display:flex;align-items:center;justify-content:center;gap:6px;">${ICONS.ai}<span>还有点懵？追问 AI 老师</span></button>
            </details>
          </div>
        `;
      })
      .join('');

    app.dom.sheetOverlay.innerHTML = `
      <div class="sheet-header">
        <button class="icon-btn" id="er-home">← 完成返回</button>
        <strong class="sheet-title">模拟考成绩单 · ${escapeHtml(deck.name)}</strong>
        <span style="width:44px;flex-shrink:0;"></span>
      </div>

      <div class="sheet-body">
        <div class="card" style="text-align:center;padding:20px 16px;display:flex;flex-direction:column;gap:8px;">
          <div style="font-size:12px;color:var(--text-sub);">本场模拟考试总分（用时 ${formatClock(exam.elapsedSec)}）</div>
          <div style="font-size:36px;font-weight:800;color:${scoreColor};">${totalEarned} <span style="font-size:16px;font-weight:600;color:var(--text-sub);">/ ${exam.totalPoints} 分</span></div>
          <div style="font-size:12.5px;color:var(--text-sub);">
            ${objMax > 0 ? `客观题自动判分：${Number(objEarned.toFixed(1))} / ${Number(objMax.toFixed(1))} 分` : ''}
            ${objMax > 0 && essayMax > 0 ? ' · ' : ''}
            ${essayMax > 0 ? `大题自评：${Number(essayEarned.toFixed(1))} / ${Number(essayMax.toFixed(1))} 分` : ''}
          </div>
          ${
            wrongItems.length > 0
              ? `<button class="btn ${addedMistakes ? 'btn-soft' : 'btn-primary'} btn-block" id="ex-add-mistakes" ${addedMistakes ? 'disabled' : ''}>
                   ${addedMistakes ? `✓ 已将 ${wrongItems.length} 道错题/薄弱题收入错题本` : `一键将 ${wrongItems.length} 道错题收入错题本`}
                 </button>`
              : `<div style="font-size:13px;font-weight:700;color:var(--green);">全部拿捏，太强了！</div>`
          }
        </div>

        <div class="section-label"><span>整卷红笔批改与老师精讲</span><span>共 ${exam.questions.length} 题</span></div>
        ${reviewCardsHtml}
      </div>

      <div class="rating-bar" style="grid-template-columns:1fr 1fr;">
        <button class="btn btn-outline btn-block" id="ex-again-btn">再考一套新卷</button>
        <button class="btn btn-primary btn-block" id="ex-done-btn">返回课程首页</button>
      </div>
    `;
    app.dom.sheetOverlay.classList.remove('hidden');
    renderMathIn(app.dom.sheetOverlay);

    document.getElementById('er-home').onclick = () => { app.closeSheet(); app.render(); };
    document.getElementById('ex-done-btn').onclick = () => { app.closeSheet(); app.render(); };
    document.getElementById('ex-again-btn').onclick = () => openExamConfigSheet(app, deck.id, true);

    const addBtn = document.getElementById('ex-add-mistakes');
    if (addBtn) {
      addBtn.onclick = () => {
        for (const w of wrongItems) {
          app.store.markCardAsMistake(deck.id, w.card.id, w.wrongChoices);
        }
        addedMistakes = true;
        app.showToast(`已将 ${wrongItems.length} 道错题加入错题本`);
        renderReport();
      };
    }

    app.dom.sheetOverlay.querySelectorAll('[data-self-q]').forEach(btn => {
      btn.onclick = () => {
        const qNum = Number(btn.dataset.selfQ);
        const val = Number(btn.dataset.selfVal);
        const g = graded.find(x => x.q.qNum === qNum);
        if (g) {
          g.q.selfScore = val;
          g.earned = val;
          g.isCorrect = val >= g.q.points * 0.6;
          renderReport();
        }
      };
    });

    app.dom.sheetOverlay.querySelectorAll('[data-ex-star]').forEach(btn => {
      btn.onclick = () => {
        const isStarred = app.store.toggleStarCard(deck.id, btn.dataset.exStar);
        hapticTap('light');
        app.showToast(isStarred ? '已加入 ★ 收藏夹' : '已取消收藏');
        renderReport();
      };
    });

    app.dom.sheetOverlay.querySelectorAll('[data-ex-ask]').forEach(btn => {
      btn.onclick = () => {
        const g = graded.find(x => x.q.qNum === Number(btn.dataset.exAsk));
        if (!g?.card) return;
        openAiTutorModal(app, {
          deckName: deck.name,
          prompt: g.card.prompt,
          options: g.card.options,
          answer: g.card.answer,
          userAnswer: g.chosenOpts?.join('；') || g.q.textAnswer || '',
          explain: g.card.explain || ''
        });
      };
    });
  };

  renderReport();
}
