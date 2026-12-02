# Mana Ledger

Mana Ledger tracks your MTG Arena target decks, the cards you still need, and the wildcards required to craft them.

[Open the hosted Mana Ledger site](https://mana-ledger-arena.josh-lee-1080.chatgpt.site)

You can also download this repository as a ZIP, extract it, and open `index.html` in a modern browser. The local copy requires no build step or ChatGPT account. Card previews can load images from online card databases. Collection edits and wildcard balances are stored in your browser.

## Captain America, Team Leader

The Brawl upgrade plan has five full deck lists. Open a phase to copy its commander and the 99-card main deck.

| Phase | Deck list |
| --- | --- |
| 1 | [Budget Avengers](decks/captain-america/phase-1-budget-avengers.txt) |
| 2 | [Essential Synergy](decks/captain-america/phase-2-essential-synergy.txt) |
| 3 | [Tribal Engine](decks/captain-america/phase-3-tribal-engine.txt) |
| 4 | [Competitive Avengers](decks/captain-america/phase-4-competitive-avengers.txt) |
| 5 | [Optimized Avengers](decks/captain-america/phase-5-optimized-avengers.txt) |

## Card sources

In **Deck cards**, use **Pack / set** to filter by a known Arena pack, set, or tabletop deck. Pack labels show possible pulls. Check the Arena store for current availability.

The bundled catalog uses Scryfall and MTGJSON data. Its generator is in [scripts/build-arena-sources.py](scripts/build-arena-sources.py).
