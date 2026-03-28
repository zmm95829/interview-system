<script setup>
import PdfViewer from "./components/PdfViewer.vue";
import KeywordPanel from "./components/KeywordPanel.vue";
</script>

<template>
  <el-container
    class="app-layout"
    direction="vertical"
  >
    <el-header
      class="app-header-bar"
      height="auto"
    >
      <div class="header-inner">
        <div class="header-titles">
          <h1 class="appTitle">
            面试管理系统 MVP
          </h1>
          <el-text
            type="info"
            size="small"
            class="appSubtitle"
          >
            上传简历 PDF，拖选文字添加关键词，右侧可编辑提问与参考答案。
          </el-text>
        </div>
        <el-text
          type="info"
          size="small"
          class="header-tip"
        >
          拖选后右键添加关键词；点击高亮或列表项可联动定位。
        </el-text>
      </div>
    </el-header>
    <el-main class="app-main-area">
      <el-row
        :gutter="16"
        class="main-row"
      >
        <el-col
          :xs="24"
          :lg="16"
          class="left-col"
        >
          <div class="layout-pane layout-pane--pdf">
            <PdfViewer />
          </div>
        </el-col>
        <el-col
          :xs="24"
          :lg="8"
          class="right-col"
        >
          <div class="layout-pane layout-pane--keywords">
            <KeywordPanel />
          </div>
        </el-col>
      </el-row>
    </el-main>
  </el-container>
</template>
