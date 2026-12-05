const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const context = vm.createContext({});
for (const file of ['card-types.js', 'model.js', 'decks.js']) {
  vm.runInContext(fs.readFileSync(require.resolve('../' + file), 'utf8'), context);
}
const matches = (name, type) => vm.runInContext(
  `matchesCardType({key: cardKey(${JSON.stringify(name)})}, ${JSON.stringify(type)})`, context);

assert.ok(matches('Arcane Signet', 'artifact'));
assert.ok(!matches('Arcane Signet', 'creature'));
assert.ok(matches('Roaming Throne', 'artifact'));
assert.ok(matches('Roaming Throne', 'creature'));
assert.ok(matches('Kindred Discovery', 'enchantment'));
assert.ok(matches('Crib Swap', 'kindred'));
assert.ok(matches('Crib Swap', 'instant'));
assert.ok(matches('Plains', 'land'));
assert.ok(matches('Hengegate Pathway', 'land'));
assert.ok(matches('Emeria’s Call', 'sorcery'));
assert.ok(matches('Emeria’s Call', 'land'));
assert.ok(matches('Emeria, Shattered Skyclave', 'land'));
assert.ok(matches('Invasion of Zendikar', 'battle'));
assert.ok(matches('Teferi, Hero of Dominaria', 'planeswalker'));
assert.ok(matches('Mana Ledger nonexistent card', 'all'));
assert.ok(matches('Mana Ledger nonexistent card', 'unknown'));
assert.ok(!matches('Mana Ledger nonexistent card', 'creature'));
assert.ok(!matches('Arcane Signet', 'invalid'));
const unknown = vm.runInContext(`starterLists.flatMap(list => parseList(list).cards)
  .filter(card => matchesCardType(card, 'unknown')).map(card => card.name)`, context);
assert.equal(unknown.length, 0, 'All starter cards should have types: ' + unknown.join(', '));
console.log('Card types passed: starter coverage, multiple types, both faces, aliases, and unknown cards.');
