<script setup>
import { onBeforeUnmount, onMounted, reactive, ref, watch, nextTick } from "vue";
// Legacy build: avoids runtime errors on older WebViews / missing Map helpers (e.g. getOrInsertComputed, toHex).
import * as pdfjsLib from "pdfjs-dist/legacy/build/pdf.mjs";
import { OutputScale } from "pdfjs-dist/legacy/build/pdf.mjs";
import { TextLayerBuilder } from "pdfjs-dist/legacy/web/pdf_viewer.mjs";
import { useInterviewStore } from "../stores/interview";

import "pdfjs-dist/legacy/web/pdf_viewer.css";

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/legacy/build/pdf.worker.min.mjs",
  import.meta.url,
).toString();

const store = useInterviewStore();

const fileInputRef = ref(null);
const pdfScrollRef = ref(null);

const state = reactive({
  isLoading: false,
  renderProgress: "",
});
const contextMenu = reactive({
  visible: false,
  x: 0,
  y: 0,
  type: "none", // "selection" | "highlight" | "none"
  keywordId: null,
  selection: null, // { text, pageNum, rect }
});

let pdfDoc = null;
const pageElByNum = new Map();
const highlightLayerByPage = new Map(); // pageNum -> HTMLElement (abs positioned, under text layer)
const spansByPage = new Map();
const keywordOverlayEls = new Map(); // keywordId -> Set<HTMLElement>

/** 逻辑缩放（传入 getViewport；与官方 viewer 的 --scale-factor 链路一致） */
const BASE_SCALE = 1.25;

/**
 * 与 .pdfViewer .page 一致：文本层宽高为 calc(var(--total-scale-factor) * pageWidth px)，
 * 必须使 total-scale-factor * PDF尺寸 = viewport 的 CSS 宽高，否则选区与高亮会错位。
 */
function applyPageScaleCssVars(pageWrap, viewport) {
  const rd = viewport.rawDims;
  const userUnit = viewport.userUnit ?? 1;
  const dimForViewportWidth = viewport.rotation % 180 === 0 ? rd.pageWidth : rd.pageHeight;
  const totalScale = viewport.width / dimForViewportWidth;
  pageWrap.style.setProperty("--user-unit", String(userUnit));
  pageWrap.style.setProperty("--scale-factor", String(totalScale / userUnit));
}

function clearAllOccurrenceOverlays() {
  for (const layer of highlightLayerByPage.values()) {
    layer.innerHTML = "";
  }
  keywordOverlayEls.clear();
}

function pickFile() {
  fileInputRef.value?.click();
}

function clearRendered() {
  const root = pdfScrollRef.value;
  if (root) root.innerHTML = "";
  pageElByNum.clear();
  highlightLayerByPage.clear();
  spansByPage.clear();
  keywordOverlayEls.clear();
}

/** 左侧 PDF 高亮锚点 id，与右侧 panel-kw-* 成对，便于 getElementById 滚动定位 */
function pdfKwAnchorId(keywordId) {
  return `pdf-kw-${keywordId}`;
}

function scrollPdfKeywordIntoViewIfNeeded(activeId) {
  if (!activeId) return;
  const root = pdfScrollRef.value;
  const el = document.getElementById(pdfKwAnchorId(activeId));
  if (!root || !el) return;
  const er = el.getBoundingClientRect();
  const rr = root.getBoundingClientRect();
  if (er.bottom > rr.top + 8 && er.top < rr.bottom - 8) return;
  el.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

function applyActiveKeyword() {
  for (const set of keywordOverlayEls.values()) {
    for (const el of set) el.classList.remove("keyword-active");
  }

  const activeId = store.activeKeywordId;
  if (!activeId) return;

  const overlays = keywordOverlayEls.get(activeId);
  if (overlays) {
    for (const el of overlays) el.classList.add("keyword-active");
  }

  scrollPdfKeywordIntoViewIfNeeded(activeId);
}

/** 文本层盖在高亮之上，用坐标判断点是否落在某关键词的存储矩形内（略放大命中区） */
function findKeywordHitAtPoint(pageNum, textLayerDiv, clientX, clientY, pad = 4) {
  const lr = textLayerDiv.getBoundingClientRect();
  const x = clientX - lr.left;
  const y = clientY - lr.top;
  for (const kw of store.keywords) {
    for (const occ of kw.occurrences ?? []) {
      if (occ.pageNum !== pageNum) continue;
      const boxes = occ.rects?.length ? occ.rects : occ.rect ? [occ.rect] : [];
      for (const r of boxes) {
        if (!r) continue;
        const left = r.x - pad;
        const right = r.x + (r.w ?? 0) + pad;
        const top = r.y - pad;
        const bottom = r.y + (r.h ?? 0) + pad;
        if (x >= left && x <= right && y >= top && y <= bottom) return kw.id;
      }
    }
  }
  return null;
}

function applyHighlights() {
  clearAllOccurrenceOverlays();

  const keywords = store.keywords;
  if (!keywords || keywords.length === 0) {
    applyActiveKeyword();
    return;
  }

  const anchorPlaced = new Set();
  for (const kw of keywords) {
    for (const occ of kw.occurrences ?? []) {
      if (occ.pageNum == null) continue;
      const hl = highlightLayerByPage.get(occ.pageNum);
      if (!hl) continue;

      const boxes = occ.rects?.length ? occ.rects : occ.rect ? [occ.rect] : [];
      for (const r of boxes) {
        if (!r) continue;
        const box = document.createElement("div");
        box.className = "kwOccHighlight";
        box.dataset.keywordId = kw.id;
        if (!anchorPlaced.has(kw.id)) {
          box.id = pdfKwAnchorId(kw.id);
          anchorPlaced.add(kw.id);
        }
        box.style.left = `${r.x}px`;
        box.style.top = `${r.y}px`;
        box.style.width = `${Math.max(r.w ?? 0, 2)}px`;
        box.style.height = `${Math.max(r.h ?? 0, 2)}px`;
        hl.appendChild(box);

        if (!keywordOverlayEls.has(kw.id)) keywordOverlayEls.set(kw.id, new Set());
        keywordOverlayEls.get(kw.id).add(box);
      }
    }
  }

  applyActiveKeyword();
}

/**
 * 与 DOM Range 一致的选中文本（避免 Selection.toString() 与 pdf.js 透明/拆行 span 顺序不一致）。
 */
function textFromRange(range) {
  if (!range || range.collapsed) return "";
  let raw = "";
  if (range.startContainer === range.endContainer && range.startContainer.nodeType === Node.TEXT_NODE) {
    const data = range.startContainer.nodeValue ?? "";
    raw = data.slice(range.startOffset, range.endOffset);
  } else {
    raw = range.cloneContents().textContent ?? "";
  }
  return raw.replace(/\u00a0/g, " ").trim();
}

/**
 * Read the current selection inside this page's text layer (call on contextmenu).
 */
function captureSelectionInTextLayer(pageNum, textLayerDiv) {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return null;

  const range = sel.getRangeAt(0);
  if (!textLayerDiv.contains(range.commonAncestorContainer)) return null;

  const text = textFromRange(range);
  if (!text) return null;

  const layerRect = textLayerDiv.getBoundingClientRect();
  const rects = [];
  const clientRects = range.getClientRects();
  for (let i = 0; i < clientRects.length; i++) {
    const cr = clientRects[i];
    if (cr.width < 1 || cr.height < 1) continue;
    rects.push({
      x: cr.left - layerRect.left,
      y: cr.top - layerRect.top,
      w: Math.max(cr.width, 2),
      h: Math.max(cr.height, 2),
    });
  }

  if (rects.length === 0) {
    const br = range.getBoundingClientRect();
    if (br.width > 0 && br.height > 0) {
      rects.push({
        x: br.left - layerRect.left,
        y: br.top - layerRect.top,
        w: Math.max(br.width, 2),
        h: Math.max(br.height, 2),
      });
    }
  }

  if (rects.length === 0) return null;
  return { text, pageNum, rects };
}

function hideContextMenu() {
  contextMenu.visible = false;
  contextMenu.type = "none";
  contextMenu.keywordId = null;
}

function showSelectionContextMenu(ev, pageNum, textLayerDiv) {
  const hitId = findKeywordHitAtPoint(pageNum, textLayerDiv, ev.clientX, ev.clientY);
  if (hitId) {
    showHighlightContextMenu(ev, hitId);
    return;
  }
  const captured = captureSelectionInTextLayer(pageNum, textLayerDiv);
  if (!captured) return;
  contextMenu.selection = captured;
  contextMenu.x = ev.clientX;
  contextMenu.y = ev.clientY;
  contextMenu.type = "selection";
  contextMenu.keywordId = null;
  contextMenu.visible = true;
}

function showHighlightContextMenu(ev, keywordId) {
  contextMenu.selection = null;
  contextMenu.x = ev.clientX;
  contextMenu.y = ev.clientY;
  contextMenu.type = "highlight";
  contextMenu.keywordId = keywordId;
  contextMenu.visible = true;
}

function addKeywordFromContextMenu() {
  if (!contextMenu.selection) return;
  const { text, pageNum, rects } = contextMenu.selection;
  store.addKeywordFromSelection({ text, pageNum, rects });
  window.getSelection()?.removeAllRanges();
  contextMenu.selection = null;
  hideContextMenu();
}

function removeKeywordFromContextMenu() {
  if (!contextMenu.keywordId) return;
  store.deleteKeyword(contextMenu.keywordId);
  hideContextMenu();
}

async function renderTextLayer(pageNum, page, viewport, pageWrap) {
  const textLayerBuilder = new TextLayerBuilder({
    pdfPage: page,
    onAppend: (textLayerDiv) => {
      pageWrap.appendChild(textLayerDiv);
    },
  });

  await textLayerBuilder.render({ viewport });

  const textLayerDiv = pageWrap.querySelector(".textLayer");
  const spans = Array.from(textLayerDiv?.querySelectorAll("span") ?? []);

  spansByPage.set(pageNum, spans);

  textLayerDiv.addEventListener("contextmenu", (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    showSelectionContextMenu(ev, pageNum, textLayerDiv);
  });

  textLayerDiv.addEventListener("click", (ev) => {
    if (ev.button !== 0) return;
    const hitId = findKeywordHitAtPoint(pageNum, textLayerDiv, ev.clientX, ev.clientY);
    if (!hitId) return;
    store.setActiveKeywordId(hitId);
  });
}

async function renderPdf(arrayBuffer) {
  clearRendered();
  state.isLoading = true;
  state.renderProgress = "加载 PDF...";

  const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer });
  pdfDoc = await loadingTask.promise;

  const numPages = pdfDoc.numPages;
  state.renderProgress = `PDF 解析完成：共 ${numPages} 页，开始渲染...`;

  const pixelRatio = OutputScale.pixelRatio;

  for (let pageNum = 1; pageNum <= numPages; pageNum++) {
    state.renderProgress = `渲染第 ${pageNum}/${numPages} 页...`;
    const page = await pdfDoc.getPage(pageNum);
    const viewport = page.getViewport({ scale: BASE_SCALE });

    const pageWrap = document.createElement("div");
    pageWrap.className = "pdfPage";
    pageWrap.dataset.pageNum = String(pageNum);
    applyPageScaleCssVars(pageWrap, viewport);

    const cssW = Math.floor(viewport.width);
    const cssH = Math.floor(viewport.height);
    const bufW = Math.floor(viewport.width * pixelRatio);
    const bufH = Math.floor(viewport.height * pixelRatio);

    const canvas = document.createElement("canvas");
    canvas.className = "pdfCanvas";
    canvas.width = bufW;
    canvas.height = bufH;
    canvas.style.width = `${cssW}px`;
    canvas.style.height = `${cssH}px`;

    pageWrap.appendChild(canvas);

    const highlightLayer = document.createElement("div");
    highlightLayer.className = "pdfHighlightLayer";
    highlightLayer.style.width = `${cssW}px`;
    highlightLayer.style.height = `${cssH}px`;
    pageWrap.appendChild(highlightLayer);
    highlightLayerByPage.set(pageNum, highlightLayer);

    pdfScrollRef.value?.appendChild(pageWrap);

    pageElByNum.set(pageNum, pageWrap);

    const ctx = canvas.getContext("2d", { alpha: false });
    const transform = pixelRatio !== 1 ? [pixelRatio, 0, 0, pixelRatio, 0, 0] : null;
    await page.render({ canvasContext: ctx, viewport, transform }).promise;

    await renderTextLayer(pageNum, page, viewport, pageWrap);
  }

  state.isLoading = false;
  state.renderProgress = "";

  await nextTick();
  applyHighlights();
}

async function onFileSelected(file) {
  if (!file) return;
  const meta = { name: file.name, size: file.size, lastModified: file.lastModified };
  store.startNewFile(meta);

  const arrayBuffer = await file.arrayBuffer();
  await renderPdf(arrayBuffer);
}

watch(
  () => store.highlightVersion,
  async () => {
    if (!spansByPage.size) return;
    await nextTick();
    applyHighlights();
  },
);

watch(
  () => store.activeKeywordId,
  async () => {
    if (!spansByPage.size) return;
    await nextTick();
    applyActiveKeyword();
  },
);

function onPdfAreaPointerDown(e) {
  hideContextMenu();
  // 在空白/画布上点击：取消“当前选中关键词”（列表里的激活态）
  const t = e.target;
  if (t?.classList?.contains?.("pdfCanvas") || t?.classList?.contains?.("pdfPage")) {
    store.clearActiveKeyword();
  }
}

function onKeydown(e) {
  if (e.key === "Escape") store.clearActiveKeyword();
}

onMounted(() => {
  document.addEventListener("keydown", onKeydown);
  document.addEventListener("pointerdown", hideContextMenu);
});

onBeforeUnmount(() => {
  document.removeEventListener("keydown", onKeydown);
  document.removeEventListener("pointerdown", hideContextMenu);
});
</script>

<template>
  <div class="viewerRoot">
    <div class="viewerToolbar">
      <input
        ref="fileInputRef"
        class="hidden"
        type="file"
        accept="application/pdf"
        @change="(e) => onFileSelected(e.target.files?.[0])"
      >
      <el-button
        type="primary"
        :loading="state.isLoading"
        @click="pickFile"
      >
        <el-icon class="btn-icon-left">
          <Document />
        </el-icon>
        {{ state.isLoading ? state.renderProgress || "渲染中..." : "选择简历 PDF" }}
      </el-button>

      <div class="toolbarMeta">
        <el-text
          size="small"
          class="metaLine"
        >
          文件：<span class="mono">{{ store.fileMeta?.name || "未选择" }}</span>
        </el-text>
        <el-text
          size="small"
          class="metaLine"
        >
          关键词：<span class="mono">{{ store.keywords.length }}</span>
        </el-text>
      </div>
    </div>

    <el-alert
      v-if="!state.isLoading && store.fileMeta"
      type="info"
      :closable="false"
      show-icon
      class="viewerHint"
      title="拖选后右键可添加关键词；在高亮区域右键可取消关键词。点击高亮或列表项可联动。"
    />

    <el-alert
      v-if="state.isLoading"
      type="info"
      :closable="false"
      class="loadingHint"
      title="正在渲染 PDF（HiDPI）。请稍候，完成后拖选文字并右键添加关键词。"
    />

    <div
      ref="pdfScrollRef"
      class="pdfScroll"
      @pointerdown.capture="onPdfAreaPointerDown"
    >
      <!-- pages will be injected -->
    </div>

    <div
      v-if="contextMenu.visible"
      class="contextMenu"
      :style="{ left: `${contextMenu.x}px`, top: `${contextMenu.y}px` }"
      @pointerdown.stop
    >
      <el-button
        v-if="contextMenu.type === 'selection'"
        text
        type="primary"
        class="contextMenuBtn"
        @click="addKeywordFromContextMenu"
      >
        添加关键词
      </el-button>
      <el-button
        v-if="contextMenu.type === 'highlight'"
        text
        type="danger"
        class="contextMenuBtn"
        @click="removeKeywordFromContextMenu"
      >
        取消关键词
      </el-button>
    </div>
  </div>
</template>

