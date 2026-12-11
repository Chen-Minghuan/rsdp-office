<script setup lang="ts">
import type { CustomerComment, CustomerCommentBlock, CustomerCommentProductBlock } from '~/types/office'
import { customerCommentMentionNumber, hasCustomerComment, normalizeCustomerComment } from '~/utils/proposalCustomerComment'
import { createUuid } from '~/utils/uuid'

type CommentProduct = {
  productId: string
  productName: string
  variant: string
  qty: number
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
const composing = ref(false)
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
    listOpen.value = true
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
  listOpen.value = true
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
  if (event.key === 'Escape' && listOpen.value) {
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
      data-testid="proposal-comment-editor"
      data-placeholder="输入 @ 可引用当前空间的商品，再补充批注；点击 @商品名 可查看详情。"
      @beforeinput="onBeforeInput"
      @input="onInput"
      @keydown="onKeydown"
      @paste="onPaste"
      @compositionstart="composing = true"
      @compositionend="onCompositionEnd"
    />
    <div v-if="listOpen" class="proposal-comment-product-list" data-testid="proposal-comment-product-list">
      <template v-if="products.length">
        <button
          v-for="product in products"
          :key="product.productId"
          type="button"
          class="proposal-comment-product-option"
          data-testid="proposal-comment-product-option"
          :data-product-id="product.productId"
          @mousedown.prevent
          @click="selectProduct(product)"
        >
          <strong>{{ product.productName }}</strong>
          <span>{{ product.variant || '规格待补充' }} · × {{ product.qty }}</span>
        </button>
      </template>
      <p v-else class="proposal-comment-product-empty">当前空间暂无可引用商品</p>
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
.proposal-comment-product-list{position:absolute;z-index:20;top:calc(100% + 6px);left:0;right:0;max-height:224px;overflow-y:auto;padding:5px;border:1px solid #ddd6fe;border-radius:10px;background:#fff;box-shadow:0 14px 34px rgb(46 36 28 / 16%)}
.proposal-comment-product-option{display:flex;flex-direction:column;gap:3px;width:100%;padding:9px 10px;border-radius:7px;text-align:left;color:#514943}
.proposal-comment-product-option:hover,.proposal-comment-product-option:focus-visible{background:#f5f3ff;outline:none}
.proposal-comment-product-option strong{font-size:12px}
.proposal-comment-product-option span{color:#968c82;font-size:10px}
.proposal-comment-product-empty{margin:0;padding:16px 10px;text-align:center;color:#a3988d;font-size:11px}
</style>
