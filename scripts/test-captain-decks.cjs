const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const context = vm.createContext({});
for (const file of ['card-types.js', 'arena-sources.js', 'model.js', 'decks.js']) {
  vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), context);
}
const data = vm.runInContext(`({starterLists, captainPhaseGuides, knownRarities,
  phases: starterLists.map(text => parseList(text)), sources: arenaSources.cards,
  snapshots: [phaseOneArenaSnapshot, phaseTwoArenaSnapshot]})`, context);
const metadata = JSON.parse(fs.readFileSync(path.join(root, 'decks/captain-america/card-validation.json')));
const files = fs.readdirSync(path.join(root, 'decks/captain-america')).filter(name => /^phase-.*\.txt$/.test(name)).sort();
assert.equal(files.length, 5);
assert.equal(data.starterLists.length, 5);
assert.equal(data.captainPhaseGuides.length, 5);
const ranks = new Set(['common', 'uncommon', 'rare', 'mythic']);
const phaseNames = [];
for (const [i, {cards, invalid}] of data.phases.entries()) {
  assert.equal(invalid.length, 0, `Phase ${i + 1} has invalid import lines`);
  assert.equal(data.starterLists[i].trim(), fs.readFileSync(path.join(root, 'decks/captain-america', files[i]), 'utf8').trim());
  assert.equal(cards.reduce((n, c) => n + c.qty, 0), 100);
  const commanders = cards.filter(c => c.commander);
  assert.equal(commanders.length, 1);
  assert.equal(commanders[0].name, 'Captain America, Team Leader');
  assert.equal(commanders[0].qty, 1);
  let lands = 0;
  let heroes = 0;
  for (const c of cards) {
    const card = metadata.cards[c.name];
    assert.ok(card, `Missing validation data: ${c.name}`);
    assert.equal(card.brawl, 'legal', c.name);
    // Scryfall marks some supported reprints as Arena-available before assigning an arena_id.
    assert.ok(card.games.includes('arena'), `Missing Arena printing: ${c.name}`);
    assert.ok(card.colorIdentity.every(color => 'WUR'.includes(color)), `Wrong color identity: ${c.name}`);
    assert.ok(data.sources[c.key], `Missing pack/set data: ${c.name}`);
    assert.ok(ranks.has(card.rarity));
    if (card.typeLine.includes('Land')) lands += c.qty;
    const basic = ['Plains', 'Island', 'Mountain'].includes(c.name);
    if (!basic) {
      assert.equal(c.qty, 1, `Singleton violation: ${c.name}`);
      assert.equal(data.knownRarities[c.key], card.rarity, `Wrong Arena rarity: ${c.name}`);
    }
    if (!c.commander && card.typeLine.includes('Creature') && (card.typeLine.includes('Hero')
      || /^Changeling/i.test(card.oracleText)
      || ['Roaming Throne', 'Metallic Mimic'].includes(c.name))) heroes += c.qty;
  }
  assert.equal(lands, 38);
  assert.ok(heroes >= 28, `Phase ${i + 1} has insufficient Hero density`);
  const names = new Set(cards.map(c => c.name));
  for (const name of ['Captain America, Wings of Freedom', 'Roaming Throne', "Loran's Escape", 'Boros Charm']) assert.ok(names.has(name));
  for (const name of ['Spider-Punk', 'Kindred Charge', 'Panharmonicon', 'Maskwood Nexus']) assert.ok(!names.has(name));
  assert.equal(names.has('Cosmic Cube'), i >= 2);
  assert.ok(data.captainPhaseGuides[i].moves.length >= 4);
  phaseNames.push(names);
  console.log(`Phase ${i + 1}: 100 cards; 38 lands; ${heroes} main-deck Heroes; Arena/legal/color/rarity checks passed.`);
}
// The upgrade plan must not spend rare/mythic wildcards on temporary intermediate cards.
for (let i = 1; i < 4; i++) {
  for (const name of phaseNames[i]) {
    if (!phaseNames[i - 1].has(name) && ['rare', 'mythic'].includes(metadata.cards[name].rarity)) {
      assert.ok(phaseNames[4].has(name), `Temporary expensive craft: ${name}`);
    }
  }
}
// Collection evidence stays intact even when a card leaves the recommended lists.
assert.ok(data.snapshots[0].owned.includes('Captain America, Team Leader'));
assert.ok(data.snapshots[0].owned.includes('Invisible Woman, Sue Storm'));
assert.ok(data.snapshots[1].missing.includes('Spectacular Spider-Man'));
console.log(`Captain America deck imports, progression, play guides, and collection snapshot preservation passed (${metadata.checkedOn}).`);
