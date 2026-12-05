# Mana Ledger

Mana Ledger tracks your MTG Arena target decks, the cards you still need, and the wildcards required to craft them.

[Open Mana Ledger on GitHub Pages](https://joshlee08.github.io/mana-ledger/)

## Email account on the published website

Open the website and choose **Sign in → Create an account**. Confirm your email, then sign in with your email and password. You can also request a sign-in link for an existing account. If confirmation fails, choose **Resend confirmation** and open only the newest email; requesting another email replaces the older link. **Forgot password** sends a recovery link to choose a new Mana Ledger password. Your email inbox password is separate from your Mana Ledger password. Captain America, Team Leader is your main goal; all five upgrade phases remain available.

The public frontend uses GitHub Pages, with a separate **Mana Ledger** Supabase project (`iyxazqptysmklkfopnvz`) on the Free plan. Collegikicks' database and accounts are separate. The browser configuration in `account-config.js` contains only the project URL and public publishable key. Database ownership rules and the revision-checked save function are in `supabase/schema.sql`. Each account can read and save only its own progress.

Closing the site does not reset your cards, wildcard balances, log, decks, or settings. Edits save on the device immediately and sync to your account. Interrupted saves recover on the next visit, offline saves retry, and conflicting edits from another device ask which copy to keep. Signing out keeps account data in Supabase; signing back in restores it. The session persists in the browser and refreshes automatically.

The initial deployment is for the project owner's personal use. Supabase's built-in sender delivers confirmation and sign-in emails only to project-team email addresses. Configure custom SMTP in **Authentication → Emails → SMTP Settings** before opening email registration to other addresses. Email confirmation remains enabled.

The configured production Site URL is `https://joshlee08.github.io/mana-ledger/`. Allowed callback URLs are `https://joshlee08.github.io/mana-ledger/account.html`, `http://localhost:8000/account.html`, and `http://127.0.0.1:8000/account.html`.

Progress already saved in the same browser carries over on first sign-in. To move data between browsers, from another website address, or from a Python account, use **Transfer progress → Download backup**, then **Restore backup** while signed in at the destination. Browser storage is separate for each website address.

The website requires no ChatGPT or GitHub login. Guest use saves only in the browser. You can preview the published account integration locally with `python3 -m http.server 8000`; the optional Python account server below provides a separate local account system.

## Run the Python account server

Use Python 3.11+ with SQLite 3.35+. From the repository folder, run:

```sh
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python server.py
```

Open [http://127.0.0.1:8000](http://127.0.0.1:8000), select **Sign in**, and choose **Create an account**. Enter your email and a password of at least 12 characters. Captain America, Team Leader is your main goal, with all five upgrade phases. Owned cards, imported decks, wildcard balances and their update log save to your account automatically. Existing username accounts can still sign in and add an email on the Account page without losing progress.

Closing the site does not reset your progress. Each edit saves immediately on the device and syncs to your account. Interrupted saves resume on your next visit; connection failures retry automatically. Conflicting changes from another device ask which copy to keep. Your sign-in lasts up to 14 days; signing out does not delete your account data.

The default database is `instance/mana-ledger.sqlite3`. Keep this file when you restart or move the server. To move data from a static copy of Mana Ledger, use **Transfer progress → Download backup** there, then sign in to the Python app and use **Restore backup**. Existing local progress at the same web address can carry over when you first sign in.

For remote use, run `server:create_app()` with a production WSGI server behind HTTPS and point `MANA_LEDGER_DB` to a persistent SQLite volume. For example, install Gunicorn in your hosting environment and use:

```sh
gunicorn --bind "0.0.0.0:${PORT:-8000}" 'server:create_app()'
```

Set `MANA_LEDGER_DB` to the database path on the host's persistent disk. Serve the tracker and `/account` from this same backend URL so your session and progress stay together. Back up the SQLite database; an ephemeral deployment filesystem will not preserve accounts across redeploys.

Accounts and collections belong to that Python installation. The hosted ChatGPT site has its own sign-in and storage. GitHub Pages uses Supabase for the published account system. The Python accounts and database are independent; use a backup to transfer progress between them.

## Validation

```sh
.venv/bin/python scripts/test-python-accounts.py
node scripts/test-account-sync.cjs
node scripts/test-supabase-sync.cjs
node scripts/test-account-auth.cjs
```

## Captain America, Team Leader

The Brawl upgrade plan has five full deck lists. Open a phase to copy its commander and the 99-card main deck.

The phases now build toward a Hero tempo deck: cheap Heroes grow Captain America, Roaming Throne doubles key triggers, and Wings of Freedom or Akroma’s Will finishes combat. Cosmic Cube joins in Phase 3. Open **How to play this phase** in the tracker for sequencing and protection advice, or read the full [Captain America play guide](decks/captain-america/PLAY-GUIDE.md), including upgrade differences and crafting costs. Saved collection data and wildcard logs are retained.

Run `node scripts/test-captain-decks.cjs` to check import consistency, 100-card counts, singleton rules, color identity, Arena metadata, rarities, and the upgrade path. Card availability and Brawl legality were checked on December 4, 2026; no gameplay win rate is claimed.

| Phase | Deck list |
| --- | --- |
| 1 | [Budget Avengers](decks/captain-america/phase-1-budget-avengers.txt) |
| 2 | [Essential Synergy](decks/captain-america/phase-2-essential-synergy.txt) |
| 3 | [Tribal Engine](decks/captain-america/phase-3-tribal-engine.txt) |
| 4 | [Competitive Avengers](decks/captain-america/phase-4-competitive-avengers.txt) |
| 5 | [Optimized Avengers](decks/captain-america/phase-5-optimized-avengers.txt) |

## Card sources

In **Deck cards**, use **Card type** to show artifacts, creatures, enchantments, lands, and other types. This works together with search, status, rarity, and pack/set filters. Cards with multiple types or two faces match each of their types. **Unknown type** shows cards absent from the bundled metadata.

Type metadata is bundled for offline use and imported decks. To refresh it, download [MTGJSON AtomicCards.json.gz](https://mtgjson.com/api/v5/AtomicCards.json.gz), then run `python3 scripts/build-card-types.py /path/to/AtomicCards.json.gz`. Run `node scripts/test-card-types.cjs` to validate type matching and starter deck coverage.

In **Deck cards**, use **Pack / set** to filter by a known Arena pack, set, or tabletop deck. Pack labels show possible pulls. Check the Arena store for current availability.

The bundled catalog uses Scryfall and MTGJSON data. Its generator is in [scripts/build-arena-sources.py](scripts/build-arena-sources.py).
