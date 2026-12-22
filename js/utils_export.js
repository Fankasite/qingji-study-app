/**
 * 原生数学公式渲染 (KaTeX) + 真 Word (.docx) / 可打印 PDF 导出与安卓原生保存分享工具 (v2.1)
 */

/** 在任意 DOM 容器中把 \(...\) / \[...\] / $$...$$ / $...$ 渲染为原生印刷级数学公式 */
export function renderMathIn(el) {
  if (!el || typeof window.renderMathInElement !== 'function') return;
  try {
    window.renderMathInElement(el, {
      delimiters: [
        { left: '$$', right: '$$', display: true },
        { left: '\\[', right: '\\]', display: true },
        { left: '\\(', right: '\\)', display: false },
        { left: '$', right: '$', display: false }
      ],
      throwOnError: false,
      strict: false,
      ignoredTags: ['script', 'noscript', 'style', 'textarea', 'pre', 'code']
    });
  } catch {
    // fallback to plain text if malformed
  }
}

function xmlEsc(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/** 将 LaTeX 数学表达式转为清晰易读的 Unicode 公式（供导出 Word .docx 在 WPS/Word 中直接直观阅读） */
export function latexToReadableMath(text) {
  if (!text) return '';
  let s = String(text);

  const convertExpr = expr => {
    let e = expr.trim();
    // 递归处理 \frac{a}{b} -> (a)/(b)
    for (let k = 0; k < 4; k++) {
      e = e.replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, '($1)/($2)');
      e = e.replace(/\\sqrt\{([^{}]+)\}/g, '√($1)');
    }
    const symMap = [
      [/\\iiint/g, '∭'], [/\\iint/g, '∬'], [/\\int/g, '∫'], [/\\oint/g, '∮'],
      [/\\sum/g, '∑'], [/\\prod/g, '∏'], [/\\partial/g, '∂'], [/\\nabla/g, '∇'],
      [/\\infty/g, '∞'], [/\\pm/g, '±'], [/\\mp/g, '∓'], [/\\times/g, '×'],
      [/\\cdot/g, '·'], [/\\div/g, '÷'], [/\\neq|\\ne/g, '≠'], [/\\leq|\\le/g, '≤'],
      [/\\geq|\\ge/g, '≥'], [/\\approx/g, '≈'], [/\\equiv/g, '≡'], [/\\propto/g, '∝'],
      [/\\rightarrow|\\to/g, '→'], [/\\Rightarrow/g, '⇒'], [/\\leftrightarrow/g, '↔'],
      [/\\alpha/g, 'α'], [/\\beta/g, 'β'], [/\\gamma/g, 'γ'], [/\\Gamma/g, 'Γ'],
      [/\\delta/g, 'δ'], [/\\Delta/g, 'Δ'], [/\\epsilon|\\varepsilon/g, 'ε'],
      [/\\zeta/g, 'ζ'], [/\\eta/g, 'η'], [/\\theta|\\vartheta/g, 'θ'], [/\\Theta/g, 'Θ'],
      [/\\lambda/g, 'λ'], [/\\Lambda/g, 'Λ'], [/\\mu/g, 'μ'], [/\\nu/g, 'ν'],
      [/\\xi/g, 'ξ'], [/\\pi/g, 'π'], [/\\Pi/g, 'Π'], [/\\rho|\\varrho/g, 'ρ'],
      [/\\sigma/g, 'σ'], [/\\Sigma/g, 'Σ'], [/\\tau/g, 'τ'], [/\\phi|\\varphi/g, 'φ'],
      [/\\Phi/g, 'Φ'], [/\\chi/g, 'χ'], [/\\psi/g, 'ψ'], [/\\Psi/g, 'Ψ'],
      [/\\omega/g, 'ω'], [/\\Omega/g, 'Ω'], [/\\degree|\^\{\\circ\}|\^\\circ/g, '°'],
      [/\\left|\\right|\\,|\\;|\\:|\\!/g, ' '],
      [/\\text\{([^{}]+)\}/g, '$1'], [/\\mathrm\{([^{}]+)\}/g, '$1'], [/\\mathbf\{([^{}]+)\}/g, '$1']
    ];
    for (const [re, rep] of symMap) e = e.replace(re, rep);

    const supMap = { '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹', '+': '⁺', '-': '⁻', 'n': 'ⁿ' };
    const subMap = { '0': '₀', '1': '₁', '2': '₂', '3': '₃', '4': '₄', '5': '₅', '6': '₆', '7': '₇', '8': '₈', '9': '₉', 'i': 'ᵢ', 'j': 'ⱼ', 'n': 'ₙ', 'x': 'ₓ' };
    e = e.replace(/\^\{([0-9+\-n]+)\}/g, (_, g) => [...g].map(c => supMap[c] || c).join(''));
    e = e.replace(/\^([0-9n])/g, (_, c) => supMap[c] || `^${c}`);
    e = e.replace(/_\{([0-9ijnx]+)\}/g, (_, g) => [...g].map(c => subMap[c] || c).join(''));
    e = e.replace(/_([0-9ijnx])/g, (_, c) => subMap[c] || `_${c}`);
    e = e.replace(/\{([^{}]+)\}/g, '$1').replace(/\s+/g, ' ').trim();
    return e;
  };

  s = s.replace(/\$\$([\s\S]+?)\$\$/g, (_, e) => convertExpr(e));
  s = s.replace(/\\\[([\s\S]+?)\\\]/g, (_, e) => convertExpr(e));
  s = s.replace(/\\\(([\s\S]+?)\\\)/g, (_, e) => convertExpr(e));
  s = s.replace(/\$([^$\n]+?)\$/g, (_, e) => convertExpr(e));
  return s;
}

/** 使用本地离线 JSZip 生成标准 OOXML Word (.docx) 文件（Base64），支持 WPS/Word 直接打开 */
export async function buildDocxBase64(title, markdownContent) {
  if (!window.JSZip) {
    throw new Error('文档打包组件未就绪，请重新打开应用');
  }
  const zip = new window.JSZip();

  const makeRuns = (lineText, { boldAll = false, color = '', sizeHalfPt = 22 } = {}) => {
    const clean = latexToReadableMath(lineText);
    const parts = clean.split(/(\*\*[^*]+\*\*)/g).filter(Boolean);
    return parts
      .map(seg => {
        const isBold = boldAll || (seg.startsWith('**') && seg.endsWith('**'));
        const txt = seg.startsWith('**') && seg.endsWith('**') ? seg.slice(2, -2) : seg;
        const rPr = [
          `<w:rFonts w:ascii="Calibri" w:eastAsia="微软雅黑" w:hAnsi="Calibri"/>`,
          `<w:sz w:val="${sizeHalfPt}"/>`,
          `<w:szCs w:val="${sizeHalfPt}"/>`,
          isBold ? '<w:b/>' : '',
          color ? `<w:color w:val="${color}"/>` : isBold && !boldAll ? '<w:color w:val="1D4ED8"/>' : ''
        ]
          .filter(Boolean)
          .join('');
        return `<w:r><w:rPr>${rPr}</w:rPr><w:t xml:space="preserve">${xmlEsc(txt)}</w:t></w:r>`;
      })
      .join('');
  };

  const paras = [];
  // 文档主标题
  paras.push(
    `<w:p><w:pPr><w:spacing w:after="200"/><w:jc w:val="center"/></w:pPr>${makeRuns(title || '期末重点复习资料', { boldAll: true, color: '1E3A8A', sizeHalfPt: 34 })}</w:p>`
  );
  paras.push(
    `<w:p><w:pPr><w:spacing w:after="240"/><w:jc w:val="center"/></w:pPr>${makeRuns('由「轻记复习」导出 · 仅供复习参考，请结合本校教材与老师资料学习', { color: '64748B', sizeHalfPt: 18 })}</w:p>`
  );

  const lines = String(markdownContent || '').replace(/\r\n/g, '\n').split('\n');
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || /^---+$/.test(line)) continue;

    const h1 = line.match(/^#{1,2}\s+(.+)/);
    const h2 = line.match(/^#{3,6}\s+(.+)/);
    const quote = line.match(/^>\s*(.+)/);
    const bullet = line.match(/^[-*•]\s+(.+)/);

    if (h1) {
      paras.push(
        `<w:p><w:pPr><w:spacing w:before="240" w:after="100"/><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="4" w:color="CBD5E1"/></w:pBdr></w:pPr>${makeRuns(h1[1], { boldAll: true, color: '1D4ED8', sizeHalfPt: 28 })}</w:p>`
      );
    } else if (h2) {
      paras.push(
        `<w:p><w:pPr><w:spacing w:before="180" w:after="80"/></w:pPr>${makeRuns(h2[1], { boldAll: true, color: '0F172A', sizeHalfPt: 24 })}</w:p>`
      );
    } else if (quote) {
      paras.push(
        `<w:p><w:pPr><w:ind w:left="360"/><w:spacing w:after="80"/></w:pPr>${makeRuns('【提示】' + quote[1], { color: '475569', sizeHalfPt: 20 })}</w:p>`
      );
    } else if (bullet) {
      paras.push(
        `<w:p><w:pPr><w:ind w:left="280"/><w:spacing w:after="80"/></w:pPr>${makeRuns('• ' + bullet[1], { sizeHalfPt: 21 })}</w:p>`
      );
    } else {
      paras.push(
        `<w:p><w:pPr><w:spacing w:after="100"/></w:pPr>${makeRuns(line, { sizeHalfPt: 21 })}</w:p>`
      );
    }
  }

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    ${paras.join('\n    ')}
    <w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134"/></w:sectPr>
  </w:body>
</w:document>`;

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`;

  const relsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

  zip.file('[Content_Types].xml', contentTypesXml);
  zip.file('_rels/.rels', relsXml);
  zip.file('word/document.xml', documentXml);

  return await zip.generateAsync({ type: 'base64', compression: 'DEFLATE' });
}

/** 生成带原生渲染后公式的可打印 HTML（打开浏览器或 WPS 即可一键另存为 PDF） */
export function buildPrintablePdfHtml(title, renderedHtml) {
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${xmlEsc(title)}</title>
<style>
  body { font-family: -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif; color: #0f172a; line-height: 1.75; max-width: 820px; margin: 0 auto; padding: 24px 20px; }
  h1 { font-size: 22px; text-align: center; color: #1e3a8a; margin-bottom: 6px; }
  .sub { text-align: center; font-size: 12px; color: #64748b; margin-bottom: 20px; }
  .note-h2 { font-size: 17px; color: #1d4ed8; border-bottom: 1px solid #cbd5e1; padding-bottom: 4px; margin: 18px 0 8px; }
  .note-h3, .note-h4 { font-size: 15px; font-weight: 700; margin: 12px 0 6px; }
  .note-li { margin: 4px 0; padding-left: 6px; }
  .note-quote { background: #f1f5f9; border-left: 3px solid #2563eb; padding: 6px 10px; border-radius: 6px; font-size: 13px; color: #475569; margin: 6px 0; }
  .kw-mark { background: #dbeafe; color: #1e40af; font-weight: 700; padding: 0 3px; border-radius: 3px; }
  .print-bar { text-align: center; margin-bottom: 18px; }
  .print-btn { background: #2563eb; color: #fff; border: none; border-radius: 8px; padding: 10px 18px; font-size: 14px; font-weight: 700; cursor: pointer; }
  @media print { .print-bar { display: none; } body { padding: 0; } }
</style>
</head>
<body>
  <div class="print-bar"><button class="print-btn" onclick="window.print()">打印 / 另存为 PDF</button></div>
  <h1>${xmlEsc(title)}</h1>
  <div class="sub">由「轻记复习」导出 · 仅供复习参考，请结合本校教材与老师资料学习</div>
  ${renderedHtml}
</body>
</html>`;
}

function utf8ToBase64(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function base64ToBlob(b64, mimeType) {
  const bin = atob(b64);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return new Blob([arr], { type: mimeType });
}

/**
 * 统一跨端文件导出（彻底修复安卓 WebView blob 下载找不到文件的问题！）：
 * - 在安卓 APK 内：同时写入 手机存储/Documents/轻记复习/<filename> 并调用系统原生分享面板（可直接用 WPS 打开 / 发微信 QQ / 存文件管理）
 * - 在电脑浏览器内：直接走浏览器下载
 */
export async function exportOrShareFile({ filename, mimeType, base64Data = null, textData = null, dialogTitle = '导出并分享文件' }) {
  const safeName = filename.replace(/[\\/:*?"<>|]/g, '_');
  const b64 = base64Data || utf8ToBase64(textData || '');

  const plugins = window.Capacitor?.Plugins;
  const isNative = Boolean(window.Capacitor?.isNativePlatform?.() && plugins?.Filesystem);

  if (isNative) {
    const { Filesystem, Share } = plugins;
    let savedLocation = '';

    // 1. 尝试保存一份长期可见副本到 手机存储/Documents/轻记复习/
    try {
      await Filesystem.writeFile({
        path: `轻记复习/${safeName}`,
        data: b64,
        directory: 'DOCUMENTS',
        recursive: true
      });
      savedLocation = `内部存储/Documents/轻记复习/${safeName}`;
    } catch {
      // 某些机型对公共 Documents 目录受限时，直接走 Cache + 系统分享保存
    }

    // 2. 写入 Cache 并调起安卓原生分享/打开面板（可直接点 WPS 打开、发微信/QQ、或另存到下载目录）
    try {
      const cachePath = `exports/${safeName}`;
      await Filesystem.writeFile({
        path: cachePath,
        data: b64,
        directory: 'CACHE',
        recursive: true
      });
      const uriRes = await Filesystem.getUri({ path: cachePath, directory: 'CACHE' });
      if (Share && uriRes?.uri) {
        await Share.share({
          title: safeName,
          dialogTitle,
          files: [uriRes.uri]
        });
      }
      return {
        native: true,
        savedLocation: savedLocation || '已通过系统分享面板发送/保存'
      };
    } catch (err) {
      if (savedLocation) return { native: true, savedLocation };
      throw err;
    }
  }

  // 电脑 / 网页浏览器回退下载
  const blob = base64ToBlob(b64, mimeType);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = safeName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return { native: false, savedLocation: `浏览器默认下载目录/${safeName}` };
}
