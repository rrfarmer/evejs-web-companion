"""Measure primary escalation actions and route states in the docked Agency."""
import blue
from carbonui.primitives.container import Container
from eve.client.script.ui.shared.agencyNew.contentGroups import contentGroupProvider
from eve.client.script.ui.shared.agencyNew.contentProviders.contentProviderEscalations import ContentProviderEscalations
from eve.client.script.ui.shared.agencyNew.ui.contentPages.contentPageEscalations import ContentPageEscalations
from evedungeons.client.data import GetDungeon
from utillib import KeyVal


def observe():
    if not session.stationid:
        raise RuntimeError('Expected a docked pilot')
    live = len(sm.GetService('journal').GetEscalations(1))
    group = contentGroupProvider.GetContentGroup(45)
    saved_id = group.lastSelectedID
    provider = ContentProviderEscalations.__new__(ContentProviderEscalations)
    jita, perimeter = session.solarsystemid2, 30000144
    expiry = blue.os.GetWallclockTime() + 36300000000L

    def piece(instance, system, dungeon_id):
        dungeon = GetDungeon(dungeon_id)
        row = KeyVal(dungeon=KeyVal(instanceID=instance, solarSystemID=system, destDungeonID=dungeon_id),
                     destDungeon=KeyVal(dungeonID=dungeon_id, dungeonNameID=dungeon.dungeonNameID,
                                        difficulty=4, factionID=500016), expiryTime=expiry + (36000000000L if dungeon_id == 2413 else 0))
        return provider.ConstructEscalationContentPiece(row)

    near = provider.AppendEscalationSystemContentPiece(jita, [piece(7014992, jita, 10977)])
    farther = provider.AppendEscalationSystemContentPiece(perimeter, [piece(7014993, perimeter, 10977),
                                                                     piece(7014994, perimeter, 2413)])
    cards = [near, farther]
    root = Container(parent=uicore.layer.main, width=1030, height=470)
    states = []
    starmap = sm.StartService('starmap')
    prior_waypoints = starmap.GetWaypoints
    held = []
    try:
        group.lastSelectedID = None
        group.GetContentPieces = lambda: cards
        starmap.GetWaypoints = lambda: held
        page = ContentPageEscalations(parent=root, contentGroup=group)

        def record(step):
            button = page.infoContainer.primaryActionButton
            controller = button.controller
            state = controller.GetButtonState()
            button.UpdateState(state)
            icon = button.texturePath
            size = button._get_icon_size()
            if hasattr(icon, 'resolve'):
                icon = icon.resolve(size)
            states.append(dict(step=step, state=state, label=unicode(button.label),
                               enabled=button.IsEnabled(), hint=unicode(button.hint or ''),
                               icon=unicode(icon or ''), size=size,
                               destination=controller.GetDestinationID(),
                               instance=controller.GetItemID()))

        record('local')
        page.SelectCard(page.cards[1])
        record('remote')
        held[:] = [perimeter]
        record('destination')
        page.infoContainer.scrollEntries[1].OnClick()
        record('second-site')
        held[:] = [perimeter, jita]
        record('earlier-waypoint')
        return dict(station=session.stationid, liveRows=live, states=states)
    finally:
        starmap.GetWaypoints = prior_waypoints
        root.Close()
        del group.GetContentPieces
        group.lastSelectedID = saved_id


result = observe()
