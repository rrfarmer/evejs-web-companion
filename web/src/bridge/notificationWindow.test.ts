import assert from "node:assert/strict";
import test from "node:test";
import { notificationGroupOrder, unreadCountsByGroup, visibleNotificationGroup } from "./notificationWindow.ts";
import type { NotificationGroups } from "./notificationFormats.ts";

const groups: NotificationGroups = {
  unread: -1, bounties: 4,
  names: new Map([[2, "Ships"], [3, "<b>agents</b>"], [4, "Bounties"]]),
  typeGroup: new Map([[50, 4]]),
  deprecated: new Set(),
};
const label = (id: number) => groups.names.get(id)!;

test("server-hidden player bounties have no folder, including on saved selection or notification focus", () => {
  const order = notificationGroupOrder(groups, label, false);
  assert.deepEqual(order, [-1, 3, 2]);
  assert.equal(visibleNotificationGroup(order, 4, groups.unread), -1);
  assert.equal(visibleNotificationGroup(order, groups.typeGroup.get(50), groups.unread), -1);
  assert.equal(visibleNotificationGroup(order, null, groups.unread), -1);
  assert.equal(visibleNotificationGroup(order, 2, groups.unread), 2);
});

test("the office can return in localized order without mutating the group map or hiding past unread notices", () => {
  const order = notificationGroupOrder(groups, label, true);
  assert.deepEqual(order, [-1, 3, 4, 2]);
  assert.equal(visibleNotificationGroup(order, 4, groups.unread), 4);
  const counts = unreadCountsByGroup([{
    notificationID: 7, senderID: 5, receiverID: 6, processed: false, created: null, typeID: 50, data: null,
  }], groups);
  assert.equal(counts.get(groups.unread), 1);
  assert.equal(counts.get(groups.bounties), 1);
});
