# jeremiecarlson.com

A personal site that is literally a business card. You can drag it, flip it and tilt it, or tip and shake your phone. The card is neutral, and the interest is in its edge, which catches coloured light as it turns.

**Live:** https://jeremiecarlson.com

## Run it

You need Node (the version in `.nvmrc`), pnpm and Google Chrome.

```sh
pnpm install
pnpm exec playwright install   # once, for the test browsers
pnpm dev                       # add --host to open it from your phone on the same Wi-Fi
```

| Command | What it does |
|---|---|
| `pnpm dev` | Local server with live reload |
| `pnpm test` | Builds the site, then runs every test in Chromium, Firefox and WebKit |
| `pnpm build` | Type-checks and builds into `dist/` |
| `pnpm share-image` | Remakes the link preview image from the current card |

## How it works

The card is **real HTML with WebGL drawn behind it**, not text painted into a 3D scene. That is why the links, keyboard focus and screen readers just work.

1. `index.html` holds all the content: a front face and a back face.
2. `src/main.ts` owns the motion. Each frame it works out one yaw and one pitch, applies them to the HTML as a CSS 3D transform, and passes the same angles to WebGL.
3. `src/motion.ts` turns a phone's sensor readings into tilt and shake.
4. `src/scene.ts` draws the card body, coloured edge and shadow with Three.js. World units equal CSS pixels, so the two layers line up exactly.

It loads in steps, and each one works without the next:

1. **No JavaScript:** both faces show as plain stacked cards.
2. **JavaScript:** one flat card that can be dragged and flipped.
3. **WebGL:** the shadow and edge fade in, and the card eases into its resting tilt.

With phone motion on, the card stays level with the ground instead of resting at its tilt: a flat phone shows a flat card, and it matches the phone degree for degree.

Nothing is redrawn while the card is still.

## What to change

| To change | Edit |
|---|---|
| Name, tagline, links | `index.html`, both the card and the metadata in `<head>`. `src/card-serif.woff2` only has the letters in "Jeremie Carlson", so new letters in the name need a new cut |
| Email address | Two places: the Email link in `index.html` and `EMAIL` in `public/jeremie-carlson.vcf` |
| Saved contact (name, URL, note) | `public/jeremie-carlson.vcf`. Keep CRLF line endings |
| Fonts | The import, `@font-face` and `font` rules in `src/style.css`, and the two font preloads in `index.html`. The name is Source Serif 4, fixed at weight 350 and optical size 60 and cut down with fontTools. It is renamed Card Serif because the licence reserves "Source" for uncut copies |
| Text colour | `--ink` in `src/style.css`. The name has its own, slightly lighter, in the `h1` rule |
| Raised effect on the name | `text-shadow` on `h1` in `src/style.css`. How far its light moves is `shade` in `draw()` in `src/main.ts` |
| Page and paper colours | `--ground` and `--paper` in `src/style.css`, **and** the matching `vec3(0.89, …)` and `vec3(0.965, …)` in `src/scene.ts`. The page colour is also `theme-color` in `index.html` |
| Card size and position | `--w` on `.card`, and `padding-block` on `main`, in `src/style.css` |
| Resting tilt | `REST` in `src/main.ts`, in radians. Front only: the back rests flat so the link underlines stay crisp |
| Speed of the opening tilt | `POSE_SECONDS` in `src/main.ts` |
| Card thickness | `THICKNESS` in `src/main.ts` |
| How much spinning sends the card off screen | `SPIN_OFF` and `SPIN_MEMORY` in `src/main.ts`. `GONE` sets how long it is away |
| How far it leans towards the mouse | `lean.x` and `lean.y` in `src/main.ts` |
| Furthest a phone can tip the card, and shake strength | The constants at the top of `src/motion.ts` |
| Edge colours | `stops` in `dawn()` in `src/scene.ts` |
| Colour in the shadow | The last number in the `penumbra * below * …` line in `src/scene.ts` |
| Darkness of the shadow | The number in `1.0 - shadow * …` in `src/scene.ts` |

After a visible change to the front of the card, run `pnpm share-image` and commit the new `public/og.png`.

If you add or change a link to a profile page, update `sameAs` in the structured data too. A test checks that it matches the `https://` links on the card. The Email and Save contact links are not profiles and stay out of `sameAs`.

## Accessibility

This is a requirement, not a nice-to-have. The tests cover most of it, so keep these true:

- Both faces stay readable by screen readers at all times. The far side is hidden with `opacity`, never `display` or `visibility`.
- Focusing a link on the back turns the card over to show it.
- Anything you can do by dragging also works with the "Flip card" button. It shows only an icon, so its name comes from `aria-label`.
- With reduced motion on, the card stays flat, flips instantly, ignores the mouse and never spins off.
- A card that spins off always comes back, showing the back if one of its links has focus.
- Phone motion is off until its button is pressed, the same button turns it off, and the "Flip card" button does what a shake does. With reduced motion on, the motion button is not offered.
- Text fits at 400% zoom and at doubled text size.
- On touch screens a swipe in any direction moves the card, and pinch zoom still works. The card is sized so the page fits any normal screen. Only when heavy zoom or large text makes it taller do vertical swipes scroll it instead (`layout()` in `src/main.ts`).

Automated checks don't replace trying it with VoiceOver and on a real phone.

## Browser quirks worth knowing

- **Phones only share motion data over HTTPS**, so `pnpm dev --host` over plain Wi-Fi can't try it. iPhones also ask permission, and only from a tap.
- **Perspective is set on `<main>`, not with `perspective()` in the card's transform.** WebKit draws the text out of line with the card's outline at strong angles otherwise.
- **Faces are drawn at double size and scaled down** (`zoom: 2` in `src/style.css`). Without that, browsers render 3D text blurry.
- **Don't use container units (`cqi`) or `backface-visibility` on the faces.** WebKit gets both wrong when combined with `zoom`.
- **The background eases to the flat page colour at the top and bottom of the screen.** Phone browsers tint their bars with that colour, and any light or shadow there shows as a seam.
- **The edge fades out when it is thinner than a pixel.** Otherwise it breaks into a dashed line.

## Publishing

Every push to `main` runs `.github/workflows/deploy.yml`. If all the tests pass, GitHub Pages publishes the site, which takes about three minutes. If one fails, the live site stays as it was.

```sh
gh run list --limit 3            # did it publish?
gh run view <id> --log-failed    # if not, why?
```

GitHub's test machine is slow and some of its browsers may have no WebGL, so tests should wait for a state instead of a fixed time.

### Domain

The domain is registered at GoDaddy, with these DNS records:

| Type | Name | Value |
|---|---|---|
| A | `@` | `185.199.108.153` |
| A | `@` | `185.199.109.153` |
| A | `@` | `185.199.110.153` |
| A | `@` | `185.199.111.153` |
| CNAME | `www` | `jeremiecarlson.github.io` |
| MX | `@` | `mx01.mail.icloud.com` (priority 10) |
| MX | `@` | `mx02.mail.icloud.com` (priority 10) |
| TXT | `@` | `v=spf1 include:icloud.com ~all` |
| TXT | `@` | `apple-domain=` followed by Apple's verification code |
| CNAME | `sig1._domainkey` | `sig1.dkim.jeremiecarlson.com.at.icloudmailadmin.com` |

Mail is hosted by iCloud+ Custom Email Domain. The MX, TXT and `sig1._domainkey` records are live, so don't remove them.

The custom domain and HTTPS are set in the repo under Settings → Pages.

## Still to do

- [ ] Turn on **Enforce HTTPS** in Settings → Pages once GitHub issues the certificate
- [ ] Try it with VoiceOver and on a real phone
