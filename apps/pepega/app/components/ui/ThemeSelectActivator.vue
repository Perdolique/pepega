<template>
  <SelectActivator
    label="Theme"
    @keydown.capture="handleKeydown"
  >
    <slot />
  </SelectActivator>
</template>

<script setup lang="ts">
  import { SelectActivator, useSelectContext } from '@vuetify/v0/components'
  import { useTypeahead } from '@vuetify/v0/composables'
  import { watch } from 'vue'

  const { isOpen, selection, virtualFocus } = useSelectContext('v0:select')
  const { typeahead, reset } = useTypeahead(() => selection.values(), { text: item => item.text() })

  watch(isOpen, (open) => {
    if (!open) {
      reset()
    }
  })

  function handleKeydown(event: KeyboardEvent) {
    const { key, altKey, ctrlKey, metaKey, isComposing } = event
    const isPrintable = key.length === 1 && key !== ' ' && !altKey && !ctrlKey && !metaKey && !isComposing

    if (!isOpen.value || !isPrintable) {
      return
    }

    // Vuetify commits matches immediately. While the list is open, only move focus.
    event.preventDefault()
    event.stopImmediatePropagation()

    const match = typeahead(key)

    if (match) {
      virtualFocus.highlight(match.item.id)
    }
  }
</script>
