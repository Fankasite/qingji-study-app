/**
 * 课程独立「复习资料」阅读/导出器（原生 KaTeX 公式 + 真 Word .docx / 打印 PDF 导出）
 * + 「按组背诵」知识卡分组大厅与 3D 对折纸卡展开动画模块 (v2.2)
 */

import { reviewCardSRS, formatNextInterval } from './srs.js';
import { DIAGRAMS } from './diagrams.js';
import { renderMathIn, buildDocxBase64, buildPrintablePdfHtml, exportOrShareFile } from './utils_export.js';
import { ICONS, buildProgressRingSvg } from './icons.js';
import { hapticTap, bindHorizontalSwipe } from './native_ux.js';
import { openAiTutorModal } from './ai_tutor.js';
import { hydrateMediaContainers } from './media_store.js';
import { rebuildFlashcardsFromExistingNotes, AI_PROVIDERS } from './ai_generator.js';
import { AI_EXPORT_PROMPT } from './parser.js';

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderMarkdownLite(md) {
  const lines = (md || '').replace(/\r\n/g, '\n').split('\n');
  const html = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (/^---+$/.test(line)) {
      html.push('<hr class="note-hr" />');
      continue;
    }
    const h1 = line.match(/^#{1,2}\s+(.+)/);
    if (h1) {
      html.push(`<h3 class="note-h2">${formatInlineMd(h1[1])}</h3>`);
      continue;
    }
    const h3 = line.match(/^###\s+(.+)/);
    if (h3) {
      html.push(`<h4 class="note-h3">${formatInlineMd(h3[1])}</h4>`);
      continue;
    }
    const h4 = line.match(/^#{4,6}\s+(.+)/);
    if (h4) {
      html.push(`<h5 class="note-h4">${formatInlineMd(h4[1])}</h5>`);
      continue;
    }
    const quote = line.match(/^>\s*(.+)/);
    if (quote) {
      html.push(`<div class="note-quote">${formatInlineMd(quote[1])}</div>`);
      continue;
    }
    const bullet = line.match(/^[-*•]\s+(.+)/);
    if (bullet) {
      html.push(`<div class="note-li">• ${formatInlineMd(bullet[1])}</div>`);
      continue;
    }
    html.push(`<p class="note-p">${formatInlineMd(line)}</p>`);
  }
  return html.join('');
}

function formatInlineMd(text) {
  return escapeHtml(text).replace(/\*\*([^*]+)\*\*/g, '<span class="kw-mark">$1</span>');
}

function formatFrontText(text) {
  let html = escapeHtml(text || '').replace(/\n/g, '<br/>');
  html = html.replace(/【\s*_{2,}\s*】|(?<![A-Za-z0-9])_{3,}(?![A-Za-z0-9])/g, '<span class="fc-blank-pill">_____</span>');
  return html;
}

function highlightKeywords(text, keywords = []) {
  const applyInline = str => {
    let h = escapeHtml(str);
    h = h.replace(/\*\*([^*]+)\*\*/g, '<span class="kw-mark">$1</span>');
    for (const kw of keywords || []) {
      if (!kw || kw.length < 2) continue;
      const safeKw = escapeHtml(kw);
      if (!h.includes(`<span class="kw-mark">${safeKw}</span>`)) {
        h = h.replace(safeKw, `<span class="kw-mark">${safeKw}</span>`);
      }
    }
    return h;
  };

  const lines = String(text || '').replace(/\r\n/g, '\n').split('\n');
  const hasMultiLines = lines.filter(l => l.trim()).length > 1;
  if (!hasMultiLines) {
    return applyInline(text || '');
  }

  return lines
    .map(raw => {
      const line = raw.trim();
      if (!line) return '';
      const numM = line.match(/^(\d+[.、)）]|[（(]\d+[)）]|[①②③④⑤⑥⑦⑧⑨⑩])\s*(.+)/);
      if (numM) {
        return `<div class="fc-point-row"><span class="fc-point-num">${escapeHtml(numM[1])}</span><span class="fc-point-body">${applyInline(numM[2])}</span></div>`;
      }
      const bulM = line.match(/^[-*•·]\s+(.+)/);
      if (bulM) {
        return `<div class="fc-point-row"><span class="fc-point-num">•</span><span class="fc-point-body">${applyInline(bulM[1])}</span></div>`;
      }
      return `<div class="fc-point-line">${applyInline(line)}</div>`;
    })
    .filter(Boolean)
    .join('');
}

/** ==================== 1. 独立课程「复习资料」列表与阅读器 ==================== */
export function openNotesSheet(app, deckId, activeNoteId = null) {
  const deck = app.store.data.decks.find(d => d.id === deckId);
  if (!deck) return;
  const notes = Array.isArray(deck.notes) ? deck.notes : [];

  if (activeNoteId) {
    const note = notes.find(n => n.id === activeNoteId);
    if (note) {
      renderNoteReader(app, deck, note);
      return;
    }
  }

  const listHtml = notes.length === 0
    ? `
      <div class="empty-state">
        本课程还没有保存的复习资料。<br/>
        点击右上角「+ 新建」记笔记，或在「+ 导入题库」导入 PPT/豆包文稿自动保存。
      </div>
    `
    : notes
        .map(n => {
          const dt = n.createdAt ? new Date(n.createdAt).toLocaleDateString('zh-CN') : '';
          const preview = (n.content || '').replace(/[#>*`\n]+/g, ' ').trim().slice(0, 72);
          return `
            <div class="note-list-card" data-open-note="${n.id}">
              <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
                <strong style="font-size:14.5px;color:var(--text);line-height:1.4;">${escapeHtml(n.title || '复习资料')}</strong>
                <span class="type-badge">${escapeHtml(n.source || '复习讲义')}</span>
              </div>
              <div style="font-size:12px;color:var(--text-sub);line-height:1.5;">${escapeHtml(preview)}${preview.length >= 72 ? '…' : ''}</div>
              <div style="display:flex;justify-content:space-between;align-items:center;font-size:11px;color:var(--text-sub);">
                <span>共 ${(n.content || '').length} 字${dt ? ` · ${dt}` : ''}</span>
                <span style="color:var(--primary);font-weight:700;">阅读 / 导出 Word·PDF ›</span>
              </div>
            </div>
          `;
        })
        .join('');

  app.dom.sheetOverlay.innerHTML = `
    <div class="sheet-header">
      <button class="icon-btn" id="nt-back">← 返回</button>
      <strong class="sheet-title">复习资料 · ${escapeHtml(deck.name)}</strong>
      <button class="btn btn-soft btn-sm" id="nt-new">+ 新建</button>
    </div>
    <div class="sheet-body sheet-anim">
      <div class="section-label">
        <span>共保存 ${notes.length} 份电子复习资料</span>
        <span style="color:var(--primary);cursor:pointer;" id="nt-go-import">导入新资料</span>
      </div>
      ${listHtml}
    </div>
  `;
  app.dom.sheetOverlay.classList.remove('hidden');

  document.getElementById('nt-back').onclick = () => { app.closeSheet(); app.render(); };
  document.getElementById('nt-go-import').onclick = () => app.openImportSheet('auto', 'review_doc');
  document.getElementById('nt-new').onclick = () => openNewNoteModal(app, deck);
  app.dom.sheetOverlay.querySelectorAll('[data-open-note]').forEach(el => {
    el.onclick = () => openNotesSheet(app, deck.id, el.dataset.openNote);
  });
}

function renderNoteReader(app, deck, note) {
  app.dom.sheetOverlay.innerHTML = `
    <div class="sheet-header">
      <button class="icon-btn" id="nr-back">← 资料列表</button>
      <strong class="sheet-title">${escapeHtml(note.title || '复习资料')}</strong>
      <button class="icon-btn" style="color:var(--red);font-size:13px;" id="nr-del">删除</button>
    </div>
    <div class="sheet-body sheet-anim">
      <div class="card" style="display:flex;flex-direction:column;gap:8px;padding:12px;">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <span style="font-size:12px;color:var(--text-sub);">${escapeHtml(note.source || '电子讲义')} · ${(note.content || '').length} 字</span>
          <button class="btn btn-soft btn-sm" id="nr-copy" style="padding:5px 10px;">复制全文</button>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
          <button class="btn btn-primary btn-sm" id="nr-export-docx">导出 Word (.docx)</button>
          <button class="btn btn-outline btn-sm" id="nr-export-pdf">打印 / 转 PDF</button>
        </div>
      </div>
      <div class="card note-article" id="nr-article-body">
        ${renderMarkdownLite(note.content || '')}
      </div>
      ${
        Array.isArray(note.imageIds) && note.imageIds.length > 0
          ? `
            <div class="card" style="display:flex;flex-direction:column;gap:8px;padding:12px;">
              <div style="display:flex;justify-content:space-between;align-items:center;">
                <strong style="font-size:13.5px;color:var(--text);">🖼️ 本资料关联高清原图（${note.imageIds.length} 张）</strong>
                <span style="font-size:11px;color:var(--text-sub);">点击可全屏 3x 放大</span>
              </div>
              <div class="card-media-gallery" data-media-ids="${escapeHtml(note.imageIds.join(','))}"></div>
            </div>
          `
          : ''
      }
    </div>
  `;
  app.dom.sheetOverlay.classList.remove('hidden');

  const articleEl = document.getElementById('nr-article-body');
  renderMathIn(articleEl);
  hydrateMediaContainers(app.dom.sheetOverlay);

  document.getElementById('nr-back').onclick = () => openNotesSheet(app, deck.id);
  document.getElementById('nr-copy').onclick = async () => {
    try {
      await navigator.clipboard.writeText(`${note.title}\n\n${note.content}`);
      app.showToast('复习资料已复制');
    } catch {
      app.showToast('复制失败，请点导出 Word');
    }
  };

  document.getElementById('nr-export-docx').onclick = async () => {
    try {
      app.showToast('正在生成 Word (.docx) 文档...');
      const b64 = await buildDocxBase64(note.title || deck.name, note.content || '');
      const res = await exportOrShareFile({
        filename: `${note.title || deck.name}.docx`,
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        base64Data: b64,
        dialogTitle: '用 WPS 打开或分享 Word 复习资料'
      });
      openExportDoneModal(app, 'Word (.docx) 已导出', res.savedLocation, '可直接用手机 WPS / Word 打开阅读或打印，也可以直接转发微信/QQ 好友！');
    } catch (err) {
      app.showToast(`导出失败：${err.message || '请重试'}`);
    }
  };

  document.getElementById('nr-export-pdf').onclick = async () => {
    try {
      const rendered = articleEl ? articleEl.innerHTML : renderMarkdownLite(note.content || '');
      const printableHtml = buildPrintablePdfHtml(note.title || deck.name, rendered);
      const isNative = Boolean(window.Capacitor?.isNativePlatform?.());
      if (!isNative && typeof window.print === 'function') {
        const w = window.open('', '_blank');
        if (w) {
          w.document.open();
          w.document.write(printableHtml);
          w.document.close();
          setTimeout(() => w.print(), 300);
          return;
        }
      }
      const res = await exportOrShareFile({
        filename: `${note.title || deck.name}_打印转PDF.html`,
        mimeType: 'text/html;charset=utf-8',
        textData: printableHtml,
        dialogTitle: '用浏览器或 WPS 打开后另存为 PDF'
      });
      openExportDoneModal(
        app,
        '可打印 PDF 文档已导出',
        res.savedLocation,
        '用手机浏览器或 WPS 打开该文件，点击顶部「打印 / 另存为 PDF」即可直接保存成高清 PDF！'
      );
    } catch (err) {
      app.showToast(`导出失败：${err.message || '请重试'}`);
    }
  };

  document.getElementById('nr-del').onclick = () => {
    if (confirm(`确定删除「${note.title}」吗？`)) {
      app.store.deleteNoteFromDeck(deck.id, note.id);
      app.showToast('已删除该份资料');
      openNotesSheet(app, deck.id);
    }
  };
}

function openExportDoneModal(app, title, locationText, tipText) {
  const backdrop = document.createElement('div');
  backdrop.className = 'guide-backdrop';
  backdrop.innerHTML = `
    <div class="guide-modal">
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <strong style="font-size:16px;">${escapeHtml(title)}</strong>
        <button class="icon-btn" id="ed-close">关闭</button>
      </div>
      <div class="guide-method-card highlight">
        <span class="guide-tag">文件位置</span>
        <div class="guide-steps" style="word-break:break-all;">
          <strong>${escapeHtml(locationText)}</strong><br/>
          ${escapeHtml(tipText)}
        </div>
      </div>
      <button class="btn btn-primary btn-block" id="ed-ok">我知道了</button>
    </div>
  `;
  app.dom.appShell.appendChild(backdrop);
  const close = () => backdrop.remove();
  backdrop.addEventListener('click', e => { if (e.target === backdrop) close(); });
  backdrop.querySelector('#ed-close').onclick = close;
  backdrop.querySelector('#ed-ok').onclick = close;
}

function openNewNoteModal(app, deck) {
  const backdrop = document.createElement('div');
  backdrop.className = 'guide-backdrop';
  backdrop.innerHTML = `
    <div class="guide-modal">
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <strong style="font-size:16px;">新建复习资料笔记</strong>
        <button class="icon-btn" id="nn-close">取消</button>
      </div>
      <input class="text-input" id="nn-title" placeholder="资料标题（如：第3章必背公式总结）" />
      <textarea class="textarea-input" id="nn-body" style="min-height:170px;" placeholder="支持 Markdown 标题（## 章节）、**关键词加粗** 以及 LaTeX 公式..."></textarea>
      <button class="btn btn-primary btn-block" id="nn-save">保存到「${escapeHtml(deck.name)}」</button>
    </div>
  `;
  app.dom.appShell.appendChild(backdrop);
  const close = () => backdrop.remove();
  backdrop.addEventListener('click', e => { if (e.target === backdrop) close(); });
  backdrop.querySelector('#nn-close').onclick = close;
  backdrop.querySelector('#nn-save').onclick = () => {
    const title = backdrop.querySelector('#nn-title').value.trim() || '手写复习笔记';
    const content = backdrop.querySelector('#nn-body').value.trim();
    if (!content) {
      app.showToast('请先输入资料内容');
      return;
    }
    const note = app.store.addNoteToDeck(deck.id, {
      id: 'note_' + Date.now().toString(36),
      title,
      content,
      source: '手动新建',
      createdAt: Date.now()
    });
    close();
    app.showToast('复习资料已保存');
    openNotesSheet(app, deck.id, note.id);
  };
}

/** ==================== 2. 知识卡「按组背诵」分组大厅（自定义每组张数 + 历史组复习/重背） ==================== */
export function openFlashcardSession(app, deckId, resolveDiagramKey) {
  openFlashcardGroupsHub(app, deckId, resolveDiagramKey);
}

export function openFlashcardGroupsHub(app, deckId, resolveDiagramKey) {
  const deck = app.store.data.decks.find(d => d.id === deckId);
  if (!deck) return;
  const allFcs = app.store.getOrderedFlashcards(deck);
  const deckNotes = Array.isArray(deck.notes) ? deck.notes : [];
  const totalNoteChars = deckNotes.reduce((s, n) => s + (n.content || '').length, 0);

  if (allFcs.length === 0 && totalNoteChars === 0) {
    app.showToast('本课程暂无知识卡，可在「+ 导入题库」导入复习资料自动全量拆卡');
    return;
  }

  const groupSize = Math.max(5, Number(deck.fcGroupSize || app.store.data.settings.dailyCardGoal || 15));
  const totalGroups = allFcs.length > 0 ? Math.ceil(allFcs.length / groupSize) : 0;
  const savedGroups = deck.fcGroups || {};
  const isShuffled = Boolean(deck.fcShuffled);

  // 计算每组状态，并找出推荐的“下一组 / 进行中组”
  const groups = [];
  let recommendedIdx = -1;
  let completedGroupsCount = 0;

  for (let g = 0; g < totalGroups; g++) {
    const start = g * groupSize;
    const slice = allFcs.slice(start, start + groupSize);
    const saved = savedGroups[g] || null;
    const ratedCnt = saved?.ratedMap ? Object.keys(saved.ratedMap).length : 0;
    const status = saved?.status === 'done'
      ? 'done'
      : ratedCnt > 0 || (saved?.index || 0) > 0
        ? 'in_progress'
        : 'new';

    if (status === 'done') completedGroupsCount++;
    if (recommendedIdx === -1 && status !== 'done') recommendedIdx = g;

    const chapSet = [...new Set(slice.map(f => f.chapter || '核心考点'))];
    const firstChapter = isShuffled
      ? `全书打乱 · 含 ${chapSet.length} 个章节考点`
      : chapSet.length > 1
        ? `${chapSet[0]} 等 ${chapSet.length} 节`
        : chapSet[0] || '核心考点';
    groups.push({
      gIdx: g,
      startNum: start + 1,
      endNum: start + slice.length,
      count: slice.length,
      ratedCnt: status === 'done' ? slice.length : Math.min(ratedCnt, slice.length),
      status,
      firstChapter,
      saved
    });
  }
  if (recommendedIdx === -1 && groups.length > 0) recommendedIdx = 0;

  const recGroup = groups[recommendedIdx] || null;

  app.dom.sheetOverlay.innerHTML = `
    <div class="sheet-header">
      <button class="icon-btn" id="fcg-back">← 返回</button>
      <strong class="sheet-title">知识卡分组 · ${escapeHtml(deck.name)}</strong>
      <span class="type-badge" style="background:var(--green-soft);color:var(--green);">${completedGroupsCount}/${totalGroups} 组</span>
    </div>

    <div class="sheet-body sheet-anim">
      <!-- 自定义每组背诵张数 + 顺序/打乱切换 + 一键继续下一组 -->
      <div class="card" style="display:flex;flex-direction:column;gap:12px;">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <strong style="font-size:14px;">每组背诵设置</strong>
          <span style="font-size:12px;color:var(--text-sub);">共 ${allFcs.length} 张 · 分为 ${totalGroups} 组</span>
        </div>
        <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
          ${[10, 15, 20, 30]
            .map(n => `<button class="btn ${groupSize === n ? 'btn-primary' : 'btn-outline'} btn-sm" data-fc-size="${n}">${n} 张/组</button>`)
            .join('')}
          <input class="text-input" id="fcg-custom-size" type="number" min="5" max="100" value="${groupSize}" style="width:74px;padding:6px 8px;text-align:center;" title="自定义每组张数" />
        </div>

        <!-- 顺序按章背 / 彻底打乱全书背诵 -->
        <div class="fc-order-bar">
          <button class="btn ${!isShuffled ? 'btn-primary' : 'btn-outline'} btn-sm" id="fcg-order-seq" style="flex:1;">按章节顺序</button>
          <button class="btn ${isShuffled ? 'btn-primary' : 'btn-outline'} btn-sm" id="fcg-order-shuffle" style="flex:1;">打乱全书背诵</button>
          ${isShuffled ? `<button class="btn btn-soft btn-sm" id="fcg-reshuffle" title="重新随机打乱全部卡片顺序">重洗</button>` : ''}
        </div>

        ${
          recGroup
            ? `<button class="btn btn-primary btn-block" id="fcg-continue-next">
                ${
                  recGroup.status === 'in_progress'
                    ? `继续背第 ${recGroup.gIdx + 1} 组（上次到 ${recGroup.ratedCnt}/${recGroup.count} 张）`
                    : completedGroupsCount === totalGroups
                      ? `全部 ${totalGroups} 组已背完 · 复习第 1 组`
                      : `开始背第 ${recGroup.gIdx + 1} 组（第 ${recGroup.startNum}~${recGroup.endNum} 张）`
                }
              </button>`
            : `<div style="font-size:12.5px;color:var(--text-sub);text-align:center;padding:4px 0;">本课还没有知识卡，点击下方按钮一键从复习资料全量拆卡！</div>`
        }
      </div>

      ${
        totalNoteChars > 0
          ? `
            <div class="fc-rebuild-card">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
                <strong style="font-size:13.5px;color:var(--text);">觉得知识卡不全？一键全书全量重拆</strong>
                <span class="type-badge" style="background:var(--primary-soft);color:var(--primary);">已有 ${totalNoteChars} 字资料</span>
              </div>
              <div style="font-size:12px;color:var(--text-sub);line-height:1.55;">
                直接基于本课程已保存的完整复习资料，逐段把<strong>全部概念、1/2/3/4 分点列举、公式与对比</strong> 100% 拆成独立知识卡（绝不限张数、绝不漏章，且保留你原有的题库与错题）。
              </div>
              <button class="btn btn-soft btn-sm btn-block" id="fcg-rebuild-btn">从本课复习资料全量重拆知识卡</button>
            </div>
          `
          : ''
      }

      ${
        groups.length > 0
          ? `
            <div class="section-label">
              <span>全部分组（${isShuffled ? '已全局打乱 · 打破顺序死记' : '按章节排布'} · 已背完随时复习）</span>
            </div>

            <div class="fc-group-list">
              ${groups
                .map(g => {
                  const badgeHtml =
                    g.status === 'done'
                      ? `<span class="type-badge" style="background:var(--green-soft);color:var(--green);">已背完 ✓</span>`
                      : g.status === 'in_progress'
                        ? `<span class="resume-pill">进行中 ${g.ratedCnt}/${g.count}</span>`
                        : `<span class="type-badge">未开始</span>`;
                  const pct = Math.round((g.ratedCnt / g.count) * 100);
                  return `
                    <div class="fc-group-card status-${g.status}" data-open-group="${g.gIdx}">
                      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
                        <strong style="font-size:14.5px;color:var(--text);">第 ${g.gIdx + 1} 组 <span style="font-weight:500;font-size:12px;color:var(--text-sub);">（第 ${g.startNum}~${g.endNum} 张）</span></strong>
                        ${badgeHtml}
                      </div>
                      <div style="font-size:12px;color:var(--text-sub);display:flex;justify-content:space-between;align-items:center;">
                        <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(g.firstChapter)}</span>
                        <span style="color:var(--primary);font-weight:700;flex-shrink:0;">${g.status === 'done' ? '复习 / 重背 ›' : g.status === 'in_progress' ? '继续背 ›' : '开背 ›'}</span>
                      </div>
                      <div class="progress-track" style="height:4px;"><div class="progress-fill" style="width:${pct}%;background:${g.status === 'done' ? 'var(--green)' : 'var(--primary)'};"></div></div>
                    </div>
                  `;
                })
                .join('')}
            </div>
          `
          : ''
      }
    </div>
  `;
  app.dom.sheetOverlay.classList.remove('hidden');

  document.getElementById('fcg-back').onclick = () => { app.closeSheet(); app.render(); };

  const applyNewSize = sz => {
    const clean = Math.max(5, Math.min(100, Number(sz) || 15));
    if (clean === groupSize) return;
    app.store.setDeckFcGroupSize(deck.id, clean);
    app.showToast(`已调整为每组 ${clean} 张（共 ${Math.ceil(allFcs.length / clean)} 组）`);
    openFlashcardGroupsHub(app, deck.id, resolveDiagramKey);
  };

  app.dom.sheetOverlay.querySelectorAll('[data-fc-size]').forEach(b => {
    b.onclick = () => applyNewSize(Number(b.dataset.fcSize));
  });
  document.getElementById('fcg-custom-size').onchange = e => applyNewSize(Number(e.target.value));

  document.getElementById('fcg-order-seq').onclick = () => {
    if (!isShuffled) return;
    hapticTap('light');
    app.store.setDeckFcShuffle(deck.id, false);
    app.showToast('已切换为「按章节顺序」排布');
    openFlashcardGroupsHub(app, deck.id, resolveDiagramKey);
  };
  document.getElementById('fcg-order-shuffle').onclick = () => {
    if (isShuffled) return;
    hapticTap('light');
    app.store.setDeckFcShuffle(deck.id, true, true);
    app.showToast(`已将全部 ${allFcs.length} 张知识卡打乱重新分组`);
    openFlashcardGroupsHub(app, deck.id, resolveDiagramKey);
  };
  const reshuffleBtn = document.getElementById('fcg-reshuffle');
  if (reshuffleBtn) {
    reshuffleBtn.onclick = () => {
      hapticTap('light');
      app.store.setDeckFcShuffle(deck.id, true, true);
      app.showToast('已重新随机洗牌全部知识卡');
      openFlashcardGroupsHub(app, deck.id, resolveDiagramKey);
    };
  }

  const rebuildBtn = document.getElementById('fcg-rebuild-btn');
  if (rebuildBtn) {
    rebuildBtn.onclick = () => openRebuildFlashcardsModal(app, deck, resolveDiagramKey);
  }

  const continueBtn = document.getElementById('fcg-continue-next');
  if (continueBtn && recGroup) {
    continueBtn.onclick = () => {
      launchFlashcardGroup(app, deck.id, recGroup.gIdx, resolveDiagramKey, {
        mode: recGroup.status === 'done' ? 'review' : 'study'
      });
    };
  }

  app.dom.sheetOverlay.querySelectorAll('[data-open-group]').forEach(el => {
    el.onclick = () => {
      const gIdx = Number(el.dataset.openGroup);
      const grp = groups[gIdx];
      if (grp.status === 'done') {
        openGroupActionModal(app, grp, () => {
          launchFlashcardGroup(app, deck.id, gIdx, resolveDiagramKey, { mode: 'review' });
        }, () => {
          launchFlashcardGroup(app, deck.id, gIdx, resolveDiagramKey, { mode: 'redo' });
        });
      } else {
        launchFlashcardGroup(app, deck.id, gIdx, resolveDiagramKey, { mode: 'study' });
      }
    };
  });
}

/** 弹窗：从本课已有「复习资料」一键全量重拆知识卡（可选同步补充多角度专项强化题） */
function openRebuildFlashcardsModal(app, deck, resolveDiagramKey) {
  const deckNotes = Array.isArray(deck.notes) ? deck.notes : [];
  const fullNotesText = deckNotes.map(n => `## ${n.title || '复习资料'}\n\n${n.content || ''}`).join('\n\n---\n\n').trim();
  const aiCfg = app.store.data.settings?.ai || {};
  const hasKey = Boolean(aiCfg.apiKey && aiCfg.apiKey.trim());
  const prov = AI_PROVIDERS[aiCfg.provider || 'deepseek'] || AI_PROVIDERS.deepseek;
  const estChunks = Math.min(36, Math.max(1, Math.ceil(fullNotesText.length / 2000)));
  const estCnyOnlyFc = ((fullNotesText.length * 1.45 + estChunks * 550) / 10000) * (prov.pricePer10kInCny || 0)
    + ((estChunks * 1800) / 10000) * (prov.pricePer10kOutCny || 0);
  const fmtFee = v => (prov.isFree || v <= 0 ? '预计 ¥0（免费额度）' : v < 0.01 ? '约 ¥0.005~0.01' : `约 ¥${v.toFixed(3)}`);

  const backdrop = document.createElement('div');
  backdrop.className = 'guide-backdrop';
  backdrop.innerHTML = `
    <div class="guide-modal" style="max-height:86vh;overflow-y:auto;">
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <strong style="font-size:16px;">全量重拆本课知识卡</strong>
        <button class="icon-btn" id="rb-close">关闭</button>
      </div>

      <div class="guide-method-card highlight" style="margin:0;">
        <span class="guide-tag green">不丢原题库 · 不丢错题本</span>
        <div class="guide-steps">
          已检测到本课保存的 <strong>${deckNotes.length} 份完整复习资料（共 ${fullNotesText.length} 字，约分 ${estChunks} 段）</strong>。<br/>
          将逐段 100% 原子化拆解全部定义、<strong>1/2/3/4 分点列举</strong>、公式与对比，彻底告别“只出几张卡”的漏章问题！
        </div>
      </div>

      ${
        hasKey
          ? `
            <div style="display:flex;flex-direction:column;gap:8px;">
              <label class="card" style="padding:11px 12px;display:flex;align-items:flex-start;gap:10px;cursor:pointer;border:1.5px solid var(--primary);" id="rb-opt-1">
                <input type="radio" name="rb-mode" value="fc_only" checked style="margin-top:3px;" />
                <div style="font-size:12.5px;line-height:1.5;">
                  <strong style="color:var(--text);">仅全量重拆知识卡（推荐）</strong><br/>
                  <span style="color:var(--text-sub);">替换当前 ${deck.flashcards?.length || 0} 张旧卡为覆盖全书的完整知识卡，保留原有题库与错题 · ${fmtFee(estCnyOnlyFc)}</span>
                </div>
              </label>
              <label class="card" style="padding:11px 12px;display:flex;align-items:flex-start;gap:10px;cursor:pointer;" id="rb-opt-2">
                <input type="radio" name="rb-mode" value="fc_and_drills" style="margin-top:3px;" />
                <div style="font-size:12.5px;line-height:1.5;">
                  <strong style="color:var(--text);">全量重拆知识卡 + 补充多角度强化题</strong><br/>
                  <span style="color:var(--text-sub);">拆完知识卡后，再围绕考点「一鱼多吃」生成一批多选/填空/判断/论述追加进四大专项 · ${fmtFee(estCnyOnlyFc * 2)}</span>
                </div>
              </label>
            </div>
            <div style="font-size:11.5px;color:var(--text-sub);line-height:1.5;">
              当前模型：<strong>${escapeHtml(aiCfg.model || prov.model)}</strong>（费用按官方 API 按量计费估算，实际以平台账单为准）
            </div>
            <div id="rb-status" class="hidden" style="font-size:12.5px;color:var(--primary);background:var(--primary-soft);padding:10px 12px;border-radius:10px;line-height:1.5;"></div>
            <button class="btn btn-primary btn-block" id="rb-start">开始逐段全量拆解</button>
          `
          : `
            <div class="guide-method-card" style="margin:0;">
              <span class="guide-tag">未填写 API Key · 同样支持零费用补全</span>
              <div class="guide-steps">
                1. 你可去「我的」填写 <strong>DeepSeek</strong> 或免费 <strong>智谱 GLM-4.7</strong> API Key 实现一键自动全量重拆；<br/>
                2. 或点下方按钮一键复制新版【全量拆卡提示词】，连同你的复习资料发给免费 <strong>豆包 App</strong>，再导入生成的 Word/MD 即可！
              </div>
            </div>
            <button class="btn btn-primary btn-block" id="rb-copy-prompt">复制新版全量拆卡提示词（给豆包用）</button>
            <button class="btn btn-outline btn-block" id="rb-go-settings">去「我的」配置 API Key</button>
          `
      }
    </div>
  `;
  app.dom.appShell.appendChild(backdrop);

  let running = false;
  const close = () => {
    if (running) {
      app.showToast('正在逐段全量拆解中，请稍候片刻...');
      return;
    }
    backdrop.remove();
  };
  backdrop.addEventListener('click', e => { if (e.target === backdrop) close(); });
  backdrop.querySelector('#rb-close').onclick = close;

  if (!hasKey) {
    backdrop.querySelector('#rb-copy-prompt').onclick = async () => {
      try {
        await navigator.clipboard.writeText(AI_EXPORT_PROMPT);
        app.showToast('已复制新版全量拆卡提示词，发给豆包即可！');
      } catch {
        app.showToast('复制失败，请前往「导入题库 -> 方案一」复制');
      }
    };
    backdrop.querySelector('#rb-go-settings').onclick = () => {
      close();
      app.closeSheet();
      app.switchTab('settings');
    };
    return;
  }

  const opt1 = backdrop.querySelector('#rb-opt-1');
  const opt2 = backdrop.querySelector('#rb-opt-2');
  const syncRadioStyle = () => {
    const isBoth = backdrop.querySelector('input[name="rb-mode"]:checked')?.value === 'fc_and_drills';
    opt1.style.borderColor = isBoth ? 'var(--border)' : 'var(--primary)';
    opt2.style.borderColor = isBoth ? 'var(--primary)' : 'var(--border)';
  };
  backdrop.querySelectorAll('input[name="rb-mode"]').forEach(r => { r.onchange = syncRadioStyle; });

  const startBtn = backdrop.querySelector('#rb-start');
  const statusBox = backdrop.querySelector('#rb-status');
  startBtn.onclick = async () => {
    if (running) return;
    const alsoDrills = backdrop.querySelector('input[name="rb-mode"]:checked')?.value === 'fc_and_drills';
    running = true;
    startBtn.disabled = true;
    startBtn.textContent = '正在逐段全量拆解中...';
    statusBox.classList.remove('hidden');
    statusBox.textContent = '正在准备复习资料分段...';

    try {
      const res = await rebuildFlashcardsFromExistingNotes({
        courseName: deck.name,
        notesText: fullNotesText,
        alsoGenerateDrills: alsoDrills,
        aiConfig: aiCfg,
        onProgress: msg => { statusBox.textContent = msg; }
      });
      if (!res.flashcards || res.flashcards.length === 0) {
        throw new Error('未能拆出有效知识卡，请稍后重试');
      }
      app.store.replaceDeckFlashcards(deck.id, res.flashcards, res.cards);
      running = false;
      backdrop.remove();
      app.showToast(`全量重拆成功！共生成 ${res.flashcards.length} 张知识卡${res.cards.length > 0 ? ` + ${res.cards.length} 道强化题` : ''}`);
      openFlashcardGroupsHub(app, deck.id, resolveDiagramKey);
    } catch (err) {
      running = false;
      startBtn.disabled = false;
      startBtn.textContent = '重试全量拆解';
      statusBox.textContent = err?.message || '拆解中断，请检查网络或 API Key 后重试';
      app.showToast(err?.message || '全量拆解失败');
    }
  };
}

function openGroupActionModal(app, grp, onReview, onRedo) {
  const backdrop = document.createElement('div');
  backdrop.className = 'guide-backdrop';
  backdrop.innerHTML = `
    <div class="guide-modal">
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <strong style="font-size:16px;">第 ${grp.gIdx + 1} 组（第 ${grp.startNum}~${grp.endNum} 张）</strong>
        <button class="icon-btn" id="ga-close">取消</button>
      </div>
      <div class="guide-method-card highlight">
        <span class="guide-tag green">本组已背完 ✓</span>
        <div class="guide-steps">
          你可以直接翻看复习本组的 ${grp.count} 张知识卡，或清空本组记录重新过一遍自测。
        </div>
      </div>
      <button class="btn btn-primary btn-block" id="ga-review">复习本组知识卡（自由翻看）</button>
      <button class="btn btn-outline btn-block" id="ga-redo">重背本组（重新自测评分）</button>
    </div>
  `;
  app.dom.appShell.appendChild(backdrop);
  const close = () => backdrop.remove();
  backdrop.addEventListener('click', e => { if (e.target === backdrop) close(); });
  backdrop.querySelector('#ga-close').onclick = close;
  backdrop.querySelector('#ga-review').onclick = () => { close(); onReview(); };
  backdrop.querySelector('#ga-redo').onclick = () => { close(); onRedo(); };
}

/** ==================== 3. 单组 3D 对折知识卡背诵页（支持左右滑切卡 + AI 老师追问） ==================== */
function launchFlashcardGroup(app, deckId, groupIdx, resolveDiagramKey, { mode = 'study' } = {}) {
  const deck = app.store.data.decks.find(d => d.id === deckId);
  if (!deck) return;
  const allFcs = app.store.getOrderedFlashcards(deck);
  const groupSize = Math.max(5, Number(deck.fcGroupSize || 15));
  const totalGroups = Math.ceil(allFcs.length / groupSize);
  const slice = allFcs.slice(groupIdx * groupSize, (groupIdx + 1) * groupSize);
  if (slice.length === 0) return;

  const saved = mode === 'study' ? deck.fcGroups?.[groupIdx] : null;
  const prevRatedMap = saved?.ratedMap || {};

  const queue = slice.map(fc => {
    const prevR = mode === 'study' ? prevRatedMap[fc.id] : null;
    return {
      fc,
      flipped: mode === 'review' ? true : Boolean(prevR),
      rated: mode === 'study' ? Boolean(prevR) : false,
      rating: prevR || null,
      isRetry: false
    };
  });

  const firstUnrated = queue.findIndex(q => !q.rated);
  const state = {
    deckId: deck.id,
    deckName: deck.name,
    groupIdx,
    totalGroups,
    mode, // 'study' | 'review' | 'redo'
    queue,
    index: mode === 'review' ? 0 : firstUnrated === -1 ? 0 : firstUnrated,
    masteredCount: queue.filter(q => q.rating === 'good').length,
    finished: false
  };

  const persistGroup = (status = 'in_progress') => {
    if (state.mode === 'review') return;
    const ratedMap = {};
    for (const q of state.queue) {
      if (!q.isRetry && q.rated && q.rating) ratedMap[q.fc.id] = q.rating;
    }
    app.store.saveDeckFcGroupProgress(deck.id, groupIdx, {
      status,
      index: state.index,
      ratedMap
    });
  };

  const findNextUnrated = fromIdx => {
    for (let i = fromIdx; i < state.queue.length; i++) if (!state.queue[i].rated) return i;
    for (let i = 0; i < Math.min(fromIdx, state.queue.length); i++) if (!state.queue[i].rated) return i;
    return -1;
  };

  const renderBottomBar = item => {
    const fc = item.fc;
    const nextUnrated = findNextUnrated(state.index + 1);
    if (state.mode === 'review' || item.rated) {
      return `
        <div class="rating-bar" style="grid-template-columns:1fr 1fr;">
          <button class="btn btn-outline btn-block" id="fc-prev-btm" ${state.index === 0 ? 'disabled' : ''}>← 上一张</button>
          ${
            state.mode !== 'review' && nextUnrated === -1
              ? `<button class="btn btn-primary btn-block" id="fc-finish-btm">完成第 ${groupIdx + 1} 组</button>`
              : `<button class="btn btn-primary btn-block" id="fc-next-btm" ${state.mode === 'review' && state.index >= state.queue.length - 1 ? 'disabled' : ''}>${state.index < state.queue.length - 1 ? '下一张 →' : `去未背第 ${nextUnrated + 1} 张 →`}</button>`
          }
        </div>
      `;
    }
    if (item.flipped) {
      return `
        <div class="rating-bar">
          <button class="rate-btn rate-again" data-fc-rate="again">
            <span>没记住</span>
            <small>${formatNextInterval('again', fc)}</small>
          </button>
          <button class="rate-btn rate-hard" data-fc-rate="hard">
            <span>有印象</span>
            <small>${formatNextInterval('hard', fc)}</small>
          </button>
          <button class="rate-btn rate-good" data-fc-rate="good">
            <span>背熟了</span>
            <small>${formatNextInterval('good', fc)}</small>
          </button>
        </div>
      `;
    }
    return `
      <div class="rating-bar" style="grid-template-columns:1fr;">
        <button class="btn btn-primary btn-block" id="fc-flip-btn">展开知识卡查看背面要点</button>
      </div>
    `;
  };

  const render = () => {
    if (state.finished) {
      persistGroup('done');
      const baseCount = slice.length;
      const pctMastered = baseCount > 0 ? Math.round((state.masteredCount / baseCount) * 100) : 100;
      const hasNextGroup = groupIdx + 1 < totalGroups;
      const streak = app.store.data.stats.streakDays || 1;

      app.dom.sheetOverlay.innerHTML = `
        <div class="sheet-header">
          <button class="icon-btn" id="fc-done-hub">← 分组大厅</button>
          <strong class="sheet-title">第 ${groupIdx + 1} 组 · 完成</strong>
          <span style="width:44px;flex-shrink:0;"></span>
        </div>
        <div class="sheet-body sheet-anim" style="justify-content:center;align-items:center;text-align:center;">
          <div class="card" style="width:100%;padding:26px 20px;display:flex;flex-direction:column;align-items:center;gap:12px;">
            ${buildProgressRingSvg(pctMastered, '本组背熟', 'var(--green)')}
            <div style="font-size:16px;font-weight:800;">第 ${groupIdx + 1} 组（${baseCount} 张）背诵完成！</div>
            <div style="font-size:12.5px;color:var(--text-sub);line-height:1.55;">
              本组直接背熟 ${state.masteredCount}/${baseCount} 张 · 已收录至已完成分组，随时可回来复习<br/>
              连续坚持复习第 <strong>${streak}</strong> 天
            </div>
            ${
              hasNextGroup
                ? `<button class="btn btn-primary btn-block" id="fc-next-group">继续背下一组（第 ${groupIdx + 2} 组）</button>`
                : `<button class="btn btn-primary btn-block" id="fc-go-quiz">全部组已背完 · 立刻去刷题巩固</button>`
            }
            <button class="btn btn-outline btn-block" id="fc-review-this">复习刚刚背完的第 ${groupIdx + 1} 组</button>
            <button class="btn btn-soft btn-block" id="fc-back-hub">返回知识卡分组大厅</button>
          </div>
        </div>
      `;
      app.dom.sheetOverlay.classList.remove('hidden');
      hapticTap('success');

      document.getElementById('fc-done-hub').onclick = () => openFlashcardGroupsHub(app, deck.id, resolveDiagramKey);
      document.getElementById('fc-back-hub').onclick = () => openFlashcardGroupsHub(app, deck.id, resolveDiagramKey);
      document.getElementById('fc-review-this').onclick = () =>
        launchFlashcardGroup(app, deck.id, groupIdx, resolveDiagramKey, { mode: 'review' });
      const nxtBtn = document.getElementById('fc-next-group');
      if (nxtBtn) {
        nxtBtn.onclick = () => launchFlashcardGroup(app, deck.id, groupIdx + 1, resolveDiagramKey, { mode: 'study' });
      }
      const quizBtn = document.getElementById('fc-go-quiz');
      if (quizBtn) {
        quizBtn.onclick = () => {
          app.closeSheet();
          app.startCourseSession(deck.id, 'random');
        };
      }
      return;
    }

    const item = state.queue[state.index];
    const fc = item.fc;
    const ratedTotal = state.queue.filter(q => q.rated).length;
    const pct = state.mode === 'review'
      ? Math.round(((state.index + 1) / state.queue.length) * 100)
      : Math.round((ratedTotal / state.queue.length) * 100);
    const nextUnrated = findNextUnrated(state.index + 1);

    const diagKey = resolveDiagramKey ? resolveDiagramKey({ prompt: fc.front, answer: fc.back, diagram: fc.diagram }) : null;
    const diagHtml = diagKey && DIAGRAMS[diagKey]
      ? `
        <div class="diagram-card" style="margin-top:10px;">
          ${DIAGRAMS[diagKey].svg}
          <div class="diagram-caption">${escapeHtml(DIAGRAMS[diagKey].caption)}</div>
        </div>
      `
      : '';

    app.dom.sheetOverlay.innerHTML = `
      <div class="sheet-header">
        <button class="icon-btn" id="fc-back">← 分组</button>
        <strong class="sheet-title">第 ${groupIdx + 1} 组${state.mode === 'review' ? '·复习' : ''} · ${state.index + 1}/${state.queue.length}</strong>
        <span style="font-size:11.5px;color:var(--text-sub);white-space:nowrap;flex-shrink:0;">可左右滑切卡</span>
      </div>
      <div class="progress-track" style="border-radius:0;height:3px;"><div class="progress-fill" style="width:${pct}%;background:var(--green);"></div></div>

      <div class="study-nav-bar">
        <button class="nav-step-btn" id="fc-nav-prev" ${state.index === 0 ? 'disabled' : ''}>‹ 上张</button>
        <div class="q-pills-scroll">
          ${state.queue
            .map((q, idx) => {
              let cls = 'q-pill';
              if (q.rated) cls += ` rated-${q.rating}`;
              else if (q.flipped) cls += ' answered-unrated';
              if (idx === state.index) cls += ' current';
              return `<button class="${cls}" data-fc-goto="${idx}">${idx + 1}</button>`;
            })
            .join('')}
        </div>
        <button class="nav-step-btn" id="fc-nav-next" ${state.index >= state.queue.length - 1 ? 'disabled' : ''}>下张 ›</button>
      </div>

      <div class="sheet-body sheet-anim" id="fc-swipe-area">
        <div class="fold-card-shell ${item.flipped ? 'is-unfolded' : ''}" id="fc-fold-shell">
          <div class="fold-top" id="fc-card-tap">
            <div class="card-tags">
              <span>${escapeHtml(fc.chapter || '核心概念')}${item.isRetry ? ' · 本组巩固重背' : ''}</span>
              <span class="type-badge" style="background:var(--green-soft);color:var(--green);">第 ${groupIdx + 1} 组 · 对折卡</span>
            </div>

            <div class="flashcard-front-text">
              ${formatFrontText(fc.front)}
            </div>

            <div class="fold-hint-pill" id="fc-fold-hint">
              ${item.flipped ? '▲ 轻点上半卡片可重新折起自测' : '▼ 轻点卡片，沿折痕展开背面答案'}
            </div>
          </div>

          <div class="fold-crease"></div>

          <div class="fold-bottom-wrap">
            <div class="fold-bottom-inner">
              <div class="fold-bottom-flap">
                <div class="flashcard-back-box">
                  <div style="font-size:11.5px;font-weight:700;color:var(--green);margin-bottom:6px;">展开背面 · 必背核心要点</div>
                  <div style="font-size:14.5px;line-height:1.75;color:var(--text);">
                    ${highlightKeywords(fc.back, fc.keywords)}
                  </div>
                  ${fc.tip ? `<div class="flashcard-tip">记忆提示：${escapeHtml(fc.tip)}</div>` : ''}
                  ${diagHtml}
                  <button class="btn btn-outline btn-sm btn-block" id="fc-ask-ai" style="margin-top:10px;display:flex;align-items:center;justify-content:center;gap:6px;">
                    ${ICONS.ai}<span>没看懂？追问 AI 老师</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div id="fc-bottom-host">${renderBottomBar(item)}</div>
    `;
    app.dom.sheetOverlay.classList.remove('hidden');

    renderMathIn(document.getElementById('fc-fold-shell'));

    const curPill = app.dom.sheetOverlay.querySelector('.q-pill.current');
    if (curPill && curPill.scrollIntoView) {
      curPill.scrollIntoView({ behavior: 'auto', inline: 'center', block: 'nearest' });
    }

    const go = idx => {
      if (idx < 0 || idx >= state.queue.length) return;
      hapticTap('light');
      state.index = idx;
      persistGroup('in_progress');
      render();
    };

    bindHorizontalSwipe(document.getElementById('fc-swipe-area'), {
      onSwipeLeft: () => go(state.index + 1),
      onSwipeRight: () => go(state.index - 1)
    });

    const bindBottomEvents = () => {
      const flipBtn = document.getElementById('fc-flip-btn');
      if (flipBtn) flipBtn.onclick = () => triggerUnfold(true);

      const pBtm = document.getElementById('fc-prev-btm');
      if (pBtm) pBtm.onclick = () => go(state.index - 1);
      const nBtm = document.getElementById('fc-next-btm');
      if (nBtm) nBtm.onclick = () => go(state.index < state.queue.length - 1 ? state.index + 1 : nextUnrated);
      const fBtm = document.getElementById('fc-finish-btm');
      if (fBtm) fBtm.onclick = () => { state.finished = true; render(); };

      app.dom.sheetOverlay.querySelectorAll('[data-fc-rate]').forEach(btn => {
        btn.onclick = () => {
          if (item.rated) return;
          const rating = btn.dataset.fcRate;
          hapticTap(rating === 'good' ? 'success' : rating === 'again' ? 'error' : 'light');
          reviewCardSRS(fc, rating);
          app.store.recordMemorizeTick();
          item.rated = true;
          item.rating = rating;

          if (rating === 'good' && !item.isRetry) {
            state.masteredCount += 1;
          } else if (rating === 'again') {
            state.queue.push({ fc, flipped: false, rated: false, rating: null, isRetry: true });
          }

          const nxt = findNextUnrated(state.index + 1);
          if (nxt === -1) {
            state.finished = true;
          } else {
            state.index = nxt;
            persistGroup('in_progress');
          }
          render();
        };
      });
    };

    const triggerUnfold = nextState => {
      hapticTap('light');
      item.flipped = nextState;
      const shell = document.getElementById('fc-fold-shell');
      const hint = document.getElementById('fc-fold-hint');
      if (shell) shell.classList.toggle('is-unfolded', item.flipped);
      if (hint) hint.textContent = item.flipped ? '▲ 轻点上半卡片可重新折起自测' : '▼ 轻点卡片，沿折痕展开背面答案';
      const btmHost = document.getElementById('fc-bottom-host');
      if (btmHost) {
        btmHost.innerHTML = renderBottomBar(item);
        bindBottomEvents();
      }
    };

    document.getElementById('fc-back').onclick = () => {
      persistGroup('in_progress');
      openFlashcardGroupsHub(app, deck.id, resolveDiagramKey);
    };
    document.getElementById('fc-nav-prev').onclick = () => go(state.index - 1);
    document.getElementById('fc-nav-next').onclick = () => go(state.index + 1);
    app.dom.sheetOverlay.querySelectorAll('[data-fc-goto]').forEach(b => {
      b.onclick = () => go(Number(b.dataset.fcGoto));
    });
    const askBtn = document.getElementById('fc-ask-ai');
    if (askBtn) {
      askBtn.onclick = e => {
        e.stopPropagation();
        openAiTutorModal(app, {
          deckName: deck.name,
          prompt: fc.front,
          answer: fc.back,
          explain: fc.tip || ''
        });
      };
    }

    const cardTap = document.getElementById('fc-card-tap');
    if (cardTap) cardTap.onclick = () => triggerUnfold(!item.flipped);

    bindBottomEvents();
  };

  render();
}
