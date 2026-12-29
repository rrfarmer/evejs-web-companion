import assert from "node:assert/strict";
import test from "node:test";
import { agentInAddressBook, agentMenu } from "./agentMenu.ts";

function roster(options: { inBook?: boolean | null; stationID?: number | null; waypoint?: boolean } = {}) {
  const invoked: unknown[] = [];
  const rows = agentMenu({
    agentID: 83, currentStation: 6, stationID: 6, inBook: false, waypoint: false, ...options,
    word: (_, fallback) => fallback,
    talk: () => invoked.push("talk"),
    show: () => invoked.push("info"),
    flow: {
      deleteContacts: async ids => { invoked.push(["delete", ids]); },
      addAgentToAddressBook: async id => { invoked.push(["add", id]); },
      setDestination: id => invoked.push(["route", id]),
      addWaypoint: id => invoked.push(["add stop", id]),
      clearWaypoints: id => invoked.push(["remove stop", id]),
    },
  });
  return { invoked, labels: rows.map(row => row?.label), run: () => rows.forEach(row => row?.run?.()) };
}

test("a station agent offers a conversation and a single contact action without routing home", () => {
  const menu = roster();
  assert.deepEqual(menu.labels, ["Show Info", "Start Conversation", "Add to Address Book", undefined, "Add Waypoint"]);
  assert.deepEqual(menu.invoked, []);
  menu.run();
  assert.deepEqual(menu.invoked, ["info", "talk", ["add", 83], ["add stop", 6]]);
});

test("a remote agent uses the agent ID for contacts and the station ID for navigation", () => {
  const menu = roster({ stationID: 12, inBook: true, waypoint: true });
  menu.run();
  assert.deepEqual(menu.invoked, ["info", "talk", ["delete", [83]], ["route", 12], ["remove stop", 12]]);
});

test("a missing agent address or failed pilot read still allows Show Info and Start Conversation", async () => {
  const inBook = await agentInAddressBook({ addressBook: async () => { throw new Error("unavailable"); } }, 83);
  assert.equal(inBook, null);
  const menu = roster({ stationID: null, inBook });
  assert.deepEqual(menu.labels, ["Show Info", "Start Conversation"]);
});

test("the agent section of the pilot's address book determines membership", async () => {
  const flow = { addressBook: async () => ({
    contacts: [], blocked: [], labels: [], agents: [{ agentID: 83, name: "Representative" }],
  }) };
  assert.equal(await agentInAddressBook(flow, 83), true);
  assert.equal(await agentInAddressBook(flow, 84), false);
});
