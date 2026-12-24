/**
 * SM-2 艾宾浩斯间隔重复引擎 + 分科课程存储 (v2.0)
 * 每门课严格独立存储：
 *  - cards（刷题与模拟考题库）
 *  - notes（独立保存的电子复习资料 / AI 总结讲义，支持阅读与导出）
 *  - flashcards（每日背诵知识卡，独立 SM-2 记忆曲线打卡）
 *  - examConfig（本科自定义的模拟考试满分、题型开关、题量与限时设置）
 */

const STORAGE_KEY = 'suipian_study_pwa_v4';
const AI_CONFIG_KEY = 'qingji_ai_config_v1';
const DAY_MS = 24 * 60 * 60 * 1000;

function loadDedicatedAiConfig() {
  try {
    const raw = localStorage.getItem(AI_CONFIG_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function saveDedicatedAiConfig(ai) {
  try {
    if (ai && typeof ai === 'object') {
      localStorage.setItem(AI_CONFIG_KEY, JSON.stringify(ai));
    }
  } catch {
    // ignore storage quota
  }
}

/** 根据课程精编核心考点自动生成开箱即用的课程电子复习资料（按章节归类） */
function buildDefaultNotesForCourse(deckName, mineCards) {
  if (!Array.isArray(mineCards) || mineCards.length === 0) return [];
  const byChapter = new Map();
  for (const c of mineCards) {
    const ch = c.chapter || '核心重点';
    if (!byChapter.has(ch)) byChapter.set(ch, []);
    byChapter.get(ch).push(c);
  }

  const lines = [];
  for (const [ch, list] of byChapter.entries()) {
    lines.push(`## ${ch}`);
    for (const c of list) {
      const q = String(c.prompt || '')
        .replace(/^【[^】]+】\s*/, '')
        .replace(/\{\{([^}]+)\}\}/g, '**$1**')
        .trim();
      const ans = Array.isArray(c.answer) ? c.answer.join('；') : String(c.answer || '');
      const exp = (c.explain || '').trim();
      if (c.type === 'cloze') {
        lines.push(`- ${q}${exp ? `\n  > 考点解析：${exp}` : ''}`);
      } else if (c.type === 'judge') {
        lines.push(`- **易错辨析**：${q} → **${c.judgeAnswer ? '正确' : '错误'}**${exp ? `（${exp}）` : ''}`);
      } else {
        lines.push(`- **${q}**\n  - 核心要点：${ans}${exp ? `\n  - 原理解析：${exp}` : ''}`);
      }
    }
    lines.push('');
  }

  return [
    {
      id: `note_builtin_${deckName.slice(0, 6)}`,
      title: `《${deckName}》期末重点复习总资料`,
      content: lines.join('\n').trim(),
      source: '内置精编资料',
      createdAt: Date.now()
    }
  ];
}

/** 根据精编核心考点生成开箱即用的「每日背诵知识卡」（与做题独立，正面提问/概念，背面必背要点） */
function buildDefaultFlashcardsForCourse(deckId, mineCards) {
  if (!Array.isArray(mineCards) || mineCards.length === 0) return [];
  return mineCards.map((c, idx) => {
    const cleanPrompt = String(c.prompt || '')
      .replace(/^【[^】]+】\s*/, '')
      .replace(/\{\{([^}]+)\}\}/g, '______')
      .trim();
    const ansText = Array.isArray(c.answer)
      ? c.answer.map(x => `• ${x}`).join('\n')
      : c.type === 'judge'
        ? `结论：${c.judgeAnswer ? '正确 ✓' : '错误 ✕'}`
        : String(c.answer || '').trim();
    const backBody = c.explain
      ? `${ansText}\n\n【原理解析】${c.explain}`
      : ansText;

    return initCardSRS({
      id: `fc_builtin_${deckId}_${idx}`,
      chapter: c.chapter || '核心重点',
      front: cleanPrompt,
      back: backBody,
      keywords: Array.isArray(c.keywords) && c.keywords.length > 0
        ? c.keywords
        : c.clozeTarget
          ? [c.clozeTarget]
          : [],
      tip: c.type === 'multi'
        ? `必背并列要点（共 ${Array.isArray(c.answer) ? c.answer.length : 0} 项），防止漏背`
        : c.type === 'judge'
          ? '高频易错概念辨析，背清反例原因'
          : '',
      diagram: c.diagram || null
    });
  });
}

/** 为任意课程生成合理的默认模拟考试组卷配置（用户可按课程自由修改满分、题型、题量与限时） */
export function buildDefaultExamConfig(cards = []) {
  const choiceAvail = cards.filter(c => c.type === 'choice' || c.type === 'multi').length;
  const judgeAvail = cards.filter(c => c.type === 'judge').length;
  const clozeAvail = cards.filter(c => c.type === 'cloze').length;
  const essayAvail = cards.filter(c => c.type === 'essay').length;

  const choiceCnt = Math.min(10, choiceAvail);
  const judgeCnt = Math.min(5, judgeAvail);
  const clozeCnt = Math.min(5, clozeAvail);
  const essayCnt = Math.min(2, essayAvail);

  return {
    targetScore: 100,
    timeLimitMin: 60, // 0 表示不限时
    sourceFilter: 'all',
    types: {
      choice: { enabled: choiceCnt > 0, count: choiceCnt, pointsEach: 4 },
      judge: { enabled: judgeCnt > 0, count: judgeCnt, pointsEach: 4 },
      cloze: { enabled: clozeCnt > 0, count: clozeCnt, pointsEach: 4 },
      essay: { enabled: essayCnt > 0, count: essayCnt, pointsEach: 10 }
    }
  };
}

/** 通用 4 题互动上手演示课（零个人隐私内容，教新同学 30 秒熟悉功能，体验完可在「切换课程 → 管理」一键删除） */
export function createSampleDecks() {
  const demoCards = [
    initCardSRS({
      id: 'demo_q1_choice',
      chapter: '01 · 科学记忆法',
      type: 'choice',
      prompt: '根据艾宾浩斯遗忘曲线，期末备考时哪种复习策略的长期记忆留存率最高？',
      options: [
        '考前一晚通宵连看 6 小时 PPT（集中式死记硬背）',
        '按 1 天 → 3 天 → 7 天间隔分散自测，并重点重刷答错的知识点',
        '把复习资料从头到尾反复默读 5 遍，不做任何回忆测试',
        '只刷自己已经完全会做的简单题来增强信心'
      ],
      answer: '按 1 天 → 3 天 → 7 天间隔分散自测，并重点重刷答错的知识点',
      optionReasons: {
        '考前一晚通宵连看 6 小时 PPT（集中式死记硬背）': '短时突击极易产生“熟面孔错觉”，缺乏睡眠巩固与提取练习，考场一紧张容易全忘。',
        '把复习资料从头到尾反复默读 5 遍，不做任何回忆测试': '被动重复阅读（Passive Rereading）效率最低，只有合上书主动回想才能强化神经连接。',
        '只刷自己已经完全会做的简单题来增强信心': '重复刷已掌握内容无法提升得分，应让 SM-2 算法自动拉长熟题间隔、集中攻克错题与模糊题。'
      },
      explain: '「轻记复习」内置 SM-2 艾宾浩斯算法：每道题或知识卡做完后按【忘了 / 模糊 / 记住了】自评，系统会自动把忘了的题排进错题本与本轮末尾重刷，把记牢的题推迟到 1 天、3 天、7 天后再复习。',
      origin: 'mine',
      originLabel: '上手演示'
    }),
    initCardSRS({
      id: 'demo_q2_multi',
      chapter: '02 · 导入你的课程',
      type: 'multi',
      prompt: '在右上角「+ 导入题库」中，支持将哪些常见的大学课程资料一键整理成复习讲义、知识卡和题库？（多选）',
      options: [
        '老师发的 .pptx 课件（自动提取文字与无损原画质插图）',
        '教材 / 复习资料的 .docx (Word) 与 .pdf 文件（支持多图 PDF 一键转高清原图）',
        '手机拍摄的黑板板书、手写笔记与纸质试卷原图（零压缩识图）',
        '豆包 / DeepSeek App 免费整理出的 Word / Markdown 文稿（零 API 费用直导）',
        '仅限作者个人电脑才能导入，其他手机无法添加新课程'
      ],
      answer: [
        '老师发的 .pptx 课件（自动提取文字与无损原画质插图）',
        '教材 / 复习资料的 .docx (Word) 与 .pdf 文件（支持多图 PDF 一键转高清原图）',
        '手机拍摄的黑板板书、手写笔记与纸质试卷原图（零压缩识图）',
        '豆包 / DeepSeek App 免费整理出的 Word / Markdown 文稿（零 API 费用直导）'
      ],
      optionReasons: {
        '仅限作者个人电脑才能导入，其他手机无法添加新课程': '任何专业同学都可以在自己手机上随时导入任意课程（考研英语、专业课、期末公选课皆可），课程之间严格分科独立。'
      },
      explain: '两种导入方式任选：① 有 API Key（DeepSeek / 免费智谱 GLM / Gemini / GPT）走「方案二·AI 全自动」；② 没有 API Key 走「方案一·零费用」，复制专用提示词发给豆包 App，把生成的 Word/.md 文件直接选进来 1 秒入库！',
      origin: 'mine',
      originLabel: '上手演示'
    }),
    initCardSRS({
      id: 'demo_q3_cloze',
      chapter: '03 · 主动回忆与公式渲染',
      type: 'cloze',
      prompt: '认知心理学研究表明，合上讲义主动回想公式（例如一元二次方程求根公式 \\(x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}\\) ）比反复抄写更有效，这种学习方法称为 {{提取练习}}。',
      answer: '提取练习',
      clozeTarget: '提取练习',
      keywords: ['提取练习'],
      explain: '这道题同时演示了「填空自测」与内置离线 KaTeX 数学公式渲染效果——哪怕完全断网，理工科复习资料里的分数、根号、积分、矩阵公式都能渲染成高清印刷体！',
      origin: 'mine',
      originLabel: '上手演示'
    }),
    initCardSRS({
      id: 'demo_q4_judge',
      chapter: '04 · 隐私与本地隔离',
      type: 'judge',
      prompt: '【判断改错】在「轻记复习」中导入的个人课程资料、刷题进度、错题本和填写的 API Key，都会自动同步上传到作者服务器供他人查看。',
      answer: '错误',
      judgeAnswer: false,
      explain: '【判断：错误】本应用为 100% 纯本地离线架构，无后端服务器、无需注册账号。你导入的所有课程、原图、刷题进度和 API Key 均仅保存在你自己的手机本地（导出备份 JSON 时也会自动剥离 API Key），任何他人（包括作者）都绝对看不到！',
      origin: 'mine',
      originLabel: '上手演示'
    })
  ];

  const demoNotes = [
    {
      id: 'note_demo_guide',
      title: '《轻记复习》30 秒快速上手指南',
      source: '内置通用教程',
      createdAt: Date.now(),
      content: `## 1. 如何导入你自己的课程？（两套方案任选）
- **方案一 · 零费用（推荐无 API 同学）**：点右上角「+ 导入题库」→ 切到「方案一 · 零费用(豆包)」→ 复制对应提示词连同老师 PPT/笔记照片发给免费 **豆包 App** → 把豆包生成的 **Word (.docx) / .md 文件**直接导入，1 秒入库复习资料 + 知识卡 + 全题型题库！
- **方案二 · AI 全自动**：在「我的」或导入页填一次自己的 API Key（支持 **DeepSeek V4.1 Flash**、**免费智谱 GLM-4.7/4.6V**、**Google Gemini**、**OpenAI GPT**），直接多选 \`.pptx\` / \`.docx\` / \`.pdf\` 或手机原图拍照，全自动总结出题并无损保存课件原图。

## 2. 推荐期末复习节奏
- **先背再刷**：进入「背知识卡」按自定义组数（如每组 15 张）3D 翻卡默背，打牢定义与公式基础。
- **专项突破**：利用四大专项（选择 / 填空 / 判断 / 分析论述）与「随机综合刷」碎片化刷题；遇到没听懂的题，点底部 **「追问 AI 老师」**（无 Key 也能一键复制本题上下文发给豆包免费解答！）。
- **考前模拟**：点「整卷模拟考试」自由设置满分（100 / 60 / 任意）、题型配分与限时，交卷自动把错题收入错题本。

## 3. 用完如何删除本演示课？
- 点首页顶部 **「切换 ▾」** → 点右上角 **「管理 / 删除」** → 点击本课程旁的删除并二次确认，即可干净移除本演示课，专注复习你自己的课程！`
    }
  ];

  const demoFlashcards = [
    initCardSRS({
      id: 'fc_demo_1',
      chapter: '01 · 知识卡手感体验',
      front: '轻记「3D 对折知识卡」怎么使用效果最好？',
      back: '先在脑中默背定义或公式，再轻点卡片沿折痕展开核对答案，最后按【没记住 / 有印象 / 背熟了】自评。\n可在「分组大厅」自由设置每组背 10/15/20 张，左右滑动也能快速切卡！',
      keywords: ['先默背', '3D 展开', '按组背诵'],
      tip: '每天碎片时间背 1~2 组，比考前通宵死记轻松得多'
    }),
    initCardSRS({
      id: 'fc_demo_2',
      chapter: '02 · 零费用也能追问老师',
      front: '没有配置 API Key 时，刷题遇到不懂的知识点怎么办？',
      back: '点击解析底部的【追问 AI 老师】，任点快捷问题或输入你的疑惑，APP 会自动打包完整题干、选项、标准答案与你的问题一键复制，直接贴进 豆包 App 或免费版 DeepSeek 秒得老师讲解！',
      keywords: ['一键复制', '豆包 App', '零费用'],
      tip: '所有课程数据与 API Key 均仅存本机，100% 离线隐私安全'
    })
  ];

  return [
    {
      id: 'deck_onboarding',
      name: '轻记上手演示（可随时删除）',
      source: '内置通用教程 · 4 题 + 2 卡',
      createdAt: Date.now(),
      cards: demoCards,
      notes: demoNotes,
      flashcards: demoFlashcards,
      examConfig: buildDefaultExamConfig(demoCards),
      fcGroupSize: 15,
      fcGroups: {}
    }
  ];
}

export function initCardSRS(card) {
  return {
    ...card,
    srs: card.srs || {
      reps: 0,
      interval: 0,
      ease: 2.5,
      dueAt: 0,
      lapses: 0,
      isMistake: false,
      lastReviewedAt: null
    }
  };
}

export function reviewCardSRS(card, rating) {
  const s = { ...(card.srs || initCardSRS(card).srs) };
  const now = Date.now();
  s.lastReviewedAt = now;

  if (rating === 'again') {
    s.reps = 0;
    s.interval = 0;
    s.ease = Math.max(1.3, Number((s.ease - 0.2).toFixed(2)));
    s.lapses = (s.lapses || 0) + 1;
    s.isMistake = true;
    s.dueAt = now + 60 * 1000;
  } else if (rating === 'hard') {
    s.reps = Math.max(1, s.reps);
    s.interval = s.interval < 1 ? 1 : Math.max(1, Math.round(s.interval * 1.2));
    s.ease = Math.max(1.3, Number((s.ease - 0.1).toFixed(2)));
    s.dueAt = now + s.interval * DAY_MS;
  } else {
    if (s.reps === 0) s.interval = 1;
    else if (s.reps === 1) s.interval = 3;
    else s.interval = Math.round(s.interval * s.ease);

    s.reps += 1;
    s.ease = Math.min(3.0, Number((s.ease + 0.05).toFixed(2)));
    s.isMistake = false;
    s.dueAt = now + s.interval * DAY_MS;
  }

  card.srs = s;
  return s;
}

export function isCardDue(card, now = Date.now()) {
  return (card.srs?.dueAt || 0) <= now;
}

export function isCardMastered(card) {
  return (card.srs?.reps || 0) >= 2 && !card.srs?.isMistake;
}

export function formatNextInterval(rating, card) {
  const s = card.srs || { reps: 0, interval: 0, ease: 2.5 };
  if (rating === 'again') return '本轮重背';
  if (rating === 'hard') {
    const d = s.interval < 1 ? 1 : Math.max(1, Math.round(s.interval * 1.2));
    return `${d}天后`;
  }
  const d = s.reps === 0 ? 1 : s.reps === 1 ? 3 : Math.round(s.interval * s.ease);
  return `${d}天后`;
}

export class StudyStore {
  constructor() {
    this.data = this.load();
    this.ensureActiveDeck();
  }

  load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        const fresh = this.createDefaultData();
        const savedAi = loadDedicatedAiConfig();
        if (savedAi) fresh.settings.ai = { ...fresh.settings.ai, ...savedAi };
        return fresh;
      }
      const parsed = JSON.parse(raw);
      const defaults = this.createDefaultData();
      const dedicatedAi = loadDedicatedAiConfig();
      const merged = {
        ...defaults,
        ...parsed,
        stats: {
          ...defaults.stats,
          ...(parsed.stats || {})
        },
        settings: {
          ...defaults.settings,
          ...(parsed.settings || {}),
          ai: {
            ...defaults.settings.ai,
            ...(parsed.settings?.ai || {}),
            ...(dedicatedAi || {}),
            apiKey: (dedicatedAi?.apiKey || parsed.settings?.ai?.apiKey || '').trim()
          }
        }
      };

      // 无缝兼容升级：为旧版已有课程补齐 notes / flashcards / examConfig，绝不丢失用户原有进度！
      const defaultDeckMap = new Map(defaults.decks.map(d => [d.id, d]));
      merged.decks = (merged.decks || []).map(deck => {
        const builtin = defaultDeckMap.get(deck.id);
        const cards = Array.isArray(deck.cards) ? deck.cards.map(initCardSRS) : [];
        let notes = Array.isArray(deck.notes) ? deck.notes : [];
        let flashcards = Array.isArray(deck.flashcards) ? deck.flashcards.map(initCardSRS) : [];

        if (notes.length === 0 && builtin?.notes?.length) {
          notes = builtin.notes;
        }
        if (flashcards.length === 0) {
          if (builtin?.flashcards?.length) {
            flashcards = builtin.flashcards;
          } else if (cards.length > 0) {
            flashcards = buildDefaultFlashcardsForCourse(deck.id, cards.slice(0, 40));
          }
        }
        const examConfig = deck.examConfig || buildDefaultExamConfig(cards);
        const fcGroupSize = deck.fcGroupSize || merged.settings?.dailyCardGoal || 15;
        const fcGroups = deck.fcGroups && typeof deck.fcGroups === 'object' ? deck.fcGroups : {};
        return { ...deck, cards, notes, flashcards, examConfig, fcGroupSize, fcGroups };
      });
      if (!Array.isArray(merged.history)) merged.history = [];
      if (!Array.isArray(merged.examHistory)) merged.examHistory = [];

      // 自动迁移各平台已下线/旧版默认模型名到最新稳定版
      const aiCfg = merged.settings?.ai;
      if (aiCfg) {
        const legacyMap = {
          deepseek: { 'deepseek-chat': 'deepseek-flash', 'deepseek-reasoner': 'deepseek-flash' },
          openai: { 'gpt-4o-mini': 'gpt-6-luna', 'gpt-4.1-mini': 'gpt-6-luna', 'gpt-5-mini': 'gpt-6-luna' },
          gemini: { 'gemini-2.5-flash': 'gemini-4-hydrogen', 'gemini-2.0-flash': 'gemini-4-hydrogen' },
          zhipu: { 'glm-4-flash': 'glm-4.7-flash', 'glm-4.5-flash': 'glm-4.7-flash' },
          siliconflow: { 'deepseek-ai/DeepSeek-V3': 'deepseek-ai/DeepSeek-V4.1-Flash' }
        };
        const mapped = legacyMap[aiCfg.provider]?.[aiCfg.model];
        if (mapped) aiCfg.model = mapped;
      }

      return merged;
    } catch {
      const fresh = this.createDefaultData();
      const savedAi = loadDedicatedAiConfig();
      if (savedAi) fresh.settings.ai = { ...fresh.settings.ai, ...savedAi };
      return fresh;
    }
  }

  createDefaultData() {
    const decks = createSampleDecks();
    return {
      decks,
      activeDeckId: decks[0]?.id || null,
      history: [],
      examHistory: [],
      stats: {
        todayDate: todayKey(),
        todayReviewed: 0,
        todayMemorized: 0,
        todayGroupsDone: 0,
        streakDays: 0,
        lastStudyDate: null
      },
      settings: {
        batchSize: 10,
        dailyCardGoal: 15,
        darkMode: false,
        haptics: true,
        seenImportGuide: false,
        ai: {
          provider: 'deepseek',
          apiUrl: 'https://api.deepseek.com/chat/completions',
          model: 'deepseek-flash',
          apiKey: ''
        }
      }
    };
  }

  ensureActiveDeck() {
    if (!this.data.decks.length) {
      this.data.activeDeckId = null;
      return;
    }
    const found = this.data.decks.find(d => d.id === this.data.activeDeckId);
    if (!found) {
      this.data.activeDeckId = this.data.decks[0].id;
    }
  }

  getActiveDeck() {
    this.ensureActiveDeck();
    return this.data.decks.find(d => d.id === this.data.activeDeckId) || null;
  }

  setActiveDeck(deckId) {
    if (this.data.decks.some(d => d.id === deckId)) {
      this.data.activeDeckId = deckId;
      this.save();
    }
  }

  save() {
    // 独立保存轻量 AI 配置（含 API Key），与大体积题库/讲义解耦，避免任何版本升级或容量波动导致 Key 丢失
    saveDedicatedAiConfig(this.data?.settings?.ai);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.data));
    } catch {
      // ignore storage quota
    }
  }

  syncTodayStats() {
    const today = todayKey();
    const st = this.data.stats;
    if (st.todayDate !== today) {
      st.todayDate = today;
      st.todayReviewed = 0;
      st.todayMemorized = 0;
      st.todayGroupsDone = 0;
    }
    if (st.lastStudyDate !== today) {
      const yesterday = todayKey(Date.now() - DAY_MS);
      st.streakDays = st.lastStudyDate === yesterday ? st.streakDays + 1 : 1;
      st.lastStudyDate = today;
    }
    return st;
  }

  recordStudyTick() {
    const st = this.syncTodayStats();
    st.todayReviewed = (st.todayReviewed || 0) + 1;
    this.save();
  }

  recordMemorizeTick() {
    const st = this.syncTodayStats();
    st.todayMemorized = (st.todayMemorized || 0) + 1;
    this.save();
  }

  recordStudyHistory({ deckId, deckName, cardId, rating, chosenOpts = [], isCorrect = null }) {
    if (!Array.isArray(this.data.history)) this.data.history = [];
    this.data.history.unshift({
      id: 'h_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 5),
      ts: Date.now(),
      dateKey: todayKey(),
      deckId,
      deckName,
      cardId,
      rating,
      chosenOpts,
      isCorrect
    });
    if (this.data.history.length > 300) {
      this.data.history = this.data.history.slice(0, 300);
    }
    this.save();
  }

  getStudyHistory({ todayOnly = false, deckId = null } = {}) {
    const today = todayKey();
    const list = Array.isArray(this.data.history) ? this.data.history : [];
    const deckMap = new Map(this.data.decks.map(d => [d.id, d]));
    const out = [];
    for (const h of list) {
      if (todayOnly && h.dateKey !== today) continue;
      if (deckId && h.deckId !== deckId) continue;
      const deck = deckMap.get(h.deckId);
      const card = deck?.cards.find(c => c.id === h.cardId);
      if (card) out.push({ ...h, deckName: deck.name, card });
    }
    return out;
  }

  recordExamHistory({ deckId, deckName, score, totalPoints, elapsedSec, questionCount }) {
    if (!Array.isArray(this.data.examHistory)) this.data.examHistory = [];
    this.data.examHistory.unshift({
      id: 'exh_' + Date.now().toString(36),
      ts: Date.now(),
      dateKey: todayKey(),
      deckId,
      deckName,
      score,
      totalPoints,
      elapsedSec,
      questionCount
    });
    if (this.data.examHistory.length > 30) {
      this.data.examHistory = this.data.examHistory.slice(0, 30);
    }
    this.save();
  }

  toggleStarCard(deckId, cardId) {
    const deck = this.data.decks.find(d => d.id === deckId);
    const card = deck?.cards.find(c => c.id === cardId);
    if (!card) return false;
    card.starred = !card.starred;
    this.save();
    return card.starred;
  }

  getStarredCards(deckId = null) {
    const list = [];
    for (const deck of this.data.decks) {
      if (deckId && deck.id !== deckId) continue;
      for (const card of deck.cards) {
        if (card.starred) list.push({ deckId: deck.id, deckName: deck.name, card });
      }
    }
    return list;
  }

  setDeckFcGroupSize(deckId, size) {
    const deck = this.data.decks.find(d => d.id === deckId);
    if (!deck) return;
    const clean = Math.max(5, Math.min(100, Number(size) || 15));
    if (deck.fcGroupSize !== clean) {
      deck.fcGroupSize = clean;
      deck.fcGroups = {}; // 改每组张数后重新划分干净组别
      this.data.settings.dailyCardGoal = clean;
      this.save();
    }
  }

  getOrderedFlashcards(deck) {
    const allFcs = Array.isArray(deck?.flashcards) ? deck.flashcards : [];
    if (!deck?.fcShuffled || allFcs.length <= 1) return allFcs;
    const order = Array.isArray(deck.fcShuffleOrder) ? deck.fcShuffleOrder : [];
    if (order.length === 0) return allFcs;
    const map = new Map(allFcs.map(f => [f.id, f]));
    const ordered = [];
    const seen = new Set();
    for (const id of order) {
      const f = map.get(id);
      if (f && !seen.has(id)) {
        ordered.push(f);
        seen.add(id);
      }
    }
    for (const f of allFcs) {
      if (!seen.has(f.id)) ordered.push(f);
    }
    return ordered;
  }

  setDeckFcShuffle(deckId, enabled, forceReshuffle = false) {
    const deck = this.data.decks.find(d => d.id === deckId);
    if (!deck) return;
    const allFcs = Array.isArray(deck.flashcards) ? deck.flashcards : [];
    if (enabled) {
      if (!deck.fcShuffled || forceReshuffle || !Array.isArray(deck.fcShuffleOrder) || deck.fcShuffleOrder.length !== allFcs.length) {
        const ids = allFcs.map(f => f.id);
        for (let i = ids.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [ids[i], ids[j]] = [ids[j], ids[i]];
        }
        deck.fcShuffleOrder = ids;
      }
      deck.fcShuffled = true;
      deck.fcGroups = {};
    } else {
      deck.fcShuffled = false;
      deck.fcGroups = {};
    }
    this.save();
  }

  replaceDeckFlashcards(deckId, rawFlashcards = [], appendRawCards = []) {
    const deck = this.data.decks.find(d => d.id === deckId);
    if (!deck) return null;
    deck.flashcards = (rawFlashcards || []).map(initCardSRS);
    deck.fcGroups = {};
    deck.fcShuffled = false;
    deck.fcShuffleOrder = [];
    if (Array.isArray(appendRawCards) && appendRawCards.length > 0) {
      if (!Array.isArray(deck.cards)) deck.cards = [];
      deck.cards.push(...appendRawCards.map(initCardSRS));
    }
    this.save();
    return deck;
  }

  saveDeckFcGroupProgress(deckId, groupIdx, stateObj) {
    const deck = this.data.decks.find(d => d.id === deckId);
    if (!deck) return;
    if (!deck.fcGroups || typeof deck.fcGroups !== 'object') deck.fcGroups = {};
    const prev = deck.fcGroups[groupIdx];
    const wasDoneToday = prev?.doneTodayDate === todayKey();
    deck.fcGroups[groupIdx] = {
      ...stateObj,
      updatedAt: Date.now(),
      doneTodayDate: stateObj.status === 'done' ? todayKey() : prev?.doneTodayDate || null
    };
    if (stateObj.status === 'done' && !wasDoneToday) {
      const st = this.syncTodayStats();
      st.todayGroupsDone = (st.todayGroupsDone || 0) + 1;
    }
    this.save();
  }

  addDeck(name, source, rawCards = [], rawNotes = [], rawFlashcards = []) {
    const cards = (rawCards || []).map(initCardSRS);
    const flashcards = (rawFlashcards || []).length > 0
      ? rawFlashcards.map(initCardSRS)
      : buildDefaultFlashcardsForCourse('new', cards.slice(0, 30));
    const notes = Array.isArray(rawNotes) ? rawNotes : [];

    const deck = {
      id: 'deck_' + Date.now().toString(36),
      name: name.trim() || '未命名课程',
      source: source || '手动导入',
      createdAt: Date.now(),
      cards,
      notes,
      flashcards,
      examConfig: buildDefaultExamConfig(cards)
    };
    this.data.decks.unshift(deck);
    this.data.activeDeckId = deck.id;
    this.save();
    return deck;
  }

  appendCardsToDeck(deckId, rawCards = [], rawNotes = [], rawFlashcards = []) {
    const deck = this.data.decks.find(d => d.id === deckId);
    if (!deck) return null;
    if (!Array.isArray(deck.notes)) deck.notes = [];
    if (!Array.isArray(deck.flashcards)) deck.flashcards = [];

    if (rawCards.length > 0) deck.cards.push(...rawCards.map(initCardSRS));
    if (rawNotes.length > 0) deck.notes.unshift(...rawNotes);
    if (rawFlashcards.length > 0) deck.flashcards.push(...rawFlashcards.map(initCardSRS));

    this.data.activeDeckId = deck.id;
    this.save();
    return deck;
  }

  addNoteToDeck(deckId, note) {
    const deck = this.data.decks.find(d => d.id === deckId);
    if (!deck) return null;
    if (!Array.isArray(deck.notes)) deck.notes = [];
    deck.notes.unshift(note);
    this.save();
    return note;
  }

  deleteNoteFromDeck(deckId, noteId) {
    const deck = this.data.decks.find(d => d.id === deckId);
    if (!deck || !Array.isArray(deck.notes)) return;
    deck.notes = deck.notes.filter(n => n.id !== noteId);
    this.save();
  }

  deleteFlashcard(deckId, fcId) {
    const deck = this.data.decks.find(d => d.id === deckId);
    if (!deck || !Array.isArray(deck.flashcards)) return;
    deck.flashcards = deck.flashcards.filter(f => f.id !== fcId);
    this.save();
  }

  saveDeckExamConfig(deckId, examConfig) {
    const deck = this.data.decks.find(d => d.id === deckId);
    if (!deck) return;
    deck.examConfig = examConfig;
    this.save();
  }

  markCardAsMistake(deckId, cardId, wrongChoices = []) {
    const deck = this.data.decks.find(d => d.id === deckId);
    const card = deck?.cards.find(c => c.id === cardId);
    if (!card) return;
    reviewCardSRS(card, 'again');
    if (Array.isArray(wrongChoices) && wrongChoices.length > 0) {
      card.lastWrongChoices = wrongChoices;
    }
    this.save();
  }

  deleteDeck(deckId) {
    this.data.decks = this.data.decks.filter(d => d.id !== deckId);
    this.ensureActiveDeck();
    this.save();
  }

  deleteCard(deckId, cardId) {
    const deck = this.data.decks.find(d => d.id === deckId);
    if (!deck) return;
    deck.cards = deck.cards.filter(c => c.id !== cardId);
    this.save();
  }

  attachImageToCard(deckId, cardId, imageId) {
    const deck = this.data.decks.find(d => d.id === deckId);
    const card = deck?.cards.find(c => c.id === cardId);
    if (!card || !imageId) return false;
    if (!Array.isArray(card.imageIds)) card.imageIds = [];
    if (!card.imageIds.includes(imageId)) {
      card.imageIds.push(imageId);
      this.save();
    }
    return true;
  }

  removeImageFromCard(deckId, cardId, imageId) {
    const deck = this.data.decks.find(d => d.id === deckId);
    const card = deck?.cards.find(c => c.id === cardId);
    if (!card || !Array.isArray(card.imageIds)) return false;
    card.imageIds = card.imageIds.filter(id => id !== imageId);
    this.save();
    return true;
  }

  getDeckMistakes(deckId) {
    const deck = this.data.decks.find(d => d.id === deckId);
    if (!deck) return [];
    return deck.cards
      .filter(c => c.srs?.isMistake)
      .map(card => ({ deckId: deck.id, deckName: deck.name, card }));
  }

  getAllMistakes() {
    const list = [];
    for (const deck of this.data.decks) {
      for (const card of deck.cards) {
        if (card.srs?.isMistake) {
          list.push({ deckId: deck.id, deckName: deck.name, card });
        }
      }
    }
    return list;
  }

  exportJSON() {
    // 导出备份/分享给同学时，自动剥离个人 API Key，绝对保护隐私与余额安全！
    const safeCopy = JSON.parse(JSON.stringify(this.data));
    if (safeCopy.settings?.ai) safeCopy.settings.ai.apiKey = '';
    return JSON.stringify(safeCopy, null, 2);
  }

  importJSON(jsonStr) {
    const parsed = JSON.parse(jsonStr);
    if (!parsed || !Array.isArray(parsed.decks)) {
      throw new Error('备份文件格式无效');
    }
    const defaults = this.createDefaultData();
    this.data = {
      ...defaults,
      ...parsed,
      settings: {
        ...defaults.settings,
        ...(parsed.settings || {}),
        ai: {
          ...defaults.settings.ai,
          ...(parsed.settings?.ai || {}),
          apiKey: this.data?.settings?.ai?.apiKey || ''
        }
      }
    };
    this.ensureActiveDeck();
    this.save();
  }
}

function todayKey(ts = Date.now()) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
