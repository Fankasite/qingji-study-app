/**
 * IndexedDB 原始无损画质图库 + 全屏高清放大预览器 (v2.3.0)
 * - 零压缩存储 PPTX/DOCX 自动提取的原图、PDF 高清渲染页图、以及用户手动附加的题干/解析原图截图
 * - 突破 localStorage 5MB 上限，支持上百 MB 离线原图持久化存储
 * - 提供全屏高清 Lightbox（支持 1x / 2x / 3x 放大与滑动查看小字公式与流程图）
 */

const DB_NAME = 'qingji_media_vault_v1';
const STORE_NAME = 'images';
const DB_VERSION = 1;

let dbPromise = null;
const memoryUrlCache = new Map();

function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('当前环境不支持 IndexedDB 原图库'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex('deckId', 'deckId', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('无法打开原图库'));
  });
  return dbPromise;
}

function genImgId() {
  return 'img_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
}

export function dataUrlToBlob(dataUrl, fallbackMime = 'image/png') {
  const parts = String(dataUrl || '').split(',');
  const mimeMatch = parts[0]?.match(/data:([^;]+);base64/i);
  const mime = mimeMatch ? mimeMatch[1] : fallbackMime;
  const binStr = atob(parts[1] || '');
  const len = binStr.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) bytes[i] = binStr.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

export function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('读取图片数据失败'));
    reader.readAsDataURL(blob);
  });
}

/** 无损原画质写入 IndexedDB，返回元数据 { id, deckId, name, pageLabel, caption, mimeType, sizeBytes, createdAt } */
export async function saveImageAsset({ id, deckId = '', blob = null, dataUrl = '', name = '原图.png', pageLabel = '', caption = '', mimeType = '' }) {
  const finalBlob = blob || (dataUrl ? dataUrlToBlob(dataUrl, mimeType || 'image/png') : null);
  if (!finalBlob) throw new Error('无效的图片内容');

  const finalId = id || genImgId();
  const record = {
    id: finalId,
    deckId: String(deckId || ''),
    name: String(name || '原图.png'),
    pageLabel: String(pageLabel || ''),
    caption: String(caption || pageLabel || name || ''),
    mimeType: mimeType || finalBlob.type || 'image/png',
    sizeBytes: finalBlob.size,
    blob: finalBlob,
    createdAt: Date.now()
  };

  const db = await openDb();
  await new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('写入原图库失败'));
  });

  if (memoryUrlCache.has(finalId)) {
    try { URL.revokeObjectURL(memoryUrlCache.get(finalId)); } catch {}
  }
  const objUrl = URL.createObjectURL(finalBlob);
  memoryUrlCache.set(finalId, objUrl);

  return {
    id: record.id,
    deckId: record.deckId,
    name: record.name,
    pageLabel: record.pageLabel,
    caption: record.caption,
    mimeType: record.mimeType,
    sizeBytes: record.sizeBytes,
    url: objUrl
  };
}

/** 读取单张原图记录（含可渲染的 objectUrl） */
export async function getImageAsset(id) {
  if (!id) return null;
  try {
    const db = await openDb();
    const record = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(id);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
    if (!record || !record.blob) return null;
    let url = memoryUrlCache.get(id);
    if (!url) {
      url = URL.createObjectURL(record.blob);
      memoryUrlCache.set(id, url);
    }
    return {
      id: record.id,
      deckId: record.deckId,
      name: record.name,
      pageLabel: record.pageLabel,
      caption: record.caption,
      mimeType: record.mimeType,
      sizeBytes: record.sizeBytes,
      url
    };
  } catch {
    return null;
  }
}

/** 获取某门课程下的全部原图资产（用于手动配图时直接从本课 PPT/PDF 图库选图） */
export async function listDeckImages(deckId) {
  if (!deckId) return [];
  try {
    const db = await openDb();
    const records = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const idx = tx.objectStore(STORE_NAME).index('deckId');
      const req = idx.getAll(String(deckId));
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
    return records
      .filter(r => r && r.blob)
      .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0))
      .map(r => {
        let url = memoryUrlCache.get(r.id);
        if (!url) {
          url = URL.createObjectURL(r.blob);
          memoryUrlCache.set(r.id, url);
        }
        return {
          id: r.id,
          deckId: r.deckId,
          name: r.name,
          pageLabel: r.pageLabel,
          caption: r.caption,
          mimeType: r.mimeType,
          sizeBytes: r.sizeBytes,
          url
        };
      });
  } catch {
    return [];
  }
}

export async function deleteImageAsset(id) {
  if (!id) return;
  if (memoryUrlCache.has(id)) {
    try { URL.revokeObjectURL(memoryUrlCache.get(id)); } catch {}
    memoryUrlCache.delete(id);
  }
  try {
    const db = await openDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {}
}

export async function deleteDeckImages(deckId) {
  const list = await listDeckImages(deckId);
  for (const item of list) {
    await deleteImageAsset(item.id);
  }
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * 全屏原画质高清放大预览弹窗（Lightbox）
 * - 支持 1x / 2x / 3x 倍率切换与手指自由滑动查看大图小字
 */
export function openImageLightbox(src, caption = '原画质高清图') {
  if (!src) return;
  const existing = document.querySelector('.img-lightbox-backdrop');
  if (existing) existing.remove();

  let zoom = 1;
  const backdrop = document.createElement('div');
  backdrop.className = 'img-lightbox-backdrop guide-backdrop';
  backdrop.innerHTML = `
    <div class="img-lightbox-bar">
      <span class="img-lightbox-title">${escapeHtml(caption)}</span>
      <div style="display:flex;gap:6px;align-items:center;flex-shrink:0;">
        <button class="img-lb-btn" id="lb-zoom-1">1x</button>
        <button class="img-lb-btn" id="lb-zoom-2">2x</button>
        <button class="img-lb-btn" id="lb-zoom-3">3x</button>
        <button class="img-lb-btn primary" id="lb-close">关闭</button>
      </div>
    </div>
    <div class="img-lightbox-stage" id="lb-stage">
      <img src="${escapeHtml(src)}" alt="${escapeHtml(caption)}" id="lb-img" />
    </div>
    <div class="img-lightbox-hint">点击上方倍率或双击图片可放大至 2x / 3x，放大后可拖拽查看原图细节</div>
  `;
  document.body.appendChild(backdrop);

  const img = backdrop.querySelector('#lb-img');
  const setZoom = z => {
    zoom = z;
    img.style.width = z === 1 ? '100%' : `${z * 100}%`;
    img.style.maxWidth = z === 1 ? '100%' : 'none';
    [1, 2, 3].forEach(n => {
      backdrop.querySelector(`#lb-zoom-${n}`)?.classList.toggle('active', n === z);
    });
  };
  setZoom(1);

  backdrop.querySelector('#lb-zoom-1').onclick = e => { e.stopPropagation(); setZoom(1); };
  backdrop.querySelector('#lb-zoom-2').onclick = e => { e.stopPropagation(); setZoom(2); };
  backdrop.querySelector('#lb-zoom-3').onclick = e => { e.stopPropagation(); setZoom(3); };
  backdrop.querySelector('#lb-close').onclick = e => { e.stopPropagation(); backdrop.remove(); };
  img.ondblclick = e => { e.stopPropagation(); setZoom(zoom === 1 ? 2 : zoom === 2 ? 3 : 1); };
  backdrop.addEventListener('click', e => {
    if (e.target === backdrop || e.target === backdrop.querySelector('#lb-stage')) backdrop.remove();
  });
}

/**
 * 异步将容器内的 [data-media-id] 占位图网格渲染成可点击放大、可选删除的原画质缩略图
 */
export async function hydrateMediaContainers(rootEl, { removable = false, onRemove = null } = {}) {
  if (!rootEl) return;
  const galleries = rootEl.querySelectorAll('[data-media-ids]');
  for (const box of galleries) {
    const ids = String(box.dataset.mediaIds || '').split(',').map(s => s.trim()).filter(Boolean);
    if (!ids.length) {
      box.innerHTML = '';
      box.classList.add('hidden');
      continue;
    }
    const assets = (await Promise.all(ids.map(id => getImageAsset(id)))).filter(Boolean);
    if (!assets.length) {
      box.innerHTML = '';
      box.classList.add('hidden');
      continue;
    }
    box.classList.remove('hidden');
    box.innerHTML = assets
      .map(
        a => `
        <div class="card-media-thumb" data-open-media="${escapeHtml(a.id)}">
          <img src="${escapeHtml(a.url)}" alt="${escapeHtml(a.caption || a.name)}" loading="lazy" />
          <div class="card-media-cap">${escapeHtml(a.pageLabel || a.caption || '原图')}</div>
          ${removable ? `<button class="card-media-del" data-del-media="${escapeHtml(a.id)}" title="移除此配图">×</button>` : ''}
        </div>
      `
      )
      .join('');

    box.querySelectorAll('[data-open-media]').forEach(tile => {
      tile.onclick = e => {
        if (e.target.closest('[data-del-media]')) return;
        const asset = assets.find(x => x.id === tile.dataset.openMedia);
        if (asset) openImageLightbox(asset.url, asset.caption || asset.pageLabel || asset.name);
      };
    });
    if (removable && typeof onRemove === 'function') {
      box.querySelectorAll('[data-del-media]').forEach(btn => {
        btn.onclick = e => {
          e.stopPropagation();
          onRemove(btn.dataset.delMedia);
        };
      });
    }
  }
}
