import { catalogCategoryDisplay } from './adminCatalog.ts'
import { groceryExpressRule, groceryRelayRule } from './catalogDeliveryGuidance.ts'
import { t } from './adminLocale.ts'
import type { LibraryCategory } from './adminPackagedItems.ts'

type Translation = readonly [english: string, french: string]

const categoryGuidance: Record<string, { scope: Translation; overlap: Translation }> = {
  grocery: {
    scope: ['Fresh produce, pantry staples and sealed retail drinks.',
      'Produits frais, produits de garde et boissons du commerce en emballage fermé.'],
    overlap: ['Use the existing Eau family for retail water. File chilled milk under Dairy. Dry rice belongs under Pantry, and cooked rice meals belong in Food.',
      'Utilisez la famille Eau existante pour l’eau du commerce. Classez le lait frais dans Produits laitiers, le riz sec dans Produits de garde et les plats de riz préparés dans Alimentation.'],
  },
  food: {
    scope: ['Meals and drinks prepared by the shop, including takeout.',
      'Plats et boissons préparés par la boutique, y compris les commandes à emporter.'],
    overlap: ['Use a shop-specific offer for made-to-order dishes. Use Salads for cold prepared salads. A sealed retail drink belongs in Grocery.',
      'Utilisez une offre propre à la boutique pour les plats préparés à la commande. Classez les salades préparées froides dans Salades et les boissons du commerce en emballage fermé dans Épicerie.'],
  },
  fashion: {
    scope: ['Clothing and fabrics, including wax-print cloth and pagnes.', 'Vêtements et tissus, y compris les tissus wax et les pagnes.'],
    overlap: ['Use Shoes for footwear and Accessories for bags or jewelry when those categories are available.',
      'Utilisez Chaussures pour les articles chaussants et Accessoires pour les sacs ou bijoux si ces catégories sont disponibles.'],
  },
  footwear: {
    scope: ['Footwear for adults and children.', 'Articles chaussants pour adultes et enfants.'],
    overlap: ['Clothing belongs in Fashion. Keep an existing footwear family in its registered category.',
      'Les vêtements relèvent de Mode et vêtements. Conservez la catégorie enregistrée d’une famille de chaussures existante.'],
  },
  accessories: {
    scope: ['Personal accessories people wear or carry, including umbrellas.', 'Accessoires personnels que l’on porte sur soi ou à la main, y compris les parapluies.'],
    overlap: ['A phone case or charging cable belongs in Electronics.',
      'Une coque de téléphone ou un câble de charge relève d’Électronique.'],
  },
  electronics: {
    scope: ['Electronic devices and accessories designed for them.', 'Appareils électroniques et accessoires conçus pour ces appareils.'],
    overlap: ['Use one standard subcategory per product type, such as Phones, Laptops or Lighting. Charging cables also belong in Electronics.',
      'Réutilisez une sous-catégorie par type de produit, par exemple Téléphones, Ordinateurs portables ou Éclairage. Les câbles de charge relèvent aussi d’Électronique.'],
  },
  pharmacy: {
    scope: ['Health products and basic first-aid supplies.', 'Produits de santé et fournitures de premiers soins.'],
    overlap: ['Use Beauty for everyday toiletries such as shampoo when that category is available and the product family matches.',
      'Utilisez Beauté pour les produits d’hygiène courante comme le shampooing si cette catégorie est disponible et que la famille correspond.'],
  },
  home: {
    scope: ['Household cleaning products and everyday home or baby supplies.',
      'Produits ménagers et fournitures courantes pour la maison ou les bébés.'],
    overlap: ['Household cleaning supplies belong here. First-aid supplies go in the health category. For baby care products, check the existing family.',
      'Les produits ménagers relèvent de cette catégorie. Utilisez Pharmacie et santé pour les premiers soins et vérifiez la famille existante en cas de doute sur un produit de soin pour bébé.'],
  },
  beauty: {
    scope: ['Everyday personal hygiene and cosmetic products.', 'Produits d’hygiène personnelle et cosmétiques.'],
    overlap: ['Use the health category for supplies intended for first aid.', 'Utilisez Pharmacie et santé pour les fournitures de premiers soins.'],
  },
  bakery: {
    scope: ['Bread and pastries sold by the bakery.', 'Pains et viennoiseries vendus par la boulangerie.'],
    overlap: ['For a packaged pantry item, follow the category of its existing family.',
      'Pour un produit de garde emballé, suivez la catégorie de sa famille existante.'],
  },
}

const guideOrder = ['grocery', 'food']
const priority = (key: string) => {
  const index = guideOrder.indexOf(key)
  return index < 0 ? guideOrder.length : index
}

export function productLibraryCategoryGuide(categories: readonly LibraryCategory[]) {
  return [...categories].sort((a, b) => priority(a.key) - priority(b.key)).map(category => {
    const display = catalogCategoryDisplay(category.key, category.title)
    const guidance = Object.hasOwn(categoryGuidance, category.key) ? categoryGuidance[category.key] : undefined
    return {
      key: category.key,
      ...display,
      scope: guidance ? t(...guidance.scope)
        : t('Check the category of the existing product family.', 'Vérifiez la catégorie de la famille de produits existante.'),
      overlap: guidance ? t(...guidance.overlap) : '',
      delivery: category.key === 'grocery' ? [t(...groceryRelayRule), t(...groceryExpressRule)].join(' ') : '',
    }
  })
}

function normalizeCategorySearch(value: string) {
  return value.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
}

export function categoryGuideMatches(query: string, ...content: string[]) {
  const haystack = normalizeCategorySearch(content.join(' '))
  return normalizeCategorySearch(query).trim().split(/\s+/).every(word => haystack.includes(word))
}
