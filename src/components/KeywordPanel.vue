<script setup>
import { computed, ref, watch, nextTick } from "vue";
import { ElMessageBox } from "element-plus";
import { useInterviewStore } from "../stores/interview";

const store = useInterviewStore();

const panelBodyRef = ref(null);

/** 编辑：卡片维护；查看：汇总表格 */
const panelMode = ref("edit");

const expandedMap = ref({});

watch(
  () => panelMode.value,
  async (m) => {
    if (editTarget.value?.type === "qs" || editTarget.value?.type === "qc") {
      commitEdit();
    }
    if (m !== "view" || !store.activeKeywordId) return;
    await nextTick();
    const root = panelBodyRef.value;
    root?.querySelector(".kw-view-row-active")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  },
);

watch(
  () => store.activeKeywordId,
  async (id) => {
    if (!id) return;
    await nextTick();
    const root = panelBodyRef.value;
    if (!root) return;
    if (panelMode.value === "view") {
      const rowEl = root.querySelector(".kw-view-row-active");
      rowEl?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      return;
    }
    const card = root.querySelector(`#panel-kw-${CSS.escape(id)}`);
    card?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  },
);

const keywords = computed(() => store.sortedKeywords);

const viewTableRows = computed(() => {
  const rows = [];
  for (const kw of keywords.value) {
    const qs = kw.questions ?? [];
    if (qs.length === 0) {
      rows.push({
        keywordId: kw.id,
        questionId: null,
        keywordText: kw.text,
        weight: "—",
        question: "—",
        answer: "—",
        score: "—",
        remark: "—",
      });
    } else {
      for (const q of qs) {
        rows.push({
          keywordId: kw.id,
          questionId: q.id,
          keywordText: kw.text,
          weight: q.weight,
          question: q.question ?? "",
          answer: q.answer ?? "",
          score: q.scorePercent,
          remark: q.remark ?? "",
        });
      }
    }
  }
  return rows;
});

function viewCellTip(text) {
  if (text == null || text === "") return "—";
  return String(text);
}

function viewRowClassName({ row }) {
  return row.keywordId === store.activeKeywordId ? "kw-view-row-active" : "";
}

const weightedDisplay = computed(() => {
  const v = store.weightedScorePercent;
  if (v == null) return "—";
  return `${v.toFixed(1)}%`;
});

const editTarget = ref(null);
const draft = ref("");
const draftNum = ref(0);

function isExpanded(id) {
  return !!expandedMap.value[id];
}

function toggleExpanded(id) {
  expandedMap.value = { ...expandedMap.value, [id]: !expandedMap.value[id] };
}

function removeKeyword(id) {
  store.deleteKeyword(id);
}

async function clearAllKeywords() {
  if (store.keywords.length === 0) return;
  try {
    await ElMessageBox.confirm(
      "确定清空当前简历的全部关键词？此操作会同步本地保存。",
      "一键清空",
      {
        type: "warning",
        confirmButtonText: "清空",
        cancelButtonText: "取消",
      },
    );
    store.clearAllKeywords();
  } catch {
    /* cancel */
  }
}

function isEditingKw(kw) {
  const e = editTarget.value;
  return !!(e && e.type === "kw" && e.kwId === kw.id);
}

function isEditingQq(kw, q) {
  const e = editTarget.value;
  return !!(e && e.type === "qq" && e.kwId === kw.id && e.qId === q.id);
}

function isEditingQa(kw, q) {
  const e = editTarget.value;
  return !!(e && e.type === "qa" && e.kwId === kw.id && e.qId === q.id);
}

function isEditingQw(kw, q) {
  const e = editTarget.value;
  return !!(e && e.type === "qw" && e.kwId === kw.id && e.qId === q.id);
}

function isEditingQs(kw, q) {
  const e = editTarget.value;
  return !!(e && e.type === "qs" && e.kwId === kw.id && e.qId === q.id);
}

function isEditingQc(kw, q) {
  const e = editTarget.value;
  return !!(e && e.type === "qc" && e.kwId === kw.id && e.qId === q.id);
}

function isEditingViewScore(row) {
  const e = editTarget.value;
  return !!(
    e &&
    e.type === "qs" &&
    row.questionId &&
    e.kwId === row.keywordId &&
    e.qId === row.questionId
  );
}

async function startEditViewScore(row) {
  if (!row.questionId) return;
  editTarget.value = { type: "qs", kwId: row.keywordId, qId: row.questionId };
  draftNum.value = Number(row.score) || 0;
  await nextTick();
  focusPanelEditInput();
}

function isEditingViewRemark(row) {
  const e = editTarget.value;
  return !!(
    e &&
    e.type === "qc" &&
    row.questionId &&
    e.kwId === row.keywordId &&
    e.qId === row.questionId
  );
}

async function startEditViewRemark(row) {
  if (!row.questionId) return;
  editTarget.value = { type: "qc", kwId: row.keywordId, qId: row.questionId };
  draft.value = row.remark != null && row.remark !== "—" ? String(row.remark) : "";
  await nextTick();
  focusPanelEditInput();
}

async function startEditKw(kw) {
  editTarget.value = { type: "kw", kwId: kw.id };
  draft.value = kw.text;
  await nextTick();
  focusPanelEditInput();
}

async function startEditQq(kw, q) {
  editTarget.value = { type: "qq", kwId: kw.id, qId: q.id };
  draft.value = q.question;
  await nextTick();
  focusPanelEditInput();
}

async function startEditQa(kw, q) {
  editTarget.value = { type: "qa", kwId: kw.id, qId: q.id };
  draft.value = q.answer;
  await nextTick();
  focusPanelEditInput();
}

async function startEditQw(kw, q) {
  editTarget.value = { type: "qw", kwId: kw.id, qId: q.id };
  draftNum.value = Number(q.weight) || 0;
  await nextTick();
  focusPanelEditInput();
}

async function startEditQs(kw, q) {
  editTarget.value = { type: "qs", kwId: kw.id, qId: q.id };
  draftNum.value = Number(q.scorePercent) || 0;
  await nextTick();
  focusPanelEditInput();
}

async function startEditQc(kw, q) {
  editTarget.value = { type: "qc", kwId: kw.id, qId: q.id };
  draft.value = q.remark ?? "";
  await nextTick();
  focusPanelEditInput();
}

function focusPanelEditInput() {
  const root = document.querySelector(".kw-panel-edit-focus");
  if (!root) return;
  const ta = root.querySelector?.("textarea");
  if (ta && typeof ta.focus === "function") {
    ta.focus();
    return;
  }
  const inp = root.querySelector?.("input");
  if (inp && typeof inp.focus === "function") inp.focus();
}

function commitEdit() {
  const e = editTarget.value;
  if (!e) return;
  if (e.type === "kw") {
    store.updateKeyword(e.kwId, { text: draft.value.trim() });
  } else if (e.type === "qq" && e.qId) {
    store.updateQuestion(e.kwId, e.qId, { question: draft.value });
  } else if (e.type === "qa" && e.qId) {
    store.updateQuestion(e.kwId, e.qId, { answer: draft.value });
  } else if (e.type === "qw" && e.qId) {
    store.updateQuestion(e.kwId, e.qId, { weight: draftNum.value });
  } else if (e.type === "qs" && e.qId) {
    store.updateQuestion(e.kwId, e.qId, { scorePercent: draftNum.value });
  } else if (e.type === "qc" && e.qId) {
    store.updateQuestion(e.kwId, e.qId, { remark: draft.value });
  }
  editTarget.value = null;
}

function addQuestion(kwId) {
  expandedMap.value = { ...expandedMap.value, [kwId]: true };
  store.addQuestion(kwId);
}

function onViewRowClick(row) {
  store.setActiveKeywordId(row.keywordId);
}
</script>

<template>
  <el-card
    class="keyword-panel-card"
    shadow="never"
  >
    <template #header>
      <div class="keyword-panel-header">
        <div class="keyword-panel-header-main">
          <span class="panel-title-text">关键词与提问</span>
          <div class="panel-score-row">
            <span class="panel-score-label">加权总得分</span>
            <span class="panel-score-value">{{ weightedDisplay }}</span>
          </div>
          <el-text
            type="info"
            size="small"
            class="panel-desc"
          >
            双击文字编辑，失焦保存。问题可设权重与得分百分比；顶部为加权平均总分。
          </el-text>
        </div>
        <div class="keyword-panel-header-actions">
          <el-radio-group
            v-model="panelMode"
            size="small"
            class="panel-mode-switch"
          >
            <el-radio-button
              label="edit"
            >
              编辑
            </el-radio-button>
            <el-radio-button
              label="view"
            >
              查看
            </el-radio-button>
          </el-radio-group>
          <el-button
            type="danger"
            plain
            size="small"
            :disabled="store.keywords.length === 0"
            @click="clearAllKeywords"
          >
            一键清空
          </el-button>
        </div>
      </div>
    </template>

    <div
      ref="panelBodyRef"
      class="panel-body-inner"
    >
      <el-empty
        v-if="keywords.length === 0"
        description="还没有关键词。在左侧 PDF 拖选文字后右键添加。"
      />

      <div
        v-else-if="panelMode === 'view'"
        class="keyword-panel-view-wrap"
      >
        <el-table
          :data="viewTableRows"
          size="small"
          stripe
          border
          class="keyword-panel-view-table"
          :row-class-name="viewRowClassName"
          @row-click="onViewRowClick"
        >
          <el-table-column
            label="关键词"
            min-width="96"
          >
            <template #default="{ row }">
              <el-tooltip
                placement="top"
                :show-after="300"
              >
                <template #content>
                  <div class="kw-view-tooltip-content">
                    {{ viewCellTip(row.keywordText) }}
                  </div>
                </template>
                <div
                  class="kw-view-cell-clamp"
                  :class="{
                    'kw-view-cell-clamp--keyword-active':
                      row.keywordId === store.activeKeywordId,
                  }"
                >
                  {{ row.keywordText || "—" }}
                </div>
              </el-tooltip>
            </template>
          </el-table-column>
          <el-table-column
            label="权重"
            width="72"
            align="center"
          >
            <template #default="{ row }">
              <span class="kw-view-num">{{ row.weight }}</span>
            </template>
          </el-table-column>
          <el-table-column
            label="问题"
            min-width="120"
          >
            <template #default="{ row }">
              <el-tooltip
                placement="top"
                :show-after="300"
              >
                <template #content>
                  <div class="kw-view-tooltip-content">
                    {{ viewCellTip(row.question) }}
                  </div>
                </template>
                <div class="kw-view-cell-clamp">
                  {{ row.question || "—" }}
                </div>
              </el-tooltip>
            </template>
          </el-table-column>
          <el-table-column
            label="参考答案"
            min-width="120"
          >
            <template #default="{ row }">
              <el-tooltip
                placement="top"
                :show-after="300"
              >
                <template #content>
                  <div class="kw-view-tooltip-content">
                    {{ viewCellTip(row.answer) }}
                  </div>
                </template>
                <div class="kw-view-cell-clamp">
                  {{ row.answer || "—" }}
                </div>
              </el-tooltip>
            </template>
          </el-table-column>
          <el-table-column
            label="得分"
            width="88"
            align="center"
          >
            <template #default="{ row }">
              <div class="kw-view-score-cell">
                <template v-if="row.questionId">
                  <span
                    v-if="!isEditingViewScore(row)"
                    class="kw-view-num dbl-plain dbl-plain-num"
                    @dblclick.stop="startEditViewScore(row)"
                  >{{ `${row.score}%` }}</span>
                  <el-input-number
                    v-else
                    v-model="draftNum"
                    :min="0"
                    :max="100"
                    :precision="0"
                    size="small"
                    controls-position="right"
                    class="kw-panel-edit-focus kw-view-score-input"
                    @blur="commitEdit"
                  />
                </template>
                <span
                  v-else
                  class="kw-view-num"
                >—</span>
              </div>
            </template>
          </el-table-column>
          <el-table-column
            label="评语"
            min-width="100"
          >
            <template #default="{ row }">
              <template v-if="row.questionId">
                <div
                  v-if="isEditingViewRemark(row)"
                  class="kw-view-remark-edit"
                >
                  <el-input
                    v-model="draft"
                    type="textarea"
                    :rows="2"
                    resize="none"
                    size="small"
                    class="kw-panel-edit-focus"
                    @blur="commitEdit"
                  />
                </div>
                <el-tooltip
                  v-else
                  placement="top"
                  :show-after="300"
                >
                  <template #content>
                    <div class="kw-view-tooltip-content">
                      {{ viewCellTip(row.remark) }}
                    </div>
                  </template>
                  <div
                    class="kw-view-cell-clamp kw-view-remark-dbl"
                    @dblclick.stop="startEditViewRemark(row)"
                  >
                    {{ row.remark || "—" }}
                  </div>
                </el-tooltip>
              </template>
              <span
                v-else
                class="kw-view-num"
              >—</span>
            </template>
          </el-table-column>
        </el-table>
      </div>

      <template v-else>
        <div
          v-for="kw in keywords"
          :id="'panel-kw-' + kw.id"
          :key="kw.id"
          class="keywordCard"
          :class="{ active: kw.id === store.activeKeywordId }"
        >
          <div class="kwTop">
            <div
              v-if="isEditingKw(kw)"
              class="kwText kwText-edit"
            >
              <el-input
                v-model="draft"
                type="textarea"
                :rows="2"
                resize="none"
                class="kw-panel-edit-focus"
                @blur="commitEdit"
              />
            </div>
            <div
              v-else
              class="kwText dbl-plain"
              :title="kw.text"
              @click="store.setActiveKeywordId(kw.id)"
              @dblclick.stop="startEditKw(kw)"
            >
              {{ kw.text }}
            </div>
            <div
              class="kwTopActions"
              @click.stop
            >
              <el-button
                type="danger"
                link
                title="删除"
                @click="removeKeyword(kw.id)"
              >
                <el-icon class="kw-delete-icon">
                  <Delete />
                </el-icon>
              </el-button>
            </div>
          </div>

          <div class="kwOrderButtons">
            <el-button
              size="small"
              text
              type="primary"
              @click.stop="toggleExpanded(kw.id)"
            >
              {{ isExpanded(kw.id) ? "收起提问" : "编辑提问" }}
            </el-button>
          </div>

          <div
            v-if="isExpanded(kw.id)"
            class="kwEditor"
            @click.stop
          >
            <div class="questionsHeader">
              <span class="q-section-title">提问与参考答案</span>
              <el-button
                type="primary"
                size="small"
                @click="addQuestion(kw.id)"
              >
                + 添加问题
              </el-button>
            </div>

            <el-text
              v-if="!kw.questions || kw.questions.length === 0"
              type="info"
              size="small"
              class="sub-empty"
            >
              还没有问题，可添加多个提问并填写参考答案。
            </el-text>

            <div
              v-for="q in kw.questions"
              :key="q.id"
              class="questionCard"
            >
              <div class="qRow qRow-meta">
                <div class="field field-inline">
                  <span class="field-label">权重</span>
                  <span
                    v-if="!isEditingQw(kw, q)"
                    class="dbl-plain dbl-plain-num"
                    @dblclick.stop="startEditQw(kw, q)"
                  >{{ q.weight }}</span>
                  <el-input-number
                    v-else
                    v-model="draftNum"
                    :min="0"
                    :max="9999"
                    :precision="0"
                    size="small"
                    controls-position="right"
                    class="kw-panel-edit-focus"
                    @blur="commitEdit"
                  />
                </div>
                <div class="field field-inline">
                  <span class="field-label">得分%</span>
                  <span
                    v-if="!isEditingQs(kw, q)"
                    class="dbl-plain dbl-plain-num"
                    @dblclick.stop="startEditQs(kw, q)"
                  >{{ q.scorePercent }}</span>
                  <el-input-number
                    v-else
                    v-model="draftNum"
                    :min="0"
                    :max="100"
                    :precision="0"
                    size="small"
                    controls-position="right"
                    class="kw-panel-edit-focus"
                    @blur="commitEdit"
                  />
                </div>
                <el-button
                  type="danger"
                  link
                  size="small"
                  @click="store.deleteQuestion(kw.id, q.id)"
                >
                  删除
                </el-button>
              </div>

              <div class="qLabel">
                问题
              </div>
              <div v-if="isEditingQq(kw, q)">
                <el-input
                  v-model="draft"
                  type="textarea"
                  :rows="2"
                  resize="none"
                  class="kw-panel-edit-focus"
                  @blur="commitEdit"
                />
              </div>
              <div
                v-else
                class="dbl-plain dbl-plain-block"
                @dblclick.stop="startEditQq(kw, q)"
              >
                {{ q.question }}
              </div>

              <div class="qLabel qLabel-mt">
                参考答案
              </div>
              <div v-if="isEditingQa(kw, q)">
                <el-input
                  v-model="draft"
                  type="textarea"
                  :rows="3"
                  resize="none"
                  class="kw-panel-edit-focus"
                  @blur="commitEdit"
                />
              </div>
              <div
                v-else
                class="dbl-plain dbl-plain-block"
                @dblclick.stop="startEditQa(kw, q)"
              >
                {{ q.answer }}
              </div>

              <div class="qLabel qLabel-mt">
                评语
              </div>
              <div v-if="isEditingQc(kw, q)">
                <el-input
                  v-model="draft"
                  type="textarea"
                  :rows="2"
                  resize="none"
                  class="kw-panel-edit-focus"
                  @blur="commitEdit"
                />
              </div>
              <div
                v-else
                class="dbl-plain dbl-plain-block"
                @dblclick.stop="startEditQc(kw, q)"
              >
                {{ q.remark || "" }}
              </div>
            </div>
          </div>
        </div>
      </template>
    </div>
  </el-card>
</template>
