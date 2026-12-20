/**
 * 智能复习资料解析引擎（100% 本地免费，零 API 费用）
 * 支持输入：Word (.docx)、PDF (.pdf)、TXT / Markdown / 粘贴文本
 * 支持题型：choice（选择）、cloze（填空）、judge（判断）、essay（分析/论述）
 */

function genId() {
  return 'c_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
}

/** 从 Word (.docx) 读取为带标题与加粗标记的规范文本 */
export async function extractTextFromDocx(file) {
  if (!window.mammoth) {
    throw new Error('Word 解析组件未加载，请刷新页面重试');
  }
  const arrayBuffer = await file.arrayBuffer();
  const result = await window.mammoth.convertToHtml({ arrayBuffer });
  const html = result.value || '';

  const container = document.createElement('div');
  container.innerHTML = html;

  const lines = [];
  const walkBlock = el => {
    const tag = el.tagName?.toLowerCase();
    if (!tag) return;

    if (['h1', 'h2', 'h3', 'h4'].includes(tag)) {
      const txt = el.textContent.trim();
      if (txt) lines.push(`## ${txt}`);
      return;
    }

    if (tag === 'p' || tag === 'li') {
      const md = inlineToMarkdown(el).replace(/\s+/g, ' ').trim();
      if (md) lines.push(tag === 'li' ? `- ${md}` : md);
      return;
    }

    if (tag === 'tr') {
      const cells = Array.from(el.querySelectorAll('td, th'))
        .map(c => inlineToMarkdown(c).replace(/\s+/g, ' ').trim())
        .filter(Boolean);
      if (cells.length >= 2) {
        lines.push(`${cells[0]}：${cells.slice(1).join(' | ')}`);
      } else if (cells.length === 1) {
        lines.push(cells[0]);
      }
      return;
    }

    for (const child of el.children) {
      walkBlock(child);
    }
  };

  for (const child of container.children) {
    walkBlock(child);
  }
  return lines.join('\n');
}

function inlineToMarkdown(node) {
  let out = '';
  for (const child of node.childNodes) {
    if (child.nodeType === Node.TEXT_NODE) {
      out += child.textContent;
    } else if (child.nodeType === Node.ELEMENT_NODE) {
      const tag = child.tagName.toLowerCase();
      const inner = inlineToMarkdown(child);
      if ((tag === 'strong' || tag === 'b') && inner.trim().length > 0 && inner.trim().length <= 40) {
        out += `**${inner.trim()}**`;
      } else if (tag === 'br') {
        out += '\n';
      } else {
        out += inner;
      }
    }
  }
  return out;
}

/** 从 PDF (.pdf) 逐页提取文本并重组自然行 */
export async function extractTextFromPdf(file) {
  if (!window.pdfjsLib) {
    throw new Error('PDF 解析组件未加载，请刷新页面重试');
  }
  window.pdfjsLib.GlobalWorkerOptions.workerSrc = './lib/pdf.worker.min.js';

  const arrayBuffer = await file.arrayBuffer();
  const pdf = await window.pdfjsLib.getDocument({ data: arrayBuffer }).promise;
  const allLines = [];

  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
    const page = await pdf.getPage(pageNum);
    const content = await page.getTextContent();
    const rows = [];

    for (const item of content.items) {
      const str = (item.str || '').trim();
      if (!str) continue;
      const y = Math.round(item.transform[5] / 4) * 4;
      let row = rows.find(r => Math.abs(r.y - y) <= 4);
      if (!row) {
        row = { y, parts: [] };
        rows.push(row);
      }
      row.parts.push({ x: item.transform[4], str });
    }

    rows.sort((a, b) => b.y - a.y);
    for (const r of rows) {
      r.parts.sort((a, b) => a.x - b.x);
      const line = r.parts
        .map(p => p.str)
        .join(' ')
        .replace(/([\u4e00-\u9fa5])\s+([\u4e00-\u9fa5])/g, '$1$2')
        .replace(/\s+([，。：；？！、）】])/g, '$1')
        .trim();
      if (line && !/^-?\s*\d+\s*-?$/.test(line)) {
        allLines.push(line);
      }
    }
  }

  return allLines.join('\n');
}

function extractBoldAndClean(text) {
  const keywords = [];
  const clean = text
    .replace(/\{\{([^}]+)\}\}/g, (_, k) => {
      if (k.trim()) keywords.push(k.trim());
      return k.trim();
    })
    .replace(/\*\*([^*]+)\*\*/g, (_, k) => {
      if (k.trim()) keywords.push(k.trim());
      return k.trim();
    });
  return { clean: clean.trim(), keywords };
}

function pickClozeTarget(question, answer, explicitKeywords = []) {
  for (const kw of explicitKeywords) {
    if (kw.length >= 2 && kw.length <= 24 && answer.includes(kw)) {
      return kw;
    }
  }
  const quoted = answer.match(/[「“《]([^」”》]{2,18})[」”》]/);
  if (quoted) return quoted[1];

  const engWord = question.match(/\b([A-Za-z][A-Za-z-]{2,22})\b/);
  if (engWord && question.length <= 36) return engWord[1];

  const ansEng = answer.match(/\b([A-Za-z][A-Za-z-]{3,22})\b/);
  if (ansEng) return ansEng[1];

  const firstClause = answer.split(/[，。；;,]/)[0].trim();
  if (firstClause.length >= 2 && firstClause.length <= 16) return firstClause;
  return '';
}

function parseJudgeAnswer(str) {
  const s = (str || '').trim().toLowerCase();
  if (/^(对|正确|true|t|√|yes|是)/.test(s)) return true;
  if (/^(错|错误|false|f|×|no|否)/.test(s)) return false;
  return null;
}

/**
 * 核心解析函数：将复习文本解析为碎片卡片数组
 * type: 'choice' | 'cloze' | 'judge' | 'essay'
 */
export function parseStudyMaterial(rawText) {
  const text = (rawText || '').replace(/\r\n/g, '\n').trim();
  if (!text) return [];

  const cards = [];
  const lines = text.split('\n');
  let currentChapter = '核心重点';

  let i = 0;
  while (i < lines.length) {
    const line = lines[i].trim();
    if (!line) { i++; continue; }

    // 1. 章节标题
    const mdHeading = line.match(/^#{1,4}\s+(.+)/);
    const cnChapter = line.match(/^(第[一二三四五六七八九十\d]+[章节讲单元]|[一二三四五六七八九十]+、)\s*(.{1,30})$/);
    if (mdHeading) {
      currentChapter = extractBoldAndClean(mdHeading[1]).clean.slice(0, 28);
      i++;
      continue;
    }
    if (cnChapter && !line.includes('：') && !line.includes(':')) {
      currentChapter = extractBoldAndClean(line).clean.slice(0, 28);
      i++;
      continue;
    }

    // 2. 显式标签题块：[选择] / [填空] / [判断] / [分析] / [论述] / [大题]
    const tagMatch = line.match(/^[\[【](选择|单选|填空|判断|是非|分析|论述|大题|简答|问答)[\]】]\s*(.+)/);
    if (tagMatch) {
      const kindLabel = tagMatch[1];
      let promptRaw = tagMatch[2];
      const opts = [];
      let answerRaw = '';
      let explainRaw = '';
      i++;

      while (i < lines.length) {
        const next = lines[i].trim();
        if (!next) { i++; break; }
        if (/^[\[【](选择|单选|填空|判断|是非|分析|论述|大题|简答|问答)[\]】]/.test(next) || /^#{1,4}\s+/.test(next)) break;

        const optM = next.match(/^[A-D][.、．\s]\s*(.+)/i);
        const ansM = next.match(/^(?:答案|答|参考答案|正确答案|A)[:：]\s*(.+)/i);
        const expM = next.match(/^(?:解析|说明|提示|考点)[:：]\s*(.+)/i);

        if (optM) {
          opts.push(extractBoldAndClean(optM[1]).clean);
        } else if (ansM) {
          answerRaw = ansM[1].trim();
        } else if (expM) {
          explainRaw = expM[1].trim();
        } else if (!answerRaw && opts.length === 0) {
          promptRaw += '\n' + next;
        } else if (answerRaw) {
          answerRaw += '\n' + next;
        }
        i++;
      }

      const pParsed = extractBoldAndClean(promptRaw);
      const aParsed = extractBoldAndClean(answerRaw);

      if (kindLabel === '选择' || kindLabel === '单选') {
        let resolvedAns = aParsed.clean;
        const letterM = resolvedAns.match(/^([A-D])$/i);
        if (letterM && opts.length > 0) {
          const idx = letterM[1].toUpperCase().charCodeAt(0) - 65;
          if (opts[idx]) resolvedAns = opts[idx];
        }
        if (pParsed.clean && resolvedAns) {
          cards.push({
            id: genId(),
            chapter: currentChapter,
            type: 'choice',
            prompt: pParsed.clean,
            answer: resolvedAns,
            options: opts.length >= 2 ? opts : null,
            judgeAnswer: null,
            explain: explainRaw,
            clozeTarget: resolvedAns.length <= 20 ? resolvedAns : '',
            keywords: [...pParsed.keywords, ...aParsed.keywords]
          });
        }
      } else if (kindLabel === '判断' || kindLabel === '是非') {
        const boolAns = parseJudgeAnswer(aParsed.clean);
        if (pParsed.clean && boolAns !== null) {
          cards.push({
            id: genId(),
            chapter: currentChapter,
            type: 'judge',
            prompt: pParsed.clean,
            answer: boolAns ? '正确' : '错误',
            options: null,
            judgeAnswer: boolAns,
            explain: explainRaw || (aParsed.clean.length > 2 ? aParsed.clean : ''),
            clozeTarget: pParsed.keywords[0] || '',
            keywords: pParsed.keywords
          });
        }
      } else if (kindLabel === '填空') {
        const blankAns = aParsed.clean || pParsed.keywords[0] || '';
        if (pParsed.clean && blankAns) {
          cards.push({
            id: genId(),
            chapter: currentChapter,
            type: 'cloze',
            prompt: pParsed.clean,
            answer: blankAns,
            options: null,
            judgeAnswer: null,
            explain: explainRaw,
            clozeTarget: blankAns,
            keywords: [blankAns, ...pParsed.keywords]
          });
        }
      } else {
        if (pParsed.clean && aParsed.clean) {
          cards.push({
            id: genId(),
            chapter: currentChapter,
            type: 'essay',
            prompt: pParsed.clean,
            answer: aParsed.clean,
            options: null,
            judgeAnswer: null,
            explain: explainRaw,
            clozeTarget: pickClozeTarget(pParsed.clean, aParsed.clean, aParsed.keywords),
            keywords: aParsed.keywords
          });
        }
      }
      continue;
    }

    // 3. 问答对：问：xxx / 答：xxx
    const qaMatch = line.match(/^(?:问|问题|Q|题目)[:：]\s*(.+)/i);
    if (qaMatch) {
      const qParsed = extractBoldAndClean(qaMatch[1]);
      const ansLines = [];
      const opts = [];
      let exp = '';
      i++;
      while (i < lines.length) {
        const next = lines[i].trim();
        if (!next) { i++; break; }
        if (/^(?:问|问题|Q|题目)[:：]/i.test(next) || /^#{1,4}\s+/.test(next)) break;
        const optM = next.match(/^[A-D][.、．\s]\s*(.+)/i);
        const ansM = next.match(/^(?:答|答案|参考答案|A)[:：]\s*(.+)/i);
        const expM = next.match(/^(?:解析|说明)[:：]\s*(.+)/i);
        if (optM) opts.push(extractBoldAndClean(optM[1]).clean);
        else if (ansM) ansLines.push(ansM[1]);
        else if (expM) exp = expM[1];
        else ansLines.push(next);
        i++;
      }
      const aParsed = extractBoldAndClean(ansLines.join('\n'));
      if (qParsed.clean && aParsed.clean) {
        let finalAns = aParsed.clean;
        const letterM = finalAns.match(/^([A-D])$/i);
        if (letterM && opts.length > 0) {
          const idx = letterM[1].toUpperCase().charCodeAt(0) - 65;
          if (opts[idx]) finalAns = opts[idx];
        }
        const boolAns = opts.length === 0 ? parseJudgeAnswer(finalAns) : null;
        const type = boolAns !== null ? 'judge' : opts.length >= 2 ? 'choice' : finalAns.length > 38 ? 'essay' : 'choice';
        cards.push({
          id: genId(),
          chapter: currentChapter,
          type,
          prompt: qParsed.clean,
          answer: boolAns !== null ? (boolAns ? '正确' : '错误') : finalAns,
          options: opts.length >= 2 ? opts : null,
          judgeAnswer: boolAns,
          explain: exp,
          clozeTarget: pickClozeTarget(qParsed.clean, finalAns, aParsed.keywords),
          keywords: aParsed.keywords
        });
      }
      continue;
    }

    // 4. 通用重点条目（去掉序号/列表符号）
    const stripped = line.replace(/^(?:[-•●▪*]|\d+[.、)）]|[（(]\d+[)）])\s*/, '').trim();

    // 4a. 「概念：解释」或「术语 - 释义」
    const kvMatch = stripped.match(/^([^：:\t—–-]{1,42}?)\s*(?:[：:\t]|—+|–|\s-\s)\s*(.{2,})$/);
    if (kvMatch) {
      const termParsed = extractBoldAndClean(kvMatch[1]);
      const defParsed = extractBoldAndClean(kvMatch[2]);
      const term = termParsed.clean;
      const def = defParsed.clean;

      if (term.length >= 1 && def.length >= 2) {
        let extraDef = def;
        const extraKw = [...defParsed.keywords];
        let j = i + 1;
        while (j < lines.length && extraDef.length < 280) {
          const nxt = lines[j].trim();
          if (!nxt || /^#{1,4}\s+/.test(nxt) || /^[\[【]/.test(nxt)) break;
          const nxtStripped = nxt.replace(/^(?:[-•●▪*]|\d+[.、)）]|[（(]\d+[)）])\s*/, '').trim();
          if (/^[^：:\t—–-]{1,36}\s*(?:[：:\t]|—+|–|\s-\s)\s*.{2,}$/.test(nxtStripped)) break;
          if (/^(第[一二三四五六七八九十\d]+[章节]|[一二三四五六七八九十]+、)/.test(nxt)) break;
          if (j - i <= 2 && /^[（(①②③④]/.test(nxt)) {
            const p = extractBoldAndClean(nxt);
            extraDef += '\n' + p.clean;
            extraKw.push(...p.keywords);
            j++;
          } else {
            break;
          }
        }
        i = j;

        const clozeTarget = pickClozeTarget(term, extraDef, extraKw);
        let type = 'choice';
        if (extraDef.length >= 52 || extraDef.includes('\n')) type = 'essay';
        else if (extraKw.length > 0 && extraDef.length >= 16) type = 'cloze';

        cards.push({
          id: genId(),
          chapter: currentChapter,
          type,
          prompt: term,
          answer: extraDef,
          options: null,
          judgeAnswer: null,
          explain: '',
          clozeTarget,
          keywords: extraKw
        });
        continue;
      }
    }

    // 4b. 含 {{挖空}} 或 **加粗重点词** 的独立句
    if (stripped.includes('{{') || stripped.includes('**')) {
      const parsed = extractBoldAndClean(stripped);
      if (parsed.clean.length >= 8 && parsed.keywords.length > 0) {
        cards.push({
          id: genId(),
          chapter: currentChapter,
          type: 'cloze',
          prompt: parsed.clean,
          answer: parsed.keywords[0],
          options: null,
          judgeAnswer: null,
          explain: parsed.clean,
          clozeTarget: parsed.keywords[0],
          keywords: parsed.keywords
        });
        i++;
        continue;
      }
    }

    // 4c. 较长独立段落转为分析/论述卡
    if (stripped.length >= 24) {
      const parsed = extractBoldAndClean(stripped);
      const shortTitle = `${currentChapter} · 重点分析与论述`;
      cards.push({
        id: genId(),
        chapter: currentChapter,
        type: 'essay',
        prompt: shortTitle,
        answer: parsed.clean,
        options: null,
        judgeAnswer: null,
        explain: '',
        clozeTarget: pickClozeTarget(shortTitle, parsed.clean, parsed.keywords),
        keywords: parsed.keywords
      });
    }

    i++;
  }

  const seen = new Set();
  return cards.filter(c => {
    const key = `${c.prompt}__${c.answer}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** 为选择题构造四选一选项（严格只从同一课程抽取干扰项） */
export function buildChoiceOptions(card, sameCourseCards) {
  if (card.options && card.options.length >= 2) {
    const unique = Array.from(new Set(card.options));
    if (!unique.includes(card.answer)) unique.unshift(card.answer);
    return shuffle(unique.slice(0, 4));
  }

  const correctText = truncateOption(card.answer);
  const candidates = sameCourseCards
    .filter(c => c.id !== card.id && c.type !== 'judge' && c.answer && truncateOption(c.answer) !== correctText)
    .map(c => truncateOption(c.answer));

  const uniqueDistractors = shuffle(Array.from(new Set(candidates))).slice(0, 3);
  while (uniqueDistractors.length < 3) {
    const fallbackPool = ['以上表述均不准确', '与该概念定义恰好相反', '该原理仅适用于特殊例外', '不属于本章节核心结论'];
    const pick = fallbackPool[uniqueDistractors.length];
    if (!uniqueDistractors.includes(pick) && pick !== correctText) {
      uniqueDistractors.push(pick);
    } else {
      break;
    }
  }
  return shuffle([correctText, ...uniqueDistractors]);
}

/**
 * 为判断题构造题干与对错答案（严格基于同一门课程）
 * - 如果卡片本身就是显式判断题（judgeAnswer !== null），直接用原题与原答案；
 * - 如果是普通知识点卡片，50% 生成正确陈述，50% 用同科另一条卡片的解释构造「偷梁换柱」错误陈述！
 */
export function buildJudgeItem(card, sameCourseCards) {
  if (card.judgeAnswer === true || card.judgeAnswer === false) {
    return {
      statement: card.prompt.replace(/\{\{([^}]+)\}\}/g, '$1'),
      isTrue: card.judgeAnswer,
      correction: card.explain || (card.judgeAnswer ? '该表述正确。' : '该表述有误，请牢记正确原理。')
    };
  }

  // 从同课程其他非判断卡片中挑一个作为可能的偷梁换柱项
  const others = sameCourseCards.filter(
    c => c.id !== card.id && c.type !== 'judge' && c.answer && truncateOption(c.answer) !== truncateOption(card.answer)
  );
  const makeFalse = others.length > 0 && Math.random() < 0.5;

  const cleanPrompt = card.prompt.replace(/\{\{([^}]+)\}\}/g, '$1');
  if (!makeFalse) {
    return {
      statement: `关于「${cleanPrompt}」：${truncateOption(card.answer, 75)}`,
      isTrue: true,
      correction: `该表述正确。完整要点：${card.answer}`
    };
  }

  const fake = others[Math.floor(Math.random() * others.length)];
  return {
    statement: `关于「${cleanPrompt}」：${truncateOption(fake.answer, 75)}`,
    isTrue: false,
    correction: `错误！上面实际是「${fake.prompt}」的描述。\n「${cleanPrompt}」的正确要点是：${card.answer}`
  };
}

export function truncateOption(str, maxLen = 46) {
  const s = (str || '').replace(/\n+/g, ' ').trim();
  return s.length > maxLen ? s.slice(0, maxLen - 1) + '…' : s;
}

function shuffle(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/** 内置给用户的「AI 整理复习资料专用提示词」 */
export const AI_EXPORT_PROMPT = `请帮我把上面这份课程资料整理成适合手机刷题的极简重点文档（输出为 Word 或纯文本即可，不要废话）：
1. 按章节用「## 章节名」分段；
2. 概念/术语/公式请写成「概念名：核心解释」，并用 **加粗** 标出最关键的 1 个填空词；
3. 选择题请按以下格式输出：
[选择] 题干内容
A. 选项一
B. 选项二
C. 选项三
D. 选项四
答案：A
解析：一句话说明
4. 判断题请按以下格式输出：
[判断] 陈述句内容
答案：正确（或：错误）
解析：一句话说明原因
5. 分析题/论述题请按以下格式输出：
[论述] 题目问题
答案：分点列出核心采分点，关键词用 **加粗** 标出`;
