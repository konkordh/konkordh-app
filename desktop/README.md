# Konkordh desktop app

The Electron app around Konkordh's web client, for Windows, macOS and Linux,
based on [stoatchat/for-desktop](https://github.com/stoatchat/for-desktop)
(license in [LICENSE](LICENSE)). It loads the web client from its server and
adds what a browser can't do: the tray, start with the computer, push to talk
outside the window, the application's own audio in a screen share, the game
being played (for friends who allow it) and signed updates.

```bash
pnpm install --frozen-lockfile
pnpm start       # development
pnpm make        # installers in out/make
```

The server address is in `src/konkord.ts`.
