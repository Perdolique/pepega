<template>
  <div :class="$style.component">
    <div :class="$style.custom">
      <Select.Root
        :model-value="preference"
        mandatory
        @update:model-value="setPreference"
      >
        <Select.Activator
          :class="$style.trigger"
          label="Theme"
        >
          <span>Theme: {{ themeLabels[preference] }}</span>
          <Select.Cue :class="$style.icon">
            <Icon name="tabler:chevron-down" />
          </Select.Cue>
        </Select.Activator>

        <Select.Content
          :class="$style.options"
          style="margin-block: var(--ui-spacing-sm); position-try-fallbacks: flip-block"
          eager
        >
          <Select.Item
            v-for="(label, value) in themeLabels"
            :id="value"
            :key="value"
            :class="$style.option"
            :value="value"
            v-slot="{ isSelected }"
          >
            {{ label }}
            <Icon
              v-if="isSelected"
              :class="$style.icon"
              name="tabler:check"
              aria-hidden="true"
            />
          </Select.Item>
        </Select.Content>
      </Select.Root>
    </div>

    <label :class="$style.native">
      <span :class="$style.nativeLabel">Theme:</span>
      <select
        v-model="nativePreference"
        :class="$style.nativeSelect"
        aria-label="Theme"
      >
        <option
          v-for="(label, value) in themeLabels"
          :key="value"
          :value="value"
        >{{ label }}</option>
      </select>
    </label>
  </div>
</template>

<script setup lang="ts">
  import { Select } from '@vuetify/v0/components'
  import { useThemePreference } from '~/composables/use-theme-preference'
  import { computed } from 'vue'

  const { preference, setPreference } = useThemePreference()

  const themeLabels = {
    system: 'System',
    light: 'Light',
    dark: 'Dark'
  } satisfies Record<typeof preference.value, string>

  const nativePreference = computed({
    get: () => preference.value,
    set: setPreference
  })
</script>

<style module>
  .component {
    --theme-select-width: 10.5rem;
    inline-size: var(--theme-select-width);
    max-inline-size: 100%;
    font-size: var(--ui-font-size-small);
    font-weight: 700;
    line-height: 1.4;
  }

  .custom {
    display: none;
  }

  .trigger, .nativeSelect {
    inline-size: 100%;
    min-block-size: var(--ui-control-min);
    border: var(--ui-outline);
    border-radius: var(--ui-radius-control);
    background-color: var(--ui-color-surface);
    color: var(--ui-color-text);
    font: inherit;

    &:focus-visible {
      outline: var(--ui-focus-outline);
      outline-offset: 3px;
    }
  }

  .trigger {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--ui-spacing-sm);
    padding: var(--ui-spacing-sm) var(--ui-spacing-md);
    text-align: start;

    @media (hover: hover) {
      &:hover {
        background-color: var(--ui-color-subtle);
      }
    }

    &[data-open], &:active {
      background-color: var(--ui-color-subtle);
    }
  }

  .options {
    inline-size: var(--theme-select-width);
    inline-size: anchor-size(width, var(--theme-select-width));
    max-inline-size: calc(100dvi - 2 * var(--ui-spacing-lg));
    max-block-size: calc(100% - 2 * var(--ui-spacing-sm));
    overflow: auto;
    padding: var(--ui-spacing-xs);
    border: var(--ui-outline);
    border-radius: var(--ui-radius-card);
    background-color: var(--ui-color-surface);
    color: var(--ui-color-text);
    box-shadow: var(--ui-shadow-button);

    @media (prefers-reduced-motion: no-preference) {
      transition: opacity 180ms ease-out;

      @starting-style {
        &:popover-open {
          opacity: 0;
        }
      }
    }
  }

  .option {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--ui-spacing-sm);
    min-inline-size: var(--ui-control-min);
    min-block-size: var(--ui-control-min);
    padding: var(--ui-spacing-sm) var(--ui-spacing-md);
    border-radius: var(--ui-radius-control);
    cursor: pointer;

    &[data-selected] {
      background-color: var(--ui-color-primary);
      color: var(--ui-color-on-fill);
    }

    &[data-highlighted] {
      outline: 2px solid currentColor;
      outline-offset: -2px;
    }

    @media (hover: hover) {
      &:hover {
        background-color: var(--ui-color-subtle);
      }

      &[data-selected]:hover {
        background-color: var(--ui-color-primary-hover);
      }
    }
  }

  .icon {
    flex: none;
    display: inline-flex;
    font-size: 1rem;

    &[data-state="open"] {
      rotate: 180deg;
    }
  }

  .native {
    position: relative;
    display: flex;
    align-items: center;
  }

  .nativeLabel {
    position: absolute;
    inset-inline-start: var(--ui-spacing-md);
    pointer-events: none;
  }

  .nativeSelect {
    padding-block: var(--ui-spacing-sm);
    padding-inline-start: calc(var(--ui-spacing-md) + 4.25em);
    cursor: pointer;
  }

  @supports (position-area: bottom) and (position-anchor: --theme-select) and selector(:popover-open) {
    .custom {
      display: block;
    }

    .native {
      display: none;
    }
  }
</style>
