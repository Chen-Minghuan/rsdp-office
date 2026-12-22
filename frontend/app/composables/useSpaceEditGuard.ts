export function useSpaceEditGuard() {
  const promptOpen = useState<boolean>('office-space-edit-guard-prompt-open', () => false)
  const highlightButton = useState<boolean>('office-space-edit-guard-highlight-button', () => false)

  function openPrompt() {
    promptOpen.value = true
    highlightButton.value = false
  }

  function closePrompt() {
    promptOpen.value = false
  }

  function confirmPrompt() {
    promptOpen.value = false
    highlightButton.value = true
  }

  function clearHighlight() {
    highlightButton.value = false
  }

  function reset() {
    promptOpen.value = false
    highlightButton.value = false
  }

  return { promptOpen, highlightButton, openPrompt, closePrompt, confirmPrompt, clearHighlight, reset }
}
