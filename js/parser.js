/**
 * 复习资料提取 & 标准规范试题解析引擎
 * - extractTextFromDocx / extractTextFromPdf：供方案二（AI 全自动出题）本地提取文档文字
 * - parseStudyMaterial：供方案一（零费用手动法）严格解析 AI 生成的 [单选]/[多选]/[填空]/[判断]/[论述] 标准题块
 *   彻底杜绝以前那种把页码/半截公式乱拼成选项的垃圾切分！
 */

function genId() {
  return 'c_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
}

/** 本地提取 Word (.docx) 文本（保留标题与加粗关键词） */
export async function extractTextFromDocx(file) {
  if (!window.mammoth) {
    throw new Error('Word 解析组件未就绪，请重新打开应用');
  }
  const arrayBuffer = await file.arrayBuffer();
  const result = await window.mammoth.convertToHtml({ arrayBuffer });
  const container = document.createElement('div');
  container.innerHTML = result.value || '';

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
      if (cells.length >= 2) lines.push(`${cells[0]}：${cells.slice(1).join(' | ')}`);
      else if (cells.length === 1) lines.push(cells[0]);
      return;
    }
    for (const child of el.children) walkBlock(child);
  };
  for (const child of container.children) walkBlock(child);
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

/** 本地提取 PDF (.pdf) 逐页文字 */
export async function extractTextFromPdf(file) {
  if (!window.pdfjsLib) {
    throw new Error('PDF 解析组件未就绪，请重新打开应用');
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
      if (!row) { row = { y, parts: [] }; rows.push(row); }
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
      if (line && !/^-?\s*\d+\s*-?$/.test(line)) allLines.push(line);
    }
  }
  return allLines.join('\n');
}

function extractBoldAndClean(text) {
  const keywords = [];
  const clean = (text || '')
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

function parseJudgeAnswer(str) {
  const s = (str || '').trim().toLowerCase();
  if (/^(对|正确|true|t|√|yes|是)/.test(s)) return true;
  if (/^(错|错误|false|f|×|no|否)/.test(s)) return false;
  return null;
}

/**
 * 方案一专用：严格解析标准规范题块（[单选]/[选择]/[多选]/[填空]/[判断]/[论述]/[分析]/[简答]/[大题]）
 * 绝不把散乱笔记或页码硬切成假选择题！
 */
export function parseStudyMaterial(rawText) {
  const text = (rawText || '').replace(/\r\n/g, '\n').trim();
  if (!text) return [];

  // 如果用户直接粘贴了 JSON 数组，也能无缝识别！
  if (text.startsWith('[') && text.endsWith(']')) {
    try {
      const arr = JSON.parse(text);
      if (Array.isArray(arr)) return arr;
    } catch {
      // fall through to text block parser
    }
  }

  const cards = [];
  const lines = text.split('\n');
  let currentChapter = '核心重点';

  let i = 0;
  while (i < lines.length) {
    const line = lines[i].trim();
    if (!line) { i++; continue; }

    // 章节标题
    const mdHeading = line.match(/^#{1,4}\s+(.+)/);
    if (mdHeading) {
      currentChapter = extractBoldAndClean(mdHeading[1]).clean.slice(0, 30);
      i++;
      continue;
    }

    // 标准题型标签
    const tagMatch = line.match(/^[\[【](单选|选择|多选|多项选择|填空|判断|判断改错|是非|分析|论述|大题|简答|计算)[\]】]\s*(.+)/);
    if (!tagMatch) {
      i++;
      continue;
    }

    const kindLabel = tagMatch[1];
    let promptRaw = tagMatch[2];
    const opts = [];
    let answerRaw = '';
    let explainRaw = '';
    const optionReasons = {};
    i++;

    while (i < lines.length) {
      const next = lines[i].trim();
      if (!next) { i++; break; }
      if (/^[\[【](单选|选择|多选|多项选择|填空|判断|判断改错|是非|分析|论述|大题|简答|计算)[\]】]/.test(next) || /^#{1,4}\s+/.test(next)) break;

      const optM = next.match(/^([A-E])[.、．\s]\s*(.+)/i);
      const ansM = next.match(/^(?:答案|答|参考答案|正确答案)[:：]\s*(.+)/i);
      const expM = next.match(/^(?:解析|说明|原理解析|考点|改错)[:：]\s*(.+)/i);
      const errM = next.match(/^(?:错因|排错|干扰项)[:：]\s*(.+)/i);

      if (optM) {
        opts.push({ letter: optM[1].toUpperCase(), text: extractBoldAndClean(optM[2]).clean });
      } else if (ansM) {
        answerRaw = ansM[1].trim();
      } else if (expM) {
        explainRaw = explainRaw ? `${explainRaw}\n${expM[1].trim()}` : expM[1].trim();
      } else if (errM) {
        // 尝试按 A/B/C/D 分号拆分逐项错因，如 "A错在...；C错在..."
        errM[1].split(/[；;]/).forEach(seg => {
          const m = seg.trim().match(/^([A-E])(?:项|选项)?(?:错在|错误原因|[:：])?\s*(.+)/i);
          if (m) {
            const targetOpt = opts.find(o => o.letter === m[1].toUpperCase());
            if (targetOpt) optionReasons[targetOpt.text] = m[2].trim();
          }
        });
        if (Object.keys(optionReasons).length === 0) {
          explainRaw = explainRaw ? `${explainRaw}\n${errM[1].trim()}` : errM[1].trim();
        }
      } else if (!answerRaw && opts.length === 0) {
        promptRaw += '\n' + next;
      } else if (answerRaw && !explainRaw) {
        answerRaw += '\n' + next;
      } else if (explainRaw) {
        explainRaw += '\n' + next;
      }
      i++;
    }

    const pParsed = extractBoldAndClean(promptRaw);
    const aParsed = extractBoldAndClean(answerRaw);
    const optTexts = opts.map(o => o.text);
    const reasonsObj = Object.keys(optionReasons).length > 0 ? optionReasons : null;

    if (kindLabel === '多选' || kindLabel === '多项选择') {
      if (pParsed.clean && optTexts.length >= 2 && aParsed.clean) {
        const letters = aParsed.clean.toUpperCase().match(/[A-E]/g) || [];
        let resolvedArr = letters
          .map(L => opts.find(o => o.letter === L)?.text)
          .filter(Boolean);
        if (resolvedArr.length === 0) {
          resolvedArr = aParsed.clean.split(/[、,，;；]/).map(s => s.trim()).filter(Boolean);
        }
        if (resolvedArr.length >= 2) {
          cards.push({
            id: genId(),
            chapter: currentChapter,
            type: 'multi',
            prompt: pParsed.clean,
            options: optTexts,
            answer: resolvedArr,
            optionReasons: reasonsObj,
            explain: explainRaw,
            keywords: aParsed.keywords
          });
        }
      }
    } else if (kindLabel === '单选' || kindLabel === '选择') {
      if (pParsed.clean && optTexts.length >= 2 && aParsed.clean) {
        let resolvedAns = aParsed.clean;
        const letterM = resolvedAns.trim().match(/^([A-E])$/i);
        if (letterM) {
          const found = opts.find(o => o.letter === letterM[1].toUpperCase());
          if (found) resolvedAns = found.text;
        }
        cards.push({
          id: genId(),
          chapter: currentChapter,
          type: 'choice',
          prompt: pParsed.clean,
          options: optTexts,
          answer: resolvedAns,
          optionReasons: reasonsObj,
          explain: explainRaw,
          keywords: aParsed.keywords
        });
      }
    } else if (kindLabel === '判断' || kindLabel === '判断改错' || kindLabel === '是非') {
      const boolAns = parseJudgeAnswer(aParsed.clean);
      if (pParsed.clean && boolAns !== null) {
        cards.push({
          id: genId(),
          chapter: currentChapter,
          type: 'judge',
          prompt: pParsed.clean,
          answer: boolAns ? '正确' : '错误',
          judgeAnswer: boolAns,
          explain: explainRaw || aParsed.clean,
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
          prompt: promptRaw.trim(),
          answer: blankAns,
          clozeTarget: blankAns,
          explain: explainRaw,
          keywords: [blankAns]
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
          explain: explainRaw,
          keywords: aParsed.keywords
        });
      }
    }
  }

  return cards;
}

export function truncateOption(str, maxLen = 46) {
  const s = (str || '').replace(/\n+/g, ' ').trim();
  return s.length > maxLen ? s.slice(0, maxLen - 1) + '…' : s;
}

/** 方案一（零费用给豆包/DeepSeek/Kimi等免费AI用的专用出题提示词） */
export const AI_EXPORT_PROMPT = `你是一位严谨的大学专业课期末命题老师。请把上面这份复习资料精编为高质量试题，严格按以下 5 种格式输出（不要把页码或半截公式当选项，干扰项必须是同类专业概念）：

## 章节名称

[单选] 题干内容？
A. 选项一
B. 选项二
C. 选项三
D. 选项四
答案：A
错因：B项错在xxx；C项错在xxx；D项错在xxx
解析：一句话讲清为什么选A及核心原理

[多选] 下列哪些属于xxx？（适合“三大方程/四大特征/五种方法”等并列考点）
A. 正确项一
B. 正确项二
C. 正确项三
D. 干扰项
答案：ABC
错因：D项错在xxx
解析：原理解析

[填空] 核心概念句子中用 {{关键词}} 标出唯一要填的词。
答案：关键词
解析：考点说明

[判断] 清晰的陈述句（可设计常见易错概念陷阱）。
答案：错误
解析：错在哪及正确表述

[论述] 简答/分析/计算大题题目？
答案：分点列出踩分答案，关键词用 **加粗** 标出
解析：答题思路与易错提示`;
