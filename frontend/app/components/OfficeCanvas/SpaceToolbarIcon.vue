<script setup lang="ts">
withDefaults(defineProps<{
  name: string
  size?: number
}>(), {
  size: 18,
})
</script>

<template>
  <svg
    :width="size"
    :height="size"
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    class="shrink-0"
    aria-hidden="true"
  >
    <!-- 进入房间：三层向右上折线箭头 -->
    <template v-if="name === 'enterRoom'">
      <path d="M5 12.2H10.5V17.7" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" />
      <path d="M8.5 9H14V14.5" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" />
      <path d="M12 5.8H17.5V11.3" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" />
    </template>

    <!-- 退出房间：三层向左下折线箭头 -->
    <template v-else-if="name === 'exitRoom'">
      <g transform="rotate(180 12 12)">
        <path d="M5 12.2H10.5V17.7" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" />
        <path d="M8.5 9H14V14.5" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" />
        <path d="M12 5.8H17.5V11.3" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" />
      </g>
    </template>

    <!-- 尺寸校准：上方两端三角箭头与虚线 + 底部圆角空心长条 -->
    <template v-else-if="name === 'calibrate'">
      <path d="M4.5 6.2L6.8 4.8V7.6L4.5 6.2Z" fill="currentColor" />
      <path d="M19.5 6.2L17.2 4.8V7.6L19.5 6.2Z" fill="currentColor" />
      <line x1="8" y1="6.2" x2="16" y2="6.2" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-dasharray="1.8 2.2" />
      <rect x="4.5" y="10.5" width="15" height="6.2" rx="1.6" stroke="currentColor" stroke-width="2" />
    </template>

    <!-- 新建房间：虚线圆角方框 + 居中十字加号 -->
    <template v-else-if="name === 'newRoom'">
      <path d="M4.5 8V6.3C4.5 5.3 5.3 4.5 6.3 4.5H8" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" />
      <path d="M16 4.5H17.7C18.7 4.5 19.5 5.3 19.5 6.3V8" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" />
      <path d="M19.5 16V17.7C19.5 18.7 18.7 19.5 17.7 19.5H16" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" />
      <path d="M8 19.5H6.3C5.3 19.5 4.5 18.7 4.5 17.7V16" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" />
      <line x1="11" y1="4.5" x2="13" y2="4.5" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" />
      <line x1="11" y1="19.5" x2="13" y2="19.5" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" />
      <line x1="4.5" y1="11" x2="4.5" y2="13" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" />
      <line x1="19.5" y1="11" x2="19.5" y2="13" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" />
      <line x1="12" y1="8.8" x2="12" y2="15.2" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" />
      <line x1="8.8" y1="12" x2="15.2" y2="12" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" />
    </template>

    <!-- 编辑轮廓：四角空心圆点以直线相连 -->
    <template v-else-if="name === 'editContour'">
      <line x1="8.4" y1="6.4" x2="15.6" y2="6.4" stroke="currentColor" stroke-width="2" />
      <line x1="17.6" y1="8.4" x2="17.6" y2="15.6" stroke="currentColor" stroke-width="2" />
      <line x1="15.6" y1="17.6" x2="8.4" y2="17.6" stroke="currentColor" stroke-width="2" />
      <line x1="6.4" y1="15.6" x2="6.4" y2="8.4" stroke="currentColor" stroke-width="2" />
      <circle cx="6.4" cy="6.4" r="2.2" stroke="currentColor" stroke-width="2" />
      <circle cx="17.6" cy="6.4" r="2.2" stroke="currentColor" stroke-width="2" />
      <circle cx="17.6" cy="17.6" r="2.2" stroke="currentColor" stroke-width="2" />
      <circle cx="6.4" cy="17.6" r="2.2" stroke="currentColor" stroke-width="2" />
    </template>

    <!-- 合并空间：两个错位融合的斜线填充方块 -->
    <template v-else-if="name === 'mergeSpace'">
      <path d="M5.5 4.5H13.5C14.3 4.5 15 5.2 15 6V9.2H18.2C19 9.2 19.7 9.9 19.7 10.7V18.7C19.7 19.5 19 20.2 18.2 20.2H10.2C9.4 20.2 8.7 19.5 8.7 18.7V15.5H5.5C4.7 15.5 4 14.8 4 14V6C4 5.2 4.7 4.5 5.5 4.5Z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" />
      <line x1="4.4" y1="9.8" x2="9.6" y2="4.6" stroke="currentColor" stroke-width="1.5" />
      <line x1="4.6" y1="14.4" x2="14.3" y2="4.7" stroke="currentColor" stroke-width="1.5" />
      <line x1="8.7" y1="15.2" x2="15" y2="8.9" stroke="currentColor" stroke-width="1.5" />
      <line x1="9" y1="19.5" x2="18.9" y2="9.6" stroke="currentColor" stroke-width="1.5" />
      <line x1="13.5" y1="20" x2="19.5" y2="14" stroke="currentColor" stroke-width="1.5" />
    </template>

    <!-- 剔除区域：两个重叠方框且仅重叠区域带斜线 -->
    <template v-else-if="name === 'subtractSpace'">
      <rect x="4.5" y="4.5" width="10.2" height="10.2" rx="1.6" stroke="currentColor" stroke-width="1.8" />
      <rect x="9.3" y="9.3" width="10.2" height="10.2" rx="1.6" stroke="currentColor" stroke-width="1.8" />
      <line x1="9.7" y1="12.5" x2="12.5" y2="9.7" stroke="currentColor" stroke-width="1.5" />
      <line x1="11.2" y1="14.5" x2="14.5" y2="11.2" stroke="currentColor" stroke-width="1.5" />
    </template>

    <!-- 泡泡标注：四格错落矩形网格 -->
    <template v-else-if="name === 'bubbleMark'">
      <rect x="4.5" y="4.5" width="5.8" height="5" stroke="currentColor" stroke-width="1.9" />
      <rect x="13" y="4.5" width="6.5" height="7" stroke="currentColor" stroke-width="1.9" />
      <rect x="4.5" y="12.2" width="5.8" height="7.3" stroke="currentColor" stroke-width="1.9" />
      <rect x="13" y="14.2" width="6.5" height="5.3" stroke="currentColor" stroke-width="1.9" />
    </template>

    <!-- 建筑标注：带四窗、门洞与侧翼的建筑图标 -->
    <template v-else-if="name === 'archMark'">
      <rect x="5" y="4" width="10.2" height="16" rx="1.5" stroke="currentColor" stroke-width="1.9" />
      <path d="M15.2 7.5H17.5C18.3 7.5 19 8.2 19 9V18.5C19 19.3 18.3 20 17.5 20H15.2" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round" />
      <rect x="7.8" y="7.3" width="1.7" height="1.7" rx="0.3" fill="currentColor" />
      <rect x="10.9" y="7.3" width="1.7" height="1.7" rx="0.3" fill="currentColor" />
      <rect x="7.8" y="10.5" width="1.7" height="1.7" rx="0.3" fill="currentColor" />
      <rect x="10.9" y="10.5" width="1.7" height="1.7" rx="0.3" fill="currentColor" />
      <path d="M8.8 20V16.6C8.8 16 9.2 15.6 9.8 15.6H10.6C11.2 15.6 11.6 16 11.6 16.6V20" stroke="currentColor" stroke-width="1.8" />
    </template>

    <!-- 设施标注：带双脚支架、左侧双横杠与右侧圆环的设备箱 -->
    <template v-else-if="name === 'facilityMark'">
      <rect x="4" y="6" width="16" height="10.5" rx="1.8" stroke="currentColor" stroke-width="1.9" />
      <line x1="7.2" y1="9.8" x2="9.8" y2="9.8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
      <line x1="7.2" y1="12.7" x2="9.2" y2="12.7" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
      <circle cx="14.5" cy="11.2" r="2.2" stroke="currentColor" stroke-width="1.8" />
      <line x1="8" y1="16.8" x2="8" y2="19.5" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
      <line x1="16" y1="16.8" x2="16" y2="19.5" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
    </template>

    <!-- 通道标注：圆环内左上与右下两条对向短线 -->
    <template v-else-if="name === 'channelMark'">
      <circle cx="12" cy="12" r="7.5" stroke="currentColor" stroke-width="1.9" />
      <line x1="6.7" y1="6.7" x2="9.8" y2="9.8" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" />
      <line x1="14.2" y1="14.2" x2="17.3" y2="17.3" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" />
    </template>

    <!-- 水平镜像：中间竖轴 + 左右对称直角三角形 -->
    <template v-else-if="name === 'mirrorH'">
      <line x1="12" y1="4.5" x2="12" y2="19.5" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" />
      <path d="M9.2 7L5 17H9.2V7Z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" />
      <path d="M14.8 7L19 17H14.8V7Z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" />
    </template>

    <!-- 垂直镜像：中间横轴 + 上下对称直角三角形 -->
    <template v-else-if="name === 'mirrorV'">
      <line x1="4.5" y1="12" x2="19.5" y2="12" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" />
      <path d="M7 9.2L17 5V9.2H7Z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" />
      <path d="M7 14.8L17 19V14.8H7Z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" />
    </template>

    <!-- 拆分空间：两个重叠带斜线方块、交集留白 -->
    <template v-else-if="name === 'splitSpace'">
      <rect x="4.5" y="4.5" width="10.2" height="10.2" rx="1.6" stroke="currentColor" stroke-width="1.8" />
      <rect x="9.3" y="9.3" width="10.2" height="10.2" rx="1.6" stroke="currentColor" stroke-width="1.8" />
      <line x1="4.9" y1="8.8" x2="9.2" y2="4.5" stroke="currentColor" stroke-width="1.5" />
      <line x1="4.9" y1="13.2" x2="13.6" y2="4.5" stroke="currentColor" stroke-width="1.5" />
      <line x1="9.6" y1="18.8" x2="18.8" y2="9.6" stroke="currentColor" stroke-width="1.5" />
      <line x1="14" y1="19.2" x2="19.2" y2="14" stroke="currentColor" stroke-width="1.5" />
    </template>

    <!-- 笔刷：斜向刷头 + 箍环 + 手柄 -->
    <template v-else-if="name === 'brush'">
      <g transform="translate(-4.3 -3.6) scale(0.115)" stroke="currentColor" stroke-width="14" stroke-linecap="round" stroke-linejoin="round">
        <path d="M148 62 C152 92 142 106 118 116" />
        <path d="M148 62 L222 137 L176 178" />
        <path d="M176 126 L204 138" />
        <rect x="77" y="148" width="105" height="30" rx="6" transform="rotate(45 129.5 163)" />
        <path d="M102 172 L74 200 C64 210 66 222 74 224 C82 228 92 224 100 216 L128 188" transform="translate(-2 -12)" />
      </g>
    </template>

    <!-- 笔刷 -->
    <template v-else-if="name === 'brush'">
      <path d="M14.5 4.5L19.5 9.5L12 17L7 12L14.5 4.5Z" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round" />
      <path d="M7 12C5.2 12.6 4.6 15 4.5 19.5C9 19.4 11.4 18.8 12 17" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round" />
    </template>

    <!-- 旋转 90°：左上方顺时针弧形箭头 + 右下方圆角方框 -->
    <template v-else-if="name === 'rotate90'">
      <path d="M5.5 10.5C5.5 7.7 7.7 5.5 10.5 5.5H13.5" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" />
      <path d="M11.8 3.6L14.2 5.5L11.8 7.4" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" />
      <rect x="9.2" y="10.2" width="9.8" height="8.8" rx="1.6" stroke="currentColor" stroke-width="1.9" />
    </template>
  </svg>
</template>
