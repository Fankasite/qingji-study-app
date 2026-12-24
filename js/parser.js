/**
 * 复习资料提取 & 标准规范试题/知识卡/讲义解析引擎 (v2.0)
 * - 支持离线本地提取 .pptx（幻灯片正文+演讲备注）、.docx、.pdf、.txt/.md
 * - 自动检测老版 .ppt 与疑似纯图片扫描版 PDF，便于界面弹窗提示
 * - 支持原图高清读取（默认不压缩）与可选省流量压缩
 * - 支持方案一零费用解析：[复习资料]/[知识卡]/[单选]/[多选]/[填空]/[判断]/[论述]
 */

function genId(prefix = 'c_') {
  return prefix + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
}

function guessImageMime(path) {
  const ext = String(path || '').split('.').pop().toLowerCase();
  if (ext === 'png') return 'image/png';
  if (ext === 'webp') return 'image/webp';
  if (ext === 'gif') return 'image/gif';
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
  return '';
}

function blobToDataUrlLocal(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('读取图片失败'));
    reader.readAsDataURL(blob);
  });
}

/** 本地离线提取 PowerPoint (.pptx) 每页正文、备注 + 原始无损画质图片（自动过滤重复校徽/装饰小图） */
export async function extractPptxWithMedia(file) {
  if (!window.JSZip) {
    throw new Error('PPTX 解析组件未就绪，请重新打开应用');
  }
  const arrayBuffer = await file.arrayBuffer();
  const zip = await window.JSZip.loadAsync(arrayBuffer);

  const slideFiles = Object.keys(zip.files)
    .filter(name => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
    .sort((a, b) => {
      const na = Number(a.match(/slide(\d+)\.xml/i)?.[1] || 0);
      const nb = Number(b.match(/slide(\d+)\.xml/i)?.[1] || 0);
      return na - nb;
    });

  if (slideFiles.length === 0) {
    throw new Error('未在该 .pptx 文件中检测到有效幻灯片内容');
  }

  const domParser = new DOMParser();
  const extractXmlParagraphs = xmlStr => {
    const doc = domParser.parseFromString(xmlStr, 'application/xml');
    const paragraphs = [];
    const pNodes = doc.getElementsByTagName('a:p');
    for (const p of pNodes) {
      const tNodes = p.getElementsByTagName('a:t');
      let line = '';
      for (const t of tNodes) {
        line += t.textContent || '';
      }
      const clean = line.replace(/\s+/g, ' ').trim();
      if (clean && !/^\d{1,3}$/.test(clean)) {
        paragraphs.push(clean);
      }
    }
    return paragraphs;
  };

  // 先扫描每页引用的媒体路径，统计出现频次以便过滤每页重复的校徽/母版水印
  const slideMediaRefs = new Map();
  const mediaUseCount = new Map();
  for (const slidePath of slideFiles) {
    const slideNum = Number(slidePath.match(/slide(\d+)\.xml/i)?.[1] || 0);
    const relsPath = `ppt/slides/_rels/slide${slideNum}.xml.rels`;
    const refs = [];
    if (zip.files[relsPath]) {
      const relsXml = await zip.files[relsPath].async('string');
      const relDoc = domParser.parseFromString(relsXml, 'application/xml');
      const relNodes = relDoc.getElementsByTagName('Relationship');
      for (const rel of relNodes) {
        const type = rel.getAttribute('Type') || '';
        const target = rel.getAttribute('Target') || '';
        if (type.includes('/image') || /media\/.+\.(png|jpe?g|webp|gif)$/i.test(target)) {
          const normalized = target.replace(/^(\.\.\/)+/, 'ppt/').replace(/^\/+/, '');
          const fullMediaPath = normalized.startsWith('ppt/') ? normalized : `ppt/media/${normalized.split('/').pop()}`;
          if (zip.files[fullMediaPath] && guessImageMime(fullMediaPath)) {
            if (!refs.includes(fullMediaPath)) {
              refs.push(fullMediaPath);
              mediaUseCount.set(fullMediaPath, (mediaUseCount.get(fullMediaPath) || 0) + 1);
            }
          }
        }
      }
    }
    slideMediaRefs.set(slideNum, refs);
  }

  const blocks = [];
  const extractedImages = [];
  const seenMediaPaths = new Set();
  const baseFileName = file.name.replace(/\.pptx$/i, '');
  const boilerplateRe = /^(谢谢|感谢观看|感谢聆听|thank\s*you|thanks|q\s*&\s*a|目录|contents|敬请指正|完)$/i;

  for (const slidePath of slideFiles) {
    const slideNum = Number(slidePath.match(/slide(\d+)\.xml/i)?.[1] || 0);
    const xmlStr = await zip.files[slidePath].async('string');
    const paras = extractXmlParagraphs(xmlStr);

    const notePath = `ppt/notesSlides/notesSlide${slideNum}.xml`;
    let noteParas = [];
    if (zip.files[notePath]) {
      const noteXml = await zip.files[notePath].async('string');
      noteParas = extractXmlParagraphs(noteXml).filter(l => !/^\d+$/.test(l));
    }

    // 提取本页原图（零压缩）
    const refs = slideMediaRefs.get(slideNum) || [];
    let slideImgIdx = 0;
    for (const mediaPath of refs) {
      if (seenMediaPaths.has(mediaPath)) continue;
      if (extractedImages.length >= 40) break;
      const zipObj = zip.files[mediaPath];
      const mimeType = guessImageMime(mediaPath);
      if (!zipObj || !mimeType) continue;
      const u8 = await zipObj.async('uint8array');
      const sizeBytes = u8.byteLength;
      const repeatCount = mediaUseCount.get(mediaPath) || 1;
      // 跳过极小装饰图标（<8KB）或在3页以上重复出现的校徽/背景图（<45KB）
      if (sizeBytes < 8192) continue;
      if (repeatCount >= 3 && sizeBytes < 46080) continue;

      seenMediaPaths.add(mediaPath);
      slideImgIdx++;
      const blob = new Blob([u8], { type: mimeType });
      const dataUrl = await blobToDataUrlLocal(blob);
      const shortTitle = (paras[0] || '').slice(0, 22);
      extractedImages.push({
        name: `${baseFileName}_P${slideNum}_${slideImgIdx}.${mimeType.split('/')[1] || 'png'}`,
        pageLabel: `第${slideNum}页`,
        caption: `${baseFileName} · 第${slideNum}页${shortTitle ? ` (${shortTitle})` : ''}`,
        mimeType,
        sizeBytes,
        blob,
        dataUrl,
        isOriginal: true,
        sourceType: 'pptx',
        sourceFileName: file.name
      });
    }

    const combined = [...paras];
    if (combined.length === 0 && noteParas.length === 0 && slideImgIdx === 0) continue;
    if (slideImgIdx === 0 && combined.length <= 2 && combined.every(l => boilerplateRe.test(l.replace(/[！!。.\s]/g, '')))) {
      continue;
    }

    let block = `### 第 ${slideNum} 页\n${combined.join('\n')}`;
    if (slideImgIdx > 0) {
      block += `\n[含原图：第${slideNum}页，共${slideImgIdx}张课件插图]`;
    }
    if (noteParas.length > 0) {
      block += `\n【演讲者备注】${noteParas.join('；')}`;
    }
    blocks.push(block);
  }

  return {
    text: blocks.join('\n\n'),
    numPages: slideFiles.length,
    images: extractedImages
  };
}

export async function extractTextFromPptx(file) {
  const res = await extractPptxWithMedia(file);
  return res.text;
}

/** 本地提取 Word (.docx) 文本 + 嵌入的原始无损画质图片 */
export async function extractDocxWithMedia(file) {
  const text = await extractTextFromDocx(file);
  const images = [];
  if (window.JSZip) {
    try {
      const arrayBuffer = await file.arrayBuffer();
      const zip = await window.JSZip.loadAsync(arrayBuffer);
      const mediaPaths = Object.keys(zip.files)
        .filter(p => /^word\/media\/.+\.(png|jpe?g|webp|gif)$/i.test(p))
        .sort();
      const baseName = file.name.replace(/\.docx$/i, '');
      let idx = 0;
      for (const mp of mediaPaths) {
        if (images.length >= 30) break;
        const mimeType = guessImageMime(mp);
        if (!mimeType) continue;
        const u8 = await zip.files[mp].async('uint8array');
        if (u8.byteLength < 8192) continue;
        idx++;
        const blob = new Blob([u8], { type: mimeType });
        const dataUrl = await blobToDataUrlLocal(blob);
        images.push({
          name: `${baseName}_图${idx}.${mimeType.split('/')[1] || 'png'}`,
          pageLabel: `文档图${idx}`,
          caption: `${baseName} · 插图${idx}`,
          mimeType,
          sizeBytes: u8.byteLength,
          blob,
          dataUrl,
          isOriginal: true,
          sourceType: 'docx',
          sourceFileName: file.name
        });
      }
    } catch {
      // 图片提取失败不影响文字提取
    }
  }
  return { text, images };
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

/** 本地提取 PDF (.pdf) 逐页文字，返回 { text, numPages, isLikelyScanned, lowTextPages, pageTextLengths } */
export async function extractPdfDetails(file) {
  if (!window.pdfjsLib) {
    throw new Error('PDF 解析组件未就绪，请重新打开应用');
  }
  window.pdfjsLib.GlobalWorkerOptions.workerSrc = './lib/pdf.worker.min.js';

  const arrayBuffer = await file.arrayBuffer();
  const pdf = await window.pdfjsLib.getDocument({ data: arrayBuffer }).promise;
  const allLines = [];
  const pageTextLengths = [];
  const lowTextPages = [];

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
    const pageLines = [];
    for (const r of rows) {
      r.parts.sort((a, b) => a.x - b.x);
      const line = r.parts
        .map(p => p.str)
        .join(' ')
        .replace(/([\u4e00-\u9fa5])\s+([\u4e00-\u9fa5])/g, '$1$2')
        .replace(/\s+([，。：；？！、）】])/g, '$1')
        .trim();
      if (line && !/^-?\s*\d+\s*-?$/.test(line)) pageLines.push(line);
    }
    const pageChars = pageLines.join('').length;
    pageTextLengths.push(pageChars);
    if (pageChars < 95) lowTextPages.push(pageNum);
    if (pageLines.length > 0) {
      allLines.push(`### 第 ${pageNum} 页\n` + pageLines.join('\n'));
    }
  }
  const text = allLines.join('\n\n');
  const avgCharsPerPage = pdf.numPages > 0 ? text.length / pdf.numPages : 0;
  return {
    text,
    numPages: pdf.numPages,
    pageTextLengths,
    lowTextPages,
    isLikelyScanned: pdf.numPages > 0 && (avgCharsPerPage < 55 || lowTextPages.length >= Math.ceil(pdf.numPages * 0.5))
  };
}

/**
 * 将 PDF 指定页码在本地离线渲染为 2x 高清无损 PNG 原图（免手动截屏！）
 */
export async function renderPdfPagesAsOriginalImages(file, pageNumbers = [], { scale = 2.0, onProgress = null } = {}) {
  if (!window.pdfjsLib) {
    throw new Error('PDF 渲染组件未就绪，请重新打开应用');
  }
  window.pdfjsLib.GlobalWorkerOptions.workerSrc = './lib/pdf.worker.min.js';
  const arrayBuffer = await file.arrayBuffer();
  const pdf = await window.pdfjsLib.getDocument({ data: arrayBuffer }).promise;
  const baseName = file.name.replace(/\.pdf$/i, '');

  const validPages = [...new Set(pageNumbers.map(n => Number(n)).filter(n => n >= 1 && n <= pdf.numPages))].sort((a, b) => a - b);
  const results = [];

  for (let i = 0; i < validPages.length; i++) {
    const pageNum = validPages[i];
    if (onProgress) onProgress(i + 1, validPages.length, pageNum);
    const page = await pdf.getPage(pageNum);
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport }).promise;

    const blob = await new Promise(resolve => canvas.toBlob(b => resolve(b), 'image/png'));
    const dataUrl = canvas.toDataURL('image/png');
    results.push({
      name: `${baseName}_第${pageNum}页.png`,
      pageLabel: `第${pageNum}页`,
      caption: `${baseName} · 第${pageNum}页高清原图`,
      mimeType: 'image/png',
      sizeBytes: blob ? blob.size : Math.round((dataUrl.length * 3) / 4),
      blob,
      dataUrl,
      isOriginal: true,
      sourceType: 'pdf',
      sourceFileName: file.name
    });
  }
  return results;
}

export async function extractTextFromPdf(file) {
  const res = await extractPdfDetails(file);
  return res.text;
}

/**
 * 读取图片为 DataURL：
 * - keepOriginal = true（默认）：原图直传，零压缩、零缩放，保留全部细节以便识别黑板/密密麻麻手写字迹！
 * - keepOriginal = false（省流量模式）：缩放到最长边 1600px JPEG 0.82。
 */
export async function readImageFileAsDataUrl(file, { keepOriginal = true } = {}) {
  const rawDataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error(`读取图片「${file.name}」失败`));
    reader.readAsDataURL(file);
  });

  if (keepOriginal) {
    return {
      name: file.name,
      mimeType: file.type || 'image/jpeg',
      sizeBytes: file.size,
      dataUrl: rawDataUrl,
      isOriginal: true
    };
  }

  return await new Promise(resolve => {
    const img = new Image();
    img.onload = () => {
      const maxEdge = 1600;
      let { width, height } = img;
      if (width > maxEdge || height > maxEdge) {
        if (width >= height) {
          height = Math.round((height * maxEdge) / width);
          width = maxEdge;
        } else {
          width = Math.round((width * maxEdge) / height);
          height = maxEdge;
        }
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, width, height);
      const compressed = canvas.toDataURL('image/jpeg', 0.82);
      resolve({
        name: file.name,
        mimeType: 'image/jpeg',
        sizeBytes: Math.round((compressed.length * 3) / 4),
        dataUrl: compressed,
        isOriginal: false
      });
    };
    img.onerror = () =>
      resolve({
        name: file.name,
        mimeType: file.type || 'image/jpeg',
        sizeBytes: file.size,
        dataUrl: rawDataUrl,
        isOriginal: true
      });
    img.src = rawDataUrl;
  });
}

/** 批量解析多份课件 / 试卷 / 笔记文件，自动提取 PPTX/DOCX 原画质图片并识别老版 .ppt 与多图/扫描 PDF */
export async function extractFilesBatch(files) {
  const sections = [];
  const legacyPptFiles = [];
  const scannedPdfFiles = [];
  const processedFiles = [];
  const extractedImages = [];
  const errors = [];

  for (const file of Array.from(files || [])) {
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    if (ext === 'ppt') {
      legacyPptFiles.push(file.name);
      continue;
    }
    try {
      let text = '';
      let numPages = 0;
      let lowTextPages = [];
      let isLikelyScanned = false;
      let fileImages = [];

      if (ext === 'pptx') {
        const res = await extractPptxWithMedia(file);
        text = res.text;
        numPages = res.numPages;
        fileImages = res.images || [];
      } else if (ext === 'docx') {
        const res = await extractDocxWithMedia(file);
        text = res.text;
        fileImages = res.images || [];
      } else if (ext === 'pdf') {
        const pdfInfo = await extractPdfDetails(file);
        text = pdfInfo.text;
        numPages = pdfInfo.numPages;
        lowTextPages = pdfInfo.lowTextPages || [];
        isLikelyScanned = pdfInfo.isLikelyScanned;
        if (isLikelyScanned) scannedPdfFiles.push(file.name);
      } else if (ext === 'txt' || ext === 'md') {
        text = await file.text();
      } else {
        errors.push(`暂不支持的文档格式：${file.name}`);
        continue;
      }

      const trimmed = (text || '').trim();
      const sectionText = trimmed ? `# 文件：${file.name}\n\n${trimmed}` : '';
      if (sectionText) sections.push(sectionText);
      if (fileImages.length > 0) extractedImages.push(...fileImages);

      if (trimmed || fileImages.length > 0 || ext === 'pdf') {
        processedFiles.push({
          id: genId('f_'),
          file,
          name: file.name,
          size: file.size || 0,
          ext,
          chars: trimmed.length,
          numPages,
          lowTextPages,
          isLikelyScanned,
          extractedText: sectionText,
          images: fileImages
        });
      } else {
        errors.push(`「${file.name}」未提取到文字或图片`);
      }
    } catch (err) {
      errors.push(`「${file.name}」解析失败：${err.message}`);
    }
  }

  return {
    combinedText: sections.join('\n\n====================\n\n'),
    processedFiles,
    extractedImages,
    legacyPptFiles,
    scannedPdfFiles,
    errors
  };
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

function normalizeFieldPrefix(line) {
  return String(line || '')
    .trim()
    .replace(/^[-*•]\s+/, '')
    .replace(/^\*{1,2}([A-E][.、．)\s])\*{0,2}/i, '$1')
    .replace(/^\*{1,2}([^*:：]{1,10}?)\*{1,2}\s*[:：]/, '$1：')
    .replace(/^\*{1,2}([^*:：]{1,10}?)[:：]\*{1,2}/, '$1：');
}
function stripTagPrefix(line) {
  return String(line || '')
    .trim()
    .replace(/^[-*•]\s+/, '')
    .replace(/^(?:\d+[.、．\)]|（\d+）|\(\d+\))\s*/, '')
    .replace(/^#{1,6}\s+/, '')
    .replace(/^\*{1,2}([\[【])/, '$1')
    .replace(/([\]】])\*{1,2}/, '$1')
    .trim();
}

/** 方案一离线导入任意豆包/DeepSeek 生成的文稿文件（.docx / .md / .txt / .pdf / .json） */
export async function parseStructuredFileOffline(file) {
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  let rawText = '';
  if (ext === 'docx') {
    rawText = await extractTextFromDocx(file);
  } else if (ext === 'pdf') {
    const info = await extractPdfDetails(file);
    rawText = info.text;
  } else {
    rawText = await file.text();
  }
  return { rawText, pkg: parseFullImportPackage(rawText) };
}

/**
 * 方案一升级版（超强容错，完美兼容豆包生成的 .docx 和 .md 长文稿）：
 * 同时解析：
 *  - [复习资料] / [讲义] / [重点总结] 区块（保存为课程电子讲义）
 *  - [知识卡] 区块（保存为每日背诵知识卡）
 *  - [单选]/[多选]/[填空]/[判断]/[论述] 区块（保存为刷题与模拟考题库）
 */
export function parseFullImportPackage(rawText) {
  const text = (rawText || '').replace(/\r\n/g, '\n').trim();
  if (!text) return { notes: [], flashcards: [], cards: [] };

  // 兼容 JSON 完整包或 JSON 题目数组
  if ((text.startsWith('{') && text.endsWith('}')) || (text.startsWith('[') && text.endsWith(']'))) {
    try {
      const obj = JSON.parse(text);
      if (Array.isArray(obj)) return { notes: [], flashcards: [], cards: obj };
      return {
        notes: Array.isArray(obj.notes) ? obj.notes : [],
        flashcards: Array.isArray(obj.flashcards) ? obj.flashcards : [],
        cards: Array.isArray(obj.cards) ? obj.cards : []
      };
    } catch {
      // fall through
    }
  }

  const notes = [];
  const flashcards = [];
  const lines = text.split('\n');
  let currentChapter = '核心重点';

  const blockTagRe = /^[\[【](复习资料|讲义|重点总结|知识卡|单选|单选题|选择|选择题|多选|多选题|多项选择|填空|填空题|判断|判断题|判断改错|是非|分析|分析题|论述|论述题|大题|简答|简答题|计算|计算题)[\]】]/;
  let i = 0;
  while (i < lines.length) {
    const rawLine = lines[i].trim();
    const normLine = stripTagPrefix(rawLine);

    const mdHeading = rawLine.match(/^#{1,4}\s+(.+)/);
    if (mdHeading && !blockTagRe.test(normLine)) {
      currentChapter = extractBoldAndClean(mdHeading[1]).clean.slice(0, 32);
      i++;
      continue;
    }

    const noteMatch = normLine.match(/^[\[【](复习资料|讲义|重点总结)[\]】]\s*(.*)/);
    if (noteMatch) {
      const title = extractBoldAndClean(noteMatch[2] || '').clean || `${currentChapter} · 复习重点`;
      const bodyLines = [];
      i++;
      while (i < lines.length) {
        const nextNorm = stripTagPrefix(lines[i]);
        if (blockTagRe.test(nextNorm)) break;
        bodyLines.push(lines[i]);
        i++;
      }
      const content = bodyLines.join('\n').trim();
      if (content) {
        notes.push({
          id: genId('note_'),
          title,
          content,
          source: '零费用 AI 文稿导入',
          createdAt: Date.now()
        });
      }
      continue;
    }

    const fcMatch = normLine.match(/^[\[【]知识卡[\]】]\s*(.*)/);
    if (fcMatch) {
      let front = fcMatch[1]?.trim() || '';
      let back = '';
      let tip = '';
      let inBack = false;
      i++;
      while (i < lines.length) {
        const nextRaw = lines[i].trim();
        if (!nextRaw) { i++; break; }
        const nextNorm = stripTagPrefix(nextRaw);
        if (blockTagRe.test(nextNorm) || (/^#{1,4}\s+/.test(nextRaw) && !blockTagRe.test(nextNorm))) break;

        const fieldClean = normalizeFieldPrefix(nextRaw);
        const fM = fieldClean.match(/^(?:正面|概念|问题|考点)[:：]\s*(.*)/);
        const bM = fieldClean.match(/^(?:背面|要点|答案|定义|内容)[:：]\s*(.*)/);
        const tM = fieldClean.match(/^(?:口诀|记忆提示|记忆技巧|提示|备注)[:：]\s*(.+)/);
        if (fM) {
          inBack = false;
          if (fM[1].trim()) front = fM[1].trim();
        } else if (bM) {
          inBack = true;
          if (bM[1].trim()) back = back ? `${back}\n${bM[1].trim()}` : bM[1].trim();
        } else if (tM) {
          inBack = false;
          tip = tM[1].trim();
        } else if (inBack || back) {
          back = back ? `${back}\n${nextRaw}` : nextRaw;
        } else {
          front = front ? `${front} ${nextRaw}` : nextRaw;
        }
        i++;
      }
      const fClean = extractBoldAndClean(front);
      const bClean = extractBoldAndClean(back);
      if (fClean.clean && bClean.clean) {
        flashcards.push({
          id: genId('fc_'),
          chapter: currentChapter,
          front: fClean.clean,
          back: bClean.clean,
          keywords: bClean.keywords,
          tip: extractBoldAndClean(tip).clean
        });
      }
      continue;
    }

    i++;
  }

  const cards = parseStudyMaterial(text);
  return { notes, flashcards, cards };
}

/**
 * 方案一专用：严格且高容错解析标准规范题块（兼容豆包 Word/MD 导出的加粗/序号/列表前缀）
 */
export function parseStudyMaterial(rawText) {
  const text = (rawText || '').replace(/\r\n/g, '\n').trim();
  if (!text) return [];

  if (text.startsWith('[') && text.endsWith(']')) {
    try {
      const arr = JSON.parse(text);
      if (Array.isArray(arr)) return arr;
    } catch {
      // fall through
    }
  }

  const cards = [];
  const lines = text.split('\n');
  let currentChapter = '核心重点';
  const anyTagRe = /^[\[【](复习资料|讲义|重点总结|知识卡|单选|单选题|选择|选择题|多选|多选题|多项选择|填空|填空题|判断|判断题|判断改错|是非|分析|分析题|论述|论述题|大题|简答|简答题|计算|计算题)[\]】]/;

  let i = 0;
  while (i < lines.length) {
    const rawLine = lines[i].trim();
    if (!rawLine) { i++; continue; }
    const normLine = stripTagPrefix(rawLine);

    const mdHeading = rawLine.match(/^#{1,4}\s+(.+)/);
    if (mdHeading && !anyTagRe.test(normLine)) {
      currentChapter = extractBoldAndClean(mdHeading[1]).clean.slice(0, 30);
      i++;
      continue;
    }

    const tagMatch = normLine.match(/^[\[【](单选|单选题|选择|选择题|多选|多选题|多项选择|填空|填空题|判断|判断题|判断改错|是非|分析|分析题|论述|论述题|大题|简答|简答题|计算|计算题)[\]】]\s*(.+)/);
    if (!tagMatch) {
      i++;
      continue;
    }

    const kindLabel = tagMatch[1].replace(/题$/, '');
    let promptRaw = tagMatch[2];
    const opts = [];
    let answerRaw = '';
    let explainRaw = '';
    const optionReasons = {};
    i++;

    while (i < lines.length) {
      const nextRaw = lines[i].trim();
      if (!nextRaw) { i++; break; }
      const nextNorm = stripTagPrefix(nextRaw);
      if (anyTagRe.test(nextNorm) || (/^#{1,4}\s+/.test(nextRaw) && !anyTagRe.test(nextNorm))) break;

      const cleanField = normalizeFieldPrefix(nextRaw);

      const optM = cleanField.match(/^([A-E])[.、．)\s]\s*(.+)/i);
      const ansM = cleanField.match(/^(?:答案|答|参考答案|正确答案)[:：]\s*(.+)/i);
      const expM = cleanField.match(/^(?:解析|说明|原理解析|考点|改错|答题思路)[:：]\s*(.+)/i);
      const errM = cleanField.match(/^(?:错因|排错|干扰项)[:：]\s*(.+)/i);

      if (optM) {
        opts.push({ letter: optM[1].toUpperCase(), text: extractBoldAndClean(optM[2]).clean });
      } else if (ansM) {
        answerRaw = ansM[1].trim();
      } else if (expM) {
        explainRaw = explainRaw ? `${explainRaw}\n${expM[1].trim()}` : expM[1].trim();
      } else if (errM) {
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
        promptRaw += '\n' + nextRaw;
      } else if (answerRaw && !explainRaw) {
        answerRaw += '\n' + nextRaw;
      } else if (explainRaw) {
        explainRaw += '\n' + nextRaw;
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

/** 方案一：通用 / 复习资料全量拆知识卡 + 多角度专项强化提示词 */
export const AI_EXPORT_PROMPT = `你是一位深谙记忆规律的大学专业课金牌助教。请把上面这份复习资料整理为【复习资料 + 全量原子化知识卡 + 多角度强化专项题】，严格遵守以下两大铁律：
1. 【知识卡必须 100% 全覆盖，绝不限量】：知识卡不是考题，而是把资料里每一个要背的定义、概念、1/2/3/4 分点列举（如四大方法/三大原则/五个步骤）、核心公式、对比区别全部拆成独立的 [知识卡]，一个考点都不许漏！背面凡是有多条要点的，请用 1. 2. 3. 逐行排整齐。
2. 【四大专项鼓励“一鱼多吃”多角度强化】：单选/多选/填空/判断/论述不是在猜考卷题型，而是换不同角度反复巩固同一批核心考点！重要考点（如四种方法）完全可以同时做成多选题、填空题、判断改错题和分析论述题，不要拿页码或残缺公式凑选项。

严格按以下标签格式输出：

## 章节名称

[复习资料] 本章核心重点总结
- 核心定义与公式（关键词用 **加粗** 标出）
- 常见易错点与对比要点

[知识卡] 清晰的考点提问或挖空引导（例如：xxx的 4 种核心方法分别是什么？）？
背面：
1. **方法一**：简要说明
2. **方法二**：简要说明
3. **方法三**：简要说明
4. **方法四**：简要说明
口诀：一句话记忆技巧（可选）

[单选] 题干内容？
A. 选项一
B. 选项二
C. 选项三
D. 选项四
答案：A
错因：B项错在xxx；C项错在xxx；D项错在xxx
解析：一句话讲清为什么选A及核心原理

[多选] 下列哪些属于xxx？（适合 1/2/3/4 并列考点强化）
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

/** 方案一：原始课件 PPT / 教材先总结再全量拆卡 + 多角度强化出题专用提示词（给豆包/DeepSeek App） */
export const AI_PROMPT_COURSEWARE = `你是一位大学专业课金牌助教。上面是我上传的原始课程 PPT / 教材内容，包含很多零碎页和过渡页。请你先自动去噪，分两步完成：
1. 先输出结构清晰的 [复习资料] 期末重点总结，并把里面【全部必背知识点】（每一个概念、定义、1/2/3/4 分点列举、步骤、公式与对比）100% 全量拆成独立的 [知识卡]（不限张数，绝不漏考点）；
2. 再围绕这批必背考点，采用“一鱼多吃”多角度强化记忆方式，编纂 [单选]、[多选]、[填空]、[判断]、[论述] 专项练习题（同一个重点完全可以同时出现在多选、填空、判断、论述里加深记忆，严禁拿页码或残缺公式凑选项）。

严格按照如下标签格式输出：
## 章节名
[复习资料] 本章重点总结
（分点列出核心定义、必背公式、流程与易错对比）

[知识卡] 考点提问或挖空提示？
背面：
1. **要点一**...
2. **要点二**...
口诀：记忆小技巧

[单选] 题干？
A. 选项一
B. 选项二
C. 选项三
D. 选项四
答案：A
错因：B项错在...；C项错在...；D项错在...
解析：原理解析

[多选] / [填空]（用 {{关键词}} 挖空） / [判断] / [论述] 同上格式输出。`;

/** 方案一：老师发的现成试卷 / 题库提取 + 补全解析专用提示词 */
export const AI_PROMPT_PAST_EXAM = `上面是老师发的往年试卷/复习题库。请**严格保留原题干和原选项不要乱改**，把每一道题整理成以下标准格式，并像老师一样补全【正确答案、逐项错因、原理解析】（如有需要记忆的考点也可顺手附几张 [知识卡]）：

## 试卷/专题名称

[单选] 保留原题干
A. 原选项A
B. 原选项B
C. 原选项C
D. 原选项D
答案：正确选项字母
错因：逐个说明错误选项错在哪
解析：老师口吻讲清本题底层原理

[多选] / [判断] / [填空]（原空缺处用 {{标准答案}} 替换） / [论述] 按同样标签完整保留所有原题！`;

/** 方案一：拍手写笔记 / 黑板板书 / 纸质试卷 发给豆包 App 识图专用提示词 */
export const AI_PROMPT_IMAGE_NOTES = `请仔细识别我上传的照片（包含手写笔记、黑板板书、公式推导、手绘草图或纸质试卷）：
1. 准确辨认所有手写文字、数学符号上下标与图示含义；
2. 先帮我整理成清晰的 [复习资料] 电子重点笔记 和每日背诵用的 [知识卡]；
3. 再根据照片内容精编标准格式的 [单选]、[多选]、[填空]、[判断]、[论述] 试题（如果是纸质试卷照片，请保留原题并补齐详细答案、错因与解析）。

严格按以下格式输出（可直接复制导入刷题软件）：
## 笔记/试卷主题

[复习资料] 照片重点整理
（分条列出识别整理后的完整概念、公式与图示要点）

[知识卡] 考点名称？
背面：核心记忆内容（关键词 **加粗**）

[单选] 题干？
A. 选项一
B. 选项二
C. 选项三
D. 选项四
答案：A
错因：B项错在...；C项错在...；D项错在...
解析：原理解析

[多选] / [填空]（用 {{关键词}} 挖空） / [判断] / [论述] 同样按标准格式输出。`;

/** 方案一：豆包 / 免费版 DeepSeek 开启联网搜索真实名校期末真题专用提示词（零费用） */
export const AI_PROMPT_WEB_EXPANDED = `请你开启【联网搜索】功能，帮我检索国内 985/211 及行业特色名校关于《请在这里填你的课程名称》的公开期末考试真题、中国大学 MOOC 测验题或经典考研真题（严禁胡编乱造，尽量标注参考来源高校/考点）。

请整理 15 道高质量真题（覆盖单选、多选、填空、判断、分析/计算大题），严格按以下格式输出，方便我直接导入刷题软件：

## 名校拓展真题库

[单选] 【名校真题·参考高校】题干内容？
A. 选项一
B. 选项二
C. 选项三
D. 选项四
答案：A
错因：B项错在...；C项错在...；D项错在...
解析：老师口吻讲清底层原理、公式推导与常考陷阱

[多选] 【名校真题】题干？
A. 选项一
B. 选项二
C. 选项三
D. 选项四
答案：ABC
错因：D项错在...
解析：原理解析

[填空] 【名校真题】核心定义或公式中，{{标准关键词}} 是决定精度的核心因素。
解析：原理解析

[判断] 【判断改错】清晰陈述句。
答案：错误
解析：错在哪 + 正确说法

[论述] 【名校真题·综合分析】论述或计算题干？
答案：分点踩分标准答案
关键词：关键词1、关键词2、关键词3
解析：解题思路与易漏分点`;
