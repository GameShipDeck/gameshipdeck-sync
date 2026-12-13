import { App, Notice, Plugin, PluginSettingTab, Setting, TAbstractFile, TFile, normalizePath, requestUrl, debounce } from "obsidian";
import { checkboxStates, diffToggles, isManagedNote, resolvePath, upsertSteamSummary, upsertTasks, type GltTask, type SteamSummary } from "./src/core";

interface Settings {
  serverUrl: string;
  apiToken: string;
  folderTemplate: string;
  autoSyncOnOpen: boolean;
  intervalMinutes: number;
  tag: string;
  /** Ticks that couldn't be sent yet (server offline); retried before the next pull. */
  pending: { taskId: string; isDone: boolean; completedFrom: string }[];
}

const DEFAULTS: Settings = {
  serverUrl: "https://gameshipdeck.com",
  apiToken: "",
  folderTemplate: "",
  autoSyncOnOpen: true,
  intervalMinutes: 15,
  tag: "#game-launch",
  pending: [],
};

export default class GltSyncPlugin extends Plugin {
  settings: Settings = { ...DEFAULTS };
  /** Last known checkbox state of each managed note, so a modify event can tell what was toggled. */
  private snapshots = new Map<string, Map<string, boolean>>();
  /** Notes this plugin is writing right now (their modify events are not user toggles). */
  private writing = new Set<string>();
  private timers = new Map<string, number>();
  private intervalId: number | null = null;
  private syncing = false;

  async onload() {
    await this.loadSettings();
    this.addSettingTab(new GltSettingTab(this.app, this));
    this.addCommand({ id: "sync-now", name: "Sync launch tasks now", callback: () => this.syncNow(true) });
    this.addRibbonIcon("rocket", "GameShipDeck: sync now", () => this.syncNow(true));

    this.registerEvent(this.app.vault.on("modify", (f) => this.onModify(f)));
    this.app.workspace.onLayoutReady(async () => {
      await this.snapshotManagedNotes();
      if (this.settings.autoSyncOnOpen && this.settings.apiToken) void this.syncNow(false);
    });
    this.resetInterval();
  }

  onunload() {
    for (const t of this.timers.values()) window.clearTimeout(t);
  }

  async loadSettings() {
    this.settings = { ...DEFAULTS, ...((await this.loadData()) as Partial<Settings> | null) };
  }
  async saveSettings() {
    await this.saveData(this.settings);
    this.resetInterval();
  }

  resetInterval() {
    if (this.intervalId !== null) window.clearInterval(this.intervalId);
    this.intervalId = null;
    const mins = Number(this.settings.intervalMinutes);
    if (mins > 0) {
      this.intervalId = window.setInterval(() => void this.syncNow(false), mins * 60_000);
      this.registerInterval(this.intervalId);
    }
  }

  private base() {
    return this.settings.serverUrl.replace(/\/+$/, "");
  }

  private async api<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
    if (!this.settings.apiToken) throw new Error("Paste the API token from GameShipDeck → Settings → Integrations → Obsidian");
    const res = await requestUrl({
      url: `${this.base()}${path}`,
      method,
      headers: { Authorization: `Bearer ${this.settings.apiToken}`, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      throw: false,
    });
    const json = (() => {
      try {
        return res.json as Record<string, unknown>;
      } catch {
        return {} as Record<string, unknown>;
      }
    })();
    if (res.status >= 400) throw new Error(String(json?.error ?? `HTTP ${res.status}`));
    return json as T;
  }

  /** Test the connection: returns a short summary. */
  async testConnection(): Promise<string> {
    const r = await this.api<{ tasks: GltTask[] }>("GET", "/api/v1/obsidian/tasks");
    const games = new Set(r.tasks.map((t) => t.gameTitle));
    return `${r.tasks.length} task(s) across ${games.size} game(s)`;
  }

  /** Send queued ticks, pull every task, write each game's note. */
  async syncNow(loud: boolean) {
    if (this.syncing) return;
    this.syncing = true;
    try {
      await this.flushPending();
      const { tasks, tag, steam } = await this.api<{ tasks: GltTask[]; tag?: string; steam?: SteamSummary[] }>("GET", "/api/v1/obsidian/tasks");
      const byFile = new Map<string, GltTask[]>();
      for (const t of tasks) {
        const p = resolvePath(t, this.settings.folderTemplate);
        if (!p) continue;
        const key = normalizePath(p);
        byFile.set(key, [...(byFile.get(key) ?? []), t]);
      }
      // Steam projects: one store summary per game note, placed by the same path rule as the game's tasks.
      const steamByFile = new Map<string, SteamSummary>();
      for (const s of steam ?? []) {
        const p = resolvePath({ gameTitle: s.gameTitle, gameSlug: s.gameSlug, targetPath: s.targetPath } as GltTask, this.settings.folderTemplate);
        if (p) steamByFile.set(normalizePath(p), s);
      }
      let added = 0;
      let updated = 0;
      for (const [path, list] of byFile) {
        const r = await this.writeNote(path, list, this.settings.tag || tag || "#game-launch", steamByFile.get(path));
        added += r.added;
        updated += r.updated;
      }
      if (loud || added || updated) new Notice(`GameShipDeck: ${byFile.size} note(s) · ${added} new · ${updated} updated`);
    } catch (e) {
      if (loud) new Notice(`GameShipDeck sync failed: ${e instanceof Error ? e.message : e}`, 8000);
      else console.warn("GameShipDeck sync failed", e);
    } finally {
      this.syncing = false;
    }
  }

  private async ensureFolder(path: string) {
    const dir = path.split("/").slice(0, -1).join("/");
    if (!dir) return;
    let cur = "";
    for (const part of dir.split("/")) {
      cur = cur ? `${cur}/${part}` : part;
      if (!this.app.vault.getAbstractFileByPath(cur)) await this.app.vault.createFolder(cur).catch(() => undefined);
    }
  }

  private async writeNote(path: string, tasks: GltTask[], tag: string, steam?: SteamSummary) {
    const existing = this.app.vault.getAbstractFileByPath(path);
    const gameTitle = tasks[0]?.gameTitle ?? "Game";
    this.writing.add(path);
    try {
      if (existing instanceof TFile) {
        let result = { added: 0, updated: 0 };
        // vault.process applies the change atomically against the latest file content.
        const next = await this.app.vault.process(existing, (data) => {
          const r = upsertTasks(data, tasks, tag, gameTitle);
          result = r;
          return upsertSteamSummary(r.content, steam);
        });
        this.snapshots.set(path, checkboxStates(next));
        return result;
      }
      await this.ensureFolder(path);
      const r = upsertTasks(null, tasks, tag, gameTitle);
      const content = upsertSteamSummary(r.content, steam);
      await this.app.vault.create(path, content);
      this.snapshots.set(path, checkboxStates(content));
      return { added: r.added, updated: r.updated };
    } finally {
      window.setTimeout(() => this.writing.delete(path), 300);
    }
  }

  private async snapshotManagedNotes() {
    for (const f of this.app.vault.getMarkdownFiles()) {
      const text = await this.app.vault.cachedRead(f);
      if (isManagedNote(text)) this.snapshots.set(f.path, checkboxStates(text));
    }
  }

  private onModify(f: TAbstractFile) {
    if (!(f instanceof TFile) || f.extension !== "md" || this.writing.has(f.path)) return;
    const prev = this.timers.get(f.path);
    if (prev) window.clearTimeout(prev);
    // Debounced: typing on a line fires many modify events.
    this.timers.set(
      f.path,
      window.setTimeout(() => {
        this.timers.delete(f.path);
        void this.checkToggles(f);
      }, 800),
    );
  }

  private async checkToggles(f: TFile) {
    const text = await this.app.vault.read(f);
    if (!isManagedNote(text)) return;
    const after = checkboxStates(text);
    const before = this.snapshots.get(f.path);
    this.snapshots.set(f.path, after);
    if (!before) return;
    for (const t of diffToggles(before, after)) {
      const item = { ...t, completedFrom: f.path };
      try {
        const r = await this.api<{ ok: boolean; message: string }>("POST", "/api/v1/obsidian/complete", item);
        new Notice(`GameShipDeck: ${t.isDone ? "✓ done" : "↺ reopened"} · ${r.message}`, 3000);
      } catch (e) {
        this.settings.pending = [...this.settings.pending.filter((p) => p.taskId !== t.taskId), item];
        await this.saveData(this.settings);
        new Notice(`GameShipDeck offline: will send "${t.taskId}" on the next sync (${e instanceof Error ? e.message : e})`, 5000);
      }
    }
  }

  private async flushPending() {
    if (!this.settings.pending.length) return;
    const left: Settings["pending"] = [];
    for (const p of this.settings.pending) {
      try {
        await this.api("POST", "/api/v1/obsidian/complete", p);
      } catch {
        left.push(p);
      }
    }
    this.settings.pending = left;
    await this.saveData(this.settings);
  }
}

class GltSettingTab extends PluginSettingTab {
  constructor(
    app: App,
    private plugin: GltSyncPlugin,
  ) {
    super(app, plugin);
  }

  display() {
    const { containerEl } = this;
    containerEl.empty();
    const s = this.plugin.settings;
    const save = debounce(() => void this.plugin.saveSettings(), 400, true);

    new Setting(containerEl)
      .setName("Server URL")
      .setDesc("Your GameShipDeck address: https://gameshipdeck.com, or your own server such as http://localhost:3000.")
      .addText((t) =>
        t
          .setPlaceholder("https://gameshipdeck.com")
          .setValue(s.serverUrl)
          .onChange((v) => {
            s.serverUrl = v.trim() || DEFAULTS.serverUrl;
            save();
          }),
      );

    new Setting(containerEl)
      .setName("API token")
      .setDesc("Settings → Integrations → Obsidian → Copy Plugin Config (starts with gsd_obs_).")
      .addText((t) => {
        t.inputEl.type = "password";
        t.inputEl.addClass("glt-token");
        t.setPlaceholder("gsd_obs_…")
          .setValue(s.apiToken)
          .onChange((v) => {
            s.apiToken = v.trim();
            save();
          });
      });

    new Setting(containerEl)
      .setName("Paste plugin config")
      .setDesc("Paste the JSON from Copy Plugin Config to fill the URL and token at once.")
      .addTextArea((t) =>
        t.setPlaceholder('{ "serverUrl": "…", "apiToken": "gsd_obs_…" }').onChange((v) => {
          try {
            const j = JSON.parse(v) as { serverUrl?: string; apiToken?: string };
            if (j.serverUrl) s.serverUrl = j.serverUrl;
            if (j.apiToken) s.apiToken = j.apiToken;
            void this.plugin.saveSettings().then(() => {
              new Notice("GameShipDeck config applied");
              this.display();
            });
          } catch {
            /* still typing */
          }
        }),
      );

    new Setting(containerEl)
      .setName("Folder template override")
      .setDesc("Optional. Blank uses each game's path from the server (e.g. Games/{{gameName}}/Launch-Tasks.md). Supports {{gameName}} and {{slug}}.")
      .addText((t) =>
        t
          .setPlaceholder("Games/{{gameName}}/Launch-Tasks.md")
          .setValue(s.folderTemplate)
          .onChange((v) => {
            s.folderTemplate = v;
            save();
          }),
      );

    new Setting(containerEl).setName("Tag").addText((t) =>
      t
        .setPlaceholder("#game-launch")
        .setValue(s.tag)
        .onChange((v) => {
          s.tag = v.trim() ? (v.trim().startsWith("#") ? v.trim() : `#${v.trim()}`) : "#game-launch";
          save();
        }),
    );

    new Setting(containerEl).setName("Auto-sync when the vault opens").addToggle((t) =>
      t.setValue(s.autoSyncOnOpen).onChange((v) => {
        s.autoSyncOnOpen = v;
        save();
      }),
    );

    new Setting(containerEl)
      .setName("Sync interval (minutes)")
      .setDesc("0 turns periodic sync off. Checkbox ticks are always sent right away.")
      .addText((t) =>
        t.setValue(String(s.intervalMinutes)).onChange((v) => {
          const n = Math.max(0, Math.min(1440, Number(v) || 0));
          s.intervalMinutes = n;
          save();
        }),
      );

    const status = containerEl.createDiv({ cls: "glt-status" });
    new Setting(containerEl).setName("Test connection and sync now").addButton((b) =>
      b
        .setButtonText("Test & sync")
        .setCta()
        .onClick(async () => {
          status.setText("Testing…");
          try {
            await this.plugin.saveSettings();
            const summary = await this.plugin.testConnection();
            status.setText(`✓ Connected · ${summary}. Syncing…`);
            await this.plugin.syncNow(true);
            status.setText(`✓ Connected · ${summary} · synced`);
          } catch (e) {
            status.setText(`✕ ${e instanceof Error ? e.message : e}`);
          }
        }),
    );
    if (s.pending.length) containerEl.createDiv({ cls: "glt-status", text: `${s.pending.length} tick(s) waiting to be sent.` });
  }
}
