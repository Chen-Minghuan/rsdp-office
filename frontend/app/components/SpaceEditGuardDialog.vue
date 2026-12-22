<script setup lang="ts">
const emit = defineEmits<{ close: []; confirm: [] }>()
const confirmButton = ref<HTMLButtonElement | null>(null)

onMounted(() => confirmButton.value?.focus())
</script>

<template>
  <Teleport to="body">
    <div class="space-edit-guard-backdrop" data-testid="space-edit-guard-backdrop"
      @click.self="emit('close')" @keydown.esc.stop.prevent="emit('close')">
      <section class="space-edit-guard-dialog" role="dialog" aria-modal="true"
        aria-labelledby="space-edit-guard-title" aria-describedby="space-edit-guard-desc"
        data-testid="space-edit-guard-dialog">
        <button type="button" class="space-edit-guard-close" aria-label="关闭空间问答提示"
          data-testid="space-edit-guard-close" @click="emit('close')">×</button>
        <div class="space-edit-guard-head">
          <span class="space-edit-guard-icon" aria-hidden="true">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
              <path d="M12 3.2a8.8 8.8 0 1 0 0 17.6 8.8 8.8 0 0 0 0-17.6Z" stroke="currentColor" stroke-width="1.8" />
              <path d="M12 10.7v5.1" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" />
              <circle cx="12" cy="7.6" r="1.1" fill="currentColor" />
            </svg>
          </span>
          <h2 id="space-edit-guard-title">请先完成空间问答</h2>
        </div>
        <div id="space-edit-guard-desc" class="space-edit-guard-body">
          <p>进入空间编辑前，需要先完成项目需求问答。</p>
          <p>请点击右下角<b>「直接跳转到空间编辑」</b>开始答题。</p>
        </div>
        <footer class="space-edit-guard-actions">
          <button type="button" class="space-edit-guard-btn is-cancel" data-testid="space-edit-guard-cancel"
            @click="emit('close')">取消</button>
          <button ref="confirmButton" type="button" class="space-edit-guard-btn is-primary"
            data-testid="space-edit-guard-confirm" @click="emit('confirm')">我知道了</button>
        </footer>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
.space-edit-guard-backdrop {
  position: fixed;
  inset: 0;
  z-index: 130;
  display: grid;
  place-items: center;
  padding: 16px;
  background: rgba(20, 14, 26, 0.34);
}
.space-edit-guard-dialog {
  position: relative;
  width: min(500px, calc(100vw - 32px));
  padding: 26px 26px 20px;
  border: 0;
  border-radius: 18px !important;
  background: #fff;
  color: #1f1a24;
  box-shadow: 0 24px 64px rgba(28, 20, 32, 0.26), 0 4px 16px rgba(28, 20, 32, 0.12) !important;
  font-family: inherit;
}
.space-edit-guard-close {
  position: absolute;
  top: 18px;
  right: 18px;
  display: grid;
  place-items: center;
  width: 30px;
  height: 30px;
  padding: 0;
  border: 0;
  border-radius: 8px !important;
  background: transparent;
  color: #8c8593;
  font-size: 24px;
  line-height: 1;
  cursor: pointer;
}
.space-edit-guard-close:hover { background: #f3edf8; color: #642f92; }
.space-edit-guard-head {
  display: flex;
  align-items: flex-start;
  gap: 14px;
  padding-right: 28px;
}
.space-edit-guard-icon {
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  flex: none;
  margin-top: 1px;
  border-radius: 50% !important;
  background: #f3edf8;
  color: #642f92;
}
.space-edit-guard-dialog h2 {
  margin: 0;
  font-size: 21px;
  line-height: 1.4;
  font-weight: 700;
  letter-spacing: 0.2px;
  color: #1f1a24;
}
.space-edit-guard-body {
  margin: 14px 0 0;
  padding-left: 58px;
  font-size: 14.5px;
  line-height: 1.8;
  color: #5b5560;
}
.space-edit-guard-body p { margin: 0; }
.space-edit-guard-body p + p { margin-top: 2px; }
.space-edit-guard-body b { color: #642f92; font-weight: 600; }
.space-edit-guard-actions {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  margin-top: 24px;
}
.space-edit-guard-btn {
  height: 40px;
  padding: 0 22px;
  border-radius: 11px !important;
  font-family: inherit;
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
}
.space-edit-guard-btn.is-cancel {
  border: 1px solid #e5e1e9;
  background: #fff;
  color: #5d5664;
  font-weight: 500;
}
.space-edit-guard-btn.is-cancel:hover { background: #faf8f5; }
.space-edit-guard-btn.is-primary {
  border: 1px solid #8146b7;
  background: #8146b7;
  color: #fff;
  box-shadow: 0 4px 12px rgba(129, 70, 183, 0.25) !important;
}
.space-edit-guard-btn.is-primary:hover { background: #6f3aa0; }
.space-edit-guard-btn:focus-visible,
.space-edit-guard-close:focus-visible {
  outline: 2px solid #8146b7;
  outline-offset: 2px;
}
@media (max-width: 520px) {
  .space-edit-guard-dialog { padding: 22px 20px 18px; }
  .space-edit-guard-body { padding-left: 0; }
}
</style>
