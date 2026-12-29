import assert from "node:assert/strict";
import test from "node:test";
import { get } from "svelte/store";
import { achievementLink, ACHIEVEMENT_LINKS, parseAchievementLink } from "./achievementLinks.ts";
import { achievementRequest } from "../ui/achievementRequests.ts";
import { linkFollowerOf, startLinkDrag } from "../ui/linkFollowers.ts";
import { LINK_DRAG_TYPE } from "./skillPlanLink.ts";
import { achievementGoal, HIDDEN_ACHIEVEMENT_GOAL } from "../ui/achievementTracking.ts";

const id = "01234567-89ab-cdef-9876-543210fedcba";
const flow = {
  followWebLink: () => assert.fail("an achievement cannot open the web"),
  followFittingLink: () => assert.fail("an achievement cannot open a fitting"),
};
const follow = (url: string) => linkFollowerOf(url, flow, null, key => key);

for (const kind of ["achievement", "category"] as const) {
  const scheme = kind === "category" ? "achievementCategory" : "achievement";
  test(`${kind} drag data round trips through the shared local link registry`, () => {
    const link = achievementLink(kind, id.toUpperCase(), "Cruisers & Frigates", "Check <b>{name}</b>")!;
    assert.equal(link.url, scheme + ":" + id);
    assert.equal(link.text, "Check Cruisers & Frigates");
    const data = new Map<string, string>();
    startLinkDrag({ dataTransfer: { setData: (type: string, value: string) => data.set(type, value) } } as unknown as DragEvent,
      link.url, link.text);
    const dragged = JSON.parse(data.get(LINK_DRAG_TYPE)!);
    assert.deepEqual(dragged, link);
    const follower = follow(dragged.url)!;
    assert.equal(follower.kind, scheme);
    assert.equal(follower.hint, ACHIEVEMENT_LINKS[kind].hint);
    assert.equal(get(achievementRequest), null);
    try {
      follower.follow();
      assert.deepEqual(get(achievementRequest), { kind, id });
    } finally {
      achievementRequest.set(null);
    }
  });
}

test("compact and mixed-case achievement UUIDs resolve to the catalogue spelling", () => {
  assert.deepEqual(parseAchievementLink("ACHIEVEMENTCATEGORY:" + id.toUpperCase().replaceAll("-", "")), { kind: "category", id });
  assert.equal(achievementLink("achievement", id, "First steps")?.text, "First steps");
});

test("a malformed destination remains plain text and cannot change the achievements panel", () => {
  for (const suffix of ["", "0", "//" + id, id + "/extra", id + "?offer", id + "#item", id + "\n", id + ":2", id.slice(0, -1), id.replace("b", "z")]) {
    assert.equal(achievementLink("category", suffix, "Bad"), null);
    for (const prefix of ["achievement:", "achievementCategory:"]) {
      assert.equal(parseAchievementLink(prefix + suffix), null);
      assert.equal(follow(prefix + suffix), null);
    }
  }
  assert.equal(parseAchievementLink("wrong:" + id), null);
  assert.equal(get(achievementRequest), null);
});

test("authored goals select the next milestone and format singular, grouped and completed amounts", () => {
  const milestones = [1, 5, 2500].map(target => ({ id: String(target), target, rewards: [] }));
  const row = { description: 2000000012, milestones, visibility: 0 };
  const templates = { "#2000000012": "Visit {amount} {system|systems}." };
  assert.equal(achievementGoal(row, undefined, templates), "Visit 1 system.");
  assert.equal(achievementGoal(row, { current: 1, completed: false }, templates), "Visit 5 systems.");
  assert.equal(achievementGoal(row, { current: 2500, completed: true }, templates), "Visit 2,500 systems.");
  const partial = { ...row, milestones: [{ id: "a", target: 1.5, rewards: [] }] };
  assert.equal(achievementGoal(partial, undefined, templates), "Visit 1.50 systems.");
});

test("uncompleted discoverable goals hide their descriptions in every panel", () => {
  const row = { description: 78, visibility: 1, milestones: [{ id: "a", target: 1, rewards: [] }] };
  const templates = { "#78": "Explore {amount} system.", [HIDDEN_ACHIEVEMENT_GOAL]: "Discover this one." };
  assert.equal(achievementGoal(row, undefined, templates), "Discover this one.");
  assert.equal(achievementGoal(row, { current: 0, completed: false }, templates), "Discover this one.");
  assert.equal(achievementGoal(row, { current: 1, completed: true }, templates), "Explore 1 system.");
});
