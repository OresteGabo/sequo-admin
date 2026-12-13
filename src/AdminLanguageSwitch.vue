<script setup lang="ts">
import { adminLanguage, setAdminLanguage, t } from './adminLocale'
</script>

<template>
  <div class="admin-language-switch" role="group" :aria-label="t('Language', 'Langue')">
    <button type="button" class="language-choice" lang="fr" aria-label="Français" title="Français"
      :aria-pressed="adminLanguage === 'fr'" @click="setAdminLanguage('fr')">
      <span class="language-flag flag-fr" aria-hidden="true" />
    </button>
    <button type="button" class="language-choice" lang="en" aria-label="English" title="English"
      :aria-pressed="adminLanguage === 'en'" @click="setAdminLanguage('en')">
      <span class="language-flag flag-gb" aria-hidden="true" />
    </button>
  </div>
</template>

<style scoped>
.admin-language-switch {
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  justify-content: space-between;
  flex: 0 0 auto;
  width: 82px;
  height: 44px;
  padding: 3px 4px;
  border: 1px solid var(--language-switch-border, #d6dacd);
  border-radius: 22px;
  background: var(--language-switch-background, #e9eee6);
}

.language-choice {
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  min-width: 0;
  min-height: 0;
  padding: 0;
  border: 1px solid transparent;
  border-radius: 50%;
  background: transparent;
  box-shadow: none;
}

.language-choice[aria-pressed='true'],
.language-choice:hover {
  background: var(--language-choice-background, #f8faf5);
}

.language-choice[aria-pressed='true'] {
  border-color: var(--language-choice-border, #8dad99);
  box-shadow: 0 1px 3px #0002;
}

.language-choice:focus-visible {
  outline: 2px solid var(--language-focus, #26714c);
  outline-offset: 1px;
}

.language-flag {
  width: 22px;
  height: 16px;
  border-radius: 4px;
  opacity: 0.36;
}

.language-choice:is([aria-pressed='true'], :hover, :focus-visible) .language-flag {
  opacity: 1;
}

.flag-fr {
  background: linear-gradient(90deg, #1b3f8b 33.33%, #fff 33.33% 66.67%, #e23d3d 66.67%);
}

.flag-gb {
  background:
    linear-gradient(#c8102e 0 0) center / 100% 2.8px no-repeat,
    linear-gradient(#c8102e 0 0) center / 2.8px 100% no-repeat,
    linear-gradient(#fff 0 0) center / 100% 5px no-repeat,
    linear-gradient(#fff 0 0) center / 5px 100% no-repeat,
    linear-gradient(126deg, transparent calc(50% - 1px), #c8102e calc(50% - 1px) calc(50% + 1px), transparent calc(50% + 1px)),
    linear-gradient(54deg, transparent calc(50% - 1px), #c8102e calc(50% - 1px) calc(50% + 1px), transparent calc(50% + 1px)),
    linear-gradient(126deg, transparent calc(50% - 2.5px), #fff calc(50% - 2.5px) calc(50% + 2.5px), transparent calc(50% + 2.5px)),
    linear-gradient(54deg, transparent calc(50% - 2.5px), #fff calc(50% - 2.5px) calc(50% + 2.5px), transparent calc(50% + 2.5px)),
    #163b7a;
}
</style>
