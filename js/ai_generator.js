/**
 * 方案二：AI 全自动出题引擎（默认 DeepSeek，兼容智谱/硅基流动/任意 OpenAI 格式接口）
 * 1. 将 Word/PDF 提取的长文本按章节与段落切分为合理块；
 * 2. 调用用户自己配置在手机本地的 API Key，让大模型像大学专业课老师一样精编：
 *    单选(choice)、多选(multi)、填空(cloze)、判断改错(judge)、分析论述(essay)；
 * 3. 自动附带同类专业干扰项、逐项错因诊断 (optionReasons) 与原理解析 (explain)。
 */

export const AI_PROVIDERS = {
  gemini: {
    name: 'Google Gemini（推荐 · 官方免费额度）',
    protocol: 'gemini',
    url: 'https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent',
    model: 'gemini-2.5-flash',
    hint: '填入在 aistudio.google.com 获取的 Gemini API Key（AIza 开头）'
  },
  deepseek: {
    name: 'DeepSeek（官方）',
    protocol: 'openai',
    url: 'https://api.deepseek.com/chat/completions',
    model: 'deepseek-chat',
    hint: '填入在 platform.deepseek.com 获取的 API Key（sk- 开头）'
  },
  zhipu: {
    name: '智谱清言（GLM-4-Flash 免费）',
    protocol: 'openai',
    url: 'https://open.bigmodel.cn/api/paas/v4/chat/completions',
    model: 'glm-4-flash',
    hint: '智谱开放平台 glm-4-flash 免费，无需代理直连'
  },
  siliconflow: {
    name: '硅基流动（国内直连多模型）',
    protocol: 'openai',
    url: 'https://api.siliconflow.cn/v1/chat/completions',
    model: 'deepseek-ai/DeepSeek-V3',
    hint: '支持硅基流动 API Key，国内直连稳定'
  },
  custom: {
    name: '自定义 OpenAI 兼容接口',
    protocol: 'openai',
    url: '',
    model: '',
    hint: '支持任意兼容 /v1/chat/completions 的接口或反代地址'
  }
};

const SYSTEM_PROMPT = `你是一位严谨的大学专业课期末命题老师。请仔细阅读用户提供的课程复习资料片段，将其精编为高质量的碎片化刷题题库，严格输出纯 JSON 数组（不要输出任何额外解释文字或 Markdown 之外的内容）。

【严格命题规范】
1. 严禁把页码、目录、标题编号、半截公式当成选项！所有干扰项必须是该学科内专业、合理、有迷惑性的同类概念或常见错误认知。
2. 根据资料内容灵活出齐以下 5 种题型（每段约出 4~8 题，宁缺毋滥）：
   - "choice"（单选题）：4 个完整选项，answer 为正确选项完整文字，optionReasons 为对象（键为3个错误选项文字，值为一句话说明该项错在哪）。
   - "multi"（多选题，特别适合“三大方程/四大特征/五种方法/六点提升”等并列考点）：4~5 个选项，answer 为正确选项字符串数组（至少2项），optionReasons 解释干扰项为何错。
   - "cloze"（填空题，适合核心定义/专有名词/关键公式）：prompt 中用 {{关键词}} 标出唯一挖空词，answer 和 clozeTarget 均填该关键词。
   - "judge"（判断改错题）：prompt 为一句带【判断改错】的清晰陈述句（可设计常见易错陷阱），judgeAnswer 为布尔值 true 或 false，answer 填 "正确" 或 "错误"，explain 写清【对在哪/错在哪与改错说明】。
   - "essay"（分析/论述/计算大题）：适合流程步骤、对比分析、计算例题，answer 分点给出踩分答案，keywords 为 3~5 个核心踩分关键词数组。
3. 每道题必须包含：chapter（所属章节）、type、prompt、answer、explain（老师口吻讲清底层原理与记忆点）。

【JSON 输出格式示例】
[
  {
    "chapter": "3.3 SAR 目标空间定位",
    "type": "multi",
    "prompt": "【多选题】SAR 目标空间定位（R-D 模型）由哪三大核心方程组构成？",
    "options": ["斜距方程", "多普勒方程", "地球椭球方程", "共线条件方程"],
    "answer": ["斜距方程", "多普勒方程", "地球椭球方程"],
    "optionReasons": {"共线条件方程": "共线条件方程属于光学摄影测量模型，不属于 SAR 定位方程。"},
    "explain": "R-D 模型由斜距、多普勒、椭球三大方程联合求解目标三维地理坐标。"
  }
]`;

/** 将长复习文档按段落/标题智能分块（单块约 2200 字，最多 12 块防单次超长耗时） */
export function splitMaterialIntoChunks(rawText, maxChars = 2200, maxChunks = 12) {
  const lines = (rawText || '').replace(/\r\n/g, '\n').split('\n');
  const chunks = [];
  let buf = '';

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    // 遇到明显章节标题且当前块已有足够内容时优先切块，保证语义完整
    const isHeading = /^(#{1,4}\s+|第[一二三四五六七八九十\d]+[章节讲]|[一二三四五六七八九十]+、)/.test(trimmed);
    if ((buf.length + trimmed.length > maxChars) || (isHeading && buf.length > 900)) {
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

/** 稳健提取大模型返回的 JSON 数组 */
function extractJsonArray(content) {
  let text = (content || '').trim();
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) text = fence[1].trim();
  const start = text.indexOf('[');
  const end = text.lastIndexOf(']');
  if (start === -1 || end === -1 || end <= start) {
    throw new Error('模型未返回有效 JSON 题库数组');
  }
  const sliced = text.slice(start, end + 1).replace(/,\s*([}\]])/g, '$1');
  const parsed = JSON.parse(sliced);
  if (!Array.isArray(parsed)) throw new Error('解析结果不是数组');
  return parsed;
}

/** 清洗并校验 AI 生成的每道题目，确保绝对没有残缺/乱拼题 */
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

/**
 * 调用 Google Gemini 原生 REST 接口 或 OpenAI 兼容接口，分段自动精编整份资料
 */
export async function generateQuizWithAI({ rawText, courseName, aiConfig, onProgress }) {
  const { provider, apiUrl, model, apiKey } = aiConfig || {};
  if (!apiKey || !apiKey.trim()) {
    throw new Error('请先填写你的 Google Gemini（或其他大模型）API Key');
  }
  const provKey = provider || 'gemini';
  const provDef = AI_PROVIDERS[provKey] || AI_PROVIDERS.gemini;
  const isGemini = provKey === 'gemini' || (apiUrl || '').includes('generativelanguage.googleapis.com');
  const mdl = (model || provDef.model || 'gemini-2.5-flash').trim();

  const chunks = splitMaterialIntoChunks(rawText);
  if (chunks.length === 0) {
    throw new Error('未提取到有效文字内容（请检查 PDF 是否为纯图片扫描件）');
  }

  const allCards = [];
  for (let i = 0; i < chunks.length; i++) {
    if (onProgress) onProgress(i + 1, chunks.length, allCards.length);
    const userPrompt = `课程名称：《${courseName || '专业课'}》\n以下是第 ${i + 1}/${chunks.length} 段重点复习资料，请按规范精编高质量考题（仅返回 JSON 数组）：\n\n${chunks[i]}`;

    let text = '';
    if (isGemini) {
      const baseTpl = (apiUrl || AI_PROVIDERS.gemini.url).trim();
      const endpoint = baseTpl.replace('{model}', encodeURIComponent(mdl));
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey.trim()
        },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
          contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
          generationConfig: {
            temperature: 0.3,
            responseMimeType: 'application/json'
          }
        })
      });

      if (!res.ok) {
        let errDetail = `HTTP ${res.status}`;
        try {
          const errJson = await res.json();
          errDetail = errJson?.error?.message || errDetail;
        } catch {}
        throw new Error(`Gemini 接口请求失败（${errDetail}），请检查 API Key 或网络`);
      }

      const data = await res.json();
      text = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
    } else {
      const url = (apiUrl || provDef.url).trim();
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey.trim()}`
        },
        body: JSON.stringify({
          model: mdl,
          temperature: 0.3,
          messages: [
            { role: 'system', content: SYSTEM_PROMPT },
            { role: 'user', content: userPrompt }
          ]
        })
      });

      if (!res.ok) {
        let errDetail = `HTTP ${res.status}`;
        try {
          const errJson = await res.json();
          errDetail = errJson?.error?.message || errDetail;
        } catch {}
        throw new Error(`AI 接口请求失败（${errDetail}），请检查 API Key 或网络`);
      }

      const data = await res.json();
      text = data?.choices?.[0]?.message?.content || '';
    }

    const rawArr = extractJsonArray(text);
    for (let k = 0; k < rawArr.length; k++) {
      const card = sanitizeAiCard(rawArr[k], allCards.length + k);
      if (card) allCards.push(card);
    }
  }

  if (onProgress) onProgress(chunks.length, chunks.length, allCards.length);
  return allCards;
}
