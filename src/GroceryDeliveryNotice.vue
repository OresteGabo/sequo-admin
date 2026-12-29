<script setup lang="ts">
import { computed } from 'vue'
import AdminIcon from './AdminIcon.vue'
import { t } from './adminLocale'
import { groceryExpressRule, groceryRelayRule } from './catalogDeliveryGuidance'

const props = defineProps<{ category: unknown }>()
const isGrocery = computed(() => typeof props.category === 'string' && props.category.trim().toLowerCase() === 'grocery')
</script>

<template>
  <div v-if="isGrocery" class="grocery-delivery-notice" role="alert">
    <AdminIcon name="warning" :size="18" />
    <div>
      <strong>{{ t('Check Grocery delivery rules', 'Vérifier la livraison des articles d’épicerie') }}</strong>
      <p>{{ t(...groceryRelayRule) }} {{ t(...groceryExpressRule) }}</p>
      <p>{{ t('Check the category and subcategory before saving.', 'Vérifiez la catégorie et la sous-catégorie avant d’enregistrer.') }}</p>
    </div>
  </div>
</template>

<style scoped>
.grocery-delivery-notice {
  display: flex;
  align-items: flex-start;
  gap: .55rem;
  padding: .65rem .8rem;
  border: 1px solid var(--line);
  border-inline-start: 3px solid var(--amber);
  border-radius: .4rem;
  background: var(--amber-soft);
  color: var(--ink);
  overflow-wrap: anywhere;
}
.grocery-delivery-notice > .admin-icon { flex: none; margin-block-start: .1rem; }
.grocery-delivery-notice p { margin: .2rem 0 0; }
</style>
