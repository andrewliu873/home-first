# Home First

**[Play it](https://andrewliu873.github.io/home-first/)**

A daily browser game. Players see two past PetFinder.my listings and guess which pet was adopted sooner, against a prediction model. A sponsor pays for each finished game, and the money goes towards one pet a week.

In this demo the pets of the week, shelters, sponsor and checkout are samples, and no money moves.

| Folder or file | What it holds |
|---|---|
| `docs/` | The game: one page, two data files and a preview image. It works on any static host. |
| `server/` | The payout service, a Cloudflare Worker, with its tests |

## Try it on your computer

```
cd docs
python3 -m http.server 8000
```

Then open http://localhost:8000.

## Put it on another address

Replace `andrewliu873.github.io/home-first` in `docs/index.html` with the new address, without `https://` and without a final slash. It appears twice.

Without the payout service, the site simulates the other players and says so.

## The payout service

It decides which finished games a sponsor pays for. It pays for one game per player a day, a set number per network, and never more than the daily cap. It stores no names, emails or readable network addresses.

```
cd server
npm install
npm test
npx wrangler login
npx wrangler deploy
npx wrangler secret put SECRET
```

Set `SITE` in `server/wrangler.toml` to your site's address first. For `SECRET`, use at least 16 random characters. Then put the address that `wrangler deploy` prints into `const API=''` in `docs/index.html`.

If a setting is missing or mistyped, the service refuses to pay anything.

## Change it

- **Pets of the week:** edit `STARS` in `docs/index.html`.
- **Shelters:** edit `TEAMS` in `docs/index.html` and in `server/wrangler.toml`.
- **Questions:** run the notebook on newer listings and replace `rounds.json` and `model.json`. The notebook is attached to the Kaggle entry, and becomes public there when the contest closes.

## Credits

Listing data: PetFinder.my. Photo model: DINOv2 by Meta, Apache 2.0. Fonts: Baloo 2 and Figtree, SIL Open Font License. Code: Apache 2.0.
