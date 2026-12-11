<script setup lang="ts">
import type { CustomerComment, CustomerCommentBlock, CustomerCommentProductBlock } from '~/types/office'
import { customerCommentMentionNumber, hasCustomerComment, normalizeCustomerComment } from '~/utils/proposalCustomerComment'
import { createUuid } from '~/utils/uuid'

type CommentProduct = {
  productId: string
  productName: string
  variant: string
  qty: number
  imageUrl?: string
}

const props = withDefaults(defineProps<{
  modelValue: CustomerComment
  products: CommentProduct[]
  disabled?: boolean
}>(), { disabled: false })
const emit = defineEmits<{
  'update:modelValue': [value: CustomerComment]
  openProduct: [block: CustomerCommentProductBlock]
}>()

const editor = ref<HTMLElement>()
const wrapper = ref<HTMLElement>()
const listOpen = ref(false)
const activeIndex = ref(0)
const menuStyle = ref<Record<string, string>>({})
const composing = ref(false)
const menuId = useId()
let pendingTrigger: { node: Text, offset: number } | null = null

function appendText(blocks: CustomerCommentBlock[], text: string) {
  if (!text) return
  const previous = blocks.at(-1)
  if (previous?.type === 'text') previous.text += text
  else blocks.push({ type: 'text', text })
}

function createMentionElement(block: CustomerCommentProductBlock) {
  const group = document.createElement('span')
  group.className = 'proposal-comment-mention-group'
  group.contentEditable = 'false'
  group.dataset.mentionId = block.mentionId
  group.dataset.productId = block.productId
  group.dataset.productName = block.productName

  const number = document.createElement('span')
  number.className = 'proposal-comment-number'
  number.dataset.testid = 'proposal-comment-number'
  number.contentEditable = 'false'
  group.append(number)

  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'proposal-comment-mention'
  button.dataset.testid = 'proposal-comment-mention'
  button.contentEditable = 'false'
  button.textContent = `@${block.productName}`
  button.setAttribute('aria-label', `查看商品${block.productName}`)
  button.addEventListener('click', event => {
    event.preventDefault()
    event.stopPropagation()
    emit('update:modelValue', readValue())
    emit('openProduct', block)
  })
  group.append(button)
  return group
}

function renderComment(value: unknown) {
  if (!editor.value) return
  const comment = normalizeCustomerComment(value)
  editor.value.replaceChildren()
  for (const block of comment.blocks) {
    if (block.type === 'text') editor.value.append(document.createTextNode(block.text))
    else editor.value.append(createMentionElement(block))
  }
  renumberMentions(comment)
}

function readValue(): CustomerComment {
  const blocks: CustomerCommentBlock[] = []
  const visit = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      appendText(blocks, node.textContent || '')
      return
    }
    if (!(node instanceof HTMLElement)) return
    if (node.dataset.mentionId) {
      const productId = node.dataset.productId || ''
      const productName = node.dataset.productName || ''
      if (productId && productName) blocks.push({ type: 'product', mentionId: node.dataset.mentionId, productId, productName })
      return
    }
    if (node.tagName === 'BR') {
      const placeholder = node.parentElement?.tagName === 'DIV' && node.parentElement.childNodes.length === 1
      if (!placeholder) appendText(blocks, '\n')
      return
    }
    if (node !== editor.value && node.tagName === 'DIV' && node.previousSibling) appendText(blocks, '\n')
    node.childNodes.forEach(visit)
  }
  editor.value?.childNodes.forEach(visit)
  return normalizeCustomerComment({ version: 1, blocks })
}

function syncDraft() {
  const value = readValue()
  if (!hasCustomerComment(value) && !composing.value) editor.value?.replaceChildren()
  renumberMentions(value)
  emit('update:modelValue', value)
}

function renumberMentions(value = readValue()) {
  if (!editor.value) return
  editor.value.querySelectorAll<HTMLElement>('[data-mention-id]').forEach(group => {
    const number = customerCommentMentionNumber(value, group.dataset.mentionId || '')
    const label = group.querySelector<HTMLElement>('[data-testid="proposal-comment-number"]')
    if (label) label.textContent = number ? `${number}.` : ''
  })
}

function caretRange() {
  const selection = window.getSelection()
  if (selection?.rangeCount && editor.value?.contains(selection.anchorNode)) return selection.getRangeAt(0)
  const range = document.createRange()
  if (editor.value) {
    range.selectNodeContents(editor.value)
    range.collapse(false)
  }
  return range
}

function insertPlainText(text: string) {
  const range = caretRange()
  range.deleteContents()
  const node = document.createTextNode(text)
  range.insertNode(node)
  range.setStart(node, text.length)
  range.collapse(true)
  const selection = window.getSelection()
  selection?.removeAllRanges()
  selection?.addRange(range)
  return node
}

function positionMentionList() {
  if (!listOpen.value || !wrapper.value || !editor.value) return
  const selection = window.getSelection()
  const caret = selection?.rangeCount && editor.value.contains(selection.anchorNode)
    ? selection.getRangeAt(0).getBoundingClientRect()
    : editor.value.getBoundingClientRect()
  const bounds = wrapper.value.getBoundingClientRect()
  const width = Math.min(360, Math.max(260, bounds.width - 8))
  const left = Math.min(Math.max(caret.left - bounds.left, 0), Math.max(0, bounds.width - width))
  const top = Math.max(0, (caret.height ? caret.bottom : caret.top) - bounds.top + 6)
  menuStyle.value = { left: `${left}px`, top: `${top}px`, width: `${width}px` }
}

function openMentionList() {
  activeIndex.value = 0
  listOpen.value = true
  void nextTick(positionMentionList)
}

function optionId(index: number) {
  return `${menuId}-option-${index}`
}

function moveActive(delta: number) {
  if (!props.products.length) return
  activeIndex.value = (activeIndex.value + delta + props.products.length) % props.products.length
}

function onBeforeInput(event: InputEvent) {
  if (props.disabled) {
    event.preventDefault()
    return
  }
  if (composing.value) return
  if (event.inputType === 'insertText' && (event.data === '@' || event.data === '＠')) {
    event.preventDefault()
    const trigger = insertPlainText('@')
    pendingTrigger = { node: trigger, offset: 1 }
    openMentionList()
    syncDraft()
  } else if (listOpen.value) {
    closeList()
  }
}

function openMentionAtCaret() {
  const selection = window.getSelection()
  const node = selection?.anchorNode
  if (!(node instanceof Text) || !editor.value?.contains(node)) return false
  const previous = node.textContent?.[selection.anchorOffset - 1]
  if (previous !== '@' && previous !== '＠') return false
  pendingTrigger = { node, offset: selection.anchorOffset }
  openMentionList()
  return true
}

function onInput(event: Event) {
  syncDraft()
  if (composing.value) return
  const data = (event as InputEvent).data || ''
  if (!data.includes('@') && !data.includes('＠')) {
    if (listOpen.value) closeList()
    return
  }
  openMentionAtCaret()
}

function onCompositionEnd() {
  composing.value = false
  syncDraft()
  if (!openMentionAtCaret() && listOpen.value) closeList()
}

function selectProduct(product: CommentProduct) {
  if (props.disabled) return
  let range: Range
  if (pendingTrigger?.node.isConnected && ['@', '＠'].includes(pendingTrigger.node.textContent?.[pendingTrigger.offset - 1] || '')) {
    range = document.createRange()
    range.setStart(pendingTrigger.node, pendingTrigger.offset - 1)
    range.setEnd(pendingTrigger.node, pendingTrigger.offset)
    range.deleteContents()
  } else {
    range = caretRange()
    range.deleteContents()
  }
  const block: CustomerCommentProductBlock = {
    type: 'product', mentionId: createUuid(), productId: product.productId, productName: product.productName,
  }
  const mention = createMentionElement(block)
  range.insertNode(mention)
  range.setStartAfter(mention)
  range.collapse(true)
  editor.value?.focus()
  const selection = window.getSelection()
  selection?.removeAllRanges()
  selection?.addRange(range)
  closeList()
  syncDraft()
}

function closeList() {
  listOpen.value = false
  pendingTrigger = null
}

function onKeydown(event: KeyboardEvent) {
  if (!listOpen.value || composing.value || event.isComposing) return
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault()
    event.stopPropagation()
    moveActive(event.key === 'ArrowDown' ? 1 : -1)
  } else if (event.key === 'Enter' && props.products.length) {
    event.preventDefault()
    event.stopPropagation()
    selectProduct(props.products[activeIndex.value] || props.products[0]!)
  } else if (event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    closeList()
  }
}

function onPaste(event: ClipboardEvent) {
  if (props.disabled) return
  event.preventDefault()
  closeList()
  insertPlainText(event.clipboardData?.getData('text/plain') || '')
  syncDraft()
}

function onFocusOut(event: FocusEvent) {
  if (!wrapper.value?.contains(event.relatedTarget as Node | null)) closeList()
}

function focusMention(mentionId: string) {
  const group = [...(editor.value?.querySelectorAll<HTMLElement>('[data-mention-id]') || [])]
    .find(element => element.dataset.mentionId === mentionId)
  group?.querySelector<HTMLButtonElement>('button')?.focus()
}

watch(() => props.modelValue, value => {
  if (editor.value && !editor.value.contains(document.activeElement)) renderComment(value)
})
watch(() => props.disabled, disabled => {
  if (disabled) closeList()
})
onMounted(() => renderComment(props.modelValue))
defineExpose({ readValue, focusMention })
</script>

<template>
  <div ref="wrapper" class="proposal-comment-editor-wrap" @focusout="onFocusOut">
    <div
      ref="editor"
      class="proposal-comment-editor"
      :contenteditable="!disabled"
      role="textbox"
      aria-multiline="true"
      aria-label="客户批注内容"
      :aria-expanded="listOpen"
      :aria-controls="listOpen ? menuId : undefined"
      :aria-activedescendant="listOpen && products.length ? optionId(activeIndex) : undefined"
      data-testid="proposal-comment-editor"
      data-placeholder="输入 @ 可引用当前空间的商品，再补充批注；点击 @商品名 可查看详情。"
      @beforeinput="onBeforeInput"
      @input="onInput"
      @keydown="onKeydown"
      @paste="onPaste"
      @compositionstart="composing = true"
      @compositionend="onCompositionEnd"
    />
    <div v-if="listOpen" class="proposal-comment-product-list" data-testid="proposal-comment-product-list" :style="menuStyle">
      <div class="proposal-comment-product-head" data-testid="proposal-comment-product-header">
        <strong>引用当前空间商品</strong>
        <span>{{ products.length }} 件</span>
      </div>
      <div :id="menuId" class="proposal-comment-product-scroll" role="listbox" aria-label="当前空间商品">
        <button
          v-for="(product, index) in products"
          :id="optionId(index)"
          :key="product.productId"
          type="button"
          role="option"
          class="proposal-comment-product-option"
          :class="{ active: index === activeIndex }"
          data-testid="proposal-comment-product-option"
          :data-product-id="product.productId"
          :aria-selected="index === activeIndex"
          @mousedown.prevent
          @mouseenter="activeIndex = index"
          @click="selectProduct(product)"
        >
          <span class="proposal-comment-product-thumb" data-testid="proposal-comment-product-thumb">
            <ProductImagePreview v-if="product.imageUrl" :src="product.imageUrl" :alt="product.productName" size="small" />
            <svg v-else viewBox="0 0 40 30" fill="none" aria-hidden="true">
              <path d="M4 12h32v9H4z" fill="#e5d8ca" />
              <path d="M7 21v5M33 21v5M11 21v4M29 21v4M4 10h32" stroke="#8f7966" stroke-width="1.6" />
            </svg>
          </span>
          <span class="proposal-comment-product-copy">
            <strong>{{ product.productName }}</strong>
            <span>{{ product.variant || '规格待补充' }}</span>
          </span>
          <span class="proposal-comment-product-qty">× {{ product.qty }}</span>
        </button>
        <p v-if="!products.length" class="proposal-comment-product-empty">当前空间暂无可引用商品</p>
      </div>
      <div class="proposal-comment-product-foot" data-testid="proposal-comment-product-footer">
        <span>仅显示当前空间商品</span>
        <span><kbd>↑</kbd><kbd>↓</kbd> 选择　<kbd>Enter</kbd> 引用　<kbd>Esc</kbd> 关闭</span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.proposal-comment-editor-wrap{position:relative}
.proposal-comment-editor{min-height:184px;padding:12px;border:1px solid #e1d9cf;border-radius:9px;outline:none;background:#fff;color:#514943;font-size:12px;font-weight:400;line-height:1.9;white-space:pre-wrap;overflow-wrap:anywhere;cursor:text}
.proposal-comment-editor:focus{border-color:#c4b5fd;box-shadow:0 0 0 3px rgb(124 58 237 / 8%)}
.proposal-comment-editor[contenteditable="false"]{cursor:default;background:#faf8f5}
.proposal-comment-editor:empty::before{content:attr(data-placeholder);color:#a3988d;pointer-events:none}
:deep(.proposal-comment-mention-group){display:inline;white-space:normal}
:deep(.proposal-comment-number){color:#514943;text-decoration:none}
:deep(.proposal-comment-mention){display:inline;padding:0;border:0;background:transparent;color:#7c3aed;font:inherit;text-decoration:underline;text-underline-offset:3px;cursor:pointer}
:deep(.proposal-comment-mention:hover){color:#5b21b6}
.proposal-comment-product-list{position:absolute;z-index:30;display:flex;flex-direction:column;max-height:224px;overflow:hidden;border:1px solid #d8cbe8;border-radius:12px;background:#fff;box-shadow:0 16px 42px rgb(55 38 76 / 22%)}
.proposal-comment-product-head{display:flex;flex:none;align-items:center;justify-content:space-between;gap:10px;padding:9px 11px;border-bottom:1px solid #f0eaf5;background:#fcfaff}
.proposal-comment-product-head strong{color:#5e5268;font-size:11px}
.proposal-comment-product-head span{color:#9a8fa2;font-size:10px}
.proposal-comment-product-scroll{min-height:0;overflow-y:auto;padding:4px;scrollbar-width:thin;scrollbar-color:#c8b5db transparent}
.proposal-comment-product-option{display:grid;grid-template-columns:40px minmax(0,1fr) auto;align-items:center;gap:9px;width:100%;padding:7px 8px;border:0;border-radius:8px;background:transparent;text-align:left;color:#514943;cursor:pointer}
.proposal-comment-product-option:hover{background:#faf7fd}
.proposal-comment-product-option.active{background:#f3ecfb;box-shadow:inset 3px 0 0 #7c3aed}
.proposal-comment-product-thumb{display:grid;place-items:center;width:40px;height:40px;overflow:hidden;border:1px solid #ebe3f0;border-radius:7px;background:#faf7fc}
.proposal-comment-product-thumb :deep(.relative){width:100%;height:100%}
.proposal-comment-product-thumb :deep(img){object-fit:contain}
.proposal-comment-product-thumb svg{width:29px;height:25px}
.proposal-comment-product-copy{min-width:0}
.proposal-comment-product-copy strong,.proposal-comment-product-copy span{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.proposal-comment-product-copy strong{font-size:12px;color:#514943}
.proposal-comment-product-copy span{margin-top:3px;color:#968c82;font-size:9.5px}
.proposal-comment-product-qty{padding:3px 7px;border-radius:999px;background:#f4f0f6;color:#746979;font-size:9px;white-space:nowrap}
.proposal-comment-product-empty{margin:0;padding:24px 10px;text-align:center;color:#a3988d;font-size:11px}
.proposal-comment-product-foot{display:flex;flex:none;align-items:center;justify-content:space-between;gap:8px;padding:7px 10px;border-top:1px solid #f1ecf4;background:#fdfcfe;color:#9a8fa1;font-size:9px}
.proposal-comment-product-foot kbd{padding:1px 4px;border:1px solid #dfd7e3;border-bottom-width:2px;border-radius:4px;background:#fff;color:#6e6373;font:inherit}
</style>
