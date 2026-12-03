<template>
  <Switch.Root
    as="button"
    label="Notifications"
    :model-value="active"
    :disabled="busy"
    :aria-busy="busy || undefined"
    :aria-describedby="descriptionId"
    :class="$style.component"
    @update:model-value="onChange"
  >
    <span aria-hidden="true">{{ active ? 'On' : 'Off' }}</span>
    <span :class="$style.track" aria-hidden="true"><span :class="$style.thumb" /></span>
  </Switch.Root>
</template>

<script setup lang="ts">
  import { Switch } from '@vuetify/v0/components'

  interface Props {
    active: boolean;
    busy?: boolean;
    descriptionId?: string;
  }

  interface Emits {
    change: [active: boolean];
  }

  const { active } = defineProps<Props>()
  const emit = defineEmits<Emits>()

  function onChange(value: boolean | undefined) {
    if (value !== undefined && value !== active) {
      emit('change', value)
    }
  }
</script>

<style module>
  .component {
    display: inline-flex;
    align-items: center;
    gap: var(--ui-spacing-sm);
    min-block-size: var(--ui-control-min);
    padding: 0;
    border: 0;
    border-radius: var(--ui-radius-control);
    background: transparent;
    color: var(--ui-color-text);
    font: 700 var(--ui-font-size-small)/1.4 var(--ui-font-body);
    cursor: pointer;

    &:focus-visible {
      outline: var(--ui-focus-outline);
      outline-offset: 3px;
    }

    &[aria-disabled="true"] {
      cursor: wait;
    }

    &[aria-checked="true"] .track {
      justify-content: flex-end;
      background: var(--ui-color-mint);
    }
  }

  .track {
    display: flex;
    align-items: center;
    inline-size: 48px;
    block-size: 28px;
    padding: 2px;
    border: var(--ui-outline);
    border-radius: var(--ui-radius-pill);
    background: var(--ui-color-subtle);
  }

  .thumb {
    inline-size: 20px;
    block-size: 20px;
    border: var(--ui-outline);
    border-radius: 50%;
    background: var(--ui-color-surface);
  }
</style>
