const $ = id => document.getElementById(id);
const phaseNames = ['Budget Avengers', 'Essential Synergy', 'Tribal Engine', 'Competitive Avengers', 'Optimized Avengers'];
function snapshotCollection(snapshot) {
  return Object.fromEntries([
    ...snapshot.owned.map(name => [cardKey(name), 1]),
    ...snapshot.missing.map(name => [cardKey(name), 0])
  ]);
}
const phaseOneCollection = snapshotCollection(phaseOneArenaSnapshot);
const phaseTwoCollection = snapshotCollection(phaseTwoArenaSnapshot);
const baseDeck = {id: 'avengers', name: 'Captain America, Team Leader', lists: starterLists};
const storageKey = 'mana-ledger-v1';
const defaults = {
  deck: 'avengers', phase: 0, decks: [], rarities: {},
  collection: {...phaseOneCollection, ...phaseTwoCollection},
  phaseOneSnapshotApplied: true, phaseTwoSnapshotApplied: true,
  wallet: blankCounts(),
  settings: {mode: 'deck', goalCount: 13, goalRarity: 'uncommon', gold: 0, daily: 1175, free: 2, cost: 1000, uncommonTrack: 0, rareTrack: 0, rareCycle: 0, goldenTrack: 0, eligible: true}
};
const state = structuredClone(defaults);
try {
  const saved = JSON.parse(localStorage.getItem(storageKey));
  if (saved) {
    Object.assign(state, saved);
    state.wallet = {...defaults.wallet, ...saved.wallet};
    state.settings = {...defaults.settings, ...saved.settings};
    if (!saved.phaseOneSnapshotApplied) {
      state.collection = {...saved.collection, ...phaseOneCollection};
      const {mode, goalCount, goalRarity} = state.settings;
      if (mode === 'goal' && goalCount === 13 && goalRarity === 'uncommon') state.settings.mode = 'deck';
    }
    if (!saved.phaseTwoSnapshotApplied) {
      state.collection = {...state.collection, ...phaseTwoCollection};
    }
    if (!saved.phaseOneSnapshotApplied || !saved.phaseTwoSnapshotApplied) save();
  }
} catch {
  $('save-status').textContent = 'Saved progress could not be loaded.';
}
let statusFilter = state.deck === baseDeck.id ? 'needed' : 'all';
let page = 0;
const pageSize = 10;
const number = new Intl.NumberFormat();
const plural = (count, singular, many = singular + 's') => number.format(count) + ' ' + (count === 1 ? singular : many);
const activeDeck = () => state.decks.find(deck => deck.id === state.deck) || baseDeck;
const activeList = () => activeDeck().lists[state.deck === baseDeck.id ? state.phase : 0] || starterLists[0];
const activeCards = () => parseList(activeList()).cards;
const activePhaseOne = () => activeDeck().id === baseDeck.id && state.phase === 0;
const phaseCards = starterLists.map(list => parseList(list).cards);
const phaseAdditions = phaseCards.map((cards, index) => index ? addedCards(cards, phaseCards[index - 1]) : []);
let selectedPriority = '';
const expandedPriorityGroups = new Set();
const priorityGroupLimit = 7;
function activeCollection() {
  if (activeDeck().id !== baseDeck.id) return state.collection;
  const assumedNeeds = phaseAdditions[state.phase].map(card => [card.key, 0]);
  return {...Object.fromEntries(assumedNeeds), ...state.collection};
}

function save() {
  try {
    localStorage.setItem(storageKey, JSON.stringify(state));
    $('save-status').textContent = 'Progress is saved in this browser.';
  } catch {
    $('save-status').textContent = 'Browser storage is unavailable. Changes last until you close this page.';
  }
}
function element(tag, classes, text) {
  const node = document.createElement(tag);
  if (classes) node.className = classes;
  if (text !== undefined) node.textContent = text;
  return node;
}
function option(value, label) {
  const node = element('option', '', label);
  node.value = value;
  return node;
}
function button(label, classes, onClick) {
  const node = element('button', classes, label);
  node.type = 'button';
  node.addEventListener('click', onClick);
  return node;
}

let toastTimer;
function notify(message) {
  const toast = $('toast');
  toast.textContent = message;
  toast.classList.add('is-visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.classList.remove('is-visible'); }, 3200);
}
let submitDialog;
function showDialog(title, nodes, action, handler) {
  $('dialog-title').textContent = title;
  $('dialog-content').replaceChildren(...nodes);
  $('dialog-error').textContent = '';
  $('dialog-submit').textContent = action;
  submitDialog = handler;
  $('dialog').showModal();
}
$('dialog').setAttribute('aria-labelledby', 'dialog-title');
$('dialog-form').addEventListener('submit', event => {
  event.preventDefault();
  const error = submitDialog();
  if (error) $('dialog-error').textContent = error;
  else $('dialog').close();
});
document.querySelectorAll('.close-dialog').forEach(node => node.addEventListener('click', () => $('dialog').close()));
function field(labelText, input) {
  const label = element('label', 'field');
  label.append(labelText, input);
  return label;
}

const header = $('site-header');
let lastScrollTop = window.scrollY;
let scrollStart = lastScrollTop;
let scrollDirection = 0;
let scrollFramePending = false;

function revealHeader() {
  header.classList.remove('is-tucked');
  scrollStart = Math.max(0, window.scrollY);
  lastScrollTop = scrollStart;
  scrollDirection = 0;
}

window.addEventListener('scroll', () => {
  if (scrollFramePending) return;
  scrollFramePending = true;
  requestAnimationFrame(() => {
    scrollFramePending = false;
    const current = Math.max(0, window.scrollY);
    if (current <= header.offsetHeight || header.contains(document.activeElement)) {
      revealHeader();
      return;
    }
    const direction = Math.sign(current - lastScrollTop);
    if (!direction) return;
    if (direction !== scrollDirection) {
      scrollDirection = direction;
      scrollStart = lastScrollTop;
    }
    lastScrollTop = current;
    if (Math.abs(current - scrollStart) >= 12) {
      header.classList.toggle('is-tucked', direction > 0);
    }
  });
}, {passive: true});

header.addEventListener('focusin', revealHeader);

const views = {
  cards: ['Choose your target deck.', 'Pick a deck and upgrade phase, then mark the cards you own or still need.'],
  priority: ['Priority Tracker', 'Find your next Captain America craft. Missing cards used in all five phases come first.'],
  forecast: ['Plan your resources.', 'Enter your wildcards and gold to see what your target deck still needs.']
};
function renderView(moveFocus = false) {
  const hash = window.location.hash.slice(1);
  const view = Object.hasOwn(views, hash) ? hash : 'cards';
  for (const key of Object.keys(views)) {
    $(key).hidden = key !== view;
    const link = $('nav-' + key);
    if (key === view) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  const [title, description] = views[view];
  $('hero-title').textContent = title;
  $('hero-description').textContent = description;
  if (view === 'priority') renderPriority();
  if (moveFocus) {
    $('hero-title').focus({preventScroll: true});
    window.scrollTo(0, 0);
    revealHeader();
  }
}
window.addEventListener('hashchange', () => renderView(true));

function renderPriorityCard(entry, first) {
  const feature = $('priority-feature');
  const preview = element('div', 'priority-art');
  const fallback = element('div', 'priority-art-fallback');
  const imageStatus = element('span', '', 'Loading card image…');
  fallback.append(element('span', 'tile violet', '◇'), imageStatus);
  const art = element('img');
  art.alt = entry.name + ' Magic card';
  art.width = 488;
  art.height = 680;
  art.referrerPolicy = 'no-referrer';
  art.hidden = true;
  art.addEventListener('load', () => { art.hidden = false; fallback.hidden = true; });
  art.addEventListener('error', () => { imageStatus.textContent = 'Card image unavailable'; });
  const parameters = new URLSearchParams({exact: entry.name, format: 'image', version: 'normal'});
  art.src = priorityCardImages[entry.key] || 'https://api.scryfall.com/cards/named?' + parameters;
  preview.append(fallback, art);

  const info = element('div', 'priority-feature-body');
  const label = first ? 'Next craft' : entry.shared ? 'Shared by all five phases' : 'Phase upgrade';
  const title = element('h2', '', entry.name);
  title.id = 'priority-card-name';
  const rarity = cardRarity(entry, state.rarities);
  const tags = element('div', 'priority-tags');
  const phases = entry.shared ? 'All five phases' : (entry.phases.length === 1 ? 'Phase ' : 'Phases ') + entry.phases.join(', ');
  const cost = rarity === 'unknown' ? 'Set crafting rarity' : plural(entry.missing, rarity + ' wildcard');
  tags.append(element('span', 'rarity ' + rarity, cost), element('span', 'priority-phase-tag', phases));
  const reason = entry.reason || (entry.shared
    ? 'One craft fills this slot in every phase of the Captain America deck.'
    : 'First appears in Phase ' + entry.phases[0] + ' · ' + phaseNames[entry.phases[0] - 1] + '.');
  const actions = element('div', 'priority-actions');
  const mark = button('Mark owned', 'button primary', () => {
    state.collection = {...state.collection, [entry.key]: entry.qty};
    save();
    refresh();
    $('priority-queue-title').focus({preventScroll: true});
    notify(entry.name + ' marked owned');
  });
  mark.setAttribute('aria-label', 'Mark ' + entry.name + ' owned');
  const edit = button('Edit', 'button secondary', () => editCard(entry, false, {[entry.key]: entry.owned}));
  actions.append(mark, edit);
  const external = element('a', 'priority-source', 'See card printings');
  external.href = 'https://scryfall.com/search?' + new URLSearchParams({q: '!"' + entry.name + '"', unique: 'prints'});
  external.target = '_blank';
  external.rel = 'noopener noreferrer';
  info.append(element('p', 'priority-kicker', label), title, tags, element('p', 'priority-reason', reason), actions, external);
  feature.replaceChildren(preview, info);
}

function renderPriority() {
  if ($('priority').hidden) return;
  const queue = buildPriorityQueue(phaseCards, phaseAdditions, state.collection, craftingGuidance);
  const selected = queue.find(entry => entry.key === selectedPriority) || queue[0];
  selectedPriority = selected?.key || '';
  $('priority-feature').hidden = !selected;
  $('priority-empty').hidden = !!selected;
  $('priority-empty').textContent = 'Your tracked Captain America crafting queue is clear.';
  $('priority-count').textContent = plural(queue.length, 'card to obtain', 'cards to obtain');
  const groups = $('priority-groups');
  groups.replaceChildren();
  if (!selected) return;
  renderPriorityCard(selected, selected === queue[0]);
  for (const [group, title, shared] of [
    ['shared', 'In every phase', true], ['upgrades', 'Other upgrades', false]
  ]) {
    const entries = queue.filter(entry => entry.shared === shared);
    const section = element('section', 'priority-group');
    const header = element('div', 'priority-group-header');
    header.append(element('h3', '', title), element('span', 'muted small', plural(entries.length, 'card')));
    section.append(header);
    if (!entries.length) {
      section.append(element('p', 'muted small', 'No missing cards in this group.'));
    }
    const list = element('div', 'priority-options');
    const expanded = expandedPriorityGroups.has(group);
    for (const entry of entries.slice(0, expanded ? entries.length : priorityGroupLimit)) {
      const choice = button('', 'priority-option', () => {
        selectedPriority = entry.key;
        renderPriority();
        const choice = $('priority-choice-' + queue.indexOf(entry));
        if (window.matchMedia('(max-width: 780px)').matches) {
          $('priority-card-name').tabIndex = -1;
          $('priority-card-name').focus();
          $('priority-feature').scrollIntoView({block: 'start'});
        } else {
          choice.focus({preventScroll: true});
        }
      });
      const rarity = cardRarity(entry, state.rarities);
      choice.append(element('span', 'priority-option-name', entry.name), element('span', 'rarity ' + rarity, rarityNames[rarity]));
      choice.id = 'priority-choice-' + queue.indexOf(entry);
      choice.setAttribute('aria-pressed', String(entry.key === selectedPriority));
      list.append(choice);
    }
    section.append(list);
    if (entries.length > priorityGroupLimit) {
      const toggle = button(expanded ? 'Show fewer cards' : 'Show ' + (entries.length - priorityGroupLimit) + ' more cards', 'text-button', () => {
        if (expanded) expandedPriorityGroups.delete(group);
        else expandedPriorityGroups.add(group);
        renderPriority();
        $('priority-toggle-' + group).focus({preventScroll: true});
      });
      toggle.id = 'priority-toggle-' + group;
      toggle.setAttribute('aria-expanded', String(expanded));
      section.append(toggle);
    }
    groups.append(section);
  }
}

function renderDeck() {
  $('deck').replaceChildren(...[baseDeck, ...state.decks].map(deck => option(deck.id, deck.name)));
  $('deck').value = activeDeck().id;
  $('phase-field').hidden = activeDeck().id !== baseDeck.id;
  $('phase').value = String(state.phase);
  $('deck-description').textContent = activeDeck().id === baseDeck.id ? 'Captain America upgrade plan · Brawl' : 'Imported Arena deck list';
  $('resource-deck').textContent = activeDeck().name;
  $('resource-phase').textContent = activeDeck().id === baseDeck.id ? phaseNames[state.phase] : '';
  $('resource-phase').hidden = !$('resource-phase').textContent;
}
$('phase').replaceChildren(...phaseNames.map((name, index) => option(String(index), (index + 1) + ' · ' + name)));
function resetFilters() {
  statusFilter = activeDeck().id === baseDeck.id ? 'needed' : 'all';
  $('rarity-filter').value = 'all';
  $('search').value = '';
  page = 0;
}
function refresh() {
  renderDeck();
  renderCards();
  renderResources();
  renderPriority();
}
$('deck').addEventListener('change', event => {
  state.deck = event.target.value;
  resetFilters();
  save();
  refresh();
});
$('phase').addEventListener('change', event => {
  state.phase = Number(event.target.value);
  resetFilters();
  save();
  refresh();
});

function editCard(card, focusRarity = false, collection = activeCollection()) {
  const status = element('select');
  const copies = element('input');
  copies.type = 'number';
  copies.min = '0';
  copies.max = '999';
  copies.required = true;
  const trackedCopies = collection[card.key];
  copies.value = String(trackedCopies ?? 0);
  status.append(option('unchecked', 'Unchecked'), option('checked', 'Set copies owned'));
  status.value = trackedCopies == null ? 'unchecked' : 'checked';
  const copyField = field('Copies owned', copies);
  const rarity = element('select');
  rarity.append(...['unknown', ...rarities].map(value => option(value, rarityNames[value])));
  rarity.value = cardRarity(card, state.rarities);
  function updateStatus() {
    copyField.hidden = status.value === 'unchecked';
    copies.disabled = copyField.hidden;
  }
  updateStatus();
  status.addEventListener('change', updateStatus);
  const quick = element('div', 'two');
  quick.append(button('Mark needed', 'button secondary', () => {
    status.value = 'checked';
    copies.value = '0';
    updateStatus();
  }), button('Mark owned', 'button secondary', () => {
    status.value = 'checked';
    copies.value = String(Math.min(999, Math.max(card.qty, Number(copies.value))));
    updateStatus();
  }));
  const note = element('p', 'muted small', 'This deck needs ' + plural(card.qty, 'copy', 'copies') + '. Use the rarity shown in Arena for the printing you plan to craft.');
  showDialog(card.name, [note, quick, field('Collection status', status), copyField, field('Crafting rarity', rarity)], 'Save card', () => {
    const quantity = status.value === 'unchecked' ? null : integer(copies.value, 999);
    state.collection = {...state.collection, [card.key]: quantity};
    state.rarities = {...state.rarities, [card.key]: rarity.value};
    save();
    renderCards();
    renderResources();
    renderPriority();
    notify('Card updated');
  });
  (focusRarity ? rarity : status).focus();
}

function renderCards() {
  const cards = activeCards();
  const collection = activeCollection();
  const counts = tally(cards, collection, state.rarities);
  const avengers = activeDeck().id === baseDeck.id;
  $('phase-needs').hidden = !avengers;
  if (avengers) {
    const wildcards = rarities.filter(rarity => counts.required[rarity])
      .map(rarity => counts.required[rarity] + ' ' + rarity);
    $('phase-wildcards').textContent = wildcards.length ? wildcards.join(' · ') : 'No named crafts tracked yet';
    $('phase-note').textContent = state.phase < 2
      ? 'Based on your Arena screenshots. The nine cards outside the original screenshots are marked owned.'
      : 'Cards added since the previous phase start marked as needed. Other missing cards you’ve marked are included if they’re in this phase.';
    $('paste-phase-one').hidden = !activePhaseOne();
  }
  const percentage = counts.total ? Math.floor(counts.owned * 100 / counts.total) : 0;
  $('progress-count').textContent = number.format(counts.owned) + ' / ' + plural(counts.total, 'card') + ' owned';
  $('progress-percent').textContent = percentage + '%';
  $('progress').value = percentage;
  $('progress').title = 'Basic lands count as owned.';
  $('progress-meta').textContent = plural(counts.needed, 'copy needed', 'copies needed') + ' · ' + number.format(counts.unchecked) + ' unchecked';
  document.querySelectorAll('[data-filter]').forEach(tab => tab.setAttribute('aria-pressed', tab.dataset.filter === statusFilter));
  const query = cardKey($('search').value);
  const selectedRarity = $('rarity-filter').value;
  const visible = cards.filter(card => {
    return (!query || card.key.includes(query)) &&
      (statusFilter === 'all' || cardStatus(card, collection) === statusFilter) &&
      (selectedRarity === 'all' || cardRarity(card, state.rarities) === selectedRarity);
  });
  const rows = $('card-rows');
  const pagination = $('pagination');
  rows.replaceChildren();
  pagination.replaceChildren();
  $('card-heading').hidden = !visible.length;
  pagination.hidden = !visible.length;
  if (!visible.length) {
    const blank = activePhaseOne() && statusFilter === 'needed' && !query && selectedRarity === 'all'
      ? 'No tracked missing cards in Phase 1.'
      : 'No cards match these filters.';
    rows.append(element('p', 'empty', blank));
    return;
  }
  page = Math.min(page, Math.ceil(visible.length / pageSize) - 1);
  const first = page * pageSize;
  for (const card of visible.slice(first, first + pageSize)) {
    const rarity = cardRarity(card, state.rarities);
    const status = cardStatus(card, collection);
    const row = element('div', 'row');
    const title = element('span', 'card-name', card.name);
    const meta = [card.commander ? 'Commander' : '', card.printing, card.qty > 1 ? '×' + card.qty : ''].filter(Boolean);
    if (meta.length) title.append(element('small', 'card-detail', meta.join(' · ')));
    const owned = status === 'owned' ? '✓ Owned' : status === 'needed' ? plural(card.qty - collection[card.key], 'needed', 'needed') : 'Unchecked';
    const rarityLabel = rarityNames[rarity];
    const rarityControl = rarity === 'basic' ? element('span', 'rarity', rarityLabel) : button(rarityLabel, 'rarity ' + rarity, () => editCard(card, true));
    const statusControl = rarity === 'basic' ? element('span', 'card-status owned', owned) : button(owned, 'card-status ' + status, () => editCard(card));
    if (rarity !== 'basic') {
      rarityControl.setAttribute('aria-label', card.name + ' crafting rarity, ' + rarityLabel);
      statusControl.setAttribute('aria-label', card.name + ' collection status, ' + owned.replace('✓ ', ''));
    }
    row.append(title, rarityControl, statusControl);
    rows.append(row);
  }
  const controls = element('div');
  const back = button('Previous', 'button secondary', () => { page--; renderCards(); $('pagination').querySelector('button:last-child').focus(); });
  const next = button('Next', 'button secondary', () => { page++; renderCards(); $('pagination').querySelector('button:first-child').focus(); });
  back.disabled = page === 0;
  next.disabled = first + pageSize >= visible.length;
  controls.append(back, next);
  pagination.append(element('span', '', (first + 1) + '–' + Math.min(first + pageSize, visible.length) + ' of ' + visible.length), controls);
}
document.querySelectorAll('[data-filter]').forEach(tab => tab.addEventListener('click', () => {
  statusFilter = tab.dataset.filter;
  page = 0;
  renderCards();
}));
$('search').addEventListener('input', () => { page = 0; renderCards(); });
$('rarity-filter').addEventListener('change', () => { page = 0; renderCards(); });

$('import-deck').addEventListener('click', () => {
  const name = element('input');
  name.maxLength = 90;
  name.placeholder = 'Hawkeye Brawl';
  const list = element('textarea');
  list.required = true;
  list.maxLength = 40000;
  list.placeholder = 'Commander\n1 Your Commander\n\nDeck\n1 Arcane Signet';
  const hint = element('p', 'muted small', 'Paste an Arena export. If you use the same name as an imported deck, its list will be updated.');
  showDialog('Import Arena deck', [field('Deck name (optional)', name), field('Arena deck list', list), hint], 'Import deck', () => {
    const parsed = parseList(list.value);
    if (parsed.invalid.length) return 'Use a quantity and card name on line ' + parsed.invalid[0] + '.';
    if (!parsed.cards.length) return 'Paste at least one card in the main deck or commander section.';
    const title = name.value.trim() || parsed.cards.find(card => card.commander)?.name || 'Imported deck';
    let deck = state.decks.find(candidate => cardKey(candidate.name) === cardKey(title));
    if (deck) deck.lists = [list.value.trim()];
    else {
      deck = {id: crypto.randomUUID(), name: title, lists: [list.value.trim()]};
      state.decks.push(deck);
    }
    state.deck = deck.id;
    resetFilters();
    save();
    refresh();
    if (['#forecast', '#priority'].includes(window.location.hash)) window.location.hash = '#cards';
    notify('Deck imported');
  });
});

function updateCollection(initialMode) {
  const mode = element('select');
  mode.append(option('owned', 'These are quantities I own'), option('needed', 'These are quantities I still need'));
  mode.value = initialMode;
  const list = element('textarea');
  list.required = true;
  list.maxLength = 40000;
  list.placeholder = '1 Arcane Signet\n1 Path to Exile';
  const note = element('p', 'muted small', 'One card per line. Names without a quantity count as one copy. Only matching cards in the current deck are updated.');
  showDialog('Update collection', [field('List type', mode), field('Cards to update', list), note], 'Update cards', () => {
    const parsed = parseList(list.value, false);
    const current = new Map(activeCards().map(card => [card.key, card]));
    const matches = parsed.cards.filter(card => current.has(card.key) && !basicLands.has(card.key));
    if (!matches.length) return 'No cards on this list match the current deck.';
    const collection = {...state.collection};
    for (const card of matches) {
      const amount = mode.value === 'owned' ? card.qty : current.get(card.key).qty - card.qty;
      Object.defineProperty(collection, card.key, {value: integer(amount, 999), enumerable: true, configurable: true, writable: true});
    }
    state.collection = collection;
    if (initialMode === 'needed') resetFilters();
    save();
    renderCards();
    renderResources();
    notify(plural(matches.length, 'card updated', 'cards updated') + (matches.length < parsed.cards.length ? ' · ' + plural(parsed.cards.length - matches.length, 'line skipped', 'lines skipped') : ''));
  });
}
$('paste-status').addEventListener('click', () => updateCollection('owned'));
$('paste-phase-one').addEventListener('click', () => updateCollection('needed'));

$('copy-list').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(activeList());
    notify('Arena list copied');
  } catch {
    const list = element('textarea');
    list.value = activeList();
    list.readOnly = true;
    showDialog('Arena deck list', [field('Select and copy this list', list)], 'Done', () => undefined);
    list.select();
  }
});

for (const rarity of rarities) {
  const input = element('input');
  input.type = 'number';
  input.min = '0';
  input.max = '9999';
  input.value = state.wallet[rarity];
  input.inputMode = 'numeric';
  input.addEventListener('input', () => {
    state.wallet[rarity] = integer(input.value, 9999);
    save();
    renderResources();
  });
  input.addEventListener('change', () => { input.value = state.wallet[rarity]; });
  const label = element('label', 'wallet-cell ' + rarity);
  label.append(rarityNames[rarity], input);
  $('wallet-grid').append(label);
}
const settingFields = {
  'forecast-mode': 'mode', 'goal-count': 'goalCount', 'goal-rarity': 'goalRarity', gold: 'gold', daily: 'daily', free: 'free', cost: 'cost',
  'uncommon-track': 'uncommonTrack', 'rare-track': 'rareTrack', 'rare-cycle': 'rareCycle', 'golden-track': 'goldenTrack', eligible: 'eligible'
};
for (const [id, key] of Object.entries(settingFields)) {
  const input = $(id);
  if (input.type === 'checkbox') input.checked = state.settings[key];
  else input.value = state.settings[key];
  const update = () => {
    if (input.type === 'checkbox') state.settings[key] = input.checked;
    else if (input.type === 'number') state.settings[key] = integer(input.value, input.max ? Number(input.max) : undefined, Number(input.min));
    else state.settings[key] = input.value;
    save();
    renderResources();
  };
  input.addEventListener('input', update);
  if (input.type === 'number') input.addEventListener('change', () => { input.value = state.settings[key]; });
}

function renderResources() {
  const counts = tally(activeCards(), activeCollection(), state.rarities);
  const walletDeficits = shortfalls(counts.required, state.wallet);
  const rows = rarities.map(rarity => {
    const row = element('tr');
    const heading = element('th', rarity, rarityNames[rarity]);
    heading.scope = 'row';
    row.append(
      heading,
      element('td', '', number.format(counts.required[rarity])),
      element('td', '', number.format(state.wallet[rarity])),
      element('td', walletDeficits[rarity] ? 'deficit' : '', number.format(walletDeficits[rarity]))
    );
    return row;
  });
  $('requirements-rows').replaceChildren(...rows);
  const notes = [
    counts.unchecked ? plural(counts.unchecked, 'unchecked copy', 'unchecked copies') : '',
    counts.unassigned ? plural(counts.unassigned, 'needed copy without a rarity', 'needed copies without a rarity') : ''
  ].filter(Boolean);
  $('shortfall-note').textContent = notes.length
    ? 'Still to review: ' + notes.join(' and ') + '. The table counts tracked missing cards with an assigned rarity.'
    : counts.needed ? 'All tracked needs for this deck are included.' : 'This deck has no missing copies.';
  const settings = state.settings;
  $('goal-fields').hidden = settings.mode === 'deck';
  const goal = blankCounts();
  goal[settings.goalRarity] = settings.goalCount;
  const deficits = settings.mode === 'deck' ? walletDeficits : shortfalls(goal, state.wallet);
  const remaining = Object.values(deficits).reduce((sum, count) => sum + count, 0);
  const result = forecast(deficits, settings);
  if (!remaining && settings.mode === 'deck' && (counts.unchecked || counts.unassigned)) {
    $('estimate').textContent = 'Check your cards';
    $('estimate-packs').textContent = '';
    $('estimate-gold').textContent = '';
  } else if (!result) {
    $('estimate').textContent = 'No estimate';
    $('estimate-packs').textContent = plural(remaining, 'wildcard short');
    $('estimate-gold').textContent = 'Increase income or free packs';
  } else {
    $('estimate').textContent = result.day ? '~' + plural(result.day, 'day') : 'Today';
    $('estimate-packs').textContent = remaining ? plural(result.regular, 'pack') + (result.golden ? ' + ' + plural(result.golden, 'Golden Pack') : '') : 'Wildcards covered';
    $('estimate-gold').textContent = remaining ? plural(result.paid * settings.cost, 'gold', 'gold') + ' in pack purchases' : '';
  }
}
refresh();
renderView();
