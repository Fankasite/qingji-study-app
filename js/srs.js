/**
 * SM-2 艾宾浩斯间隔重复引擎 + 分科课程存储（每科独立隔离，支持自由切换课程）
 */

import { buildExpandedDecks } from './expanded_banks.js';
import { INSAR_MINE_CARDS } from './banks/insar_mine.js';
import { MODELING3D_MINE_CARDS } from './banks/modeling3d_mine.js';
import { PHOTOGRAMMETRY_MINE_CARDS } from './banks/photogrammetry_mine.js';

const STORAGE_KEY = 'suipian_study_pwa_v4';
const DAY_MS = 24 * 60 * 60 * 1000;

export function createSampleDecks() {
  const expandedDecks = buildExpandedDecks(initCardSRS);
  const mineMap = {
    deck_insar: INSAR_MINE_CARDS,
    deck_3d: MODELING3D_MINE_CARDS,
    deck_uav: PHOTOGRAMMETRY_MINE_CARDS
  };

  return expandedDecks.map(deck => {
    const mineRaw = mineMap[deck.id] || [];
    const mineCards = mineRaw.map(c =>
      initCardSRS({
        options: null,
        judgeAnswer: null,
        explain: '',
        clozeTarget: '',
        keywords: [],
        origin: 'mine',
        originLabel: '我的资料',
        ...c
      })
    );
    return {
      ...deck,
      source: `我的资料 ${mineCards.length} 题 + 名校拓展 ${deck.cards.length} 题`,
      cards: [...mineCards, ...deck.cards]
    };
  });
}

export function initCardSRS(card) {
  return {
    ...card,
    srs: card.srs || {
      reps: 0,
      interval: 0,
      ease: 2.5,
      dueAt: 0,
      lapses: 0,
      isMistake: false,
      lastReviewedAt: null
    }
  };
}

export function reviewCardSRS(card, rating) {
  const s = { ...(card.srs || initCardSRS(card).srs) };
  const now = Date.now();
  s.lastReviewedAt = now;

  if (rating === 'again') {
    s.reps = 0;
    s.interval = 0;
    s.ease = Math.max(1.3, Number((s.ease - 0.2).toFixed(2)));
    s.lapses = (s.lapses || 0) + 1;
    s.isMistake = true;
    s.dueAt = now + 60 * 1000;
  } else if (rating === 'hard') {
    s.reps = Math.max(1, s.reps);
    s.interval = s.interval < 1 ? 1 : Math.max(1, Math.round(s.interval * 1.2));
    s.ease = Math.max(1.3, Number((s.ease - 0.1).toFixed(2)));
    s.dueAt = now + s.interval * DAY_MS;
  } else {
    if (s.reps === 0) s.interval = 1;
    else if (s.reps === 1) s.interval = 3;
    else s.interval = Math.round(s.interval * s.ease);

    s.reps += 1;
    s.ease = Math.min(3.0, Number((s.ease + 0.05).toFixed(2)));
    s.isMistake = false;
    s.dueAt = now + s.interval * DAY_MS;
  }

  card.srs = s;
  return s;
}

export function isCardDue(card, now = Date.now()) {
  return (card.srs?.dueAt || 0) <= now;
}

export function isCardMastered(card) {
  return (card.srs?.reps || 0) >= 2 && !card.srs?.isMistake;
}

export function formatNextInterval(rating, card) {
  const s = card.srs || { reps: 0, interval: 0, ease: 2.5 };
  if (rating === 'again') return '本轮重刷';
  if (rating === 'hard') {
    const d = s.interval < 1 ? 1 : Math.max(1, Math.round(s.interval * 1.2));
    return `${d}天后`;
  }
  const d = s.reps === 0 ? 1 : s.reps === 1 ? 3 : Math.round(s.interval * s.ease);
  return `${d}天后`;
}

export class StudyStore {
  constructor() {
    this.data = this.load();
    this.ensureActiveDeck();
  }

  load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return this.createDefaultData();
      const parsed = JSON.parse(raw);
      return {
        ...this.createDefaultData(),
        ...parsed,
        settings: {
          ...this.createDefaultData().settings,
          ...(parsed.settings || {}),
          ai: {
            ...this.createDefaultData().settings.ai,
            ...(parsed.settings?.ai || {})
          }
        }
      };
    } catch {
      return this.createDefaultData();
    }
  }

  createDefaultData() {
    const decks = createSampleDecks();
    return {
      decks,
      activeDeckId: decks[0]?.id || null,
      stats: {
        todayDate: todayKey(),
        todayReviewed: 0,
        streakDays: 0,
        lastStudyDate: null
      },
      settings: {
        batchSize: 10,
        darkMode: false,
        seenImportGuide: false,
        ai: {
          provider: 'gemini',
          apiUrl: 'https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent',
          model: 'gemini-2.5-flash',
          apiKey: ''
        }
      }
    };
  }

  ensureActiveDeck() {
    if (!this.data.decks.length) {
      this.data.activeDeckId = null;
      return;
    }
    const found = this.data.decks.find(d => d.id === this.data.activeDeckId);
    if (!found) {
      this.data.activeDeckId = this.data.decks[0].id;
    }
  }

  getActiveDeck() {
    this.ensureActiveDeck();
    return this.data.decks.find(d => d.id === this.data.activeDeckId) || null;
  }

  setActiveDeck(deckId) {
    if (this.data.decks.some(d => d.id === deckId)) {
      this.data.activeDeckId = deckId;
      this.save();
    }
  }

  save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.data));
    } catch {
      // ignore storage quota
    }
  }

  recordStudyTick() {
    const today = todayKey();
    const st = this.data.stats;
    if (st.todayDate !== today) {
      st.todayDate = today;
      st.todayReviewed = 0;
    }
    st.todayReviewed += 1;

    if (st.lastStudyDate !== today) {
      const yesterday = todayKey(Date.now() - DAY_MS);
      st.streakDays = st.lastStudyDate === yesterday ? st.streakDays + 1 : 1;
      st.lastStudyDate = today;
    }
    this.save();
  }

  addDeck(name, source, rawCards) {
    const deck = {
      id: 'deck_' + Date.now().toString(36),
      name: name.trim() || '未命名课程',
      source: source || '手动导入',
      createdAt: Date.now(),
      cards: rawCards.map(initCardSRS)
    };
    this.data.decks.unshift(deck);
    this.data.activeDeckId = deck.id;
    this.save();
    return deck;
  }

  appendCardsToDeck(deckId, rawCards) {
    const deck = this.data.decks.find(d => d.id === deckId);
    if (!deck) return null;
    deck.cards.push(...rawCards.map(initCardSRS));
    this.data.activeDeckId = deck.id;
    this.save();
    return deck;
  }

  deleteDeck(deckId) {
    this.data.decks = this.data.decks.filter(d => d.id !== deckId);
    this.ensureActiveDeck();
    this.save();
  }

  deleteCard(deckId, cardId) {
    const deck = this.data.decks.find(d => d.id === deckId);
    if (!deck) return;
    deck.cards = deck.cards.filter(c => c.id !== cardId);
    this.save();
  }

  getDeckMistakes(deckId) {
    const deck = this.data.decks.find(d => d.id === deckId);
    if (!deck) return [];
    return deck.cards
      .filter(c => c.srs?.isMistake)
      .map(card => ({ deckId: deck.id, deckName: deck.name, card }));
  }

  getAllMistakes() {
    const list = [];
    for (const deck of this.data.decks) {
      for (const card of deck.cards) {
        if (card.srs?.isMistake) {
          list.push({ deckId: deck.id, deckName: deck.name, card });
        }
      }
    }
    return list;
  }

  exportJSON() {
    // 导出备份/分享给同学时，自动剥离个人 API Key，绝对保护隐私与余额安全！
    const safeCopy = JSON.parse(JSON.stringify(this.data));
    if (safeCopy.settings?.ai) safeCopy.settings.ai.apiKey = '';
    return JSON.stringify(safeCopy, null, 2);
  }

  importJSON(jsonStr) {
    const parsed = JSON.parse(jsonStr);
    if (!parsed || !Array.isArray(parsed.decks)) {
      throw new Error('备份文件格式无效');
    }
    this.data = {
      ...this.createDefaultData(),
      ...parsed
    };
    this.ensureActiveDeck();
    this.save();
  }
}

function todayKey(ts = Date.now()) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
