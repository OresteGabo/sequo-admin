// Match the checkout rules in DeliveryOptions.kt and RelayAvailability.kt.
export const groceryRelayRule = [
  'Relay pickup is unavailable for Grocery items. Choose a home delivery option.',
  'Le retrait en point relais est indisponible pour les articles d’épicerie. Choisissez une livraison à domicile.',
] as const

export const groceryExpressRule = [
  'Grocery items in the Produce subcategory require Express delivery. Other groceries can use the available home delivery options.',
  'Les articles d’épicerie de la sous-catégorie Produce exigent une livraison Express. Les autres articles d’épicerie peuvent utiliser les options de livraison à domicile disponibles.',
] as const
