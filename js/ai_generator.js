/**
 * 方案二：AI 全自动多模态总结与出题引擎 (v2.0)
 * - 默认 DeepSeek-V4.1-Flash (`deepseek-flash`)，内置 GPT-6 Luna、Gemini 4 Hydrogen、智谱免费 GLM-4.7-Flash / 免费视觉 GLM-4.6V-Flash、硅基流动
 * - 支持三种资料导入模式：
 *   1. courseware（原始 PPT / 教材 / 手写笔记）：先总结《课程复习资料》+ 提炼【知识卡】，再基于总结精编高质量考题
 *   2. past_exam（老师现成题库 / 试卷）：严格保留原题干和原选项，自动识别题型并补齐老师级错因诊断与解析
 *   3. review_doc（已整理好的复习资料）：保存为电子复习讲义 + 提取【知识卡】+ 精编考题
 * - 支持原图高清识图（自动调用各平台多模态视觉模型，含 429 自动退避重试）
 */

export const AI_PROVIDERS = {
  deepseek: {
    name: 'DeepSeek（推荐 · V4.1 Flash 1214 · 识图/联网）',
    protocol: 'openai',
    url: 'https://api.deepseek.com/chat/completions',
    model: 'deepseek-flash',
    visionModel: 'deepseek-flash',
    isFree: false,
    supportsVision: true,
    visionTokensPerImage: 384,
    supportsWebSearch: true,
    webSearchPaidOnly: false,
    pricePer10kInCny: 0.015,
    pricePer10kOutCny: 0.06,
    webSearchPerCallCny: 0.006,
    hint: '填入 platform.deepseek.com 的 API Key（sk- 开头），原生支持图文识图（每图封顶 384 Tokens）与官方联网搜真题；分峰谷按量计费（谷时输入约 ¥1/M、输出约 ¥4/M）'
  },
  openai: {
    name: 'OpenAI GPT（官方 · gpt-6-luna · 识图/按量付费）',
    protocol: 'openai',
    url: 'https://api.openai.com/v1/chat/completions',
    model: 'gpt-6-luna',
    visionModel: 'gpt-6-luna',
    isFree: false,
    supportsVision: true,
    visionTokensPerImage: 850,
    supportsWebSearch: false,
    webSearchPaidOnly: false,
    pricePer10kInCny: 0.007,
    pricePer10kOutCny: 0.036,
    webSearchPerCallCny: 0,
    hint: '填入 OpenAI API Key（sk- 开头），原生支持文字与原图识图（gpt-6-luna 输入约 ¥0.7/M、输出约 ¥3.6/M）'
  },
  gemini: {
    name: 'Google Gemini（免费层 · Gemini 4 Hydrogen · 识图）',
    protocol: 'gemini',
    url: 'https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent',
    model: 'gemini-4-hydrogen',
    visionModel: 'gemini-4-hydrogen',
    isFree: true,
    supportsVision: true,
    visionTokensPerImage: 600,
    supportsWebSearch: true,
    webSearchPaidOnly: true,
    pricePer10kInCny: 0,
    pricePer10kOutCny: 0,
    webSearchPerCallCny: 0,
    hint: '填入 aistudio.google.com 的 API Key（AIza 开头），免费层常规图文/PDF 识图 ¥0（注：Google 联网搜索仅 Gemini 付费层可用）'
  },
  zhipu: {
    name: '智谱清言（免费 · GLM-4.7-Flash / 免费识图 4.6V）',
    protocol: 'openai',
    url: 'https://open.bigmodel.cn/api/paas/v4/chat/completions',
    model: 'glm-4.7-flash',
    visionModel: 'glm-4.6v-flash',
    isFree: true,
    supportsVision: true,
    visionTokensPerImage: 800,
    supportsWebSearch: true,
    webSearchPaidOnly: false,
    pricePer10kInCny: 0,
    pricePer10kOutCny: 0,
    webSearchPerCallCny: 0,
    hint: '纯文字用免费 glm-4.7-flash，上传图片/PPT原图/PDF页图时自动切免费视觉模型 glm-4.6v-flash，支持联网搜索'
  },
  siliconflow: {
    name: '硅基流动（DeepSeek-V4.1-Flash · 国内直连识图）',
    protocol: 'openai',
    url: 'https://api.siliconflow.cn/v1/chat/completions',
    model: 'deepseek-ai/DeepSeek-V4.1-Flash',
    visionModel: 'deepseek-ai/DeepSeek-V4.1-Flash',
    isFree: false,
    supportsVision: true,
    visionTokensPerImage: 384,
    supportsWebSearch: false,
    webSearchPaidOnly: false,
    pricePer10kInCny: 0.015,
    pricePer10kOutCny: 0.06,
    webSearchPerCallCny: 0,
    hint: '支持硅基流动 API Key，国内直连支持图文多模态（分峰谷计费：谷时输入 ¥1/M、输出 ¥4/M）'
  },
  custom: {
    name: '自定义 OpenAI 兼容接口',
    protocol: 'openai',
    url: '',
    model: '',
    visionModel: '',
    isFree: false,
    supportsVision: true,
    visionTokensPerImage: 800,
    supportsWebSearch: false,
    webSearchPaidOnly: false,
    pricePer10kInCny: 0.015,
    pricePer10kOutCny: 0.05,
    webSearchPerCallCny: 0,
    hint: '支持任意兼容 /v1/chat/completions 的接口或反代地址'
  }
};

/** 透明估算本次 AI 导入预计消耗的 Token 与参考费用（人民币），按各平台 2026 官网定价校准 */
export function estimateImportCost({
  textChars = 0,
  imageCount = 0,
  importMode = 'review_doc',
  includeExpanded = false,
  useWebSearch = false,
  aiConfig = {}
}) {
  const provKey = aiConfig?.provider || 'deepseek';
  const prov = AI_PROVIDERS[provKey] || AI_PROVIDERS.deepseek;
  const estChunks = textChars > 0 ? Math.min(36, Math.max(1, Math.ceil(textChars / 2000))) : 0;
  const imgBatches = imageCount > 0 ? Math.ceil(imageCount / 2) : 0;
  const tokPerImg = prov.visionTokensPerImage || 800;

  // 1 中文字 ≈ 1.4 tokens；图片按各平台官方封顶/均值估算（如 DeepSeek 每图封顶 384 Tokens）
  let baseIn = Math.round(textChars * 1.45) + imageCount * tokPerImg + (estChunks + imgBatches) * 550;
  let baseOut = (estChunks + imgBatches) * 2000;
  if (importMode === 'courseware') {
    baseIn = Math.round(baseIn * 1.75);
    baseOut = Math.round(baseOut * 1.9);
  } else if (importMode === 'review_doc') {
    // 复习资料模式：第1步逐段全量原子化拆知识卡 + 第2步多角度一鱼多吃出四大专项题
    baseIn = Math.round(baseIn * 1.85);
    baseOut = Math.round(baseOut * 1.85);
  }
  const expIn = includeExpanded ? (useWebSearch ? 5500 : 1800) : 0;
  const expOut = includeExpanded ? 3200 : 0;

  const totalIn = baseIn + expIn;
  const totalOut = baseOut + expOut;
  const totalTokens = totalIn + totalOut;

  const calcCny = (inTok, outTok) =>
    (inTok / 10000) * (prov.pricePer10kInCny || 0) + (outTok / 10000) * (prov.pricePer10kOutCny || 0);

  const baseCny = calcCny(baseIn, baseOut);
  const expCny = calcCny(expIn, expOut) + (includeExpanded && useWebSearch ? (prov.webSearchPerCallCny || 0) : 0);
  const totalCny = baseCny + expCny;

  const fmtCny = v => (v <= 0 ? '¥0（免费额度）' : v < 0.01 ? '约 ¥0.005~0.01' : `约 ¥${v.toFixed(3)}`);
  const fmtTok = t => (t >= 10000 ? `${(t / 10000).toFixed(1)} 万` : `${Math.max(1, Math.round(t / 1000))} 千`);

  const webSearchFeeTag = prov.webSearchPaidOnly
    ? '仅 Gemini 付费层可用（免费层自动跳过）'
    : prov.isFree
      ? '官方联网搜索（免费层额度）'
      : '额外收费 · 含官方联网搜索结果 Token 费';

  return {
    providerKey: provKey,
    provider: prov,
    isFree: !!prov.isFree,
    supportsWebSearch: !!prov.supportsWebSearch,
    webSearchPaidOnly: !!prov.webSearchPaidOnly,
    supportsVision: !!prov.supportsVision,
    totalTokens,
    baseCny,
    expCny,
    totalCny,
    summaryText: prov.isFree
      ? `预计消耗约 ${fmtTok(totalTokens)} Tokens（当前所选为免费模型，常规图文预计 ¥0${includeExpanded && useWebSearch && prov.webSearchPaidOnly ? '；注：Gemini 免费层不支持联网搜索将自动降级' : ''}）`
      : `预计消耗约 ${fmtTok(totalTokens)} Tokens · 参考费用 ${fmtCny(totalCny)}（基础 ${fmtCny(baseCny)}${includeExpanded ? ` + 名校拓展${useWebSearch ? '含联网搜索' : ''} ${fmtCny(expCny)}` : ''}，分峰谷以平台实际账单为准）`,
    expandedFeeTag: prov.isFree ? '消耗免费额度' : '额外消耗 API 费用',
    webSearchFeeTag
  };
}

const QUIZ_SYSTEM_PROMPT = `你是一位深谙记忆规律的大学专业课金牌助教。请仔细阅读用户提供的课程复习资料片段（以及对应的必背知识卡要点），编纂用于【多维度反复强化记忆】的四大专项练习题库，严格输出纯 JSON 数组（不要输出任何额外解释文字或 Markdown 之外的内容）。

【核心出题理念：多维度强化记忆（一鱼多吃）】
1. 重要声明：四大专项（选择/多选、填空、判断改错、分析论述）**不是在猜真实考卷会考什么题型**（真实考卷题型由学生在模拟考中自定义），而是用不同题型从辨认、精准回忆、排雷纠偏、完整输出四个角度反复巩固这批核心考点！
2. **鼓励「一鱼多吃」**：同一个核心考点（尤其是“1. 2. 3. 4. 四种方法”、“三大原则”、“核心定义与公式”、“A与B对比”），**完全可以且非常推荐同时转化成多种题型进入不同专项**——例如一个“4种方法”的考点，既可以在多选题里考“以下哪几项属于该方法？”，也可以在填空题里挖空核心术语，也可以在判断改错题里故意篡改数量或名称让学生排雷，还可以在分析论述题里要求完整分点背出！
3. 严禁硬凑无意义的边角料、页码、目录、标题编号或半截公式当选项！所有干扰项必须是该学科内专业、合理、有迷惑性的同类概念或常见错误认知。
4. 每段按考点密度充分覆盖以下 5 种题型（一般 6~12 题，核心必背点务必多角度覆盖）：
   - "choice"（单选题）：4 个完整选项，answer 为正确选项完整文字，optionReasons 为对象（键为3个错误选项文字，值为一句话说明该项错在哪）。
   - "multi"（多选题，特别适合“1/2/3/4 四种方法、三大特征、五大步骤”等并列考点）：4~5 个选项，answer 为正确选项字符串数组（至少2项），optionReasons 解释干扰项为何错。
   - "cloze"（填空题，适合核心定义/专有名词/关键公式/并列条目中的关键项）：prompt 中用 {{关键词}} 标出唯一挖空词，answer 和 clozeTarget 均填该关键词。
   - "judge"（判断改错题）：prompt 为一句带【判断改错】的清晰陈述句（可针对易混数字、条件、因果设计陷阱），judgeAnswer 为布尔值 true 或 false，answer 填 "正确" 或 "错误"，explain 写清【对在哪/错在哪与改错说明】。
   - "essay"（分析/论述/计算大题）：适合完整分点列举、流程步骤、对比分析、计算例题，answer 用 1. 2. 3. 分点给出踩分答案，keywords 为 3~5 个核心踩分关键词数组。
5. 每道题必须包含：chapter（所属章节）、type、prompt、answer、explain（老师口吻讲清底层原理与记忆点）。数学公式统一用 LaTeX 行内 \\(...\\) 格式。如果资料里某页带有 [含原图：第X页] 且本题涉及该页图表，可附加字段 "refPage": "第X页" 以便自动关联原图。`;

const COURSEWARE_SUMMARY_PROMPT = `你是一位大学专业课金牌助教。用户提供的是原始课程 PPT、零碎教材段落或手写笔记照片。请你去除封面、致谢、重复废话，提炼为一份可直接背诵的期末重点复习资料与【全量原子化知识卡】，严格输出单个 JSON 对象（不要输出额外说明）：

{
  "sectionTitle": "本章/本讲主题名称",
  "summaryMarkdown": "结构清晰的期末复习重点总结（使用 ### 小标题、无序列表、**加粗关键词**，涵括核心定义、必背公式、流程步骤、对比表格与易错陷阱）",
  "flashcards": [
    {
      "chapter": "所属章节",
      "front": "清晰的考点提问或关键挖空提示（一眼知道要背什么，如「影像匹配的 4 种核心方法分别是什么？」）",
      "back": "完整精准的背面必背内容（凡是包含 1、2、3、4 分点列举的，必须用 \\n 逐条换行写清：1. ...\\n2. ...\\n3. ...）",
      "keywords": ["核心记忆词1", "核心记忆词2", "核心记忆词3"],
      "tip": "一句话记忆口诀或易混提示（没有则留空字符串）"
    }
  ]
}

严格要求：
1. 如果是图片/手写笔记，请务必准确识别所有手写文字、公式上下标以及手绘草图表达的物理/工程含义；
2. **知识卡不是做题，而是全量原子化拆分**：请把本段中**所有**值得背诵的定义、概念、1/2/3/4 分点列举、步骤流程、核心公式、对比差异**全部拆成独立的知识卡（绝不限量，本段有几个必背点就拆几张，绝不遗漏）**；
3. 数学公式请使用规范的 LaTeX 行内 \\(...\\) 格式以便原生高清渲染。`;

const PAST_EXAM_SYSTEM_PROMPT = `你是一位大学专业课阅卷老师。用户提供的是老师发放的现成试卷、往年真题或习题集（文字或试卷照片）。请你**严格保留原题干和原选项不要随意篡改**，提取每一道题目并补全标准答案、逐项干扰项错因诊断与老师级原理解析，严格输出纯 JSON 数组：

[
  {
    "chapter": "所属章节或试卷模块",
    "type": "choice | multi | cloze | judge | essay",
    "prompt": "尽量保留原题干（填空题把空缺处替换为 {{标准答案}}）",
    "options": ["原选项A文字", "原选项B文字", "原选项C文字", "原选项D文字"],
    "answer": "单选填正确选项完整文字；多选填正确选项数组；判断填 正确/错误；填空填关键词；大题填分点踩分答案",
    "judgeAnswer": true,
    "clozeTarget": "仅填空题填写",
    "optionReasons": {"错误选项文字": "一句话说明该选项错在哪"},
    "keywords": ["核心踩分词1", "核心踩分词2"],
    "explain": "老师口吻详细讲清解题思路、公式推导与记忆点"
  }
]`;

const FLASHCARD_EXHAUSTIVE_PROMPT = `你是一位极其细致的大学知识架构与记忆规划师。请把下面这段课程复习资料里的**全部必背知识点，100% 全量原子化拆解为独立的【知识卡】**，严格输出纯 JSON 数组（不要输出任何额外解释文字）：
[
  {
    "chapter": "所属章节/小节名",
    "front": "清晰的考点提问或挖空引导（例如：「数字摄影测量中常见的 4 种影像匹配方法是什么？」或「【填空默背】共线条件方程描述了 ___、___ 与 ___ 三点共线的几何关系？」）",
    "back": "完整、准确的必背内容。凡是有 1/2/3/4 并列条目、步骤、特点、优缺点的，务必用换行逐条编号排整齐，如：1. 第一点...\\n2. 第二点...\\n3. 第三点...",
    "keywords": ["关键词1", "关键词2", "关键词3"],
    "tip": "一句话记忆口诀、顺口溜或易混辨析（可为空字符串）"
  }
]

【铁律——必须严格遵守】：
1. **知识卡不是考题，是把整份 PDF 拆成一个个独立记忆块**：必须做到“背完这些卡片 = 背完这段资料里的全部考点”，**绝不要只挑 5~8 个敷衍了事，也不要人为限制张数**！这段资料里有 8 个知识点就拆 8 张，有 16 个知识点就拆 16 张，宁全勿漏！
2. **以下 6 类内容必须逐条拆卡，一个都不许跳过**：
   - 每个核心概念与专业定义；
   - 每个「1. 2. 3. 4. / 一二三四 / 四大方法 / 三大原则 / 五个步骤」分点列举内容（整组做成 1 张分点卡，若其中某条子概念本身还有独立定义再单独拆卡）；
   - 每个必背公式（正面问公式表达式及各符号含义，背面用 LaTeX 行内 \\(...\\) 写清公式与参数定义）；
   - 每个 A 与 B 的对比区别、优缺点对比；
   - 每个关键工作流程 / 算法原理 / 适用条件；
   - 每个明确标注的“重点 / 必考 / 注意 / 易错点”。
3. 每张卡只聚焦 1 个清晰的记忆块（便于之后打乱顺序碎片背诵），不要把半页毫不相干的内容硬塞进同一张卡。`;

const UNIVERSITY_EXPANDED_PROMPT = `你是一位熟悉中国 985/211 与行业特色名校（如中国石油大学、中国地质大学、武汉大学、中国矿业大学、同济大学、清华大学、吉林大学、电子科技大学等对应学科名校）期末真题与考研专业课真题的命题教授。

请根据用户提供的【课程名称】与【核心章节目录/重点】，精选并拓展编纂 12~16 道国内名校该课程高频期末考试真题/经典模拟拓展题（不要简单照抄原句，要从名校高频考点、易混淆概念、经典计算与综合分析角度做高质量拓展），严格输出纯 JSON 数组：

[
  {
    "chapter": "名校拓展 · 对应章节",
    "type": "choice | multi | cloze | judge | essay",
    "prompt": "【名校拓展】题干内容（可标注参考高校方向，如 985/行业名校高频考点；填空题用 {{关键词}} 挖空）",
    "options": ["选项A", "选项B", "选项C", "选项D"],
    "answer": "单选填正确选项完整文字；多选填正确选项数组；判断填 正确/错误；填空填关键词；大题填分点踩分答案",
    "judgeAnswer": true,
    "clozeTarget": "仅填空题填写",
    "optionReasons": {"错误选项文字": "一句话说明该选项错在哪"},
    "keywords": ["核心踩分词1", "核心踩分词2"],
    "explain": "老师口吻详述底层原理、公式推导与名校常考陷阱"
  }
]

要求：
1. 必须覆盖单选、多选、填空、判断、分析/论述/计算大题 5 种题型；
2. 严禁虚构冷门偏题，全部围绕该课程公认的经典核心考点与名校常考综合题；
3. 数学公式请规范使用 LaTeX 行内 \\(...\\) 格式以便原生清晰渲染。`;

/** 将长文档按段落/标题智能分块（放宽上限至 36 块，完整覆盖整学期长复习资料不截尾） */
export function splitMaterialIntoChunks(rawText, maxChars = 2000, maxChunks = 36) {
  const lines = (rawText || '').replace(/\r\n/g, '\n').split('\n');
  const chunks = [];
  let buf = '';

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const isHeading = /^(#{1,4}\s+|第[一二三四五六七八九十\d]+[章节讲页]|[一二三四五六七八九十]+、|====)/.test(trimmed);
    if ((buf.length + trimmed.length > maxChars) || (isHeading && buf.length > 950)) {
      chunks.push(buf.trim());
      buf = '';
      if (chunks.length >= maxChunks) break;
    }
    buf += trimmed + '\n';
  }
  if (buf.trim() && chunks.length < maxChunks) {
    chunks.push(buf.trim());
  }
  return chunks;
}

/**
 * 智能修复大模型返回 JSON 中的 LaTeX 单反斜杠转义（如 \frac, \theta, \varphi, \omega, \kappa, \(, \)）与字符串内裸换行，
 * 彻底根治理工科公式课程常见的 "Bad escaped character in JSON" 报错！
 */
function repairJsonString(raw) {
  let out = '';
  let inStr = false;
  const len = raw.length;

  for (let i = 0; i < len; i++) {
    const ch = raw[i];
    if (!inStr) {
      if (ch === '"') inStr = true;
      out += ch;
      continue;
    }

    if (ch === '"') {
      inStr = false;
      out += ch;
      continue;
    }

    if (ch === '\n') { out += '\\n'; continue; }
    if (ch === '\r') { out += '\\r'; continue; }
    if (ch === '\t') { out += '\\t'; continue; }

    if (ch === '\\') {
      const nxt = i + 1 < len ? raw[i + 1] : '';
      if (!nxt) {
        out += '\\\\';
        continue;
      }
      // 已正确双转义的反斜杠 \\：原样保留两个字符，绝不重复转义
      if (nxt === '\\') {
        out += '\\\\';
        i++;
        continue;
      }
      // 合法引号与斜杠转义
      if (nxt === '"' || nxt === '/') {
        out += '\\' + nxt;
        i++;
        continue;
      }
      // 合法 \uXXXX
      if (nxt === 'u' && /^[0-9a-fA-F]{4}/.test(raw.slice(i + 2, i + 6))) {
        out += raw.slice(i, i + 6);
        i += 5;
        continue;
      }
      // 区分正常 JSON 控制转义 (\n \r \t \b \f) 与碰巧同字母开头的 LaTeX 命令 (\frac \theta \times \beta \rho \nu ...)
      if ('nrtbf'.includes(nxt)) {
        const rest = raw.slice(i + 2, i + 12);
        const isLatexCmd =
          (nxt === 'f' && /^(rac|orall|lat|rown)/i.test(rest)) ||
          (nxt === 't' && /^(heta|imes|an(?![a-z])|au(?![a-z])|ext|ilde|o(?![a-z])|riangle|op(?![a-z]))/.test(rest)) ||
          (nxt === 'b' && /^(eta|ar(?![a-z])|f(?![a-z])|ig|inom|old|m(?![a-z])|ullet|ot(?![a-z]))/.test(rest)) ||
          (nxt === 'r' && /^(ho|ight|angle|m(?![a-z]))/.test(rest)) ||
          (nxt === 'n' && /^(u(?![a-z])|eq|abla|ot|orm|i(?![a-z])|mid)/.test(rest));
        if (isLatexCmd) {
          out += '\\\\' + nxt;
        } else {
          out += '\\' + nxt;
        }
        i++;
        continue;
      }
      // 其余所有非合法 JSON 转义（如 \( \) \phi \varphi \omega \kappa \alpha \Delta \cos \sin \sqrt \_ \%）全部自动补双反斜杠
      out += '\\\\' + nxt;
      i++;
      continue;
    }

    out += ch;
  }
  return out;
}

/** 终极兜底：若数组尾部截断或个别条目损坏，逐个抢救数组中所有完整的 {...} JSON 对象 */
function salvageJsonArrayObjects(raw) {
  const results = [];
  let depth = 0;
  let inStr = false;
  let esc = false;
  let objStart = -1;

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (inStr) {
      if (esc) { esc = false; continue; }
      if (ch === '\\') { esc = true; continue; }
      if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') { inStr = true; continue; }
    if (ch === '{') {
      if (depth === 0) objStart = i;
      depth++;
    } else if (ch === '}') {
      if (depth > 0) {
        depth--;
        if (depth === 0 && objStart !== -1) {
          const chunk = raw.slice(objStart, i + 1).replace(/,\s*([}\]])/g, '$1');
          try {
            const obj = JSON.parse(repairJsonString(chunk));
            if (obj && typeof obj === 'object') results.push(obj);
          } catch {
            // skip single broken item
          }
          objStart = -1;
        }
      }
    }
  }
  return results;
}

/** 稳健提取 JSON 数组（内置 LaTeX 转义自动修复 + 截断抢救机制） */
export function extractJsonArray(content) {
  let text = (content || '').trim();
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) text = fence[1].trim();
  const start = text.indexOf('[');
  if (start === -1) {
    throw new Error('模型未返回有效 JSON 数组');
  }
  const end = text.lastIndexOf(']');
  const sliced = (end > start ? text.slice(start, end + 1) : text.slice(start)).replace(/,\s*([}\]])/g, '$1');

  // 1. 先尝试直接解析
  try {
    const parsed = JSON.parse(sliced);
    if (Array.isArray(parsed)) return parsed;
  } catch {
    // fall through to repair
  }

  // 2. 自动修复 LaTeX 单反斜杠与裸换行后再解析
  try {
    const repaired = repairJsonString(sliced);
    const parsed = JSON.parse(repaired);
    if (Array.isArray(parsed)) return parsed;
  } catch {
    // fall through to object salvager
  }

  // 3. 若被 max_tokens 截断或单条格式损坏，逐个抢救完整对象
  const salvaged = salvageJsonArrayObjects(sliced);
  if (salvaged.length > 0) return salvaged;

  throw new Error('模型返回格式异常，已自动尝试修复但仍无法解析 JSON');
}

/** 稳健提取 JSON 对象（内置 LaTeX 转义自动修复） */
function extractJsonObject(content) {
  let text = (content || '').trim();
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) text = fence[1].trim();
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) {
    return { sectionTitle: '重点复习总结', summaryMarkdown: text, flashcards: [] };
  }
  const sliced = text.slice(start, end + 1).replace(/,\s*([}\]])/g, '$1');
  try {
    return JSON.parse(sliced);
  } catch {
    try {
      return JSON.parse(repairJsonString(sliced));
    } catch {
      return { sectionTitle: '重点复习总结', summaryMarkdown: text, flashcards: [] };
    }
  }
}

/** 并发池辅助：保持返回顺序一致，大幅提速多段长文档拆解（默认并发 3） */
async function runWithConcurrency(items, concurrency, worker) {
  const results = new Array(items.length);
  let nextIdx = 0;
  const limit = Math.max(1, Math.min(concurrency, items.length));
  const workers = Array.from({ length: limit }, async () => {
    while (nextIdx < items.length) {
      const idx = nextIdx++;
      results[idx] = await worker(items[idx], idx);
    }
  });
  await Promise.all(workers);
  return results;
}

/** 带自动重试的 JSON 数组调用（遇到偶发格式波动自动重试 1 次） */
async function callModelForJsonArray(params) {
  let lastErr = null;
  for (let t = 0; t < 2; t++) {
    try {
      const out = await callModelOnce(params);
      return extractJsonArray(out);
    } catch (err) {
      lastErr = err;
      // 认证/余额等硬错误不盲目重试，立即抛出
      if (/401|402|403|API Key/i.test(String(err?.message || ''))) throw err;
      if (t === 0) await sleep(600);
    }
  }
  throw lastErr;
}

/** 清洗并校验 AI 生成的每道题目 */
function sanitizeAiCard(raw, idx) {
  if (!raw || !raw.prompt) return null;
  const type = ['choice', 'multi', 'cloze', 'judge', 'essay'].includes(raw.type) ? raw.type : 'essay';
  const id = 'ai_' + Date.now().toString(36) + '_' + idx + '_' + Math.random().toString(36).slice(2, 5);

  const base = {
    id,
    chapter: String(raw.chapter || '核心重点').slice(0, 32),
    type,
    prompt: String(raw.prompt).trim(),
    answer: raw.answer,
    options: Array.isArray(raw.options) ? raw.options.map(o => String(o).trim()).filter(Boolean) : null,
    optionReasons: raw.optionReasons && typeof raw.optionReasons === 'object' ? raw.optionReasons : null,
    judgeAnswer: typeof raw.judgeAnswer === 'boolean' ? raw.judgeAnswer : null,
    clozeTarget: raw.clozeTarget ? String(raw.clozeTarget).trim() : '',
    keywords: Array.isArray(raw.keywords) ? raw.keywords.map(k => String(k).trim()).filter(Boolean) : [],
    explain: String(raw.explain || '').trim(),
    refPage: raw.refPage ? String(raw.refPage).trim() : '',
    origin: 'mine',
    originLabel: '我的资料'
  };

  if (type === 'choice') {
    if (!base.options || base.options.length < 2 || !base.answer) return null;
    base.answer = String(base.answer).trim();
    if (!base.options.includes(base.answer)) base.options[0] = base.answer;
  } else if (type === 'multi') {
    if (!base.options || base.options.length < 2) return null;
    const ansArr = Array.isArray(base.answer) ? base.answer.map(a => String(a).trim()) : [String(base.answer || '').trim()];
    const validAns = ansArr.filter(a => base.options.includes(a));
    if (validAns.length < 2) {
      base.type = 'choice';
      base.answer = validAns[0] || base.options[0];
    } else {
      base.answer = validAns;
    }
  } else if (type === 'judge') {
    if (base.judgeAnswer === null) {
      const s = String(base.answer || '');
      if (/^(对|正确|true|√)/i.test(s)) base.judgeAnswer = true;
      else if (/^(错|错误|false|×)/i.test(s)) base.judgeAnswer = false;
      else return null;
    }
    base.answer = base.judgeAnswer ? '正确' : '错误';
  } else if (type === 'cloze') {
    const m = base.prompt.match(/\{\{([^}]+)\}\}/);
    const target = base.clozeTarget || (m ? m[1].trim() : String(base.answer || '').trim());
    if (!target) return null;
    base.clozeTarget = target;
    base.answer = target;
    if (!base.prompt.includes(target)) base.prompt += `：{{${target}}}`;
  } else {
    base.answer = String(base.answer || '').trim();
    if (!base.answer) return null;
  }

  return base;
}

function sanitizeFlashcard(raw, idx) {
  if (!raw || !raw.front || !raw.back) return null;
  return {
    id: 'fc_' + Date.now().toString(36) + '_' + idx + '_' + Math.random().toString(36).slice(2, 5),
    chapter: String(raw.chapter || '核心重点').slice(0, 32),
    front: String(raw.front).trim(),
    back: String(raw.back).trim(),
    keywords: Array.isArray(raw.keywords) ? raw.keywords.map(k => String(k).trim()).filter(Boolean) : [],
    tip: String(raw.tip || '').trim()
  };
}

function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

/** 底层统一多模态与联网搜索请求（支持文本 + 原图高清识图 + 官方联网搜真题，自带 429 重试与工具降级保护） */
async function callModelOnce({ systemPrompt, userText, images = [], aiConfig, expectJson = true, useWebSearch = false }) {
  const { provider, apiUrl, model, apiKey } = aiConfig || {};
  if (!apiKey || !apiKey.trim()) {
    throw new Error('请先填写你的 DeepSeek（或其他大模型）API Key');
  }

  const provKey = provider || 'deepseek';
  const provDef = AI_PROVIDERS[provKey] || AI_PROVIDERS.deepseek;
  const hasImages = Array.isArray(images) && images.length > 0;
  const isGemini = provKey === 'gemini' || (apiUrl || '').includes('generativelanguage.googleapis.com');

  let mdl = (model || provDef.model || 'deepseek-flash').trim();
  // 智谱清言：文字免费 glm-4.7-flash，检测到图片自动切免费视觉模型 glm-4.6v-flash
  if (hasImages && provKey === 'zhipu' && !/v/i.test(mdl)) {
    mdl = provDef.visionModel || 'glm-4.6v-flash';
  }

  let allowSearchTool = Boolean(useWebSearch);
  const maxRetries = 2;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    let res;
    if (isGemini) {
      const baseTpl = (apiUrl || AI_PROVIDERS.gemini.url).trim();
      const endpoint = baseTpl.replace('{model}', encodeURIComponent(mdl));
      const userParts = [{ text: userText }];
      for (const img of images) {
        const b64 = (img.dataUrl || '').split(',')[1] || '';
        if (b64) {
          userParts.push({
            inlineData: {
              mimeType: img.mimeType || 'image/jpeg',
              data: b64
            }
          });
        }
      }
      // Gemini 开启 google_search 工具时不可同时强制 responseMimeType=application/json
      const genCfg = expectJson && !allowSearchTool ? { responseMimeType: 'application/json' } : {};
      const bodyObj = {
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: 'user', parts: userParts }],
        generationConfig: genCfg
      };
      if (allowSearchTool) {
        bodyObj.tools = [{ google_search: {} }];
      }
      res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey.trim()
        },
        body: JSON.stringify(bodyObj)
      });
    } else {
      const url = (apiUrl || provDef.url).trim();
      let userContent = userText;
      if (hasImages) {
        userContent = [{ type: 'text', text: userText }];
        for (const img of images) {
          if (img.dataUrl) {
            userContent.push({
              type: 'image_url',
              image_url: { url: img.dataUrl, detail: 'high' }
            });
          }
        }
      }
      const reqBody = {
        model: mdl,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userContent }
        ]
      };
      if (mdl === 'deepseek-flash' && url.includes('api.deepseek.com')) {
        reqBody.thinking = { type: 'disabled' };
        if (allowSearchTool) {
          reqBody.tools = [{ type: 'deepseek_web_search', name: 'deepseek_web_search' }];
        }
      } else if (allowSearchTool && provKey === 'zhipu' && url.includes('bigmodel.cn')) {
        reqBody.tools = [{ type: 'web_search', web_search: { enable: true, search_result: true } }];
      }
      if (!/^(o1|o3|o4|gpt-5|gpt-6)/i.test(mdl)) {
        reqBody.temperature = 0.3;
      }
      res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey.trim()}`
        },
        body: JSON.stringify(reqBody)
      });
    }

    // 若服务端接口不支持联网工具参数（400/422），自动降级关闭工具重试一次，绝不让导入中断
    if (allowSearchTool && (res.status === 400 || res.status === 422)) {
      allowSearchTool = false;
      continue;
    }

    if (res.status === 429 && attempt < maxRetries) {
      await sleep(2500 * (attempt + 1));
      continue;
    }

    if (!res.ok) {
      let errDetail = `HTTP ${res.status}`;
      try {
        const errJson = await res.json();
        errDetail = errJson?.error?.message || errDetail;
      } catch {}
      throw new Error(`AI 接口请求失败（${errDetail}），请检查 API Key、模型是否支持识图或网络`);
    }

    const data = await res.json();
    if (isGemini) {
      return data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
    }
    return data?.choices?.[0]?.message?.content || '';
  }
  return '';
}

/** 单独为任意课程一键生成「名校拓展」期末真题库（支持可选开启官方实时联网搜真题） */
export async function generateUniversityExpandedBank({
  courseName,
  chaptersSummary = '',
  useWebSearch = false,
  aiConfig,
  onProgress
}) {
  if (onProgress) {
    onProgress(
      useWebSearch
        ? `🌐 正在通过官方联网搜索《${courseName}》国内名校公开期末真题...`
        : `正在为《${courseName}》生成国内名校期末真题拓展库...`
    );
  }
  const searchDirective = useWebSearch
    ? '【重要】请先调用联网搜索工具，实际检索国内 985/211 及行业名校（以及中国大学 MOOC / 高校公开期末试卷）关于本课程的真实公开期末考题与高频真题，并在每道题干开头或解析中注明参考来源高校或真题出处！\n'
    : '';
  const userPrompt = `${searchDirective}课程名称：《${courseName || '大学专业课'}》\n${
    chaptersSummary ? `本课程核心章节与知识点参考：\n${chaptersSummary.slice(0, 1800)}\n\n` : ''
  }请围绕本课程核心大纲，生成 12~16 道国内名校高频期末真题与综合拓展题（覆盖单选/多选/填空/判断/大题，仅返回 JSON 数组）。`;

  const out = await callModelOnce({
    systemPrompt: UNIVERSITY_EXPANDED_PROMPT,
    userText: userPrompt,
    aiConfig,
    useWebSearch
  });
  const arr = extractJsonArray(out);
  const expandedCards = [];
  arr.forEach((r, k) => {
    const c = sanitizeAiCard(r, k);
    if (c) {
      c.origin = 'expanded';
      c.originLabel = useWebSearch ? '名校联网真题' : '名校拓展';
      expandedCards.push(c);
    }
  });
  return expandedCards;
}

/**
 * 统一三模式智能导入流水线：
 * - importMode: 'review_doc' | 'courseware' | 'past_exam'
 * - includeExpanded: 默认 false（透明计费，用户显式勾选才生成）
 * - useWebSearch: 默认 false（用户显式勾选才启用官方联网搜真题）
 */
export async function runSmartImportPipeline({
  importMode = 'review_doc',
  rawText = '',
  images = [],
  courseName = '专业课',
  sourceLabel = 'AI 自动导入',
  includeExpanded = false,
  useWebSearch = false,
  aiConfig,
  onProgress
}) {
  const hasText = !!(rawText && rawText.trim().length > 0);
  const hasImages = Array.isArray(images) && images.length > 0;
  if (!hasText && !hasImages) {
    throw new Error('请先选择课件/文档或上传手写笔记/试卷图片');
  }

  const notes = [];
  const flashcards = [];
  const cards = [];
  const report = msg => { if (onProgress) onProgress(msg); };

  // 将图片按每批 2 张分组（原图分辨率高，每批 2 张既保证清晰度又避免单次请求体积超限）
  const imageBatches = [];
  for (let i = 0; i < images.length; i += 2) {
    imageBatches.push(images.slice(i, i + 2));
  }

  const appendExpandedStep = async summaryHint => {
    if (!includeExpanded) return 0;
    try {
      const chapList = [...new Set(cards.map(c => c.chapter).filter(Boolean))].slice(0, 12).join('、');
      const hint = chapList ? `涉及章节：${chapList}\n${(summaryHint || '').slice(0, 1000)}` : (summaryHint || '').slice(0, 1200);
      report(
        useWebSearch
          ? `【名校拓展 · 🌐官方联网搜索】正在为《${courseName}》检索真实名校期末真题...`
          : `【名校拓展】正在为《${courseName}》匹配生成国内名校期末拓展真题...`
      );
      const exp = await generateUniversityExpandedBank({ courseName, chaptersSummary: hint, useWebSearch, aiConfig });
      cards.push(...exp);
      return exp.length;
    } catch {
      return 0;
    }
  };

  // ==================== 模式 B：老师现成题库 / 试卷（直接保留原题 + 补全老师解析） ====================
  if (importMode === 'past_exam') {
    const textChunks = hasText ? splitMaterialIntoChunks(rawText, 2400, 30) : [];
    const totalSteps = textChunks.length + imageBatches.length;
    let step = 0;

    for (let i = 0; i < textChunks.length; i++) {
      step++;
      report(`正在提取试卷文字第 ${step}/${totalSteps} 段原题并补全老师解析（已提取 ${cards.length} 题）...`);
      const text = await callModelOnce({
        systemPrompt: PAST_EXAM_SYSTEM_PROMPT,
        userText: `课程：《${courseName}》\n请严格保留以下试卷/题库原题干和原选项，补全答案、错因与老师解析（仅返回 JSON 数组）：\n\n${textChunks[i]}`,
        aiConfig
      });
      const arr = extractJsonArray(text);
      arr.forEach((r, k) => {
        const c = sanitizeAiCard(r, cards.length + k);
        if (c) cards.push(c);
      });
    }

    for (let b = 0; b < imageBatches.length; b++) {
      step++;
      report(`正在识别试卷照片第 ${step}/${totalSteps} 批原图并提取原题（已提取 ${cards.length} 题）...`);
      const text = await callModelOnce({
        systemPrompt: PAST_EXAM_SYSTEM_PROMPT,
        userText: `课程：《${courseName}》\n请仔细识别照片中的纸质试卷/题库原题，严格保留原题干和选项，补全标准答案、错因和老师解析（仅返回 JSON 数组）。`,
        images: imageBatches[b],
        aiConfig
      });
      const arr = extractJsonArray(text);
      arr.forEach((r, k) => {
        const c = sanitizeAiCard(r, cards.length + k);
        if (c) cards.push(c);
      });
    }

    const expCnt = await appendExpandedStep(rawText);
    report(`完成！共提取 ${cards.length - expCnt} 道原题${expCnt > 0 ? ` + ${expCnt} 道名校拓展题` : ''}。`);
    return { notes, flashcards, cards };
  }

  // ==================== 模式 A：原始课件 PPT / 教材 / 手写笔记（先全量总结 + 全量拆知识卡，再多角度出专项强化题） ====================
  if (importMode === 'courseware') {
    const textChunks = hasText ? splitMaterialIntoChunks(rawText, 2200, 28) : [];
    const summaryParts = [];
    const stage1Total = textChunks.length + imageBatches.length;
    let s1 = 0;

    for (let i = 0; i < textChunks.length; i++) {
      s1++;
      report(`【第1步 · 总结重点】正在提炼课件第 ${s1}/${stage1Total} 讲复习资料与知识卡...`);
      const out = await callModelOnce({
        systemPrompt: COURSEWARE_SUMMARY_PROMPT,
        userText: `课程：《${courseName}》\n请去噪并总结以下原始课件/教材第 ${i + 1}/${textChunks.length} 部分：\n\n${textChunks[i]}`,
        aiConfig
      });
      const obj = extractJsonObject(out);
      const secTitle = obj.sectionTitle || `第 ${i + 1} 部分重点`;
      if (obj.summaryMarkdown) {
        summaryParts.push(`## ${secTitle}\n\n${String(obj.summaryMarkdown).trim()}`);
      }
      if (Array.isArray(obj.flashcards)) {
        obj.flashcards.forEach((fc, k) => {
          const clean = sanitizeFlashcard(fc, flashcards.length + k);
          if (clean) flashcards.push(clean);
        });
      }
    }

    for (let b = 0; b < imageBatches.length; b++) {
      s1++;
      report(`【第1步 · 原图识图】正在识别手写笔记/板书第 ${b + 1}/${imageBatches.length} 批原图并整理重点...`);
      const out = await callModelOnce({
        systemPrompt: COURSEWARE_SUMMARY_PROMPT,
        userText: `课程：《${courseName}》\n请识别照片中的手写笔记、公式与图示，整理为结构清晰的期末复习重点总结与知识卡。`,
        images: imageBatches[b],
        aiConfig
      });
      const obj = extractJsonObject(out);
      const secTitle = obj.sectionTitle || `识图笔记第 ${b + 1} 组`;
      if (obj.summaryMarkdown) {
        summaryParts.push(`## ${secTitle}\n\n${String(obj.summaryMarkdown).trim()}`);
      }
      if (Array.isArray(obj.flashcards)) {
        obj.flashcards.forEach((fc, k) => {
          const clean = sanitizeFlashcard(fc, flashcards.length + k);
          if (clean) flashcards.push(clean);
        });
      }
    }

    const fullSummary = summaryParts.join('\n\n---\n\n').trim();
    if (fullSummary) {
      notes.push({
        id: 'note_' + Date.now().toString(36),
        title: `《${courseName}》AI 总结复习资料`,
        content: fullSummary,
        source: sourceLabel,
        createdAt: Date.now()
      });
    }

    // 第 2 步：围绕全部必背重点多角度一鱼多吃精编四大专项强化题
    const quizSource = fullSummary || rawText;
    const quizChunks = splitMaterialIntoChunks(quizSource, 2000, 28);
    for (let q = 0; q < quizChunks.length; q++) {
      report(`【第2步 · 多角度专项出题】正在基于重点出题第 ${q + 1}/${quizChunks.length} 段（已出 ${cards.length} 题、${flashcards.length} 张知识卡）...`);
      const out = await callModelOnce({
        systemPrompt: QUIZ_SYSTEM_PROMPT,
        userText: `课程名称：《${courseName}》\n以下是已整理好的第 ${q + 1}/${quizChunks.length} 段核心复习总结，请围绕其中所有必背考点，采用“一鱼多吃”方式多角度编纂四大专项强化记忆题（同一重点可同时出多选/填空/判断/论述，仅返回 JSON 数组）：\n\n${quizChunks[q]}`,
        aiConfig
      });
      const arr = extractJsonArray(out);
      arr.forEach((r, k) => {
        const c = sanitizeAiCard(r, cards.length + k);
        if (c) cards.push(c);
      });
    }

    const expCnt = await appendExpandedStep(fullSummary || rawText);
    report(`全部完成！已生成 1 份复习资料、${flashcards.length} 张全量知识卡、${cards.length - expCnt} 道多角度强化题${expCnt > 0 ? ` + ${expCnt} 道名校拓展题` : ''}。`);
    return { notes, flashcards, cards };
  }

  // ==================== 模式 C：已整理好的复习资料（推荐：保存讲义 → 逐段全量拆知识卡 → 围绕考点多角度出专项题） ====================
  if (hasText) {
    notes.push({
      id: 'note_' + Date.now().toString(36),
      title: `《${courseName}》复习重点资料`,
      content: rawText.trim(),
      source: sourceLabel,
      createdAt: Date.now()
    });
  }

  const chunks = hasText ? splitMaterialIntoChunks(rawText, 2000, 36) : [];
  const concurrency = aiConfig?.provider === 'gemini' || aiConfig?.provider === 'zhipu' ? 2 : 3;

  // 第 1 步：逐段 100% 全覆盖原子化拆解所有知识卡（并发提速 + 自动修复 LaTeX JSON + 单段容错）
  let fcDone = 0;
  let fcTotalLive = 0;
  const chunkFlashcardsMap = await runWithConcurrency(chunks, concurrency, async (chunkText, i) => {
    report(`【第1步 · 全量拆知识卡】进度 ${fcDone}/${chunks.length} 段（已拆 ${fcTotalLive} 张）...`);
    const segCards = [];
    try {
      const fcArr = await callModelForJsonArray({
        systemPrompt: FLASHCARD_EXHAUSTIVE_PROMPT,
        userText: `课程：《${courseName}》\n以下是整份复习资料的第 ${i + 1}/${chunks.length} 段，请将该段中【所有】必背定义、1/2/3/4 分点列举、公式、步骤与对比全部拆成独立知识卡，绝不遗漏任何考点（仅返回 JSON 数组，公式反斜杠请双写转义）：\n\n${chunkText}`,
        aiConfig
      });
      fcArr.forEach((f, k) => {
        const clean = sanitizeFlashcard(f, i * 100 + k);
        if (clean) segCards.push(clean);
      });
      fcTotalLive += segCards.length;
    } catch (err) {
      if (/401|402|403|API Key/i.test(String(err?.message || ''))) throw err;
    }
    fcDone++;
    report(`【第1步 · 全量拆知识卡】已完成 ${fcDone}/${chunks.length} 段（已拆 ${fcTotalLive} 张）...`);
    return segCards;
  });
  for (const seg of chunkFlashcardsMap) {
    if (Array.isArray(seg)) flashcards.push(...seg);
  }

  // 第 2 步：围绕每一段的原文与知识卡清单，多角度一鱼多吃生成四大专项强化记忆题（并发提速 + 单段容错）
  let qDone = 0;
  let qTotalLive = 0;
  const chunkQuizResults = await runWithConcurrency(chunks, concurrency, async (chunkText, i) => {
    report(`【第2步 · 多角度专项强化】进度 ${qDone}/${chunks.length} 段（已拆 ${flashcards.length} 卡 · 已出 ${qTotalLive} 题）...`);
    const segFcs = chunkFlashcardsMap[i] || [];
    const fcHint = segFcs.length > 0
      ? `\n\n【本段已拆出的必背知识卡清单（请重点围绕这些考点一鱼多吃多角度出题强化记忆）】：\n${segFcs.map((f, idx) => `${idx + 1}. ${f.front}`).join('\n')}`
      : '';
    const segQuestions = [];
    try {
      const arr = await callModelForJsonArray({
        systemPrompt: QUIZ_SYSTEM_PROMPT,
        userText: `课程名称：《${courseName}》\n以下是第 ${i + 1}/${chunks.length} 段重点复习资料，请按“多维度反复强化记忆”原则编纂单选/多选/填空/判断/论述专项题（同一核心考点可同时出现在多个专项中，仅返回 JSON 数组，公式反斜杠请双写转义）：\n\n${chunkText}${fcHint}`,
        aiConfig
      });
      arr.forEach((r, k) => {
        const c = sanitizeAiCard(r, i * 100 + k);
        if (c) segQuestions.push(c);
      });
      qTotalLive += segQuestions.length;
    } catch (err) {
      if (/401|402|403|API Key/i.test(String(err?.message || ''))) throw err;
    }
    qDone++;
    report(`【第2步 · 多角度专项强化】已完成 ${qDone}/${chunks.length} 段（已拆 ${flashcards.length} 卡 · 已出 ${qTotalLive} 题）...`);
    return segQuestions;
  });
  for (const seg of chunkQuizResults) {
    if (Array.isArray(seg)) cards.push(...seg);
  }

  for (let b = 0; b < imageBatches.length; b++) {
    report(`正在识别附加图片第 ${b + 1}/${imageBatches.length} 批原图并拆解知识卡与考题...`);
    try {
      const fcArr = await callModelForJsonArray({
        systemPrompt: FLASHCARD_EXHAUSTIVE_PROMPT,
        userText: `课程名称：《${courseName}》\n请识别照片中的复习资料，把所有必背概念、公式与分点全部拆解为独立知识卡（仅返回 JSON 数组）。`,
        images: imageBatches[b],
        aiConfig
      });
      fcArr.forEach((f, k) => {
        const clean = sanitizeFlashcard(f, flashcards.length + k);
        if (clean) flashcards.push(clean);
      });
    } catch {
      // ignore image flashcard fallback
    }
    try {
      const arr = await callModelForJsonArray({
        systemPrompt: QUIZ_SYSTEM_PROMPT,
        userText: `课程名称：《${courseName}》\n请识别照片中的复习资料并按“多角度强化记忆”原则编纂高质量专项题（仅返回 JSON 数组）。`,
        images: imageBatches[b],
        aiConfig
      });
      arr.forEach((r, k) => {
        const c = sanitizeAiCard(r, cards.length + k);
        if (c) cards.push(c);
      });
    } catch (err) {
      if (/401|402|403|API Key/i.test(String(err?.message || ''))) throw err;
    }
  }

  const expCnt = await appendExpandedStep(rawText);
  report(`全量精编完成！已保存复习资料、${flashcards.length} 张全覆盖知识卡、${cards.length - expCnt} 道多角度强化题${expCnt > 0 ? ` + ${expCnt} 道名校拓展题` : ''}。`);
  return { notes, flashcards, cards };
}

/**
 * 老课程一键全量补全引擎：直接基于本课程已保存的完整「复习资料」逐段全量重拆知识卡（可选同步补充多角度四大专项题）
 * 内置：LaTeX 公式 JSON 自动修复 + 并发 3 路加速 + 单段自动重试与容错（绝不因某 1 段异常丢弃其余段落！）
 */
export async function rebuildFlashcardsFromExistingNotes({
  courseName = '专业课',
  notesText = '',
  alsoGenerateDrills = false,
  aiConfig,
  onProgress
}) {
  const cleanText = (notesText || '').trim();
  if (!cleanText) {
    throw new Error('本课程还没有保存完整的复习资料，请先导入复习资料后再全量拆卡');
  }
  const chunks = splitMaterialIntoChunks(cleanText, 2000, 36);
  const flashcards = [];
  const cards = [];
  const report = msg => { if (onProgress) onProgress(msg); };
  const concurrency = aiConfig?.provider === 'gemini' || aiConfig?.provider === 'zhipu' ? 2 : 3;

  let fcDone = 0;
  let fcTotalLive = 0;
  let fcFailed = 0;
  let lastFatalErr = null;

  const chunkFlashcardsMap = await runWithConcurrency(chunks, concurrency, async (chunkText, i) => {
    report(`【全量拆知识卡】正在并行拆解（已完成 ${fcDone}/${chunks.length} 段 · 已拆 ${fcTotalLive} 张）...`);
    const segCards = [];
    try {
      const fcArr = await callModelForJsonArray({
        systemPrompt: FLASHCARD_EXHAUSTIVE_PROMPT,
        userText: `课程：《${courseName}》\n以下是本课程完整复习资料的第 ${i + 1}/${chunks.length} 段，请把其中【所有】必背定义、概念、1/2/3/4 分点列举、公式、流程与对比全部拆成独立知识卡，绝不遗漏、不限张数（仅返回 JSON 数组，LaTeX 公式反斜杠请双写转义）：\n\n${chunkText}`,
        aiConfig
      });
      fcArr.forEach((f, k) => {
        const clean = sanitizeFlashcard(f, i * 100 + k);
        if (clean) segCards.push(clean);
      });
      fcTotalLive += segCards.length;
    } catch (err) {
      if (/401|402|403|API Key/i.test(String(err?.message || ''))) throw err;
      fcFailed++;
      lastFatalErr = err;
    }
    fcDone++;
    report(`【全量拆知识卡】已完成 ${fcDone}/${chunks.length} 段（已拆 ${fcTotalLive} 张${fcFailed > 0 ? ` · ${fcFailed} 段跳过` : ''}）...`);
    return segCards;
  });

  for (const seg of chunkFlashcardsMap) {
    if (Array.isArray(seg)) flashcards.push(...seg);
  }

  if (flashcards.length === 0) {
    throw lastFatalErr || new Error('未能拆出有效知识卡，请检查网络或 API Key 后重试');
  }

  if (alsoGenerateDrills) {
    let qDone = 0;
    let qTotalLive = 0;
    let qFailed = 0;
    const chunkQuizResults = await runWithConcurrency(chunks, concurrency, async (chunkText, i) => {
      report(`【多角度强化题】已完成 ${qDone}/${chunks.length} 段（已拆 ${flashcards.length} 卡 · 已出 ${qTotalLive} 题）...`);
      const segFcs = chunkFlashcardsMap[i] || [];
      const fcHint = segFcs.length > 0
        ? `\n\n【本段必背知识卡清单】：\n${segFcs.map((f, idx) => `${idx + 1}. ${f.front}`).join('\n')}`
        : '';
      const segQuestions = [];
      try {
        const arr = await callModelForJsonArray({
          systemPrompt: QUIZ_SYSTEM_PROMPT,
          userText: `课程名称：《${courseName}》\n请围绕第 ${i + 1}/${chunks.length} 段资料与必背考点，采用“一鱼多吃”多角度出齐单选/多选/填空/判断/论述强化题（仅返回 JSON 数组，LaTeX 公式反斜杠请双写转义）：\n\n${chunkText}${fcHint}`,
          aiConfig
        });
        arr.forEach((r, k) => {
          const c = sanitizeAiCard(r, i * 100 + k);
          if (c) segQuestions.push(c);
        });
        qTotalLive += segQuestions.length;
      } catch (err) {
        if (/401|402|403|API Key/i.test(String(err?.message || ''))) throw err;
        qFailed++;
      }
      qDone++;
      report(`【多角度强化题】已完成 ${qDone}/${chunks.length} 段（已拆 ${flashcards.length} 卡 · 已出 ${qTotalLive} 题${qFailed > 0 ? ` · ${qFailed} 段跳过` : ''}）...`);
      return segQuestions;
    });
    for (const seg of chunkQuizResults) {
      if (Array.isArray(seg)) cards.push(...seg);
    }
  }

  report(`补全完成！共全量拆出 ${flashcards.length} 张覆盖全书的知识卡${alsoGenerateDrills ? ` + ${cards.length} 道多角度专项强化题` : ''}。`);
  return { flashcards, cards };
}

/** 兼容旧版直接出题调用 */
export async function generateQuizWithAI({ rawText, courseName, aiConfig, onProgress }) {
  const res = await runSmartImportPipeline({
    importMode: 'review_doc',
    rawText,
    courseName,
    aiConfig,
    onProgress: msg => {
      if (onProgress) onProgress(1, 1, 0, msg);
    }
  });
  return res.cards;
}

/** 🙋 单题/知识卡「追问 AI 老师」多轮答疑接口（复用用户本机配置的模型） */
export async function chatWithAiTutor({ context, history = [], aiConfig }) {
  const { provider, apiUrl, model, apiKey } = aiConfig || {};
  if (!apiKey || !apiKey.trim()) {
    throw new Error('请先在「我的」填写你的 DeepSeek（或其他大模型）API Key 即可使用 AI 老师追问');
  }
  const provKey = provider || 'deepseek';
  const provDef = AI_PROVIDERS[provKey] || AI_PROVIDERS.deepseek;
  const isGemini = provKey === 'gemini' || (apiUrl || '').includes('generativelanguage.googleapis.com');
  const mdl = (model || provDef.model || 'deepseek-flash').trim();

  const ctxLines = [
    `课程：《${context.deckName || '大学专业课'}》`,
    `题目/考点：${context.prompt || ''}`,
    context.options?.length ? `选项：${context.options.map((o, i) => `${String.fromCharCode(65 + i)}. ${o}`).join(' | ')}` : '',
    context.answer ? `标准答案：${Array.isArray(context.answer) ? context.answer.join('；') : context.answer}` : '',
    context.userAnswer ? `学生刚才的作答：${context.userAnswer}` : '',
    context.explain ? `已有解析：${context.explain}` : ''
  ].filter(Boolean).join('\n');

  const sysPrompt = `你是一位耐心、擅长把复杂专业课讲透的大学金牌助教老师。学生正在复习以下题目/知识卡，有地方没听懂向你追问：
${ctxLines}

回答要求：
1. 语言亲切、直击痛点、先给通俗直觉再补严谨原理，每次回复控制在 150~350 字以内，不要长篇大论；
2. 涉及数学公式时规范使用行内 LaTeX \\(...\\) 或块级 $$...$$，便于原生清晰渲染；
3. 重点关键词用 **加粗** 标出。`;

  if (isGemini) {
    const baseTpl = (apiUrl || AI_PROVIDERS.gemini.url).trim();
    const endpoint = baseTpl.replace('{model}', encodeURIComponent(mdl));
    const contents = history.map(m => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }]
    }));
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey.trim() },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: sysPrompt }] },
        contents
      })
    });
    if (!res.ok) throw new Error(`AI 老师请求失败 (HTTP ${res.status})`);
    const data = await res.json();
    return data?.candidates?.[0]?.content?.parts?.[0]?.text || '老师暂时没想好，请重试一下～';
  }

  const url = (apiUrl || provDef.url).trim();
  const reqBody = {
    model: mdl,
    messages: [
      { role: 'system', content: sysPrompt },
      ...history.map(m => ({ role: m.role, content: m.content }))
    ]
  };
  if (mdl === 'deepseek-flash' && url.includes('api.deepseek.com')) {
    reqBody.thinking = { type: 'disabled' };
  }
  if (!/^(o1|o3|o4|gpt-5|gpt-6)/i.test(mdl)) {
    reqBody.temperature = 0.4;
  }
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey.trim()}` },
    body: JSON.stringify(reqBody)
  });
  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try { const j = await res.json(); detail = j?.error?.message || detail; } catch {}
    throw new Error(`AI 老师请求失败（${detail}）`);
  }
  const data = await res.json();
  return data?.choices?.[0]?.message?.content || '老师暂时没回复，请重试～';
}
