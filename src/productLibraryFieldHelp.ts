import type { InjectionKey } from 'vue'
import { t } from './adminLocale.ts'
import { groceryExpressRule, groceryRelayRule } from './catalogDeliveryGuidance.ts'

export const packHelpTopics = ['identity', 'classification', 'pack', 'delivery', 'photos', 'audit'] as const
export type PackHelpTopic = typeof packHelpTopics[number]

export const packFieldHelpOpener: InjectionKey<(topic: PackHelpTopic, trigger: HTMLButtonElement) => void> = Symbol('packFieldHelpOpener')

type Localized = readonly [english: string, french: string]

const topicHelp: Record<PackHelpTopic, { title: Localized; paragraphs: readonly Localized[] }> = {
  identity: {
    title: ['Product identity', 'Identité du produit'],
    paragraphs: [
      [
        'Use the name and brand printed on the package, and add the French title if it differs. Reuse the brand if it is already listed. Use the unbranded option for items sold without a brand.',
        'Reprenez le nom et la marque imprimés sur l’emballage. Ajoutez un titre français s’il est différent. Réutilisez une marque existante et cochez Sans marque si l’article en est réellement dépourvu.',
      ],
      [
        'The variant identifies the exact formulation or format, such as still water, sugar-free soda, or a glass bottle. Search aliases are alternate names customers might type. Enter one per line, up to 15 aliases.',
        'La variante précise la formulation ou le format exact, par exemple eau plate, soda sans sucre ou bouteille en verre. Les alias sont les autres noms que les clients pourraient rechercher. Ajoutez-en un par ligne, dans la limite de 15.',
      ],
      [
        'For a barcode, copy every digit from the package sold, including leading zeros. Use the case barcode if the case is sold as one pack. The Library validates complete GTINs of 8, 12, 13 or 14 digits. You can leave the field blank if the barcode is unavailable.',
        'Pour le code-barres, recopiez tous les chiffres de l’emballage vendu, y compris les zéros au début. Si le carton est vendu entier, utilisez son code-barres. La bibliothèque vérifie les GTIN complets de 8, 12, 13 ou 14 chiffres. Laissez le champ vide si le code est indisponible.',
      ],
      [
        'The descriptions are shared by shops selling this pack. Use them to explain what the package contains. Prices and stock belong to each shop’s offer.',
        'Les boutiques qui vendent cet article partagent ses descriptions. Utilisez-les pour préciser le contenu de l’emballage. Le prix et le stock sont propres à l’offre de chaque boutique.',
      ],
    ],
  },
  classification: {
    title: ['Category and product family', 'Catégorie et famille de produits'],
    paragraphs: [
      [
        'Choose an active category based on what the product is. A sealed bottle of water or a bag of dry rice belongs in Grocery. A dish prepared by a shop belongs in Food, even when it is boxed to go.',
        'Choisissez une catégorie active selon la nature du produit. Une bouteille d’eau scellée ou un sachet de riz sec relève d’Épicerie. Un plat préparé par la boutique relève d’Alimentation, même s’il est emballé à emporter.',
      ],
      [
        'The subcategory narrows the category, for example Beverages within Grocery. The family groups versions of the same kind of product. Use the existing Eau family for retail water when it matches, and keep the family’s registered category.',
        'La sous-catégorie affine la catégorie, par exemple Boissons dans Épicerie. La famille regroupe différentes versions d’un même type de produit. Pour l’eau du commerce, utilisez la famille Eau existante si elle correspond et conservez sa catégorie enregistrée.',
      ],
    ],
  },
  pack: {
    title: ['Exact pack and net contents', 'Conditionnement exact et contenu net'],
    paragraphs: [
      [
        'Record the packaging of the unit a customer buys. Use Bottle for a single bottle and Carton for a carton sold together. Different pack sizes, formulas or packaging forms have their own records.',
        'Indiquez le type d’emballage de l’unité achetée par le client. Choisissez Bouteille pour une bouteille seule et Carton si les articles sont vendus ensemble dans un carton. Les tailles, formulations et types d’emballage différents ont chacun leur fiche.',
      ],
      [
        'Enter net content per inner item, then the number of items sold together. For a carton of twelve 500 mL bottles, enter Carton, 500 mL per item and 12 items. For one 500 mL bottle, enter Bottle, 500 mL and 1 item.',
        'Saisissez le contenu net d’un article, puis le nombre d’articles vendus ensemble. Pour un carton de douze bouteilles de 500 mL, indiquez Carton, 500 mL par article et 12 articles. Pour une seule bouteille de 500 mL, indiquez Bouteille, 500 mL et 1 article.',
      ],
      [
        'Use the unit printed on the pack. Bottled water requires millilitres or litres. A count of pieces uses units and takes a whole number.',
        'Reprenez l’unité indiquée sur l’emballage. Pour l’eau en bouteille, utilisez les millilitres ou les litres. Pour un nombre de pièces, choisissez unités et saisissez un nombre entier.',
      ],
    ],
  },
  delivery: {
    title: ['Delivery rules and gross weight', 'Règles de livraison et poids brut'],
    paragraphs: [
      groceryRelayRule,
      groceryExpressRule,
      [
        'Use the measured weight in grams of the entire selling pack, including its container and, for a multipack, the outer box. A bottle marked 500 mL describes its contents. Weigh the filled bottle for delivery.',
        'Indiquez le poids mesuré en grammes du lot vendu au complet, emballage compris. Pour un lot, incluez le carton extérieur. La mention 500 mL décrit la quantité contenue. Pesez la bouteille pleine pour la livraison.',
      ],
      [
        'This field is optional. Leave it blank if you have no measured weight.',
        'Ce champ est facultatif. Laissez-le vide si vous n’avez pas mesuré le poids.',
      ],
    ],
  },
  photos: {
    title: ['Photo source and approval', 'Source et validation des photos'],
    paragraphs: [
      [
        'After saving the draft, upload a JPEG of the exact pack, up to 8 MiB. Use a cover that clearly shows the front. Detail photos can show the label or the barcode.',
        'Après avoir enregistré le brouillon, importez un JPEG de l’emballage exact, de 8 Mio maximum. Choisissez une couverture qui montre clairement la face avant. Les photos de détail peuvent montrer l’étiquette ou le code-barres.',
      ],
      [
        'When uploading, record where the image came from, such as a photo taken by your team or a file provided by the brand. When reviewing, record what you checked against the exact pack. Publication requires an approved cover.',
        'À l’importation, indiquez la source de l’image, par exemple une photo prise par votre équipe ou un fichier fourni par la marque. Lors de la validation, notez ce que vous avez vérifié sur l’emballage exact. La publication exige une couverture approuvée.',
      ],
    ],
  },
  audit: {
    title: ['Reasons for changes', 'Motifs des modifications'],
    paragraphs: [
      [
        'Sequo records a standard audit reason for new brands and first packaged-item drafts. For a correction, explain what changed and what you checked. For example, “Corrected the bottle volume from 500 mL to 1 L after checking the label.”',
        'Sequo enregistre un motif standard pour une nouvelle marque ou un premier brouillon. Pour une correction, expliquez ce qui a changé et ce que vous avez vérifié. Par exemple, « Contenance corrigée de 500 mL à 1 L après vérification de l’étiquette ».',
      ],
      [
        'For publication, record the check that makes this exact pack ready. For retirement, explain why shops should stop selecting this pack for new offers. An optional replacement must be a different published pack in the same family.',
        'Pour la publication, précisez la vérification qui confirme que cet article exact est prêt. Pour le retrait, expliquez pourquoi les boutiques ne doivent plus le sélectionner pour de nouvelles offres. Le remplacement facultatif doit être un autre article publié de la même famille.',
      ],
      [
        'Published packs keep their exact identity. Create a separate record for a different brand, formulation, packaging or amount.',
        'Les articles publiés conservent leur identité exacte. Créez une autre fiche si la marque, la formulation, le conditionnement ou la quantité diffère.',
      ],
      [
        'When creating a family, explain what product type the existing families in that category do not cover.',
        'Lorsque vous créez une famille, expliquez quel type de produit les familles existantes de cette catégorie ne couvrent pas.',
      ],
    ],
  },
}

const fieldHelp = {
  title: {
    topic: 'identity',
    label: ['Product title', 'Nom du produit'],
    tip: ['Use the name shown on the exact pack. Shops set their own prices and offers.', 'Reprenez le nom indiqué sur l’emballage exact. Chaque boutique fixe ses prix et ses offres.'],
  },
  frenchTitle: {
    topic: 'identity',
    label: ['French title', 'Nom en français'],
    tip: ['Add the French name of the same pack. Keep the same variant and size.', 'Ajoutez le nom français du même article en conservant la variante et le format.'],
  },
  brand: {
    topic: 'identity',
    label: ['Brand', 'Marque'],
    tip: ['Choose the brand printed on the pack. Mark the item unbranded only if it has no brand.', 'Choisissez la marque imprimée sur l’emballage. Cochez Sans marque uniquement pour un article qui n’en a pas.'],
  },
  brandName: {
    topic: 'identity',
    label: ['Brand name', 'Nom de la marque'],
    tip: ['Use the brand spelling on the pack. Check for an existing brand before adding another.', 'Reprenez l’orthographe de la marque sur l’emballage. Vérifiez qu’elle n’existe pas déjà.'],
  },
  brandAliases: {
    topic: 'identity',
    label: ['Brand aliases', 'Alias de la marque'],
    tip: ['Enter alternate spellings of this brand, one per line. Leave blank if there are none.', 'Saisissez les autres orthographes de cette marque, une par ligne. Laissez vide s’il n’y en a pas.'],
  },
  variant: {
    topic: 'identity',
    label: ['Variant or formulation', 'Variante ou formulation'],
    tip: ['Use what distinguishes this version, such as still, sugar-free, or glass bottle.', 'Précisez ce qui distingue cette version, par exemple plate, sans sucre ou bouteille en verre.'],
  },
  barcode: {
    topic: 'identity',
    label: ['Barcode', 'Code-barres'],
    tip: ['Copy every digit, including leading zeros, from the pack sold. For a full carton, use the carton’s barcode.', 'Recopiez tous les chiffres de l’emballage vendu, y compris les zéros au début. Pour un carton entier, utilisez le code du carton.'],
  },
  aliases: {
    topic: 'identity',
    label: ['Search aliases', 'Alias de recherche'],
    tip: ['Enter other terms customers may search for, one per line. Use names for this same pack.', 'Indiquez les autres termes que les clients pourraient rechercher, un par ligne. Choisissez des noms du même article.'],
  },
  description: {
    topic: 'identity',
    label: ['Description', 'Description'],
    tip: ['Describe the exact contents and format. This description is shared across shops.', 'Décrivez le contenu et le format exacts. Cette description est commune aux boutiques.'],
  },
  frenchDescription: {
    topic: 'identity',
    label: ['French description', 'Description en français'],
    tip: ['Describe the same contents and format in French. Keep the facts consistent across languages.', 'Décrivez le même contenu et le même format en français. Conservez les mêmes informations dans les deux langues.'],
  },
  category: {
    topic: 'classification',
    label: ['Category', 'Catégorie'],
    tip: ['Choose the category that fits the product and its family. Sealed retail water normally belongs in Grocery.', 'Choisissez la catégorie qui correspond au produit et à sa famille. L’eau du commerce en bouteille relève généralement d’Épicerie.'],
  },
  subcategory: {
    topic: 'classification',
    label: ['Subcategory', 'Sous-catégorie'],
    tip: ['Enter the specific group within the category, such as Beverages within Grocery.', 'Saisissez le groupe précis dans la catégorie, par exemple Boissons dans Épicerie.'],
  },
  family: {
    topic: 'classification',
    label: ['Product family', 'Famille de produits'],
    tip: ['Choose the shared product type, such as Eau for retail water. It must match the selected category.', 'Choisissez le type de produit commun, par exemple Eau pour l’eau du commerce. Il doit correspondre à la catégorie choisie.'],
  },
  familyName: {
    topic: 'classification',
    label: ['Family name', 'Nom de la famille'],
    tip: ['Use a name for the shared product type. The brand, variant and pack size belong on the item.', 'Nommez le type de produit commun. La marque, la variante et la taille du lot figurent sur la fiche de l’article.'],
  },
  packaging: {
    topic: 'pack',
    label: ['Packaging form', 'Type d’emballage'],
    tip: ['Choose the form sold to the customer, such as Bottle for one bottle or Carton for a full carton.', 'Choisissez la forme vendue au client, par exemple Bouteille pour une bouteille seule ou Carton pour un carton entier.'],
  },
  netAmount: {
    topic: 'pack',
    label: ['Net amount per item', 'Quantité nette par article'],
    tip: ['For a carton of twelve 500 mL bottles, enter 500 here, select mL as the unit, and enter 12 as the pack count.', 'Pour un carton de douze bouteilles de 500 mL, saisissez 500 ici, sélectionnez mL comme unité et indiquez 12 comme nombre d’articles.'],
  },
  netUnit: {
    topic: 'pack',
    label: ['Unit of measure', 'Unité de mesure'],
    tip: ['Use the unit on the label. Choose mL or L for bottled water and units for a count of pieces.', 'Reprenez l’unité de l’étiquette. Choisissez mL ou L pour l’eau en bouteille et unités pour un nombre de pièces.'],
  },
  packCount: {
    topic: 'pack',
    label: ['Items in one selling pack', 'Nombre d’articles dans le lot vendu'],
    tip: ['Enter how many inner items are sold together. Use 1 for a single bottle or 12 for a carton of twelve.', 'Indiquez combien d’articles sont vendus ensemble. Saisissez 1 pour une bouteille seule ou 12 pour un carton de douze.'],
  },
  grossWeight: {
    topic: 'delivery',
    label: ['Gross delivery weight', 'Poids brut pour la livraison'],
    tip: ['Weigh the entire pack in grams, including its packaging. Leave blank if you have no measured weight.', 'Pesez le lot entier en grammes, emballage compris. Laissez le champ vide si le poids n’a pas été mesuré.'],
  },
  photoSource: {
    topic: 'photos',
    label: ['Image source or review reason', 'Source de l’image ou motif de validation'],
    tip: ['When uploading, say where the image came from. When reviewing, note what you checked on the exact pack.', 'À l’importation, indiquez la provenance de l’image. À la validation, précisez ce que vous avez vérifié sur l’emballage exact.'],
  },
  familyReason: {
    topic: 'audit',
    label: ['Reason for creating the family', 'Motif de création de la famille'],
    tip: ['Explain why an existing family in this category does not cover the product type.', 'Expliquez pourquoi aucune famille existante de cette catégorie ne correspond au type de produit.'],
  },
  correctionReason: {
    topic: 'audit',
    label: ['Reason for this correction', 'Motif de la correction'],
    tip: ['Record what changed and what you checked. Sequo saves this reason in the audit history.', 'Précisez ce qui a changé et ce que vous avez vérifié. Sequo enregistre le motif dans l’historique des modifications.'],
  },
  publicationReason: {
    topic: 'audit',
    label: ['Reason for publication', 'Motif de publication'],
    tip: ['Record why this exact pack is ready for shops to select, including the details you verified.', 'Précisez pourquoi cet article exact est prêt à être sélectionné par les boutiques et ce que vous avez vérifié.'],
  },
  retirementReason: {
    topic: 'audit',
    label: ['Reason for retirement', 'Motif du retrait'],
    tip: ['Explain why this pack should no longer be selected for new offers.', 'Expliquez pourquoi cet article ne doit plus être sélectionné pour de nouvelles offres.'],
  },
  replacement: {
    topic: 'audit',
    label: ['Published replacement reference', 'Référence de l’article de remplacement publié'],
    tip: ['If there is a replacement, enter the reference of a different published pack in the same family.', 'S’il existe un remplacement, saisissez la référence d’un autre article publié de la même famille.'],
  },
} satisfies Record<string, { topic: PackHelpTopic; label: Localized; tip: Localized }>

export type PackHelpField = keyof typeof fieldHelp

export function packFieldHelp(field: PackHelpField) {
  const { topic, label, tip } = fieldHelp[field]
  return { topic, label: t(...label), tip: t(...tip) }
}

export function packTopicHelp(topic: PackHelpTopic) {
  const { title, paragraphs } = topicHelp[topic]
  return { title: t(...title), paragraphs: paragraphs.map(text => t(...text)) }
}
