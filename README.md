# Mana Ledger

Mana Ledger tracks your MTG Arena target decks, the cards you still need, and the wildcards required to craft them.

[Open Mana Ledger on GitHub Pages](https://joshlee08.github.io/mana-ledger/)

The public GitHub Pages site requires no ChatGPT or GitHub login. Progress saves in your browser. Use **Transfer progress → Download backup** and **Restore backup** to move your data between browsers or from the previous ChatGPT-hosted site. Browser storage is separate for each website address; progress does not transfer automatically.

You can also download this repository as a ZIP, extract it, and open `index.html` in a modern browser. The local copy requires no build step or ChatGPT account. Card previews can load images from online card databases. Collection edits and wildcard balances are stored in your browser.

## Run the Python account server

Use Python 3.11+ with SQLite 3.35+. From the repository folder, run:

```sh
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python server.py
```

Open [http://127.0.0.1:8000](http://127.0.0.1:8000), select **Sign in**, and choose **Create an account**. Enter a username and a password of at least 12 characters. Imported decks, card counts, and wildcard balances save to that account automatically.

The default database is `instance/mana-ledger.sqlite3`. Keep this file when you restart or move the server. To move data from a static copy of Mana Ledger, use **Transfer progress → Download backup** there, then sign in to the Python app and use **Restore backup**. Existing local progress at the same web address can carry over when you first sign in.

For remote use, run `server:create_app()` with a production WSGI server behind HTTPS and point `MANA_LEDGER_DB` to a persistent SQLite volume. Accounts and collections belong to that Python installation. The hosted ChatGPT site has its own sign-in and storage. GitHub Pages publishes the static tracker with browser storage and no account requirement. GitHub Pages cannot run the Python server; the **Account** link is available only when using that server.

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
