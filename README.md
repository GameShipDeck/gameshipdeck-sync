# GameLaunchTracker Sync

Keep your game launch checklist in Obsidian. This plugin pulls deadlines, festivals and store-submission tasks from [GameLaunchTracker](#requirements) into one note per game. Ticking a box in Obsidian completes the task in GameLaunchTracker, and the other way round.

```markdown
---
game: "Run a BBQ Restaurant"
synced_by: GameLaunchTracker
tags: [game-launch]
---

# Launch & Storefront Tasks

- [ ] [Steam] Coming Soon page live 📅 2027-01-20 #game-launch <!-- glt-id:deadline-12 -->
    - Prepare 1920x1080 capsule
- [x] [Festival] Steam Next Fest [🔗](https://partner.steamgames.com/) 📅 2027-02-22 #game-launch <!-- glt-id:event-3 -->
```

## Features

- **One note per game,** by default `Games/<Game name>/Launch-Tasks.md`. Folders and notes are created for you. A game can use its own path, set in GameLaunchTracker.
- **Two-way checkboxes.** Ticking or unticking a synced task is sent to GameLaunchTracker within about a second. If the server can't be reached, the change waits and goes out on the next sync.
- **Your own writing is safe.** Only lines ending in a `glt-id` comment are managed. Headings, notes, your own tasks and anything you write after the comment are never changed.
- **Works with the Tasks plugin.** Lines use the 📅 due-date format and a tag (`#game-launch` by default).
- Sync from the ribbon icon, the **Sync launch tasks now** command, when the vault opens, or on a timer.

## Requirements

- A running **GameLaunchTracker** server that Obsidian can reach, for example `http://localhost:3000` on the same computer.
- A **plugin API token** from GameLaunchTracker. The plugin API is part of GameLaunchTracker's **Pro** plan or higher.
- Obsidian **1.4.0** or newer, on desktop or mobile. On mobile, the server must be reachable from the phone (not `localhost`).

## Install

### Option 1: BRAT (recommended while in beta)

1. In Obsidian, open **Settings → Community plugins → Browse**. Find **BRAT** (Obsidian42 - BRAT), then install and enable it.
2. Open the command palette and run **BRAT: Add a beta plugin for testing**.
3. Paste this repository's URL and click **Add plugin**. BRAT installs the latest release and keeps it up to date.
4. Under **Settings → Community plugins**, enable **GameLaunchTracker Sync**.

### Option 2: Manual install

1. Download `main.js`, `manifest.json` and `styles.css` from the [latest release](../../releases/latest). You can also use **Download Plugin (.zip)** in GameLaunchTracker under **Settings → Integrations → Obsidian**.
2. Create the folder `<your vault>/.obsidian/plugins/gamelaunchtracker-sync/` and put the three files in it. If you used the zip, unzip it into `<your vault>/.obsidian/plugins/` and the folder is already there. `.obsidian` is a hidden folder: press ⌘⇧. on macOS, or turn on hidden items in Windows Explorer.
3. In Obsidian, go to **Settings → Community plugins**. Turn off Restricted mode if asked, click the reload icon, and enable **GameLaunchTracker Sync**.

## Connect to GameLaunchTracker (paste your API token)

1. In GameLaunchTracker, open **Settings → Integrations → Obsidian**.
2. Click **Create Token**, or **Regenerate Token** if you already have one, then click **📋 Copy Plugin Config**. This copies something like:
   ```json
   { "serverUrl": "http://localhost:3000", "apiToken": "glt_obs_…" }
   ```
3. In Obsidian, open **Settings → GameLaunchTracker Sync** and paste it into **Paste plugin config**. The server URL and token fill in on their own. You can also type them into **Server URL** and **API token**.
4. Run **Sync launch tasks now** from the command palette or the 🚀 ribbon icon. Your game notes appear under `Games/`.

To also send submission-pipeline stages to Obsidian with **Push to PM Board**, add an **Obsidian Vault** integration in **Companion plugin** mode in GameLaunchTracker. Deadlines and festivals are always included.

## Settings

| Setting | What it does |
|---|---|
| Server URL | Where GameLaunchTracker runs. |
| API token | Your `glt_obs_…` token. If you regenerate it in GameLaunchTracker, the old one stops working. |
| Paste plugin config | Fills the server URL and token from the copied JSON. |
| Folder template override | Optional. Blank uses each game's path from the server. Supports `{{gameName}}` and `{{slug}}`. |
| Tag | The tag added to each task line. |
| Auto-sync when the vault opens | Sync when the vault opens. |
| Sync interval (minutes) | Minutes between background syncs. 0 turns it off. |
| Test connection and sync now | Checks the URL and token, then syncs. |

## Troubleshooting

- **"401" or "Bad token":** the token was regenerated or mistyped. Copy the config again from GameLaunchTracker.
- **"403":** the plugin API needs GameLaunchTracker Pro or Team.
- **Can't connect:** check that GameLaunchTracker is running and that the Server URL opens in a browser on the same device.

## Disclosures

- **Network use:** the plugin talks only to the GameLaunchTracker server URL you enter. It sends `GET /api/v1/obsidian/tasks` to read tasks and `POST /api/v1/obsidian/complete` when you tick or untick a synced task. There is no telemetry or other network traffic.
- **Account / payment:** you need a GameLaunchTracker server and an API token. The plugin API is a feature of GameLaunchTracker's paid Pro plan or higher.
- **Files:** the plugin creates and edits only the notes its tasks point to, by default under `Games/`. It reads Markdown notes to find synced task lines. Your settings, including the token, are stored in this plugin's `data.json` in your vault.

## Development

```bash
npm install
npm run dev        # rebuild main.js on change
npm test           # note-handling unit tests (Node 22+)
npm run build      # type-check + production main.js
npm run package    # build, check the release files, write release/ and a zip
```

**Releasing:** run `npm version patch` (or `minor` / `major`). This updates `manifest.json` and `versions.json` too. Then push the tag, which must match the version exactly with no `v`, for example `1.0.1`. The GitHub workflow builds the plugin and drafts a release with `main.js`, `manifest.json` and `styles.css` attached. Publish the draft and BRAT users get the update.

## License

[MIT](LICENSE)
