<template>
  <section>
    <h1>Return to your announcement</h1>
    <p v-if="!draftId">This draft link is invalid.</p>
    <a :href="editorUrl">{{ draftId ? 'Open draft' : 'Open announcement settings' }}</a>
  </section>
</template>

<script setup lang="ts">
  import { announcementEditorPath, parseAnnouncementDraftId } from '@pepega/telegram/announcement-draft'
  import { definePageMeta, useHead, useResponseHeader, useRoute } from '#imports'
  import { computed, onMounted } from 'vue'

  definePageMeta({
    skipAuth: true,
    skipUserBootstrap: true,
    layout: 'paper'
  })

  useHead({ title: 'Return to your announcement | Pepega' })

  useResponseHeader('Cache-Control').value = 'private, no-store'
  useResponseHeader('Referrer-Policy').value = 'no-referrer'

  const route = useRoute()
  const draftId = computed(() => parseAnnouncementDraftId(route.query.draftId))

  const editorUrl = computed(() => {
    if (!draftId.value) {
      return announcementEditorPath
    }

    return `${announcementEditorPath}?draftId=${draftId.value}`
  })

  onMounted(() => {
    if (draftId.value) {
      // The Telegram navigation can withhold SameSite=Strict cookies. Start a same-site navigation here.
      window.location.replace(editorUrl.value)
    }
  })
</script>
