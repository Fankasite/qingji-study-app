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

function highlightKeywords(text, keywords = []) {
  let html = escapeHtml(text).replace(/\n/g, '<br/>');
  for (const kw of keywords || []) {
    if (!kw || kw.length < 2) continue;
    const safeKw = escapeHtml(kw);
    html = html.replace(safeKw, `<span class="kw-mark">${safeKw}</span>`);
  }
  return html;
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
  const allFcs = Array.isArray(deck.flashcards) ? deck.flashcards : [];
  if (allFcs.length === 0) {
    app.showToast('本课程暂无知识卡，可在「+ 导入题库」导入资料自动生成');
    return;
  }

  const groupSize = Math.max(5, Number(deck.fcGroupSize || app.store.data.settings.dailyCardGoal || 15));
  const totalGroups = Math.ceil(allFcs.length / groupSize);
  const savedGroups = deck.fcGroups || {};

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

    const firstChapter = slice[0]?.chapter || '核心考点';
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
  if (recommendedIdx === -1) recommendedIdx = 0;

  const recGroup = groups[recommendedIdx];

  app.dom.sheetOverlay.innerHTML = `
    <div class="sheet-header">
      <button class="icon-btn" id="fcg-back">← 返回</button>
      <strong class="sheet-title">知识卡分组 · ${escapeHtml(deck.name)}</strong>
      <span class="type-badge" style="background:var(--green-soft);color:var(--green);">${completedGroupsCount}/${totalGroups} 组</span>
    </div>

    <div class="sheet-body sheet-anim">
      <!-- 自定义每组背诵张数 + 一键继续下一组 -->
      <div class="card" style="display:flex;flex-direction:column;gap:12px;">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <strong style="font-size:14px;">自定义每组背诵张数</strong>
          <span style="font-size:12px;color:var(--text-sub);">共 ${allFcs.length} 张 · 分为 ${totalGroups} 组</span>
        </div>
        <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
          ${[10, 15, 20, 30]
            .map(n => `<button class="btn ${groupSize === n ? 'btn-primary' : 'btn-outline'} btn-sm" data-fc-size="${n}">${n} 张/组</button>`)
            .join('')}
          <input class="text-input" id="fcg-custom-size" type="number" min="5" max="100" value="${groupSize}" style="width:74px;padding:6px 8px;text-align:center;" title="自定义每组张数" />
        </div>
        <button class="btn btn-primary btn-block" id="fcg-continue-next">
          ${
            recGroup.status === 'in_progress'
              ? `继续背第 ${recGroup.gIdx + 1} 组（上次到 ${recGroup.ratedCnt}/${recGroup.count} 张）`
              : completedGroupsCount === totalGroups
                ? `全部 ${totalGroups} 组已背完 · 复习第 1 组`
                : `开始背第 ${recGroup.gIdx + 1} 组（第 ${recGroup.startNum}~${recGroup.endNum} 张）`
          }
        </button>
      </div>

      <div class="section-label">
        <span>全部分组（已背完的组可随时进入复习或重背）</span>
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

  document.getElementById('fcg-continue-next').onclick = () => {
    launchFlashcardGroup(app, deck.id, recGroup.gIdx, resolveDiagramKey, {
      mode: recGroup.status === 'done' ? 'review' : 'study'
    });
  };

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
  const allFcs = Array.isArray(deck.flashcards) ? deck.flashcards : [];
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
              ${escapeHtml(fc.front)}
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
