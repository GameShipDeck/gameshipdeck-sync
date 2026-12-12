/**
 * Pure note logic (no Obsidian imports) so it can be unit-tested in Node.
 * Managed lines look like:  - [ ] [Steam] Coming Soon page live 📅 2027-01-20 #game-launch <!-- gsd-id:deadline-12 -->
 * Lines written before the GameShipDeck rebrand end in <!-- glt-id:… -->: they are read and updated the same way, and
 * keep their glt-id tag, so older vaults keep working.
 * Anything outside managed lines (your own notes, headings, other tasks) is never touched.
 */

export interface GltTask {
  taskId: string;
  type: "deadline" | "festival" | "pipeline";
  gameTitle: string;
  gameSlug: string | null;
  platform: string;
  title: string;
  dueDate: string | null;
  isDone: boolean;
  deepLink: string;
  targetPath: string | null;
  /** Reference link (shown as 🔗 on the line). Older servers don't send it. */
  link?: string | null;
  /** Notes, written once as indented sub-items when the task is first added. */
  notes?: string | null;
}

const safeLink = (u: string | null | undefined) => {
  const v = (u ?? "").trim();
  return /^https?:\/\/\S+$/i.test(v) ? v : null;
};

export const noteChildLines = (notes: string | null | undefined, indent = "    ") =>
  (notes ?? "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => `${indent}${/^[-*] /.test(l) ? l : `- ${l}`}`);

/** Sync tag on new lines. "glt" is the pre-rebrand tag, still accepted. */
export const ID_TAG = "gsd";
export type IdTag = "gsd" | "glt";
export const ID_RE = /<!-- (?:gsd|glt)-id:([\w.:-]+) -->/;
const LINE_RE = /^(\s*)[-*] \[([ xX])\] (.*?)(<!-- (gsd|glt)-id:([\w.:-]+) -->)(.*)$/;

export interface ManagedLine {
  index: number;
  taskId: string;
  done: boolean;
  indent: string;
  suffix: string;
  idTag: IdTag;
}

export function parseManaged(content: string): ManagedLine[] {
  const out: ManagedLine[] = [];
  content.split(/\r?\n/).forEach((l, index) => {
    const m = l.match(LINE_RE);
    if (m) out.push({ index, taskId: m[6], done: m[2].toLowerCase() === "x", indent: m[1], suffix: m[7], idTag: m[5] as IdTag });
  });
  return out;
}

/** taskId → checked, for change detection. */
export const checkboxStates = (content: string) => new Map(parseManaged(content).map((m) => [m.taskId, m.done]));

/** Toggles between two versions of a note (only managed lines). */
export function diffToggles(before: Map<string, boolean>, after: Map<string, boolean>): { taskId: string; isDone: boolean }[] {
  const out: { taskId: string; isDone: boolean }[] = [];
  for (const [id, done] of after) if (before.has(id) && before.get(id) !== done) out.push({ taskId: id, isDone: done });
  return out;
}

const clean = (s: string) => s.replace(/[\r\n]+/g, " ").trim();

export function taskLine(t: GltTask, tag: string, done = t.isDone, idTag: IdTag = ID_TAG) {
  const label = clean(t.platform);
  const esc = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const title = clean(t.title).replace(new RegExp(`^${esc}:\\s*`), "");
  const link = safeLink(t.link);
  return `- [${done ? "x" : " "}] [${label}] ${title}${link ? ` [🔗](${link})` : ""}${t.dueDate ? ` 📅 ${t.dueDate}` : ""} ${tag} <!-- ${idTag}-id:${t.taskId} -->`;
}

export function scaffold(gameTitle: string) {
  return `---\ngame: ${JSON.stringify(gameTitle)}\nsynced_by: GameShipDeck\ntags: [game-launch]\n---\n\n# Launch & Storefront Tasks\n\n`;
}

export const isManagedNote = (content: string) => /^---[\s\S]*?\nsynced_by:\s*(?:GameShipDeck|GameLaunchTracker)\s*\n[\s\S]*?---/.test(content) || ID_RE.test(content);

/**
 * Upsert the tasks into a note. Existing managed lines are rewritten in place (keeping indentation and any text
 * you added after the id comment); new tasks go after the last managed line, or at the end. Lines for tasks the
 * server no longer sends are left alone.
 */
export function upsertTasks(content: string | null, tasks: GltTask[], tag: string, gameTitle: string): { content: string; added: number; updated: number } {
  let text = content ?? scaffold(gameTitle);
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const lines = text.split(/\r?\n/);
  const managed = new Map(parseManaged(text).map((m) => [m.taskId, m]));
  let added = 0;
  let updated = 0;
  const fresh: string[] = [];
  for (const t of tasks) {
    const m = managed.get(t.taskId);
    const line = taskLine(t, tag, t.isDone, m?.idTag);
    if (m) {
      const next = m.indent + line + m.suffix;
      if (lines[m.index] !== next) {
        lines[m.index] = next;
        updated++;
      }
    } else {
      fresh.push(line, ...noteChildLines(t.notes));
      added++;
    }
  }
  if (fresh.length) {
    let last = Math.max(-1, ...[...managed.values()].map((m) => m.index));
    if (last >= 0) {
      // Keep a task's indented sub-items (notes) attached to it: insert after them.
      const base = (lines[last].match(/^\s*/)?.[0] ?? "").length;
      while (last + 1 < lines.length && lines[last + 1].trim() && (lines[last + 1].match(/^\s*/)?.[0] ?? "").length > base) last++;
      lines.splice(last + 1, 0, ...fresh);
    }
    else {
      while (lines.length && lines[lines.length - 1] === "") lines.pop();
      if (lines.length && /^#{1,6} /.test(lines[lines.length - 1])) lines.push("");
      lines.push(...fresh, "");
    }
  }
  text = lines.join(eol);
  if (!text.endsWith(eol)) text += eol;
  return { content: text, added, updated };
}

/** Resolve a note path from the plugin's own template, or fall back to the server's targetPath. */
export function resolvePath(t: GltTask, template: string): string | null {
  const tpl = template.trim();
  const p = tpl
    ? tpl
        .replace(/\{\{\s*gameName\s*\}\}/g, safeName(t.gameTitle))
        .replace(/\{\{\s*slug\s*\}\}/g, t.gameSlug ?? safeName(t.gameTitle))
    : (t.targetPath ?? "");
  const norm = p.replace(/\\/g, "/").replace(/^\/+/, "").split("/").filter((x) => x && x !== "." && x !== "..").join("/");
  if (!norm) return null;
  return norm.toLowerCase().endsWith(".md") ? norm : `${norm}.md`;
}

export const safeName = (s: string) =>
  s
    .replace(/[<>:"/\\|?*#^[\]\u0000-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[. ]+$/, "") || "Untitled game";
