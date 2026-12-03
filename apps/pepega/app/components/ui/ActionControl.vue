<template>
  <component
    :is="control"
    v-bind="controlProps"
    :class="$style.component"
    :data-variant="variant"
    @click="onClick"
  >
    <slot name="icon">
      <Icon v-if="iconName" :class="$style.icon" :name="iconName" aria-hidden="true" />
    </slot>
    <span :class="$style.label"><slot /></span>
  </component>
</template>

<script setup lang="ts">
  import { NuxtLink } from '#components'
  import { Button } from '@vuetify/v0/components'
  import { computed } from 'vue'

  interface Props {
    to?: string;
    external?: boolean;
    iconName?: string;
    variant?: 'primary' | 'secondary' | 'telegram' | 'twitch';
    busy?: boolean;
  }

  interface Emits {
    click: [event: MouseEvent];
  }

  const { to, external, variant = 'primary', busy } = defineProps<Props>()
  const emit = defineEmits<Emits>()
  const control = computed(() => to ? NuxtLink : Button.Root)

  const controlProps = computed(() => to ? {
    to,
    external
  } : {
    type: 'button',
    'aria-disabled': busy
  })

  function onClick(event: MouseEvent) {
    if (busy) {
      event.preventDefault()

      return
    }

    emit('click', event)
  }
</script>

<style module>
  .component {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: var(--ui-spacing-sm);
    min-block-size: var(--ui-control-min);
    padding: var(--ui-spacing-md) var(--ui-spacing-lg);
    border: var(--ui-outline);
    border-radius: var(--ui-radius-pill);
    background-color: var(--ui-color-primary);
    color: var(--ui-color-on-fill);
    box-shadow: var(--ui-shadow-button);
    font-family: var(--ui-font-display);
    font-size: var(--ui-font-size-body);
    font-weight: 700;
    line-height: 1.25;
    text-align: center;
    text-decoration: none;
    transition: background-color 120ms ease-out, box-shadow 120ms ease-out, transform 120ms ease-out;

    &[data-variant="telegram"] {
      background-color: var(--ui-color-sky);
    }

    &[data-variant="secondary"] {
      background-color: var(--ui-color-surface);
      color: var(--ui-color-text);
      box-shadow: none;
    }

    &[data-variant="twitch"] {
      background-color: var(--ui-color-twitch);
      color: var(--ui-color-on-twitch);
    }

    &[aria-disabled="true"] {
      opacity: 0.6;
      cursor: wait;
    }

    @media (hover: hover) {
      &:hover:not([aria-disabled="true"]) {
        background-color: var(--ui-color-primary-hover);
        box-shadow: 4px 4px 0 var(--ui-color-shadow);
        transform: translate(-1px, -1px);
      }

      &[data-variant="telegram"]:hover:not([aria-disabled="true"]) {
        background-color: color-mix(in oklch, var(--ui-color-sky), var(--ui-color-on-fill) 7%);
      }

      &[data-variant="secondary"]:hover:not([aria-disabled="true"]) {
        background-color: var(--ui-color-subtle);
      }

      &[data-variant="twitch"]:hover:not([aria-disabled="true"]) {
        background-color: var(--ui-color-twitch-hover);
      }
    }

    &:active:not([aria-disabled="true"]) {
      box-shadow: none;
      transform: translate(3px, 3px);
    }

    &:focus-visible {
      outline: var(--ui-focus-outline);
      outline-offset: 3px;
    }
  }

  .icon {
    flex: none;
    font-size: 1.25rem;
  }

  .label {
    overflow-wrap: anywhere;
  }

  @media (prefers-reduced-motion: reduce) {
    .component {
      transition: none;

      &:hover, &:active:not([aria-disabled="true"]) {
        transform: none;
      }
    }
  }

  @media (forced-colors: active) {
    .component {
      border-color: ButtonText;
    }
  }
</style>
