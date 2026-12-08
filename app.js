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
  wallet: blankCounts(), walletHistory: [], panels: {},
  settings: {mode: 'deck', goalCount: 13, goalRarity: 'uncommon', gold: 0, daily: 1175, free: 2, cost: 1000, uncommonTrack: 0, rareTrack: 0, rareCycle: 0, goldenTrack: 0, eligible: true}
};
const state = structuredClone(defaults);
const pythonBackend = Boolean(document.querySelector('meta[name="mana-ledger-backend"]'));
const backendAvailable = pythonBackend || window.ManaAccount?.configured;
const accountProgress = pythonBackend ? new AccountProgress(showSyncStatus, applyAccountProgress)
  : backendAvailable ? new SupabaseProgress(showSyncStatus, applyAccountProgress) : null;
let browserSaveKey = storageKey;
if (backendAvailable) $('workspace').inert = true;

function restoreProgress(saved) {
  Object.assign(state, structuredClone(defaults));
  if (!saved) return;
  Object.assign(state, saved);
  state.wallet = {...defaults.wallet, ...saved.wallet};
  state.settings = {...defaults.settings, ...saved.settings};
  state.panels = saved.panels ?? {};
  if (!saved.phaseOneSnapshotApplied || !saved.phaseTwoSnapshotApplied) {
    state.collection = {
      ...(!saved.phaseOneSnapshotApplied ? phaseOneCollection : {}),
      ...(!saved.phaseTwoSnapshotApplied ? phaseTwoCollection : {}),
      ...saved.collection
    };
  }
  state.phaseOneSnapshotApplied = true;
  state.phaseTwoSnapshotApplied = true;
}
if (!backendAvailable) restoreProgress(browserRead(storageKey));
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
const phaseMembership = new Map();
phaseCards.forEach((cards, index) => {
  for (const card of cards) {
    if (!phaseMembership.has(card.key)) phaseMembership.set(card.key, []);
    phaseMembership.get(card.key).push(index + 1);
  }
});
let selectedPriority = '';
const expandedPriorityGroups = new Set();
const priorityGroupLimit = 7;
function phaseCollection(index) {
  const assumedNeeds = phaseAdditions.slice(0, index + 1).flat().map(card => [card.key, 0]);
  return {...Object.fromEntries(assumedNeeds), ...state.collection};
}
function activeCollection() {
  return activeDeck().id === baseDeck.id ? phaseCollection(state.phase) : state.collection;
}

function rememberPanel(panel) {
  const key = panel.dataset.panel;
  if (panel.open) panel.setAttribute('data-default-open', '');
  if (Object.hasOwn(state.panels, key)) panel.open = state.panels[key];
  panel.addEventListener('toggle', () => {
    if (!panel.isConnected || $('workspace').inert ||
        (state.panels[key] ?? panel.hasAttribute('data-default-open')) === panel.open) return;
    state.panels[key] = panel.open;
    save();
  });
}
document.querySelectorAll('details[data-panel]').forEach(rememberPanel);

function save() {
  if (accountProgress?.account) accountProgress.queue(state);
  else {
    const saved = browserWrite(browserSaveKey, state);
    $('save-status').textContent = saved ? 'Progress is saved in this browser.' : 'Browser storage is unavailable. Changes last until you close this page.';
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

function createPicker(id, onSelect) {
  const trigger = $(id);
  const field = trigger.parentElement;
  const menu = $(id + '-options');
  const value = $(id + '-value');
  let options = [];
  let selected = -1;
  let active = -1;
  let search = '';
  let lastTyped = 0;

  function positionMenu() {
    if (menu.hidden) return;
    const triggerRect = trigger.getBoundingClientRect();
    const viewport = window.visualViewport;
    const top = viewport?.offsetTop ?? 0;
    const bottom = top + (viewport?.height ?? document.documentElement.clientHeight);
    const headerBottom = $('site-header').getBoundingClientRect().bottom;
    const above = triggerRect.top - Math.max(top, headerBottom) - 12;
    const below = bottom - triggerRect.bottom - 12;
    const height = Math.min(menu.scrollHeight + 2, 320);
    const flip = below < height && above > below;
    menu.classList.toggle('opens-up', flip);
    menu.style.setProperty('--picker-room', Math.max(64, flip ? above : below) + 'px');
  }

  function highlight(index, reveal = true) {
    if (active >= 0) menu.children[active].classList.remove('is-active');
    active = index;
    const item = menu.children[index];
    if (!item) return;
    item.classList.add('is-active');
    trigger.setAttribute('aria-activedescendant', item.id);
    if (!reveal) return;
    const itemRect = item.getBoundingClientRect();
    const menuRect = menu.getBoundingClientRect();
    if (itemRect.top < menuRect.top + 5) menu.scrollTop -= menuRect.top + 5 - itemRect.top;
    else if (itemRect.bottom > menuRect.bottom - 5) menu.scrollTop += itemRect.bottom - menuRect.bottom + 5;
  }

  function open(index = selected) {
    if (!options.length) return;
    menu.hidden = false;
    trigger.setAttribute('aria-expanded', 'true');
    positionMenu();
    highlight(Math.max(0, index));
  }

  function close() {
    if (menu.hidden) return;
    menu.hidden = true;
    trigger.setAttribute('aria-expanded', 'false');
    trigger.removeAttribute('aria-activedescendant');
    menu.children[active]?.classList.remove('is-active');
    active = -1;
    search = '';
  }

  function choose(index) {
    const choice = options[index];
    if (!choice) return;
    close();
    trigger.focus({preventScroll: true});
    if (index !== selected) onSelect(choice.value);
  }

  trigger.addEventListener('click', () => {
    if (menu.hidden) open();
    else close();
  });
  trigger.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const {key} = event;
    if (key === 'Tab') {
      close();
      return;
    }
    if (key === 'Escape' && !menu.hidden) {
      event.preventDefault();
      close();
      return;
    }
    if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(key)) {
      event.preventDefault();
      const index = key === 'Home' ? 0 : key === 'End' ? options.length - 1
        : menu.hidden ? selected : active + (key === 'ArrowDown' ? 1 : -1);
      if (menu.hidden) open(index);
      else highlight(Math.max(0, Math.min(index, options.length - 1)));
      return;
    }
    if (!menu.hidden && (key === 'Enter' || key === ' ')) {
      event.preventDefault();
      choose(active);
      return;
    }
    if (key.length !== 1 || key === ' ' || event.isComposing) return;
    event.preventDefault();
    const nextLetter = key.toLocaleLowerCase();
    search = event.timeStamp - lastTyped < 700 ? search + nextLetter : nextLetter;
    lastTyped = event.timeStamp;
    const prefix = [...search].every(letter => letter === nextLetter) ? nextLetter : search;
    const start = menu.hidden ? selected : active;
    for (let step = 1; step <= options.length; step++) {
      const index = (start + step) % options.length;
      const label = options[index].label.toLocaleLowerCase();
      if (label.startsWith(prefix) || label.replace(/^\d+ · /, '').startsWith(prefix)) {
        if (menu.hidden) open(index);
        else highlight(index);
        break;
      }
    }
  });
  menu.addEventListener('mousedown', event => {
    if (event.target.closest('[role="option"]')) event.preventDefault();
  });
  menu.addEventListener('click', event => {
    const item = event.target.closest('[role="option"]');
    if (item) choose(Number(item.dataset.index));
  });
  document.addEventListener('pointerdown', event => {
    if (!field.contains(event.target)) close();
  });
  document.addEventListener('focusin', event => {
    if (!field.contains(event.target)) close();
  });
  window.addEventListener('resize', positionMenu);
  window.addEventListener('scroll', positionMenu, {passive: true});
  window.visualViewport?.addEventListener('resize', positionMenu);
  window.addEventListener('hashchange', close);

  return (choices, selection) => {
    close();
    options = choices;
    selected = options.findIndex(choice => choice.value === selection);
    value.textContent = options[selected]?.label ?? options[0]?.label ?? '';
    menu.replaceChildren(...options.map(({label}, index) => {
      const item = element('div', 'picker-option', label);
      item.id = id + '-option-' + index;
      item.dataset.index = index;
      item.setAttribute('role', 'option');
      item.setAttribute('aria-selected', String(index === selected));
      return item;
    }));
  };
}

let toastTimer;
function notify(message, undo) {
  const toast = $('toast');
  const action = $('toast-undo');
  $('toast-message').textContent = message;
  action.hidden = !undo;
  action.onclick = undo || null;
  toast.classList.add('is-visible');
  clearTimeout(toastTimer);
  if (!undo) toastTimer = setTimeout(() => toast.classList.remove('is-visible'), 3200);
}

function markOwned(card, focusNext) {
  const previous = state.collection[card.key];
  state.collection = {...state.collection, [card.key]: card.qty};
  save();
  refresh();
  focusNext();
  notify(card.name + ' marked owned', () => {
    if (state.collection[card.key] !== card.qty) return notify('This card has changed since the last update.');
    if (previous === undefined) delete state.collection[card.key];
    else state.collection = {...state.collection, [card.key]: previous};
    save();
    refresh();
    focusNext();
    notify('Restored ' + card.name);
  });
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
const narrowLayout = window.matchMedia('(max-width: 780px)');
const mobileNav = window.matchMedia('(max-width: 685px)');
const viewScroll = {};
let currentView = '';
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
    if (currentView && viewFromHash() === currentView) viewScroll[currentView] = current;
    if (mobileNav.matches) return;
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
  cards: ['Build your Captain America deck.', 'Your main goal: Captain America, Team Leader. Track your upgrade phases and the cards you own.'],
  priority: ['Priority Tracker', 'Find your next Captain America craft. Missing cards used in all five phases come first.'],
  forecast: ['Plan your resources.', 'Enter your wildcards and gold to see what your target deck still needs.']
};
function viewFromHash() {
  const hash = window.location.hash.slice(1);
  return Object.hasOwn(views, hash) ? hash : 'cards';
}
if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
document.addEventListener('click', event => {
  const link = event.target.closest('a');
  if (currentView && link && Object.hasOwn(views, link.hash.slice(1))) viewScroll[currentView] = window.scrollY;
});
function renderView(moveFocus = false) {
  hideCardPeek();
  const view = viewFromHash();
  currentView = view;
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
    const scrollTop = window.location.hash === '#top' ? 0 : (viewScroll[view] || 0);
    if (scrollTop === 0) $('hero-title').focus({preventScroll: true});
    window.scrollTo(0, scrollTop);
    revealHeader();
  }
}
window.addEventListener('hashchange', () => renderView(true));
document.querySelector('.skip-link').addEventListener('click', event => {
  event.preventDefault();
  $('hero-title').focus();
});

function cardArt(entry) {
  const preview = element('div', 'priority-art');
  const fallback = element('div', 'priority-art-fallback');
  const imageStatus = element('span', '', 'Loading card image…');
  fallback.append(element('span', 'tile', '◇'), imageStatus);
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

  return preview;
}

let peekAnchor, peekTimer, leaveTimer;
function hideCardPeek(anchor = peekAnchor) {
  if (anchor !== peekAnchor) return;
  clearTimeout(peekTimer);
  clearTimeout(leaveTimer);
  peekAnchor?.removeAttribute('aria-describedby');
  peekAnchor = undefined;
  $('card-peek').hidden = true;
}
function positionPeek() {
  const peek = $('card-peek');
  if (!peekAnchor || peek.hidden) return;
  const box = peekAnchor.getBoundingClientRect();
  if (box.bottom < 0 || box.top > window.innerHeight) return hideCardPeek();
  const left = box.right + peek.offsetWidth + 12 < window.innerWidth
    ? box.right + 8 : Math.max(8, box.left - peek.offsetWidth - 8);
  peek.style.left = left + 'px';
  peek.style.top = Math.max(8, Math.min(box.top, window.innerHeight - peek.offsetHeight - 8)) + 'px';
}
function phaseLabel(phases) {
  if (!phases?.length) return '';
  return phases.length === phaseCards.length ? 'All five phases'
    : (phases.length === 1 ? 'Phase ' : 'Phases ') + phases.join(', ');
}
function addCardPeek(trigger, card) {
  function schedule() {
    if ($('card-sheet').open) return;
    if (peekAnchor === trigger) { clearTimeout(leaveTimer); return; }
    hideCardPeek();
    peekAnchor = trigger;
    peekTimer = setTimeout(() => {
      if (!trigger.isConnected || peekAnchor !== trigger) return;
      const peek = $('card-peek');
      const rarity = cardRarity(card, state.rarities);
      peek.replaceChildren(cardArt(card), element('strong', '', card.name),
        element('span', 'muted small', [rarityNames[rarity], phaseLabel(card.phases || phaseMembership.get(card.key))].filter(Boolean).join(' · ')));
      peek.querySelector('img')?.addEventListener('load', positionPeek, {once: true});
      peek.hidden = false;
      trigger.setAttribute('aria-describedby', 'card-peek');
      positionPeek();
    }, 350);
  }
  trigger.addEventListener('pointerenter', event => { if (event.pointerType !== 'touch') schedule(); });
  trigger.addEventListener('pointerleave', () => {
    if (peekAnchor !== trigger || document.activeElement === trigger) return;
    leaveTimer = setTimeout(() => hideCardPeek(trigger), 180);
  });
  trigger.addEventListener('focus', schedule);
  trigger.addEventListener('blur', () => hideCardPeek(trigger));
}
$('card-peek').addEventListener('pointerenter', () => clearTimeout(leaveTimer));
$('card-peek').addEventListener('pointerleave', () => {
  if (document.activeElement !== peekAnchor) hideCardPeek();
});
window.addEventListener('scroll', () => {
  if (peekAnchor === document.activeElement) positionPeek();
  else hideCardPeek();
}, {passive: true});
window.addEventListener('resize', positionPeek);
document.addEventListener('keydown', event => { if (event.key === 'Escape') hideCardPeek(); });

const sheet = $('card-sheet');
let sheetTrigger;
sheet.addEventListener('close', () => {
  if (sheet.open) return;
  if (sheetTrigger?.isConnected) sheetTrigger.focus({preventScroll: true});
  sheetTrigger = undefined;
});
$('close-sheet').addEventListener('click', () => sheet.close());
function openCardSheet(card, collection, trigger) {
  hideCardPeek();
  sheetTrigger = trigger;
  $('card-sheet-title').textContent = card.name;
  const rarity = cardRarity(card, state.rarities);
  const phase = phaseLabel(card.phases || phaseMembership.get(card.key));
  const status = cardStatus(card, collection);
  const tags = element('div', 'priority-tags');
  const statusLabel = status === 'needed' ? plural(card.qty - collection[card.key], 'copy needed', 'copies needed')
    : status === 'owned' ? 'Owned' : 'Unchecked';
  tags.append(element('span', 'rarity ' + rarity, rarityNames[rarity]), element('span', '', statusLabel));
  if (phase) tags.append(element('span', 'priority-phase-tag', phase));
  const body = $('card-sheet-content');
  body.replaceChildren(cardArt(card), tags);
  if (card.reason) body.append(element('p', 'priority-reason', card.reason));
  if (status === 'needed') body.append(button('Mark owned', 'button primary', () => {
    sheet.close();
    markOwned(card, () => focusCurrentCard(card.key));
  }));
  sheet.showModal();
}

function renderPriorityCard(entry, first) {
  const feature = $('priority-feature');
  const preview = cardArt(entry);

  const info = element('div', 'priority-feature-body');
  const label = first ? 'Next craft' : entry.shared ? 'Shared by all five phases' : 'Phase upgrade';
  const title = element('h2', '', entry.name);
  title.id = 'priority-card-name';
  const rarity = cardRarity(entry, state.rarities);
  const tags = element('div', 'priority-tags');
  const phases = phaseLabel(entry.phases);
  const cost = rarity === 'unknown' ? 'Set crafting rarity' : plural(entry.missing, rarity + ' wildcard');
  tags.append(element('span', 'rarity ' + rarity, cost), element('span', 'priority-phase-tag', phases));
  const reason = entry.reason || (entry.shared
    ? 'One craft fills this slot in every phase of the Captain America deck.'
    : 'First appears in Phase ' + entry.phases[0] + ' · ' + phaseNames[entry.phases[0] - 1] + '.');
  const actions = element('div', 'priority-actions');
  const mark = button('Mark owned', 'button primary', () => markOwned(entry, () => focusCurrentCard(entry.key)));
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
  hideCardPeek();
  const scope = $('priority-scope').value;
  const affordable = $('priority-affordable').checked;
  const queue = buildPriorityQueue(phaseCards, phaseAdditions, state.collection, craftingGuidance).filter(entry => {
    if (scope === 'shared' && !entry.shared) return false;
    if (scope === 'phase' && !entry.phases.includes(state.phase + 1)) return false;
    if (!affordable) return true;
    const rarity = cardRarity(entry, state.rarities);
    return rarities.includes(rarity) && state.wallet[rarity] >= entry.missing;
  });
  const selected = queue.find(entry => entry.key === selectedPriority) || queue[0];
  selectedPriority = selected?.key || '';
  $('priority-feature').hidden = !selected;
  $('priority-empty').hidden = !!selected;
  $('priority-empty').textContent = affordable ? 'No cards in this view fit your current wildcard balances.'
    : 'There are no tracked missing cards in this view.';
  $('priority-count').textContent = plural(queue.length, 'card to obtain', 'cards to obtain');
  const groups = $('priority-groups');
  groups.replaceChildren();
  if (!selected) return;
  if (!narrowLayout.matches) renderPriorityCard(selected, selected === queue[0]);
  for (const [group, title, shared] of [
    ['shared', 'In every phase', true], ['upgrades', 'Other upgrades', false]
  ]) {
    const entries = queue.filter(entry => entry.shared === shared);
    if (!entries.length) continue;
    const section = element('details', 'priority-group disclosure');
    section.dataset.panel = 'priority-' + group;
    section.open = true;
    rememberPanel(section);
    const heading = element('summary', 'priority-group-header');
    heading.append(element('span', '', title), element('span', 'summary-meta', plural(entries.length, 'needed card')));
    section.append(heading);
    const list = element('div', 'priority-options');
    const expanded = expandedPriorityGroups.has(group);
    for (const entry of entries.slice(0, expanded ? entries.length : priorityGroupLimit)) {
      const choice = button('', 'priority-option', () => {
        selectedPriority = entry.key;
        hideCardPeek();
        if (narrowLayout.matches) {
          const previousChoice = groups.querySelector('[aria-pressed=true]');
          previousChoice?.setAttribute('aria-pressed', 'false');
          choice.setAttribute('aria-pressed', 'true');
          openCardSheet(entry, {[entry.key]: entry.owned}, choice);
        } else {
          renderPriority();
          const target = focusCurrentCard(entry.key);
          hideCardPeek(target);
        }
      });
      const rarity = cardRarity(entry, state.rarities);
      choice.append(element('span', 'priority-option-name', entry.name), element('span', 'rarity ' + rarity, rarityNames[rarity]));
      choice.dataset.cardKey = entry.key;
      choice.setAttribute('aria-pressed', String(entry.key === selectedPriority));
      addCardPeek(choice, entry);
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
const selectedPhaseOption = $('priority-scope').querySelector('[value=phase]');
$('priority-scope').addEventListener('change', renderPriority);
$('priority-affordable').addEventListener('change', renderPriority);
narrowLayout.addEventListener('change', renderPriority);

function focusCurrentCard(key, displayIndex = 0) {
  const scope = $('priority').hidden ? $('card-rows') : $('priority-groups');
  const visible = [...scope.querySelectorAll('[data-card-key]')].filter(node => node.getClientRects().length > 0);
  const target = visible.find(node => node.dataset.cardKey === key)
    || visible[Math.min(displayIndex, visible.length - 1)]
    || (scope === $('card-rows') ? $('search') : $('priority-queue-title'));
  target.focus({preventScroll: true});
  return target;
}

function selectPhase(index) {
  state.phase = index;
  resetFilters();
  save();
  refresh();
}
function renderPhaseOverview() {
  $('phase-overview').hidden = activeDeck().id !== baseDeck.id;
  if ($('phase-overview').hidden) return;
  const choices = phaseCards.map((cards, index) => {
    const counts = tally(cards, phaseCollection(index), state.rarities);
    const deficits = shortfalls(counts.required, state.wallet);
    const remaining = rarities.filter(rarity => deficits[rarity]).map(rarity => deficits[rarity] + ' ' + rarity);
    const node = button('', 'phase-choice', () => {
      selectPhase(index);
      const heading = document.querySelector('.collection-head h2');
      heading.tabIndex = -1;
      heading.focus({preventScroll: true});
      heading.scrollIntoView({block: 'start'});
    });
    node.setAttribute('aria-pressed', String(index === state.phase));
    node.append(element('span', 'phase-index', 'Phase ' + (index + 1)),
      element('strong', '', phaseNames[index]),
      element('span', 'muted small', counts.owned + '/' + counts.total + ' owned · ' + counts.needed + ' missing'),
      element('span', 'phase-shortfall', remaining.length ? 'Short: ' + remaining.join(' · ')
        : counts.unchecked || counts.unassigned ? 'Review cards' : 'Wildcards covered'));
    return node;
  });
  $('phase-grid').replaceChildren(...choices);
}

const cardNameOrder = new Intl.Collator(undefined, {sensitivity: 'base', numeric: true});
const sourceTypes = ['Arena pack', 'Arena set', 'Tabletop deck'];
$('type-filter').append(
  ...cardTypeCatalog.types.map(type => option(type.toLowerCase(), type)),
  option('unknown', 'Unknown type')
);

function sourcesFor(card) {
  const release = card.printing.split(' · ')[0].toLowerCase();
  if (basicLands.has(card.key)) {
    return Object.hasOwn(arenaSources.names, release) ? [{code: release, type: 1}] : [];
  }
  const [packs, sets, decks] = Object.hasOwn(arenaSources.cards, card.key)
    ? arenaSources.cards[card.key] : [[], [], []];
  const entries = [
    ...packs.map(code => ({code, type: 0})),
    ...sets.map(code => ({code, type: 1})),
    ...decks.map(code => ({code, type: 2}))
  ];
  if (!release || !Object.hasOwn(arenaSources.names, release)) return entries;
  const imported = entries.findIndex(entry => entry.code === release);
  if (imported < 0) entries.push({code: release, type: 1});
  else if (entries[imported].type === 0) entries.unshift(...entries.splice(imported, 1));
  return entries;
}

function populateSourceFilter(cards) {
  const select = $('source-filter');
  const selection = select.value;
  const sources = new Map();
  for (const card of cards) {
    for (const {code, type} of sourcesFor(card)) {
      sources.set(code, Math.min(sources.get(code) ?? type, type));
    }
  }
  const groups = ['Arena packs', 'Arena sets and other releases', 'Tabletop decks'].map(label => {
    const group = element('optgroup');
    group.label = label;
    return group;
  });
  const ordered = [...sources].sort(([a], [b]) => cardNameOrder.compare(arenaSources.names[a], arenaSources.names[b]));
  for (const [code, type] of ordered) groups[type].append(option(code, arenaSources.names[code]));
  select.replaceChildren(option('all', 'All packs and sets'), ...groups.filter(group => group.childElementCount));
  select.value = sources.has(selection) ? selection : 'all';
}

function cardSourcesLabel(card, sources, selectedSource) {
  const caption = element('span', 'card-sources');
  const entry = sources.find(source => source.code === selectedSource) ?? sources[0];
  if (!entry) {
    caption.textContent = card.printing ? 'Set · ' + card.printing.split(' · ')[0].toUpperCase() : 'Source unlisted';
    return caption;
  }
  caption.append(element('span', 'card-source-label', sourceTypes[entry.type] + ' · ' + arenaSources.names[entry.code]));
  if (sources.length === 1) return caption;
  const more = button('All sources (' + sources.length + ')', 'text-button source-details', () => {
    const list = element('ul', 'source-list');
    for (const source of sources) {
      const row = element('li');
      row.append(element('span', 'muted small', sourceTypes[source.type]), element('strong', '', arenaSources.names[source.code]));
      list.append(row);
    }
    const note = element('p', 'muted small', 'Arena packs list possible pulls. Check the Arena store for current pack availability.');
    showDialog(card.name + ' sources', [list, note], 'Done', () => {});
  });
  more.setAttribute('aria-label', 'All sources for ' + card.name);
  caption.append(more);
  return caption;
}

function renderDeck() {
  updateDeckPicker([baseDeck, ...state.decks].map(deck => ({value: deck.id, label: deck.name + (deck.id === baseDeck.id ? ' · Main goal' : '')})), activeDeck().id);
  $('view-main-goal').hidden = activeDeck().id === baseDeck.id;
  $('phase-field').hidden = activeDeck().id !== baseDeck.id;
  $('deck-field').parentElement.classList.toggle('single-picker', $('phase-field').hidden);
  updatePhasePicker(phaseChoices, state.phase);
  populateSourceFilter(activeCards());
  selectedPhaseOption.textContent = 'Selected phase · ' + (state.phase + 1);
  $('deck-description').textContent = activeDeck().id === baseDeck.id ? 'Main goal · Captain America upgrade plan · Brawl' : 'Imported Arena deck list';
  $('resource-deck').textContent = activeDeck().name;
  $('resource-phase').textContent = activeDeck().id === baseDeck.id ? phaseNames[state.phase] : '';
  $('resource-phase').hidden = !$('resource-phase').textContent;
}
const phaseChoices = phaseNames.map((name, index) => ({value: index, label: (index + 1) + ' · ' + name}));
function resetFilters() {
  statusFilter = activeDeck().id === baseDeck.id ? 'needed' : 'all';
  $('rarity-filter').value = 'all';
  $('type-filter').value = 'all';
  $('source-filter').value = 'all';
  $('search').value = '';
  page = 0;
}
function refresh() {
  renderDeck();
  renderPhaseOverview();
  renderCards();
  renderResources();
  renderPriority();
}
const updateDeckPicker = createPicker('deck', value => {
  state.deck = value;
  resetFilters();
  save();
  refresh();
});
const updatePhasePicker = createPicker('phase', selectPhase);
$('view-main-goal').addEventListener('click', () => {
  state.deck = baseDeck.id;
  state.settings.mode = 'deck';
  syncResourceInputs();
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
    refresh();
    notify('Card updated');
  });
  (focusRarity ? rarity : status).focus();
}

function renderCards() {
  hideCardPeek();
  const cards = activeCards();
  const collection = activeCollection();
  const counts = tally(cards, collection, state.rarities);
  const avengers = activeDeck().id === baseDeck.id;
  $('captain-playbook').hidden = !avengers;
  if (avengers) {
    const guide = captainPhaseGuides[state.phase];
    const moves = element('ol');
    moves.append(...guide.moves.map(move => element('li', '', move)));
    $('captain-playbook-content').replaceChildren(
      element('h3', '', guide.focus),
      element('p', '', guide.why),
      moves,
      element('p', 'muted small', 'Arena Brawl · 100 cards including the commander · checked December 4, 2026. Saved collection and wildcard logs are retained. These are deck-building recommendations, not measured match results.')
    );
  }
  $('phase-needs').hidden = !avengers;
  if (avengers) {
    const wildcards = rarities.filter(rarity => counts.required[rarity])
      .map(rarity => counts.required[rarity] + ' ' + rarity);
    $('phase-wildcards').textContent = wildcards.length ? wildcards.join(' · ') : 'No named crafts tracked yet';
    $('phase-note').textContent = 'Your saved ownership and wildcard logs are retained. New upgrade cards start as needed; unchecked cards need an ownership update. Open “How to play this phase” for the plan and main moves.';
    $('paste-phase-one').hidden = !activePhaseOne();
  }
  const percentage = counts.total ? Math.floor(counts.owned * 100 / counts.total) : 0;
  $('progress-count').textContent = number.format(counts.owned) + ' / ' + plural(counts.total, 'card') + ' owned';
  $('progress').value = percentage;
  $('progress').title = 'Basic lands count as owned.';
  $('progress-meta').textContent = plural(counts.needed, 'copy needed', 'copies needed') + ' · ' + number.format(counts.unchecked) + ' unchecked';
  document.querySelectorAll('[data-filter]').forEach(tab => tab.setAttribute('aria-pressed', tab.dataset.filter === statusFilter));
  const query = cardKey($('search').value);
  const selectedRarity = $('rarity-filter').value;
  const selectedType = $('type-filter').value;
  const selectedSource = $('source-filter').value;
  const sourcesByCard = new Map(cards.map(card => [card.key, sourcesFor(card)]));
  const visible = cards.filter(card => {
    const matchesSource = selectedSource === 'all' || sourcesByCard.get(card.key).some(source => source.code === selectedSource);
    return matchesSource && matchesCardType(card, selectedType) && (!query || card.key.includes(query)) &&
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
    const blank = activePhaseOne() && statusFilter === 'needed' && !query && selectedRarity === 'all' && selectedType === 'all' && selectedSource === 'all'
      ? 'No tracked missing cards in Phase 1.'
      : 'No cards match these filters.';
    rows.append(element('p', 'empty', blank));
    return;
  }
  page = Math.min(page, Math.ceil(visible.length / pageSize) - 1);
  const first = page * pageSize;
  const newCards = new Set(avengers ? phaseAdditions[state.phase].map(card => card.key) : []);
  visible.slice(first, first + pageSize).forEach((card, index) => {
    const rarity = cardRarity(card, state.rarities);
    const status = cardStatus(card, collection);
    const row = element('div', 'row');
    const name = button(card.name, 'card-preview-trigger', () => openCardSheet(card, collection, name));
    name.dataset.cardKey = card.key;
    addCardPeek(name, card);
    const title = element('div', 'card-name');
    title.append(name);
    if (newCards.has(card.key)) title.append(element('span', 'phase-new', 'New this phase'));
    const meta = [card.commander ? 'Commander' : '', card.printing, card.qty > 1 ? '×' + card.qty : ''].filter(Boolean);
    if (meta.length) title.append(element('small', 'card-detail', meta.join(' · ')));
    if (!basicLands.has(card.key) || card.printing || selectedSource !== 'all') {
      title.append(cardSourcesLabel(card, sourcesByCard.get(card.key), selectedSource));
    }
    const owned = status === 'owned' ? '✓ Owned' : status === 'needed' ? plural(card.qty - collection[card.key], 'needed', 'needed') : 'Unchecked';
    const rarityLabel = rarityNames[rarity];
    const rarityControl = rarity === 'basic' ? element('span', 'rarity', rarityLabel) : button(rarityLabel, 'rarity ' + rarity, () => editCard(card, true));
    const statusControl = rarity === 'basic' ? element('span', 'card-status owned', owned) : button(owned, 'card-status ' + status, () => editCard(card));
    if (rarity !== 'basic') {
      rarityControl.setAttribute('aria-label', card.name + ' crafting rarity, ' + rarityLabel);
      statusControl.setAttribute('aria-label', card.name + ' collection status, ' + owned.replace('✓ ', ''));
    }
    const actions = element('div', 'card-actions');
    actions.append(statusControl);
    if (status === 'needed') {
      const mark = button('Mark owned', 'button secondary quick-owned', () => markOwned(card, () => focusCurrentCard(card.key, index)));
      mark.setAttribute('aria-label', 'Mark ' + card.name + ' owned');
      actions.append(mark);
    }
    const identity = element('div', 'card-identity');
    const thumbnail = element('img', 'card-thumbnail');
    thumbnail.alt = '';
    thumbnail.width = 43;
    thumbnail.height = 60;
    thumbnail.loading = 'lazy';
    thumbnail.decoding = 'async';
    thumbnail.referrerPolicy = 'no-referrer';
    thumbnail.addEventListener('error', () => { thumbnail.hidden = true; });
    thumbnail.src = priorityCardImages[card.key] || 'https://api.scryfall.com/cards/named?' + new URLSearchParams({exact: card.name, format: 'image', version: 'small'});
    identity.append(thumbnail, title);
    row.append(identity, rarityControl, actions);
    rows.append(row);
  });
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
for (const filter of [$('rarity-filter'), $('type-filter'), $('source-filter')]) {
  filter.addEventListener('change', () => { page = 0; renderCards(); });
}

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
    refresh();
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

const walletRows = new Map();
for (const rarity of rarities) {
  const input = element('input');
  input.type = 'number';
  input.min = '0';
  input.max = '9999';
  input.inputMode = 'numeric';
  input.setAttribute('aria-label', rarityNames[rarity] + ' wildcards in wallet');
  let editEntry = null;
  let beforeEdit = state.wallet[rarity];
  input.addEventListener('focus', () => { beforeEdit = state.wallet[rarity]; editEntry = null; });
  input.addEventListener('input', () => {
    state.wallet[rarity] = integer(input.value, 9999);
    if (editEntry) state.walletHistory = state.walletHistory.filter(entry => entry !== editEntry);
    editEntry = state.wallet[rarity] === beforeEdit ? null : {
      at: new Date().toISOString(), rarity, before: beforeEdit, after: state.wallet[rarity]
    };
    if (editEntry) state.walletHistory = [editEntry, ...state.walletHistory].slice(0, 1000);
    save();
    renderResources();
    renderPhaseOverview();
  });
  input.addEventListener('change', () => { input.value = state.wallet[rarity]; });
  const row = element('tr');
  const heading = element('th', rarity, rarityNames[rarity]);
  heading.scope = 'row';
  const required = element('td');
  const balance = element('td');
  balance.append(input);
  const needed = element('td');
  row.append(heading, required, balance, needed);
  $('requirements-rows').append(row);
  walletRows.set(rarity, {input, required, needed});
}

const forecastPresets = {quest: 625, wins: 1175};
const settingFields = {
  'forecast-mode': 'mode', 'goal-count': 'goalCount', 'goal-rarity': 'goalRarity', gold: 'gold', daily: 'daily', free: 'free', cost: 'cost',
  'uncommon-track': 'uncommonTrack', 'rare-track': 'rareTrack', 'rare-cycle': 'rareCycle', 'golden-track': 'goldenTrack', eligible: 'eligible'
};
function syncResourceInputs() {
  for (const [rarity, {input}] of walletRows) input.value = state.wallet[rarity];
  for (const [id, key] of Object.entries(settingFields)) {
    const input = $(id);
    if (input.type === 'checkbox') input.checked = state.settings[key];
    else input.value = state.settings[key];
  }
  const routine = state.settings.routine || Object.keys(forecastPresets).find(key => forecastPresets[key] === state.settings.daily) || 'custom';
  $('forecast-preset').value = routine;
  if (routine === 'custom') state.settings.customDaily = state.settings.daily;
}
syncResourceInputs();
for (const [id, key] of Object.entries(settingFields)) {
  const input = $(id);
  const update = () => {
    if (input.type === 'checkbox') state.settings[key] = input.checked;
    else if (input.type === 'number') state.settings[key] = integer(input.value, input.max ? Number(input.max) : undefined, Number(input.min));
    else state.settings[key] = input.value;
    if (id === 'daily') {
      state.settings.routine = 'custom';
      state.settings.customDaily = state.settings.daily;
      $('forecast-preset').value = 'custom';
    }
    save();
    renderResources();
  };
  input.addEventListener('input', update);
  if (input.type === 'number') input.addEventListener('change', () => { input.value = state.settings[key]; });
}
$('forecast-preset').addEventListener('change', event => {
  const routine = event.target.value;
  state.settings.routine = routine;
  state.settings.daily = forecastPresets[routine] ?? state.settings.customDaily ?? state.settings.daily;
  $('daily').value = state.settings.daily;
  save();
  renderResources();
});

function renderResources() {
  const history = state.walletHistory.slice(0, 20).map(entry => {
    const date = new Date(entry.at);
    const when = Number.isNaN(date.getTime()) ? entry.at : date.toLocaleString();
    return element('li', '', when + ' · ' + rarityNames[entry.rarity] + ': ' + entry.before + ' → ' + entry.after);
  });
  $('wildcard-log').replaceChildren(...history);
  $('wildcard-log-empty').hidden = history.length > 0;
  const counts = tally(activeCards(), activeCollection(), state.rarities);
  const walletDeficits = shortfalls(counts.required, state.wallet);
  for (const [rarity, {required, needed}] of walletRows) {
    const gap = walletDeficits[rarity];
    required.textContent = number.format(counts.required[rarity]);
    needed.classList.toggle('deficit', gap > 0);
    needed.textContent = gap ? number.format(gap) + ' short' : counts.required[rarity] ? 'Covered' : '0';
  }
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
const backupVersion = 1;
$('export-progress').addEventListener('click', () => {
  const backup = JSON.stringify({format: 'mana-ledger', version: backupVersion, progress: state}, null, 2);
  const url = URL.createObjectURL(new Blob([backup], {type: 'application/json'}));
  const download = element('a');
  download.href = url;
  download.download = 'mana-ledger-progress.json';
  document.body.append(download);
  download.click();
  download.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  notify('Progress backup downloaded');
});

function validateProgress(backup) {
  const data = backup?.progress;
  if (backup?.format !== 'mana-ledger' || backup.version !== backupVersion || !data) throw new Error();
  function map(record, valid) {
    if (!record || typeof record !== 'object' || Array.isArray(record)) throw new Error();
    const entries = Object.entries(record);
    if (!entries.every(([key, value]) => key && valid(key, value))) throw new Error();
    return Object.fromEntries(entries);
  }
  const validInteger = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;
  if (!Array.isArray(data.decks) || !validInteger(data.phase, 0, phaseCards.length - 1)) throw new Error();
  const deckIds = new Set([baseDeck.id]);
  const decks = data.decks.map(deck => {
    if (!deck || typeof deck.id !== 'string' || !deck.id || deckIds.has(deck.id) ||
        typeof deck.name !== 'string' || !deck.name.trim() || !Array.isArray(deck.lists) ||
        deck.lists.length !== 1 || typeof deck.lists[0] !== 'string' || deck.lists[0].length > 40000) throw new Error();
    const parsed = parseList(deck.lists[0]);
    if (!parsed.cards.length || parsed.invalid.length) throw new Error();
    deckIds.add(deck.id);
    return {id: deck.id, name: deck.name, lists: deck.lists};
  });
  if (!deckIds.has(data.deck)) throw new Error();
  const collection = map(data.collection, (_, value) => value === null || validInteger(value, 0, 999));
  const rarityOverrides = map(data.rarities, (_, value) => value === 'unknown' || rarities.includes(value));
  const wallet = {...blankCounts(), ...map(data.wallet, (key, value) => rarities.includes(key) && validInteger(value, 0, 9999))};
  const settings = {...defaults.settings};
  if (!data.settings) throw new Error();
  for (const [id, key] of Object.entries(settingFields)) {
    const value = data.settings[key];
    const input = $(id);
    const valid = input.type === 'number'
      ? validInteger(value, Number(input.min), input.max ? Number(input.max) : 99999999)
      : input.type === 'checkbox' ? typeof value === 'boolean' : [...input.options].some(opt => opt.value === value);
    if (!valid) throw new Error();
    settings[key] = value;
  }
  if (['custom', ...Object.keys(forecastPresets)].includes(data.settings.routine)) settings.routine = data.settings.routine;
  if (validInteger(data.settings.customDaily, 0, 99999999)) settings.customDaily = data.settings.customDaily;
  const walletHistory = data.walletHistory ?? [];
  if (!Array.isArray(walletHistory) || walletHistory.length > 1000 || walletHistory.some(entry =>
    !entry || !rarities.includes(entry.rarity) || typeof entry.at !== 'string' || entry.at.length > 40 ||
    !validInteger(entry.before, 0, 9999) || !validInteger(entry.after, 0, 9999))) throw new Error();
  const panels = map(data.panels ?? {}, (_, value) => typeof value === 'boolean');
  return {deck: data.deck, phase: data.phase, decks, collection, rarities: rarityOverrides, wallet, walletHistory, settings, panels,
    phaseOneSnapshotApplied: true, phaseTwoSnapshotApplied: true};
}

$('import-progress').addEventListener('click', () => {
  const input = element('input');
  input.type = 'file';
  input.accept = '.json,application/json';
  input.required = true;
  const feedback = element('p', 'muted small', '');
  feedback.setAttribute('role', 'status');
  let candidate;
  input.addEventListener('change', async () => {
    const file = input.files[0];
    candidate = undefined;
    feedback.textContent = '';
    if (!file) return;
    try {
      if (file.size > 2 * 1024 * 1024) throw new Error();
      const progress = validateProgress(JSON.parse(await file.text()));
      if (input.files[0] !== file) return;
      candidate = progress;
      feedback.textContent = 'Backup ready. ' + plural(progress.decks.length, 'imported deck') + ' and '
        + plural(Object.keys(progress.collection).length, 'collection entry', 'collection entries') + '.';
    } catch {
      if (input.files[0] === file) feedback.textContent = 'This file is not a valid Mana Ledger backup.';
    }
  });
  const note = element('p', '', 'Restoring replaces the collection, decks, wildcard balances, and settings saved in this browser.');
  showDialog('Restore progress', [note, field('Mana Ledger backup file', input), feedback], 'Replace progress', () => {
    if (!candidate) return 'Choose a valid Mana Ledger progress backup.';
    Object.assign(state, candidate);
    document.querySelectorAll('details[data-panel]').forEach(panel => {
      panel.open = state.panels[panel.dataset.panel] ?? panel.hasAttribute('data-default-open');
    });
    syncResourceInputs();
    resetFilters();
    save();
    refresh();
    notify('Progress restored');
  });
});


const syncLabels = {
  ready: 'Account saving is on. Changes sync automatically.',
  saved: 'Progress saved to your account.',
  pending: 'Saved on this device. Syncing to your account…',
  saving: 'Syncing progress…',
  offline: 'Changes are saved on this device. Try syncing again when you’re online.',
  memory: 'Changes are held in this tab. Keep it open and try syncing again.',
  failed: 'The account couldn’t be reached. Try again.',
  invalid: 'Some progress could not be synced. Your current copy is saved on this device.',
  reauthenticate: 'Sign in again to finish syncing your progress.',
  conflict: 'Progress differs between this browser and your account.'
};

function showSyncStatus(status) {
  $('save-status').textContent = syncLabels[status];
  $('account-notice').hidden = status !== 'conflict';
  $('sync-account').disabled = status === 'saving' || status === 'conflict';
  if (status === 'reauthenticate') $('account-link').textContent = 'Sign in';
}

function applyAccountProgress(progress) {
  restoreProgress(progress);
  document.querySelectorAll('details[data-panel]').forEach(panel => {
    panel.open = state.panels[panel.dataset.panel] ?? panel.hasAttribute('data-default-open');
  });
  syncResourceInputs();
  resetFilters();
  refresh();
}

async function initializeAccount() {
  $('save-status').textContent = 'Checking your account…';
  $('sync-account').disabled = true;
  try {
    const claimed = browserRead(legacyClaimKey);
    const progress = await accountProgress.start(claimed ? null : browserRead(storageKey));
    const account = accountProgress.account;
    const callback = !pythonBackend && window.ManaAccount.callback;
    if (callback?.error || callback?.recovery) {
      const destination = new URL('account.html', window.location.href);
      if (callback.recovery) destination.searchParams.set('recovery', '1');
      else destination.searchParams.set('auth_error', callback.error.code || 'email_link_failed');
      window.location.replace(destination.href);
      return;
    }
    if (!account && claimed) browserSaveKey = 'mana-ledger-guest-v1';
    applyAccountProgress(!account && claimed ? browserRead(browserSaveKey) : progress);
    $('account-link').textContent = account ? 'Account' : 'Sign in';
    $('sync-account').hidden = !account;
    $('sync-account').textContent = 'Sync now';
    if (account) {
      if (accountProgress.conflict) showSyncStatus('conflict');
      else if (accountProgress.pending || !accountProgress.revision) accountProgress.queue(state);
      else showSyncStatus(accountProgress.revision ? 'saved' : 'ready');
    } else {
      $('save-status').textContent = 'Progress is saved in this browser. Sign in to sync it.';
    }
    $('workspace').inert = false;
    $('workspace').removeAttribute('aria-busy');
    renderView();
  } catch {
    showSyncStatus('failed');
    $('sync-account').hidden = false;
    $('sync-account').textContent = 'Try again';
  }
}

if (backendAvailable) {
  $('account-link').href = pythonBackend ? '/account' : 'account.html';
  $('account-link').hidden = false;
  $('workspace').setAttribute('aria-busy', 'true');
  $('sync-account').addEventListener('click', () => {
    if ($('workspace').inert) initializeAccount();
    else accountProgress.sync(true);
  });
  $('keep-account').addEventListener('click', () => accountProgress.resolve(false));
  $('keep-browser').addEventListener('click', () => {
    accountProgress.progress = structuredClone(state);
    accountProgress.resolve(true);
  });
  window.addEventListener('online', () => accountProgress.sync(true));
  window.addEventListener('pagehide', () => accountProgress.sync());
  document.addEventListener('visibilitychange', () => accountProgress.sync(!document.hidden));
  initializeAccount();
} else {
  refresh();
  renderView();
}
