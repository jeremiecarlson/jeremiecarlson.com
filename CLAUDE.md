@README.md

## Working on this site

- Keep it subtle. Motion, colour and thickness have all been turned down repeatedly, so start quieter than feels right.
- Look at visual changes in screenshots, at desktop and phone size, in both Chromium and WebKit. WebKit has broken in ways the tests missed.
- Run `pnpm test` before pushing, because a push to `main` publishes. Then confirm the run on GitHub passed: it can fail there after passing locally.
- Stop any `vite preview` you start. Vite allows one per project, so a leftover one stops `pnpm test` from starting.
- Keep it small: no framework, and no new dependency without a strong reason.
- Update the README when you change how something works.
