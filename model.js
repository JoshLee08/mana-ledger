const rarities = ['common', 'uncommon', 'rare', 'mythic'];
const rarityNames = {common: 'Common', uncommon: 'Uncommon', rare: 'Rare', mythic: 'Mythic', unknown: 'Unassigned', basic: 'Basic land'};
const basicLands = new Set(['plains', 'island', 'swamp', 'mountain', 'forest', 'wastes', 'snow-covered plains', 'snow-covered island', 'snow-covered swamp', 'snow-covered mountain', 'snow-covered forest']);
const cardKey = (name) => name.trim().replace(/[’‘]/g, "'").toLowerCase();
const blankCounts = () => ({common: 0, uncommon: 0, rare: 0, mythic: 0});
const integer = (value, max = 99999999, min = 0) => Math.min(max, Math.max(min, Math.floor(Number(value) || 0)));

const knownRarities = Object.fromEntries(Object.entries({
  common: "Brave Brawler|Faceless Agent|Stalactite Dagger|Universal Automaton|Three Tree Mascot|Mistwalker|Barkform Harvester|Changeling Wayfinder|Mind Stone|Spirited Companion|Thraben Inspector|Novice Inspector|Inspiring Overseer|Destroy Evil|Negate|Spell Pierce|Loran's Escape|Take Up the Shield|Of One Mind|Recommission|Evolving Wilds|Terramorphic Expanse|Tranquil Cove|Swiftwater Cliffs|Wind-Scarred Crag|Azorius Guildgate|Boros Guildgate|Izzet Guildgate|Escape Tunnel|Arcane Signet|Abrade|Command Tower|Ash Barrens|Hero in Training|Repulsor Rays|Skyward Spider|Thriving Bluff|Thriving Heath|Thriving Isle",
  uncommon: "Gods Willing|Selfless Savior|Captain America, Living Legend|Patriot, Shield Wielder|Night Nurse, Healer of Heroes|Falcon, Winged Wonder|Human Torch, Johnny Storm|Speed, Young Avenger|Hawkeye, Young Avenger|Iron Man, Master of Machines|Invisible Woman, Sue Storm|Personify|Boros Charm|Bloodline Pretender|Sizzling Changeling|Omni-Changeling|Flock Impostor|Misty Knight, Hero for Hire|Kid Loki|Resolute Reinforcements|Herald's Horn|Boros Signet|Izzet Signet|Talisman of Progress|Talisman of Conviction|Talisman of Creativity|Patchwork Banner|Swiftfoot Boots|Swords to Plowshares|Path to Exile|Lightning Bolt|Dovin's Veto|Make a Stand|Reconnaissance Mission|Chart a Course|Expressive Iteration|Crib Swap|Avengers Tower|Secluded Courtyard|Unclaimed Territory|Mystic Monastery|Counterspell|Bucky Barnes, Eager Ally|Echo, Perceptive Prodigy|Marvel Boy, Noh-Varr|Nighthawk, Dark Defender|Relic of Legends|Rescue, Pepper Potts",
  rare: "Captain America, Wings of Freedom|Iron Man, Tony Stark|Hawkeye, Trick Shot|Agent Phil Coulson|Urza's Incubator|Kindred Discovery|Quicksilver, Brash Blur|Hawkeye, Master Marksman|Spider-Woman, Stunning Savior|Captain America's Shield|Spider-Punk|The Wondrous Wasp|Roaming Throne|Spectacular Spider-Man|Panharmonicon|Maskwood Nexus|Metallic Mimic|Get Lost|Hallowed Fountain|Steam Vents|Sacred Foundry|Tome of Legends|Raugrin Triome|Flooded Strand|Arid Mesa|Inspiring Vantage|Spirebluff Canal|Scalding Tarn|Eiganjo, Seat of the Empire|Adarkar Wastes|Battlefield Forge|Glacial Fortress|Plaza of Heroes|Hengegate Pathway|Otawara, Soaring City|Shivan Reef|Seachrome Coast|Three Tree City|Riverglide Pathway|Sokenzan, Crucible of Defiance|Clifftop Retreat|Sulfur Falls|Needleverge Pathway|Arachne, Psionic Weaver|Araña, Heart of the Spider|Captain America, Unbowed|Esper Sentinel|Matt Murdock, Justice Seeker|Soul Partition|Swan Song",
  mythic: "Raise the Palisade|Akroma's Will|Kindred Charge|Captain America, Team Leader|Captain America, Super-Soldier|Avengers Assemble!|Gwen Stacy|Teferi's Protection|Cavern of Souls|Cosmic Cube|Director Nick Fury|Mox Amber|Rhystic Study"
}).flatMap(([rarity, names]) => names.split('|').map(name => [cardKey(name), rarity])));

function parseList(text, strict = true) {
  const cards = new Map();
  const invalid = [];
  let section = '';
  for (const [index, raw] of text.split(/\r?\n/).entries()) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    if (/^(commander|deck|sideboard|companion|mainboard)\s*:?$/i.test(line)) {
      section = line.replace(/\s*:?$/, '').toLowerCase();
      continue;
    }
    const match = line.match(/^(\d{1,3})x?\s+(.+)$/i);
    if (!match || Number(match[1]) === 0) {
      if (!strict && line.length <= 160 && !/^\d+\s*$/.test(line)) {
        const key = cardKey(line);
        if (!cards.has(key)) cards.set(key, {key, name: line, qty: 1, printing: '', commander: false});
      } else invalid.push(index + 1);
      continue;
    }
    if (section === 'sideboard' || section === 'companion') continue;
    const printing = match[2].match(/\s+\(([a-z0-9]+)\)\s+([a-z0-9★-]+)$/i);
    const name = printing ? match[2].slice(0, printing.index) : match[2];
    const key = cardKey(name);
    const prior = cards.get(key);
    if (prior) {
      prior.qty += Number(match[1]);
      prior.commander ||= section === 'commander';
    } else {
      cards.set(key, {key, name, qty: Number(match[1]), printing: printing ? printing[1] + ' · ' + printing[2] : '', commander: section === 'commander'});
    }
  }
  return {cards: [...cards.values()], invalid};
}

function matchesCardType(card, selectedType) {
  if (selectedType === 'all') return true;
  const mask = Object.hasOwn(cardTypeCatalog.cards, card.key) ? cardTypeCatalog.cards[card.key] : 0;
  if (selectedType === 'unknown') return !mask;
  const index = cardTypeCatalog.types.findIndex(type => type.toLowerCase() === selectedType);
  return index >= 0 && Boolean(mask & (1 << index));
}

function cardRarity(card, overrides) {
  if (basicLands.has(card.key)) return 'basic';
  if (Object.hasOwn(overrides, card.key)) return overrides[card.key];
  return Object.hasOwn(knownRarities, card.key) ? knownRarities[card.key] : 'unknown';
}

function cardStatus(card, collection) {
  if (basicLands.has(card.key)) return 'owned';
  if (!Object.hasOwn(collection, card.key) || collection[card.key] === null) return 'unchecked';
  return collection[card.key] < card.qty ? 'needed' : 'owned';
}

function addedCards(current, previous) {
  const previousCopies = new Map(previous.map(card => [card.key, card.qty]));
  return current.filter(card => !basicLands.has(card.key) && card.qty > (previousCopies.get(card.key) ?? 0));
}

function buildPriorityQueue(phases, additions, collection, guidance) {
  const planned = new Set(additions.flat().map(card => card.key));
  const ranks = new Map(guidance.map(([name, reason], rank) => [cardKey(name), {rank, reason}]));
  const entries = new Map();
  phases.forEach((cards, phase) => {
    for (const card of cards) {
      if (!entries.has(card.key)) entries.set(card.key, {...card, phases: []});
      const entry = entries.get(card.key);
      entry.qty = Math.max(entry.qty, card.qty);
      entry.phases.push(phase + 1);
    }
  });
  const queue = [];
  for (const entry of entries.values()) {
    if (basicLands.has(entry.key)) continue;
    // Explicitly unchecked cards stay out of the queue until reviewed.
    const owned = Object.hasOwn(collection, entry.key) ? collection[entry.key] : planned.has(entry.key) ? 0 : null;
    if (owned == null || owned >= entry.qty) continue;
    const recommendation = ranks.get(entry.key);
    queue.push({
      ...entry, owned, missing: entry.qty - owned,
      shared: entry.phases.length === phases.length,
      rank: recommendation?.rank ?? Infinity,
      reason: recommendation?.reason
    });
  }
  return queue.sort((a, b) => Number(b.shared) - Number(a.shared)
    || a.rank - b.rank || a.phases[0] - b.phases[0]);
}

function tally(cards, collection, overrides) {
  const counts = {total: 0, owned: 0, needed: 0, unchecked: 0, unassigned: 0, required: blankCounts()};
  for (const card of cards) {
    counts.total += card.qty;
    const status = cardStatus(card, collection);
    if (status === 'unchecked') {
      counts.unchecked += card.qty;
      continue;
    }
    const copiesOwned = status === 'owned' ? card.qty : collection[card.key];
    counts.owned += copiesOwned;
    const missing = card.qty - copiesOwned;
    if (!missing) continue;
    counts.needed += missing;
    const rarity = cardRarity(card, overrides);
    if (rarity === 'unknown') counts.unassigned += missing;
    else counts.required[rarity] += missing;
  }
  return counts;
}

function shortfalls(required, wallet) {
  return Object.fromEntries(rarities.map(rarity => [rarity, Math.max(0, required[rarity] - wallet[rarity])]));
}

function resourcesAtDay(day, settings) {
  const paid = Math.floor((settings.gold + day * settings.daily) / settings.cost);
  const free = Math.floor(day * settings.free / 7);
  const regular = paid + free;
  const golden = settings.eligible ? Math.floor((settings.goldenTrack + paid) / 10) : 0;
  const trackPacks = regular + golden;
  const rareRewards = Math.floor((settings.rareTrack + trackPacks) / 6);
  const mythicRewards = Math.floor((settings.rareCycle + rareRewards) / 5);
  return {
    paid, free, regular, golden,
    yield: {
      common: regular / 3,
      uncommon: regular / 5 + Math.floor((settings.uncommonTrack + trackPacks) / 6),
      rare: regular / 30 + rareRewards - mythicRewards,
      mythic: regular / 30 + mythicRewards
    }
  };
}

function forecast(deficits, settings) {
  if (rarities.every(rarity => deficits[rarity] === 0)) return {day: 0, paid: 0, free: 0, regular: 0, golden: 0};
  const sufficient = result => rarities.every(rarity => result.yield[rarity] >= deficits[rarity]);
  if (!sufficient(resourcesAtDay(36500, settings))) return null;
  let early = 0;
  let late = 36500;
  while (early < late) {
    const middle = Math.floor((early + late) / 2);
    if (sufficient(resourcesAtDay(middle, settings))) late = middle;
    else early = middle + 1;
  }
  // On the target day, budget only as many purchased packs as the target needs.
  const capacity = resourcesAtDay(early, settings);
  let low = 0;
  let high = capacity.paid;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    const result = resourcesAtDay(early, {...settings, gold: middle * settings.cost, daily: 0});
    if (sufficient(result)) high = middle;
    else low = middle + 1;
  }
  return {day: early, ...resourcesAtDay(early, {...settings, gold: low * settings.cost, daily: 0})};
}
