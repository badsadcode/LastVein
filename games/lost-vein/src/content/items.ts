// Static item definitions. Saves refer to items by these stable IDs only.

export type ItemCategory = 'provision' | 'tool' | 'consumable' | 'find' | 'trade' | 'clue';

export interface ItemDef {
  id: string;
  name: string;
  category: ItemCategory;
  /** Weight in pounds per unit. */
  weight: number;
  /** Store purchase price in dollars (0 = not sold). */
  price: number;
  /** Base value when sold (assay office for gold, store for other goods). */
  sellValue: number;
  /** Short description for the inventory. */
  desc: string;
  /** Emoji-free glyph drawn by the UI icon painter. */
  icon: string;
  /** Tools: owned once, never stack beyond 1. */
  unique?: boolean;
  /** Who buys it: assay office (minerals) or store (everything else). */
  soldTo?: 'assay' | 'store';
}

export const ITEMS: Record<string, ItemDef> = {
  // Provisions
  ration: { id: 'ration', name: 'Trail rations', category: 'provision', weight: 2, price: 1.5, sellValue: 0.5, desc: 'Beans, bacon, hardtack and coffee for one day.', icon: 'ration', soldTo: 'store' },
  water: { id: 'water', name: 'Water (gallon)', category: 'provision', weight: 8, price: 0.1, sellValue: 0, desc: 'Carried in canteens and the mule\'s barrels. Refill at springs and rivers.', icon: 'water' },
  feed: { id: 'feed', name: 'Mule feed', category: 'provision', weight: 5, price: 0.75, sellValue: 0.25, desc: 'A day of grain for the mule.', icon: 'feed', soldTo: 'store' },
  oil: { id: 'oil', name: 'Lantern oil (pint)', category: 'consumable', weight: 1, price: 0.5, sellValue: 0.2, desc: 'About four hours of lantern light underground.', icon: 'oil', soldTo: 'store' },
  cartridges: { id: 'cartridges', name: 'Rifle cartridges', category: 'consumable', weight: 0.1, price: 0.1, sellValue: 0.04, desc: '.44 rimfire, sold loose.', icon: 'cartridge', soldTo: 'store' },
  bandage: { id: 'bandage', name: 'Medical kit', category: 'consumable', weight: 1, price: 3, sellValue: 1, desc: 'Bandages, carbolic and snakebite salts. Restores health.', icon: 'bandage', soldTo: 'store' },
  bait: { id: 'bait', name: 'Bait', category: 'consumable', weight: 0.2, price: 0.1, sellValue: 0, desc: 'Grubs and salt pork for fishing.', icon: 'bait' },

  // Tools
  pan: { id: 'pan', name: 'Gold pan', category: 'tool', weight: 2, price: 2, sellValue: 0.75, desc: 'A sheet-iron pan for washing gravel.', icon: 'pan', unique: true, soldTo: 'store' },
  pick: { id: 'pick', name: 'Miner\'s pick', category: 'tool', weight: 6, price: 4, sellValue: 1.5, desc: 'Breaks ore from a seam.', icon: 'pick', unique: true, soldTo: 'store' },
  hammer: { id: 'hammer', name: 'Prospector\'s hammer', category: 'tool', weight: 2, price: 3, sellValue: 1, desc: 'Chip outcrops to read the rock. Better prospecting signs.', icon: 'hammer', unique: true, soldTo: 'store' },
  lantern: { id: 'lantern', name: 'Brass lantern', category: 'tool', weight: 3, price: 5, sellValue: 2, desc: 'Needed underground. Burns lantern oil.', icon: 'lantern', unique: true, soldTo: 'store' },
  canteen: { id: 'canteen', name: 'Extra canteens', category: 'tool', weight: 1, price: 2, sellValue: 0.5, desc: 'Raises water capacity by 2 gallons.', icon: 'canteen', unique: true, soldTo: 'store' },
  barrels: { id: 'barrels', name: 'Mule water barrels', category: 'tool', weight: 6, price: 6, sellValue: 2, desc: 'A pair of kegs for the mule. +6 gallons capacity.', icon: 'barrel', unique: true, soldTo: 'store' },
  rocker: { id: 'rocker', name: 'Rocker box', category: 'tool', weight: 18, price: 25, sellValue: 10, desc: 'Washes gravel faster than a pan, with fewer losses.', icon: 'rocker', unique: true, soldTo: 'store' },
  loupe: { id: 'loupe', name: 'Hand loupe', category: 'tool', weight: 0.2, price: 6, sellValue: 2, desc: 'A 10x lens. Prospecting signs are read more precisely.', icon: 'loupe', unique: true, soldTo: 'store' },
  rifle: { id: 'rifle', name: 'Lever rifle', category: 'tool', weight: 9, price: 18, sellValue: 7, desc: 'For game, snakes and bad company.', icon: 'rifle', unique: true, soldTo: 'store' },
  rod: { id: 'rod', name: 'Fishing rod', category: 'tool', weight: 2, price: 2.5, sellValue: 0.8, desc: 'Cane pole, line and hooks.', icon: 'rod', unique: true, soldTo: 'store' },
  bedroll: { id: 'bedroll', name: 'Bedroll & tarp', category: 'tool', weight: 6, price: 3, sellValue: 1, desc: 'Better rest when camping.', icon: 'bedroll', unique: true, soldTo: 'store' },
  map: { id: 'map', name: 'District survey map', category: 'tool', weight: 0.3, price: 8, sellValue: 2, desc: 'Marks the main trails and several remote sites.', icon: 'map', unique: true, soldTo: 'store' },
  steelpick: { id: 'steelpick', name: 'Cast-steel pick', category: 'tool', weight: 6, price: 14, sellValue: 6, desc: 'Breaks ore twice as fast as an iron pick.', icon: 'pick', unique: true, soldTo: 'store' },

  // Finds
  dust: { id: 'dust', name: 'Gold dust (dwt)', category: 'find', weight: 0.003, price: 0, sellValue: 0.95, desc: 'Fine gold, weighed in pennyweights.', icon: 'dust', soldTo: 'assay' },
  nugget: { id: 'nugget', name: 'Gold nugget', category: 'find', weight: 0.05, price: 0, sellValue: 14, desc: 'A coarse piece of placer gold.', icon: 'nugget', soldTo: 'assay' },
  ore: { id: 'ore', name: 'Gold ore (lb)', category: 'find', weight: 1, price: 0, sellValue: 0.6, desc: 'Quartz with visible gold. The assayer pays by grade.', icon: 'ore', soldTo: 'assay' },
  richore: { id: 'richore', name: 'High-grade ore (lb)', category: 'find', weight: 1, price: 0, sellValue: 2.5, desc: 'Quartz laced with wire gold.', icon: 'richore', soldTo: 'assay' },
  specimen: { id: 'specimen', name: 'Crystal gold specimen', category: 'find', weight: 0.5, price: 0, sellValue: 45, desc: 'A collector-grade piece. Worth more than its weight.', icon: 'specimen', soldTo: 'assay' },
  silver: { id: 'silver', name: 'Silver ore (lb)', category: 'find', weight: 1, price: 0, sellValue: 0.3, desc: 'Galena and horn silver.', icon: 'silver', soldTo: 'assay' },
  fish: { id: 'fish', name: 'Fish', category: 'trade', weight: 1.5, price: 0, sellValue: 0.4, desc: 'Fresh fish. Eat it at camp or sell it in town.', icon: 'fish', soldTo: 'store' },
  meat: { id: 'meat', name: 'Game meat', category: 'trade', weight: 4, price: 0, sellValue: 1, desc: 'Fresh meat. Eat it at camp or sell it in town.', icon: 'meat', soldTo: 'store' },
  hide: { id: 'hide', name: 'Hide', category: 'trade', weight: 3, price: 0, sellValue: 2, desc: 'The store buys hides.', icon: 'hide', soldTo: 'store' },
  relic: { id: 'relic', name: 'Old relic', category: 'trade', weight: 0.5, price: 0, sellValue: 6, desc: 'A curiosity from an old camp. Someone in town might pay.', icon: 'relic', soldTo: 'store' },

  // The goal
  heartstone: { id: 'heartstone', name: 'The Lost Vein sample', category: 'find', weight: 8, price: 0, sellValue: 0, desc: 'Rose quartz threaded with wire gold. Thorne\'s ore. Take it to the assay office.', icon: 'heart', unique: true },
};

/** Store stock: item IDs in display order. */
export const STORE_STOCK = [
  'ration', 'feed', 'oil', 'bandage', 'cartridges', 'bait',
  'pan', 'pick', 'hammer', 'lantern', 'canteen', 'barrels', 'bedroll', 'rod', 'rifle', 'loupe', 'map', 'rocker', 'steelpick',
];

export const itemName = (id: string) => ITEMS[id]?.name ?? id;
