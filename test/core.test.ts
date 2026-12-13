import assert from "node:assert/strict";
import { checkboxStates, diffToggles, isManagedNote, linePlatform, parseManaged, resolvePath, STEAM_END, STEAM_START, steamSummaryBlock, upsertSteamSummary, upsertTasks, type GltTask, type SteamSummary } from "../src/core.ts";

const t = (id: string, over: Partial<GltTask> = {}): GltTask => ({
  taskId: id,
  type: "deadline",
  gameTitle: "Run a BBQ Restaurant: MooKrata",
  gameSlug: "bbq",
  platform: "Steam",
  title: "Next Fest registration",
  dueDate: "2027-01-20",
  isDone: false,
  deepLink: "http://localhost:3000/g/bbq/deadlines",
  targetPath: "Games/Run a BBQ Restaurant MooKrata/Launch-Tasks.md",
  ...over,
});

// 1. New note: front matter + header + lines
const a = upsertTasks(null, [t("deadline-1"), t("pipeline-2-app_fee", { platform: "Steam", title: "Steam: App Fee", dueDate: null })], "#game-launch", "Game X");
assert.match(a.content, /^---\ngame: "Game X"\nsynced_by: GameShipDeck\n/);
assert.match(a.content, /# Launch & Storefront Tasks\n\n- \[ \] \[Steam\]/);
assert.ok(a.content.includes("- [ ] [Steam] Next Fest registration 📅 2027-01-20 #game-launch <!-- gsd-id:deadline-1 -->"));
assert.ok(a.content.includes("- [ ] [Steam] App Fee #game-launch <!-- gsd-id:pipeline-2-app_fee -->"), "platform prefix stripped from title");
assert.equal(a.added, 2);
assert.ok(isManagedNote(a.content));

// 2. User notes are preserved, existing lines updated in place, new lines go after the last managed line
const edited = a.content.replace("# Launch & Storefront Tasks\n", "# Launch & Storefront Tasks\nMy own note above.\n") + "\n## Ideas\n- [ ] my own task\n";
const withSuffix = edited.replace("<!-- gsd-id:deadline-1 -->", "<!-- gsd-id:deadline-1 --> ⏫ remember Discord post");
const b = upsertTasks(withSuffix, [t("deadline-1", { isDone: true, dueDate: "2027-01-21" }), t("event-3", { platform: "Festival", title: "Steam Next Fest" })], "#game-launch", "Game X");
assert.ok(b.content.includes("My own note above."));
assert.ok(b.content.includes("## Ideas\n- [ ] my own task"));
assert.ok(b.content.includes("- [x] [Steam] Next Fest registration 📅 2027-01-21 #game-launch <!-- gsd-id:deadline-1 --> ⏫ remember Discord post"));
const lines = b.content.split("\n");
assert.equal(lines.findIndex((l) => l.includes("event-3")), lines.findIndex((l) => l.includes("pipeline-2-app_fee")) + 1, "new line placed after last managed line");
assert.equal(b.updated, 1);
assert.equal(b.added, 1);

// 3. Idempotent
const c = upsertTasks(b.content, [t("deadline-1", { isDone: true, dueDate: "2027-01-21" }), t("event-3", { platform: "Festival", title: "Steam Next Fest" })], "#game-launch", "Game X");
assert.equal(c.content, b.content);
assert.equal(c.added + c.updated, 0);

// 4. Toggle detection
const before = checkboxStates(b.content);
const after = checkboxStates(b.content.replace("- [ ] [Festival]", "- [x] [Festival]").replace("- [x] [Steam] Next Fest", "- [ ] [Steam] Next Fest").replace("- [ ] my own task", "- [x] my own task"));
assert.deepEqual(diffToggles(before, after), [
  { taskId: "deadline-1", isDone: false },
  { taskId: "event-3", isDone: true },
]);

// 5. CRLF notes keep CRLF
const crlf = upsertTasks(a.content.replace(/\n/g, "\r\n"), [t("deadline-9")], "#game-launch", "Game X");
assert.ok(!/[^\r]\n/.test(crlf.content), "all line endings are CRLF");

// 6. Paths
assert.equal(resolvePath(t("x"), ""), "Games/Run a BBQ Restaurant MooKrata/Launch-Tasks.md");
assert.equal(resolvePath(t("x"), "Launch/{{gameName}}.md"), "Launch/Run a BBQ Restaurant MooKrata.md");
assert.equal(resolvePath(t("x"), "../../{{slug}}/tasks"), "bbq/tasks.md");

console.log("core tests passed");

// Pre-rebrand vaults: glt-id lines are read, ticked and kept as glt-id; new lines get gsd-id; no duplicates.
{
  const legacy = '---\ngame: "Old"\nsynced_by: GameLaunchTracker\n---\n\n- [ ] [Steam] Old task #game-launch <!-- glt-id:deadline-7 --> my note\n';
  assert.ok(isManagedNote(legacy));
  assert.deepEqual([...checkboxStates(legacy)], [["deadline-7", false]]);
  const r = upsertTasks(legacy, [t("deadline-7", { title: "Old task", dueDate: null, isDone: true }), t("deadline-8", { title: "New task" })], "#game-launch", "Old");
  assert.ok(r.content.includes("- [x] [Steam] Old task #game-launch <!-- glt-id:deadline-7 --> my note"), r.content);
  assert.ok(r.content.includes("<!-- gsd-id:deadline-8 -->"));
  assert.equal(r.content.match(/deadline-7/g)?.length, 1);
  assert.equal(r.added, 1);
  assert.deepEqual(diffToggles(checkboxStates(legacy), checkboxStates(r.content)), [{ taskId: "deadline-7", isDone: true }]);
}

// Steam projects: platform=steam metadata tags, the store summary callout, and no change to Roblox / legacy notes.
{
  const steamTask = (item: string, over: Partial<GltTask> = {}) =>
    t(`steam-4-${item}`, { type: "checklist", platform: "Steam", platformKey: "steam", title: "Capsule art at Steam specs", dueDate: null, notes: "Header 920×430", ...over });
  const r = upsertTasks(null, [steamTask("capsule-specs"), t("deadline-1")], "#game-launch", "Ember Tactics");
  assert.ok(r.content.includes("- [ ] [Steam] Capsule art at Steam specs #game-launch <!-- gsd:id=steam-4-capsule-specs platform=steam -->"), r.content);
  assert.ok(r.content.includes("    - Header 920×430"));
  assert.ok(r.content.includes("<!-- gsd-id:deadline-1 -->"), "non-platform tasks keep the plain tag");
  const parsed = parseManaged(r.content);
  assert.deepEqual(parsed.map((m) => [m.taskId, m.idTag, linePlatform(m)]), [
    ["steam-4-capsule-specs", "meta", "steam"],
    ["deadline-1", "gsd", null],
  ]);
  // Ticking a Steam line is a toggle like any other; extra metadata pairs and trailing text survive a rewrite.
  const ticked = r.content.replace("- [ ] [Steam] Capsule", "- [x] [Steam] Capsule").replace("platform=steam -->", "platform=steam owner=art --> my note");
  assert.deepEqual(diffToggles(checkboxStates(r.content), checkboxStates(ticked)), [{ taskId: "steam-4-capsule-specs", isDone: true }]);
  const again = upsertTasks(ticked, [steamTask("capsule-specs", { isDone: true }), t("deadline-1")], "#game-launch", "Ember Tactics");
  assert.ok(again.content.includes("<!-- gsd:id=steam-4-capsule-specs platform=steam owner=art --> my note"), again.content);
  assert.equal(again.added, 0);
  assert.equal(again.content.match(/steam-4-capsule-specs/g)?.length, 1);
  // A Steam line pasted from GameShipDeck ("Copy Steam Launch Checklist") is managed without the plugin having written it.
  const pasted = "- [x] [Steam] Demo trailer cut #game-launch <!-- gsd:id=steam-4-demo-trailer platform=steam -->\n";
  assert.ok(isManagedNote(pasted));
  assert.deepEqual([...checkboxStates(pasted)], [["steam-4-demo-trailer", true]]);

  const summary: SteamSummary = {
    gameId: 4,
    gameTitle: "Ember Tactics",
    gameSlug: "ember-tactics",
    appId: "3123450",
    buildBranch: "demo",
    topTags: ["Tactical", "Strategy", "Roguelite", "Pixel Graphics", "Fantasy", "Indie"],
    snapshot: { id: 3, label: "v0.4 Next Fest", date: "2026-12-05" },
    lift: {
      wishlistVelocity: { before: 7.3, after: 14.9, liftPct: 103.8 },
      ctr: { before: 2.39, after: 3.19, liftPct: 33.6, points: 0.8 },
      conversion: { before: 9.02, after: 9.74, liftPct: 8 },
      days: { before: 7, after: 7 },
    },
    targetPath: null,
  };
  const block = steamSummaryBlock(summary);
  assert.ok(block.startsWith(STEAM_START) && block.endsWith(STEAM_END));
  assert.ok(block.includes("- **App ID:** 3123450 · [Store](https://store.steampowered.com/app/3123450) · [Steamworks](https://partner.steamgames.com/apps/landing/3123450) · [SteamDB](https://steamdb.info/app/3123450)"));
  assert.ok(block.includes("- **Build branch:** demo"));
  assert.ok(block.includes("1. Tactical · 2. Strategy · 3. Roguelite · 4. Pixel Graphics · 5. Fantasy") && !block.includes("Indie"));
  assert.ok(block.includes("> [!gsd-steam] Latest snapshot: v0.4 Next Fest (2026-12-05)"));
  assert.ok(block.includes("> - Wishlist Velocity Lift: **+103.8%**"));
  assert.ok(block.includes("> - CTR Lift: **+33.6%** (2.39% → 3.19%)"));
  assert.ok(block.includes("> - Net Wishlists / day: 7.3 → 14.9"));
  assert.ok(block.includes("> - Wishlist Conversion: 9.02% → 9.74%"));
  assert.ok(!/roblox|robux/i.test(block));

  // Inserted once after the H1, replaced in place on the next sync, tasks untouched.
  const withSummary = upsertSteamSummary(r.content, summary);
  const lines = withSummary.split("\n");
  assert.equal(lines.indexOf(STEAM_START), lines.indexOf("# Launch & Storefront Tasks") + 2);
  assert.ok(lines.indexOf(STEAM_START) < lines.findIndex((l) => l.includes("steam-4-capsule-specs")));
  const updated = upsertSteamSummary(withSummary, { ...summary, buildBranch: "default", lift: { ...summary.lift!, ctr: { ...summary.lift!.ctr, liftPct: -5 } } });
  assert.equal(updated.match(/gsd:steam-summary:start/g)?.length, 1);
  assert.ok(updated.includes("- **Build branch:** default") && updated.includes("CTR Lift: **−5.0%**"));
  assert.deepEqual([...checkboxStates(updated)], [...checkboxStates(r.content)]);
  // No snapshot yet: a plain callout, no numbers.
  assert.ok(steamSummaryBlock({ ...summary, snapshot: null, lift: null }).includes("> [!gsd-steam] No Steam snapshot yet"));
  // CRLF notes stay CRLF.
  const crlfSteam = upsertSteamSummary(r.content.replace(/\n/g, "\r\n"), summary);
  assert.ok(!/[^\r]\n/.test(crlfSteam), "all line endings are CRLF");

  // Roblox and legacy notes: no summary, glt-id kept, bytes unchanged.
  const roblox = upsertTasks(null, [t("deadline-20", { platform: "Roblox", title: "Content update cutoff" })], "#game-launch", "Obby");
  assert.equal(upsertSteamSummary(roblox.content, null), roblox.content);
  assert.ok(!roblox.content.includes("gsd:id=") && !roblox.content.includes("platform=steam"));
  const legacy = "- [ ] [Roblox] Old #game-launch <!-- glt-id:deadline-30 -->\n";
  assert.equal(upsertTasks(legacy, [t("deadline-30", { platform: "Roblox", title: "Old", dueDate: null })], "#game-launch", "Obby").content, legacy);
}

console.log("steam tests passed");

// Steam launch pipeline: 9 step tasks under "### Stage N" headings, new lines land in their stage, ticks sync, user
// writing and non-stage tasks stay put.
{
  const STAGES = [
    ["Stage 1: Account & Steamworks", ["account", "tax-interview", "app-id"]],
    ["Stage 2: Store Page & Review", ["store-assets", "store-review", "build-review"]],
    ["Stage 3: Pre-Launch & Marketing", ["demo-trailer", "next-fest-freeze"]],
    ["Stage 4: Release", ["release-1-0"]],
  ] as const;
  const step = (section: string, id: string, over: Partial<GltTask> = {}) =>
    t(`steam-4-${id}`, { type: "checklist", platform: "Steam", platformKey: "steam", section, sectionGroup: "Steam launch pipeline", title: `Step ${id}`, dueDate: null, notes: null, ...over });
  const all = (done: string[] = []) => STAGES.flatMap(([sec, ids]) => ids.map((id) => step(sec, id, { isDone: done.includes(id) })));
  const r = upsertTasks(null, [t("deadline-1"), ...all(["app-id"])], "#game-launch", "Ember");
  const lines = r.content.split("\n");
  assert.equal(r.added, 10);
  assert.equal(lines.filter((l) => l === "## Steam launch pipeline").length, 1);
  const at = (needle: string) => lines.findIndex((l) => l.includes(needle));
  STAGES.forEach(([sec, ids], i) => {
    const h = lines.indexOf(`### ${sec}`);
    assert.ok(h > at("deadline-1"), `${sec} after the deadline`);
    if (i) assert.ok(h > lines.indexOf(`### ${STAGES[i - 1][0]}`), "stages in order");
    for (const id of ids) assert.ok(at(`steam-4-${id} `) > h && (i === 3 || at(`steam-4-${id} `) < lines.indexOf(`### ${STAGES[i + 1][0]}`)), `${id} under ${sec}`);
  });
  assert.ok(lines[at("steam-4-app-id ")].startsWith("- [x]"));
  assert.equal(parseManaged(r.content).length, 10);

  // User notes inside a stage, ticks, and an idempotent re-sync.
  const edited = r.content
    .replace("### Stage 2: Store Page & Review\n", "### Stage 2: Store Page & Review\nMy capsule notes stay here.\n")
    .replace(/- \[ \] \[Steam\] Step store-assets/, "- [x] [Steam] Step store-assets");
  assert.deepEqual(diffToggles(checkboxStates(r.content), checkboxStates(edited)), [{ taskId: "steam-4-store-assets", isDone: true }]);
  const again = upsertTasks(edited, [t("deadline-1"), ...all(["app-id", "store-assets"])], "#game-launch", "Ember");
  assert.equal(again.content, edited);
  assert.ok(again.content.includes("My capsule notes stay here."));

  // A step the note doesn't have yet goes under its existing stage heading, not at the end; a new deadline goes with
  // the other deadlines, not under Stage 4.
  const missing = r.content.replace(/- \[ \] \[Steam\] Step build-review[^\n]*\n/, "");
  const back = upsertTasks(missing, [t("deadline-1"), t("deadline-2", { title: "Store review cutoff" }), ...all(["app-id"])], "#game-launch", "Ember");
  const bl = back.content.split("\n");
  const idx = (n: string) => bl.findIndex((l) => l.includes(n));
  assert.ok(idx("steam-4-build-review ") > idx("steam-4-store-review ") && idx("steam-4-build-review ") < bl.indexOf("### Stage 3: Pre-Launch & Marketing"));
  assert.equal(idx("deadline-2"), idx("deadline-1") + 1);
  assert.equal(back.added, 2);

  // Pasted from "Copy Steam Launch Checklist" (headings + lines already there): nothing duplicated.
  const pasted = "# Ember: Steam launch\n\n## Steam launch pipeline\n\n### Stage 4: Release\n\n- [ ] [Steam] Step release-1-0 #game-launch <!-- gsd:id=steam-4-release-1-0 platform=steam -->\n";
  const merged = upsertTasks(pasted, [step("Stage 4: Release", "release-1-0")], "#game-launch", "Ember");
  assert.equal(merged.content, pasted);

  // Pipeline progress in the Steam callout header; older servers (no pipeline) keep the old header.
  const base: SteamSummary = { gameId: 4, gameTitle: "Ember", gameSlug: "ember", appId: "480", buildBranch: null, topTags: [], snapshot: null, lift: null, targetPath: null };
  const withPipe = steamSummaryBlock({ ...base, pipeline: { currentStage: 3, stages: 4, done: 6, total: 9 } });
  assert.ok(withPipe.includes("> [!gsd-steam] Steam Pipeline: Stage 3 of 4 (6/9 completed)\n> No Steam snapshot yet"));
  assert.equal(withPipe.match(/\[!gsd-steam\]/g)?.length, 1);
  assert.ok(steamSummaryBlock(base).includes("> [!gsd-steam] No Steam snapshot yet"));
}

console.log("steam pipeline tests passed");
