<template>
  <ModalDialog
    :model-value="isOpened"
    :title="headerText"
    @update:model-value="close"
    @closed="emit('closed')"
  >
    <form
      :class="$style.form"
      @submit.prevent="handleSubmit"
    >
      <TextInput
        required
        autofocus
        ref="textInputRef"
        v-model.trim="input"
        :placeholder="placeholder"
        :class="$style.input"
        :minlength="minlength"
        :maxlength="maxlength"
      />

      <div :class="$style.buttons">
        <SimpleButton
          variant="secondary"
          type="button"
          @click="close"
        >
          Cancel
        </SimpleButton>

        <SimpleButton>
          {{ addButtonText }}
        </SimpleButton>
      </div>
    </form>
  </ModalDialog>
</template>

<script lang="ts" setup>
  import SimpleButton from '~/components/SimpleButton.vue'
  import TextInput from '~/components/TextInput.vue'
  import ModalDialog from './ModalDialog.vue'
  import { ref, watch } from 'vue'

  interface Props {
    readonly headerText: string;
    readonly placeholder: string;
    readonly addButtonText: string;
    readonly minlength: number;
    readonly maxlength: number;
    readonly initialValue?: string;
  }

  interface Emits {
    submit: [input: string];
    closed: [];
  }

  const { initialValue = '' } = defineProps<Props>()
  const emit = defineEmits<Emits>()

  const isOpened = defineModel<boolean>({
    required: true
  })

  const input = ref(initialValue)
  let isClosing = false

  function close() {
    isClosing = true
    isOpened.value = false
  }

  function handleSubmit() {
    if (!isOpened.value || isClosing || input.value === '') {
      return
    }

    close()
    emit('submit', input.value)
  }

  // Reset form when dialog is opened
  watch(isOpened, (opened) => {
    if (opened) {
      isClosing = false

      // Reset input field to initial value
      if (input.value !== initialValue) {
        input.value = initialValue
      }
    }
  }, { flush: 'sync' })
</script>

<style module>
  .form {
    display: grid;
    row-gap: var(--spacing-24);
  }

  .input {
    text-align: center;
  }

  .buttons {
    display: grid;
    grid-auto-flow: column;
    column-gap: var(--spacing-16);
  }
</style>
