/**
 * Pure note logic (no Obsidian imports) so it can be unit-tested in Node.
 * Managed lines look like:  - [ ] [Steam] Coming Soon page live 📅 2027-01-20 #game-launch <!-- gsd-id:deadline-12 -->
 * Lines written before the GameShipDeck rebrand end in <!-- glt-id:… -->: they are read and updated the same way, and
 * keep their glt-id tag, so older vaults keep working.
 * Platform tasks (Steam's launch checklist) use the metadata form:  <!-- gsd:id=steam-12-capsule-specs platform=steam -->
 * Anything outside managed lines (your own notes, headings, other tasks) is never touched, apart from the Steam store
 * summary block between its own start / end markers.
 */

export interface GltTask {
  taskId: string;
  type: "deadline" | "festival" | "pipeline" | "checklist";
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
  /** Store key for platform tasks ("steam"): new lines get the metadata tag with platform=… Older servers don't send it. */
  platformKey?: string | null;
  /** "### " heading a new line goes under, e.g. "Stage 2: Store Page & Review" (created when missing). */
  section?: string | null;
  /** "## " heading put above the first section heading created, e.g. "Steam launch pipeline". */
  sectionGroup?: string | null;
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

/** Sync tag on new lines. "glt" is the pre-rebrand tag, still accepted; "meta" is `gsd:id=… key=value`. */
export const ID_TAG = "gsd";
export type IdTag = "gsd" | "glt" | "meta";
const META = `gsd:id=([\\w.:-]+)((?: [\\w-]+=[\\w.:-]+)*)`;
export const ID_RE = new RegExp(`<!-- (?:(?:gsd|glt)-id:([\\w.:-]+)|${META}) -->`);
const LINE_RE = new RegExp(`^(\\s*)[-*] \\[([ xX])\\] (.*?)(<!-- (?:(gsd|glt)-id:([\\w.:-]+)|${META}) -->)(.*)$`);

export interface ManagedLine {
  index: number;
  taskId: string;
  done: boolean;
  indent: string;
  suffix: string;
  idTag: IdTag;
  /** key=value pairs from a metadata tag, e.g. { platform: "steam" }. Empty for gsd-id / glt-id lines. */
  meta: Record<string, string>;
}

/** " platform=steam build=demo" → { platform: "steam", build: "demo" }. */
export const parseMeta = (raw: string | undefined): Record<string, string> =>
  Object.fromEntries(
    (raw ?? "")
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .map((kv) => kv.split("=") as [string, string]),
  );

/** The sync comment for a task: gsd-id / glt-id, or the metadata form with its key=value pairs. */
export function idComment(taskId: string, idTag: IdTag, meta: Record<string, string> = {}) {
  if (idTag !== "meta") return `<!-- ${idTag}-id:${taskId} -->`;
  const pairs = Object.entries(meta)
    .filter(([k, v]) => /^[\w-]+$/.test(k) && /^[\w.:-]+$/.test(v))
    .map(([k, v]) => ` ${k}=${v}`)
    .join("");
  return `<!-- gsd:id=${taskId}${pairs} -->`;
}

export function parseManaged(content: string): ManagedLine[] {
  const out: ManagedLine[] = [];
  content.split(/\r?\n/).forEach((l, index) => {
    const m = l.match(LINE_RE);
    if (!m) return;
    const isMeta = m[7] !== undefined;
    out.push({
      index,
      taskId: isMeta ? m[7] : m[6],
      done: m[2].toLowerCase() === "x",
      indent: m[1],
      suffix: m[9],
      idTag: isMeta ? "meta" : (m[5] as IdTag),
      meta: isMeta ? parseMeta(m[8]) : {},
    });
  });
  return out;
}

/** The platform a managed line belongs to, from its metadata tag ("steam"), or null. */
export const linePlatform = (m: ManagedLine) => m.meta.platform ?? null;

/** taskId → checked, for change detection. */
export const checkboxStates = (content: string) => new Map(parseManaged(content).map((m) => [m.taskId, m.done]));

/** Toggles between two versions of a note (only managed lines). */
export function diffToggles(before: Map<string, boolean>, after: Map<string, boolean>): { taskId: string; isDone: boolean }[] {
  const out: { taskId: string; isDone: boolean }[] = [];
  for (const [id, done] of after) if (before.has(id) && before.get(id) !== done) out.push({ taskId: id, isDone: done });
  return out;
}

const clean = (s: string) => s.replace(/[\r\n]+/g, " ").trim();

/** New lines: platform tasks get the metadata tag (platform=steam), everything else the plain gsd-id tag. */
const newIdTag = (t: GltTask): IdTag => (t.platformKey ? "meta" : ID_TAG);
const taskMeta = (t: GltTask, existing: Record<string, string> = {}) => (t.platformKey ? { ...existing, platform: t.platformKey } : existing);

export function taskLine(t: GltTask, tag: string, done = t.isDone, idTag: IdTag = newIdTag(t), meta: Record<string, string> = taskMeta(t)) {
  const label = clean(t.platform);
  const esc = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const title = clean(t.title).replace(new RegExp(`^${esc}:\\s*`), "");
  const link = safeLink(t.link);
  return `- [${done ? "x" : " "}] [${label}] ${title}${link ? ` [🔗](${link})` : ""}${t.dueDate ? ` 📅 ${t.dueDate}` : ""} ${tag} ${idComment(t.taskId, idTag, meta)}`;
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
  const sectioned = new Set(tasks.filter((t) => t.section).map((t) => t.taskId));
  let added = 0;
  let updated = 0;
  const fresh: string[] = [];
  const freshBySection = new Map<string, { group: string | null; lines: string[] }>();
  for (const t of tasks) {
    const m = managed.get(t.taskId);
    // An existing line keeps its tag form (glt-id stays glt-id; a metadata tag keeps its other key=value pairs) and
    // its place in the note, whichever heading it sits under.
    const line = m ? taskLine(t, tag, t.isDone, m.idTag, m.idTag === "meta" ? taskMeta(t, m.meta) : {}) : taskLine(t, tag);
    if (m) {
      const next = m.indent + line + m.suffix;
      if (lines[m.index] !== next) {
        lines[m.index] = next;
        updated++;
      }
    } else if (t.section) {
      const sec = freshBySection.get(t.section) ?? { group: t.sectionGroup ?? null, lines: [] };
      sec.lines.push(line, ...noteChildLines(t.notes));
      freshBySection.set(t.section, sec);
      added++;
    } else {
      fresh.push(line, ...noteChildLines(t.notes));
      added++;
    }
  }
  const isHeading = (l: string) => /^#{1,6} /.test(l);
  const headingIndex = (h: string) => lines.findIndex((l) => l.trim() === h);
  if (fresh.length) {
    // After the last managed line that isn't a sectioned (stage) task, so deadlines don't land under "### Stage 4".
    let last = Math.max(-1, ...[...managed.values()].filter((m) => !sectioned.has(m.taskId)).map((m) => m.index));
    if (last >= 0) {
      // Keep a task's indented sub-items (notes) attached to it: insert after them.
      const base = (lines[last].match(/^\s*/)?.[0] ?? "").length;
      while (last + 1 < lines.length && lines[last + 1].trim() && (lines[last + 1].match(/^\s*/)?.[0] ?? "").length > base) last++;
      lines.splice(last + 1, 0, ...fresh);
    } else {
      // Before the first section block already in the note, else at the end.
      const sections = [...new Set(tasks.map((t) => t.sectionGroup && `## ${t.sectionGroup}`).concat(tasks.map((t) => t.section && `### ${t.section}`)))].filter((h): h is string => !!h);
      const first = Math.min(...sections.map(headingIndex).filter((i) => i >= 0));
      if (Number.isFinite(first)) lines.splice(first, 0, ...fresh, "");
      else {
        while (lines.length && lines[lines.length - 1] === "") lines.pop();
        if (lines.length && isHeading(lines[lines.length - 1])) lines.push("");
        lines.push(...fresh, "");
      }
    }
  }
  for (const [section, { group, lines: add }] of freshBySection) {
    const h = headingIndex(`### ${section}`);
    if (h >= 0) {
      // Under its heading: after the section's last non-blank line, before the next heading.
      let end = h;
      for (let j = h + 1; j < lines.length && !isHeading(lines[j]); j++) if (lines[j].trim()) end = j;
      lines.splice(end + 1, 0, ...(end === h ? ["", ...add] : add));
    } else {
      while (lines.length && lines[lines.length - 1] === "") lines.pop();
      const block = [`### ${section}`, "", ...add];
      if (group && headingIndex(`## ${group}`) < 0) block.unshift(`## ${group}`, "");
      lines.push("", ...block, "");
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

/* ------------------------------------------------------------ Steam summary */

/** What GET /api/v1/obsidian/tasks sends per Steam project (`steam` array). Older servers send none. */
export interface SteamSummary {
  gameId: number;
  gameTitle: string;
  gameSlug: string;
  appId: string | null;
  buildBranch: string | null;
  topTags: string[];
  snapshot: { id: number; label: string; date: string } | null;
  /** Guided launch pipeline progress. Older servers don't send it. */
  pipeline?: { currentStage: number; stages: number; done: number; total: number } | null;
  lift: {
    wishlistVelocity: { before: number | null; after: number | null; liftPct: number | null };
    ctr: { before: number | null; after: number | null; liftPct: number | null; points: number | null };
    conversion: { before: number | null; after: number | null; liftPct: number | null };
    days: { before: number; after: number };
  } | null;
  targetPath: string | null;
}

export const STEAM_START = "<!-- gsd:steam-summary:start -->";
export const STEAM_END = "<!-- gsd:steam-summary:end -->";

const fmtLift = (p: number | null | undefined) => (p === null || p === undefined ? "—" : `${p > 0 ? "+" : p < 0 ? "−" : ""}${Math.abs(p).toFixed(1)}%`);
const fmtPct = (v: number | null | undefined) => (v === null || v === undefined ? "—" : `${v.toFixed(2)}%`);
const fmt1 = (v: number | null | undefined) => (v === null || v === undefined ? "—" : v.toFixed(1));
const safeTag = (s: string) => clean(s).replace(/[[\]<>]/g, "");

/** The Steam store block: App ID + links, build branch, Top 5 tags, and a [!gsd-steam] callout with the latest lift. */
export function steamSummaryBlock(s: SteamSummary): string {
  const id = /^[1-9]\d{0,9}$/.test(s.appId ?? "") ? s.appId : null;
  const links = id ? ` · [Store](https://store.steampowered.com/app/${id}) · [Steamworks](https://partner.steamgames.com/apps/landing/${id}) · [SteamDB](https://steamdb.info/app/${id})` : "";
  const tags = (s.topTags ?? []).slice(0, 5).map((t, i) => `${i + 1}. ${safeTag(t)}`);
  const out = [
    STEAM_START,
    "## Steam store",
    "",
    `- **App ID:** ${id ?? "not set"}${links}`,
    `- **Build branch:** ${safeTag(s.buildBranch ?? "") || "default"}`,
    `- **Top 5 tags:** ${tags.length ? tags.join(" · ") : "none yet"}`,
    "",
  ];
  const l = s.lift;
  const pl = s.pipeline;
  if (pl) out.push(`> [!gsd-steam] Steam Pipeline: Stage ${pl.currentStage} of ${pl.stages} (${pl.done}/${pl.total} completed)`);
  if (s.snapshot && l) {
    out.push(
      pl
        ? `> **Latest snapshot:** ${safeTag(s.snapshot.label)} (${s.snapshot.date}) · 7 days before vs after`
        : `> [!gsd-steam] Latest snapshot: ${safeTag(s.snapshot.label)} (${s.snapshot.date}) · 7 days before vs after`,
      `> - Wishlist Velocity Lift: **${fmtLift(l.wishlistVelocity.liftPct)}**`,
      `> - CTR Lift: **${fmtLift(l.ctr.liftPct)}** (${fmtPct(l.ctr.before)} → ${fmtPct(l.ctr.after)})`,
      `> - Net Wishlists / day: ${fmt1(l.wishlistVelocity.before)} → ${fmt1(l.wishlistVelocity.after)}`,
      `> - Wishlist Conversion: ${fmtPct(l.conversion.before)} → ${fmtPct(l.conversion.after)}`,
    );
  } else out.push(`> ${pl ? "" : "[!gsd-steam] "}No Steam snapshot yet: log one in GameShipDeck to see its 7-day lift here.`);
  out.push(STEAM_END);
  return out.join("\n");
}

/**
 * Put the Steam store block into a note: replace the block between its markers, or insert it after the first H1
 * (after the front matter when there is no H1). Nothing else in the note changes. A note with no Steam project
 * (e.g. a Roblox game) is never given one.
 */
export function upsertSteamSummary(content: string, s: SteamSummary | null | undefined): string {
  if (!s) return content;
  const eol = content.includes("\r\n") ? "\r\n" : "\n";
  const block = steamSummaryBlock(s).split("\n").join(eol);
  const start = content.indexOf(STEAM_START);
  const end = content.indexOf(STEAM_END);
  if (start >= 0 && end > start) return content.slice(0, start) + block + content.slice(end + STEAM_END.length);
  const lines = content.split(/\r?\n/);
  let at = lines.findIndex((l) => /^# /.test(l));
  if (at < 0) {
    at = -1;
    if (lines[0] === "---") {
      const close = lines.indexOf("---", 1);
      if (close > 0) at = close;
    }
  }
  const before = at >= 0 && lines[at] !== "" ? [""] : [];
  const after = lines[at + 1] === "" ? [] : [""];
  lines.splice(at + 1, 0, ...before, ...block.split(eol), ...after);
  return lines.join(eol);
}
