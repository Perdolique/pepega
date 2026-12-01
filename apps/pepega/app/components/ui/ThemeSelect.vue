<template>
  <div :class="$style.component">
    <div :class="$style.custom">
      <SelectRoot
        :model-value="preference"
        mandatory
        @update:model-value="setPreference"
      >
        <ThemeSelectActivator :class="$style.trigger">
          <span>Theme: {{ themeLabels[preference] }}</span>
          <SelectCue :class="$style.cue">
            <Icon
              :class="$style.icon"
              name="tabler:chevron-down"
            />
          </SelectCue>
        </ThemeSelectActivator>

        <!-- Vuetify sets the popover margin and position fallbacks inline. -->
        <SelectContent
          :class="$style.options"
          style="margin-block: var(--ui-spacing-sm); position-try-fallbacks: flip-block"
          eager
        >
          <SelectItem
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
          </SelectItem>
        </SelectContent>
      </SelectRoot>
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
      <span
        :class="$style.nativeCue"
        aria-hidden="true"
      >
        <Icon
          :class="$style.icon"
          name="tabler:chevron-down"
        />
      </span>
    </label>
  </div>
</template>

<script setup lang="ts">
  import { SelectContent, SelectCue, SelectItem, SelectRoot } from '@vuetify/v0/components'
  import ThemeSelectActivator from './ThemeSelectActivator.vue'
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
    position-try-order: most-height;
    inline-size: anchor-size(width, var(--theme-select-width));
    max-inline-size: calc(100dvi - 2 * var(--ui-spacing-lg));
    max-block-size: calc(100% - 2 * var(--ui-spacing-sm));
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

  .option + .option {
    margin-block-start: var(--ui-spacing-xs);
  }

  .cue {
    flex: none;
    display: inline-flex;

    &[data-state="open"] {
      rotate: 180deg;
    }
  }

  .icon {
    flex: none;
    font-size: 1rem;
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
    appearance: none;
    padding-block: var(--ui-spacing-sm);
    padding-inline: calc(var(--ui-spacing-md) + 4.25em) calc(1rem + var(--ui-spacing-lg));
    cursor: pointer;
  }

  .nativeCue {
    position: absolute;
    inset-inline-end: var(--ui-spacing-md);
    display: inline-flex;
    pointer-events: none;
  }

  @media (forced-colors: active) {
    .icon {
      forced-color-adjust: none;
      color: CanvasText;

      .cue &, .nativeCue & {
        color: ButtonText;
      }
    }
  }

  @supports (position-area: bottom) and (position-anchor: --theme-select) and (position-try-order: most-height) and selector(:popover-open) {
    .custom {
      display: block;
    }

    .native {
      display: none;
    }
  }
</style>
