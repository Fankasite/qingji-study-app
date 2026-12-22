/**
 * 🙋 追问 AI 老师 · 单题/知识卡沉浸式多轮答疑抽屉 (v2.3.0)
 * - 有 API Key：APP 内直接多轮追问 AI 老师 + KaTeX 原生公式渲染，同时保留「复制去豆包」按钮
 * - 无 API Key（零费用模式）：不再弹窗报错拦截！点击任意快捷问题或输入疑惑，自动拼好含题干/选项/答案/解析的完整提示词，一键复制到剪贴板，粘贴给豆包 / 免费 DeepSeek 秒得老师讲解！
 */

import { chatWithAiTutor } from './ai_generator.js';
import { renderMathIn } from './utils_export.js';
import { ICONS } from './icons.js';
import { hapticTap } from './native_ux.js';

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatTutorReply(text) {
  return escapeHtml(text)
    .replace(/\*\*([^*]+)\*\*/g, '<span class="kw-mark">$1</span>')
    .replace(/\n/g, '<br/>');
}

export function buildTutorCopyPrompt(context, question = '') {
  const cleanPrompt = String(context.prompt || '').replace(/\{\{([^}]+)\}\}/g, '【$1】');
  const lines = [
    `你是一位耐心、擅长把复杂专业课讲透的大学金牌助教老师。我正在复习《${context.deckName || '大学专业课'}》，遇到下面这道题/知识点没完全搞懂，请帮我讲透：`,
    '',
    `【题目 / 考点】${cleanPrompt}`
  ];
  if (context.options?.length) {
    lines.push('【选项】');
    context.options.forEach((o, i) => lines.push(`${String.fromCharCode(65 + i)}. ${o}`));
  }
  if (context.answer) {
    const ansStr = Array.isArray(context.answer) ? context.answer.join('；') : String(context.answer);
    lines.push(`【标准答案】${ansStr}`);
  }
  if (context.userAnswer) {
    lines.push(`【我刚才的作答】${context.userAnswer}`);
  }
  if (context.explain) {
    lines.push(`【已有解析】${context.explain}`);
  }
  lines.push('');
  lines.push(`【我具体想追问的问题】${question ? question : '请用大白话讲透底层原理、公式含义、为什么不能选其他选项，并给我一个好记的记忆口诀。'}`);
  return lines.join('\n');
}

async function copyTextReliable(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      return true;
    } catch {
      return false;
    }
  }
}

export function openAiTutorModal(app, context) {
  const cfg = app.store.data.settings.ai;
  const hasKey = Boolean(cfg?.apiKey && cfg.apiKey.trim());
  const history = [];
  let busy = false;

  const backdrop = document.createElement('div');
  backdrop.className = 'picker-backdrop tutor-backdrop';
  backdrop.style.zIndex = '130';

  const quickChips = [
    '用大白话再讲一遍原理',
    '这步公式是怎么推出来的？',
    '帮我编一个好记的口诀',
    '为什么不能选其他干扰项？'
  ];

  const renderDrawer = () => {
    const msgsHtml = history.length === 0
      ? `
        <div class="tutor-welcome">
          <div style="font-size:13px;font-weight:700;color:var(--primary);margin-bottom:4px;">AI 老师已看清本题上下文</div>
          <div style="font-size:12px;color:var(--text-sub);line-height:1.55;">
            当前考点：${escapeHtml(String(context.prompt || '').replace(/\{\{([^}]+)\}\}/g, '$1').slice(0, 92))}
          </div>
          ${
            !hasKey
              ? `<div style="margin-top:9px;font-size:12px;color:#15803D;background:var(--green-soft);padding:9px 10px;border-radius:10px;line-height:1.55;">
                   <strong>零费用追问模式（未填 API Key 也能用）</strong><br/>
                   点击下方按钮、任一快捷追问，或输入你的疑惑，APP 会自动把<strong>本题+选项+答案+你的问题</strong>打包复制好，直接粘贴给 <strong>豆包 App / 免费版 DeepSeek</strong> 即可免费获得老师精讲！
                 </div>
                 <button class="btn btn-primary btn-sm btn-block" id="tt-copy-full" style="margin-top:8px;">📋 一键复制本题给豆包 / 免费 DeepSeek 追问</button>`
              : ''
          }
        </div>
      `
      : history
          .map(
            m => `
            <div class="tutor-msg ${m.role === 'user' ? 'is-user' : 'is-ai'}">
              <div class="tutor-bubble">${m.role === 'user' ? escapeHtml(m.content) : formatTutorReply(m.content)}</div>
            </div>
          `
          )
          .join('') +
        (busy
          ? `<div class="tutor-msg is-ai"><div class="tutor-bubble" style="color:var(--text-sub);">AI 老师正在组织通俗讲解...</div></div>`
          : '');

    backdrop.innerHTML = `
      <div class="tutor-sheet">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding-bottom:8px;border-bottom:1px solid var(--border);">
          <strong style="font-size:15px;display:flex;align-items:center;gap:6px;color:var(--primary);">${ICONS.ai}<span>追问 AI 老师</span></strong>
          <div style="display:flex;align-items:center;gap:6px;">
            ${hasKey ? `<button class="btn btn-soft btn-sm" id="tt-copy-header" style="padding:4px 8px;font-size:11.5px;">复制去豆包</button>` : ''}
            <button class="icon-btn" id="tt-close">关闭</button>
          </div>
        </div>

        <div class="tutor-chat-body" id="tt-scroll">
          ${msgsHtml}
        </div>

        <div class="tutor-chips">
          ${quickChips.map(q => `<button class="tutor-chip" data-tt-q="${escapeHtml(q)}" ${busy ? 'disabled' : ''}>${escapeHtml(q)}</button>`).join('')}
        </div>

        <div class="tutor-input-row">
          <input class="text-input" id="tt-input" placeholder="${hasKey ? '输入你没听懂的地方，例如：为什么这里有负号？' : '输入你的追问，点右侧一键复制发给豆包/DeepSeek'}" ${busy ? 'disabled' : ''} />
          <button class="btn btn-primary btn-sm" id="tt-send" ${busy ? 'disabled' : ''} style="flex-shrink:0;white-space:nowrap;">${hasKey ? '发送' : '复制发豆包'}</button>
        </div>
      </div>
    `;

    const scrollEl = backdrop.querySelector('#tt-scroll');
    renderMathIn(scrollEl);
    if (scrollEl) scrollEl.scrollTop = scrollEl.scrollHeight;

    backdrop.querySelector('#tt-close').onclick = () => backdrop.remove();

    const copyForFreeAi = async (customQ = '') => {
      hapticTap('success');
      const promptText = buildTutorCopyPrompt(context, customQ);
      const ok = await copyTextReliable(promptText);
      if (customQ) {
        history.push({ role: 'user', content: customQ });
      }
      history.push({
        role: 'assistant',
        content: ok
          ? '**已为你一键复制完整追问提示词！**\n（已自动附带本题题干、选项、标准答案、已有解析与你的具体追问）\n现在直接切去 **豆包 App** 或 **免费版 DeepSeek** 粘贴发送即可免费答疑。'
          : '自动复制受限，请尝试在「我的」配置免费智谱 GLM-4.7 API Key 直接应用内追问。'
      });
      app.showToast(ok ? '已复制完整追问提示词！去豆包/DeepSeek粘贴即可' : '复制失败，请重试');
      renderDrawer();
    };

    const copyFullBtn = backdrop.querySelector('#tt-copy-full');
    if (copyFullBtn) copyFullBtn.onclick = () => copyForFreeAi('');
    const copyHeaderBtn = backdrop.querySelector('#tt-copy-header');
    if (copyHeaderBtn) copyHeaderBtn.onclick = () => copyForFreeAi('');

    const ask = async question => {
      const q = String(question || '').trim();
      if (busy) return;
      if (!hasKey) {
        await copyForFreeAi(q);
        return;
      }
      if (!q) return;
      hapticTap('light');
      history.push({ role: 'user', content: q });
      busy = true;
      renderDrawer();
      try {
        const reply = await chatWithAiTutor({ context, history, aiConfig: cfg });
        history.push({ role: 'assistant', content: reply });
      } catch (err) {
        history.push({ role: 'assistant', content: `抱歉，请求出错了：${err.message}` });
      } finally {
        busy = false;
        renderDrawer();
      }
    };

    backdrop.querySelectorAll('[data-tt-q]').forEach(b => {
      b.onclick = () => ask(b.dataset.ttQ);
    });
    const inp = backdrop.querySelector('#tt-input');
    backdrop.querySelector('#tt-send').onclick = () => ask(inp.value);
    inp.onkeydown = e => { if (e.key === 'Enter') ask(inp.value); };
  };

  backdrop.addEventListener('click', e => { if (e.target === backdrop) backdrop.remove(); });
  app.dom.appShell.appendChild(backdrop);
  renderDrawer();
}
