import { defineStore } from "pinia";

const STORAGE_PREFIX = "interview_keywords_v1_";

function generateId() {
  if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID();
  return `id_${Math.random().toString(16).slice(2)}_${Date.now()}`;
}

function fileSignature(meta) {
  if (!meta) return "unknown";
  const safeName = String(meta.name ?? "")
    .replace(/[^\w.-]+/g, "_")
    .slice(0, 80);
  return `${safeName}_${meta.size ?? 0}_${meta.lastModified ?? 0}`;
}

function storageKeyForFile(meta) {
  return `${STORAGE_PREFIX}${fileSignature(meta)}`;
}

function normalizeLoadedKeyword(kw) {
  const questions = Array.isArray(kw.questions)
    ? kw.questions.map((q) => ({
        id: q.id || generateId(),
        question: q.question ?? "",
        answer: q.answer ?? "",
        weight: q.weight != null ? Math.max(0, Number(q.weight)) : 1,
        scorePercent:
          q.scorePercent != null ? Math.min(100, Math.max(0, Number(q.scorePercent))) : 0,
        remark: q.remark != null ? String(q.remark) : "",
      }))
    : [];
  return {
    id: kw.id,
    text: kw.text ?? "",
    occurrences: kw.occurrences ?? [],
    questions,
  };
}

function rectClose(a, b, tol = 3) {
  if (!a || !b) return false;
  return (
    Math.abs((a.x ?? 0) - (b.x ?? 0)) <= tol &&
    Math.abs((a.y ?? 0) - (b.y ?? 0)) <= tol &&
    Math.abs((a.w ?? 0) - (b.w ?? 0)) <= tol &&
    Math.abs((a.h ?? 0) - (b.h ?? 0)) <= tol
  );
}

export const useInterviewStore = defineStore("interview", {
  state: () => ({
    fileMeta: null,
    keywords: [],
    activeKeywordId: null,

    // Only bump this when highlight geometry changes (add/delete).
    highlightVersion: 0,
  }),

  getters: {
    /** 列表顺序即添加顺序 */
    sortedKeywords(state) {
      return state.keywords;
    },

    /** 所有问题的加权平均得分（百分比），sum(score*weight)/sum(weight) */
    weightedScorePercent(state) {
      let sumW = 0;
      let sumSW = 0;
      for (const kw of state.keywords) {
        for (const q of kw.questions ?? []) {
          const w = Math.max(0, Number(q.weight) || 0);
          const s = Math.min(100, Math.max(0, Number(q.scorePercent) || 0));
          sumW += w;
          sumSW += s * w;
        }
      }
      if (sumW <= 0) return null;
      return sumSW / sumW;
    },
  },

  actions: {
    startNewFile(meta) {
      this.fileMeta = meta;
      this.activeKeywordId = null;
      this.highlightVersion++;

      const loaded = this.loadFromLocalStorage();
      if (!loaded) {
        this.keywords = [];
      } else {
        // Re-apply highlights after the viewer renders the new PDF.
        this.highlightVersion++;
      }
    },

    loadFromLocalStorage() {
      try {
        if (!this.fileMeta) return false;
        const raw = localStorage.getItem(storageKeyForFile(this.fileMeta));
        if (!raw) return false;
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== "object") return false;

        const list = Array.isArray(parsed.keywords) ? parsed.keywords : [];
        this.keywords = list.map(normalizeLoadedKeyword);
        return true;
      } catch {
        return false;
      }
    },

    persistToLocalStorage() {
      try {
        if (!this.fileMeta) return;
        const payload = {
          fileMeta: this.fileMeta,
          keywords: this.keywords,
        };
        localStorage.setItem(storageKeyForFile(this.fileMeta), JSON.stringify(payload));
      } catch {
        // Ignore persistence errors for MVP.
      }
    },

    setActiveKeywordId(id) {
      this.activeKeywordId = id;
    },

    clearAllKeywords() {
      if (this.keywords.length === 0) return;
      this.keywords = [];
      this.activeKeywordId = null;
      this.highlightVersion++;
      this.persistToLocalStorage();
    },

    /**
     * Add keyword from user text selection in the PDF text layer.
     * Coordinates are relative to `.textLayer`.
     * Prefer `rects` (multi-line / precise); legacy `rect` still supported.
     */
    addKeywordFromSelection({ text, pageNum, rect, rects }) {
      const normalized = String(text ?? "").trim();
      const boxes =
        Array.isArray(rects) && rects.length > 0
          ? rects
          : rect
            ? [rect]
            : [];
      if (!normalized || boxes.length === 0) return null;

      const primary = boxes[0];

      const existing = this.keywords.find((kw) => {
        if (kw.text !== normalized) return false;
        return (kw.occurrences ?? []).some((o) => {
          if (o.pageNum !== pageNum) return false;
          const oPrimary = o.rects?.[0] ?? o.rect;
          return oPrimary && rectClose(oPrimary, primary);
        });
      });

      if (existing) {
        this.activeKeywordId = existing.id;
        return existing.id;
      }

      const id = generateId();

      this.keywords.push({
        id,
        text: normalized,
        occurrences: [
          {
            pageNum,
            rects: boxes.map((r) => ({ x: r.x, y: r.y, w: r.w, h: r.h })),
          },
        ],
        questions: [],
      });

      this.activeKeywordId = id;
      this.highlightVersion++;
      this.persistToLocalStorage();
      return id;
    },

    // Backward compatibility for old callers during HMR.
    addKeywordFromSpan(payload) {
      return this.addKeywordFromSelection(payload);
    },

    toggleActiveKeywordId(id) {
      if (this.activeKeywordId === id) this.activeKeywordId = null;
      else this.activeKeywordId = id;
    },

    clearActiveKeyword() {
      this.activeKeywordId = null;
    },

    updateKeyword(id, patch) {
      const idx = this.keywords.findIndex((k) => k.id === id);
      if (idx < 0) return;

      const next = { ...this.keywords[idx], ...patch };
      // Keep occurrences stable unless explicitly changed by caller.
      if (!("occurrences" in patch)) next.occurrences = this.keywords[idx].occurrences;

      this.keywords[idx] = next;
      this.persistToLocalStorage();
    },

    deleteKeyword(id) {
      const before = this.keywords.length;
      this.keywords = this.keywords.filter((k) => k.id !== id);
      if (this.keywords.length !== before) {
        if (this.activeKeywordId === id) this.activeKeywordId = this.keywords[0]?.id ?? null;
        this.highlightVersion++;
        this.persistToLocalStorage();
      }
    },

    addQuestion(keywordId) {
      const kw = this.keywords.find((k) => k.id === keywordId);
      if (!kw) return;
      kw.questions ??= [];
      kw.questions.push({
        id: generateId(),
        question: "",
        answer: "",
        weight: 1,
        scorePercent: 0,
        remark: "",
      });
      this.persistToLocalStorage();
    },

    updateQuestion(keywordId, questionId, patch) {
      const kw = this.keywords.find((k) => k.id === keywordId);
      if (!kw || !Array.isArray(kw.questions)) return;
      const q = kw.questions.find((qq) => qq.id === questionId);
      if (!q) return;
      const next = { ...patch };
      if ("weight" in next) next.weight = Math.max(0, Number(next.weight) || 0);
      if ("scorePercent" in next)
        next.scorePercent = Math.min(100, Math.max(0, Number(next.scorePercent) || 0));
      if ("remark" in next) next.remark = next.remark != null ? String(next.remark) : "";
      Object.assign(q, next);
      this.persistToLocalStorage();
    },

    deleteQuestion(keywordId, questionId) {
      const kw = this.keywords.find((k) => k.id === keywordId);
      if (!kw || !Array.isArray(kw.questions)) return;
      kw.questions = kw.questions.filter((qq) => qq.id !== questionId);
      this.persistToLocalStorage();
    },
  },
});

