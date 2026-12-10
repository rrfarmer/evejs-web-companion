"""Measure system and site selection when the native Agency rebuilds Escalation cards."""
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
    expiry = blue.os.GetWallclockTime() + 36000000000L

    def piece(instance, system, dungeon_id):
        dungeon = GetDungeon(dungeon_id)
        row = KeyVal(dungeon=KeyVal(instanceID=instance, solarSystemID=system, destDungeonID=dungeon_id),
                     destDungeon=KeyVal(dungeonID=dungeon_id, dungeonNameID=dungeon.dungeonNameID,
                                        difficulty=4, factionID=500016), expiryTime=expiry)
        return provider.ConstructEscalationContentPiece(row)

    near = provider.AppendEscalationSystemContentPiece(jita, [piece(7014992, jita, 10977)])
    farther = provider.AppendEscalationSystemContentPiece(perimeter, [piece(7014993, perimeter, 10977),
                                                                     piece(7014994, perimeter, 2413)])
    cards = [near, farther]
    root = Container(parent=uicore.layer.main, width=1030, height=470)
    states = []
    try:
        group.lastSelectedID = None
        group.GetContentPieces = lambda: cards
        page = ContentPageEscalations(parent=root, contentGroup=group)

        def record(step):
            detail = page.infoContainer.clickedEntry
            states.append(dict(step=step, system=page.selectedCard.contentPiece.GetItemID(),
                               instance=detail.contentPiece.GetItemID()))

        record('initial')
        page.SelectCard(page.cards[1])
        page.infoContainer.scrollEntries[1].OnClick()
        record('manual-site')
        page.SelectCard(page.selectedCard)
        record('same-card')
        page.OnContentPiecesConstructed(group.contentGroupID)
        record('refresh')
        cards[:] = [near]
        page.OnContentPiecesConstructed(group.contentGroupID)
        record('removed-system')
        return dict(station=session.stationid, liveRows=live, states=states)
    finally:
        root.Close()
        del group.GetContentPieces
        group.lastSelectedID = saved_id


result = observe()
