# Home First

**[Play it](https://andrewliu873.github.io/home-first/)**

A daily browser game. Players see two past PetFinder.my listings and guess which pet was adopted sooner, against a prediction model. A sponsor pays for each finished game, and the money goes towards one pet a week. It runs in English, Malay and Chinese.

In this demo the pets of the week, shelters, sponsor and checkout are samples, and no money moves.

| Folder or file | What it holds |
|---|---|
| `docs/` | The game: one page, two data files, a preview image and a small QR code library. It works on any static host. |
| `server/` | The payout service, a Cloudflare Worker, with its tests |

## Try it on your computer

```
cd docs
python3 -m http.server 8000
```

Set `const API=''` in `docs/index.html` first, because the live payout service answers only the published site. Then open http://localhost:8000.

## Put it on another address

Replace `andrewliu873.github.io/home-first` in `docs/index.html` with the new address, without `https://` and without a final slash. It appears twice.

The published game talks to its own payout service, which answers only that site. On your copy, set `const API=''` to run without a service: the site then simulates the other players and says so.

## The payout service

It decides which finished games a sponsor pays for. It pays for one game per player a day, a set number per network, and never more than the daily cap. It stores no names, emails or readable network addresses.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/andrewliu873/home-first/tree/main/server)

The button copies `server/` into a repository of your own and sets the service up in your Cloudflare account. On the setup page, change `SITE` to the address of your game. Then put the address of the service into `const API=` near the end of `docs/index.html`, in place of the one there.

Or from a terminal:

```
cd server
npm install
npm test
npx wrangler login
npx wrangler deploy
```

On its first request, the service makes the secret that signs player ids and keeps it in its own database. To keep the secret apart from the data, run `npx wrangler secret put SECRET` and enter at least 16 random characters.

If a setting is missing or mistyped, the service refuses to pay anything.

## Change it

- **Words and languages:** `docs/index.html` is written in English. The list `TR` holds the Malay and Chinese for each phrase.
- **Pets of the week:** edit `STARS` in `docs/index.html`.
- **Shelters:** edit `TEAMS` in `docs/index.html` and in `server/wrangler.toml`.
- **Questions:** run the notebook on newer listings and replace `rounds.json` and `model.json`. The notebook is attached to the Kaggle entry, and becomes public there when the contest closes.

## Credits

Listing data: PetFinder.my. Photo model: DINOv2 by Meta, Apache 2.0. QR codes: qrcode-generator by Kazuhiko Arase, MIT. Fonts: Baloo 2 and Figtree, SIL Open Font License. Code: Apache 2.0.
