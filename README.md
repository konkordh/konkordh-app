# Konkordh

Source code of Konkordh's web client and desktop app, a modified edition of
[Stoat](https://github.com/stoatchat) (formerly Revolt), published under the
[GNU Affero General Public License v3.0](LICENSE) as the license of the
original software requires.

- `packages/client`: the web client, based on [stoatchat/for-web](https://github.com/stoatchat/for-web).
- `desktop`: the desktop app (Electron), based on [stoatchat/for-desktop](https://github.com/stoatchat/for-desktop) (license in `desktop/LICENSE`).
- `patches`: fixes applied to two upstream libraries.
- Submodules, unchanged upstream libraries:
  - `packages/solid-livekit-components`: https://github.com/revoltchat/solid-livekit-components at `a67176da7f0580ea9fdad22e58a963668f047fca`
  - `packages/stoat.js`: https://github.com/stoatchat/javascript-client-sdk at `869f60b5e3daf484e7bd4266f401f63bb761c54d`

Original work by the Stoat/Revolt contributors. Konkordh is an independent
project, not affiliated with Stoat. Names and logos: see [TRADEMARKS.md](TRADEMARKS.md).

## Building

Needs Node.js and pnpm ([mise](https://mise.jdx.dev) installs the versions in `.mise/config.toml`).

```bash
git submodule update --init packages/stoat.js packages/solid-livekit-components
pnpm install --frozen-lockfile
mise build:deps      # builds stoat.js, applies patches/solid-livekit-components.patch
(cd packages/client && node scripts/copyAssets.mjs)
cp packages/client/.env.example packages/client/.env
mise dev             # development server; `mise build` for a production build
```

Desktop app: `cd desktop && pnpm install --frozen-lockfile && pnpm make`.

The voice server the app can talk to is a separate program and is not part of
this repository.

## Reading the code

- A comment starting with `Konkord:` marks a change to Stoat's code, so
  updates from upstream are easy to merge; files that are wholly ours carry
  it only at the top. "Konkordh" is the product's name.
- Konkordh's own screens (calls, the shop, the desktop app's notices) are
  written in Brazilian Portuguese only; Stoat's screens keep their
  translations.
