import assert from "node:assert/strict";
import { checkboxStates, diffToggles, isManagedNote, resolvePath, upsertTasks, type GltTask } from "../src/core.ts";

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
