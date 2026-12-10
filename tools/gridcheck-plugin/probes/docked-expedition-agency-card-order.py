"""Measure native Agency escalation ordering with shared jump counts."""
import blue
from eve.client.script.ui.shared.agencyNew.contentProviders.contentProviderEscalations import ContentProviderEscalations
from evedungeons.client.data import GetDungeon
from utillib import KeyVal


def observe():
    if not session.stationid:
        raise RuntimeError('Expected a docked pilot')
    journal = sm.GetService('journal')
    live_rows = len(journal.GetEscalations(1))
    prior = journal.GetEscalations
    provider = ContentProviderEscalations.__new__(ContentProviderEscalations)
    dungeon_ids = (10977, 2413)
    expiry = blue.os.GetWallclockTime() + 36000000000L
    fixtures = [(7014998 + i, system, dungeon_ids[i % 2]) for i, system in
                enumerate((30000148, 30000144, 30000139, 30000145, 30000138,
                           30000142, 30000143, 30000137, 30000144))]
    ordered = []
    results = []
    provider.ExtendContentPieces = lambda pieces: ordered.extend(pieces)
    try:
        for sample in (fixtures, list(reversed(fixtures))):
            rows = []
            for instance, system, dungeon_id in sample:
                definition = GetDungeon(dungeon_id)
                rows.append(KeyVal(dungeon=KeyVal(instanceID=instance, solarSystemID=system,
                                                   destDungeonID=dungeon_id),
                                   destDungeon=KeyVal(dungeonID=dungeon_id, dungeonNameID=definition.dungeonNameID,
                                                      difficulty=4, factionID=500016), expiryTime=expiry))
            journal.GetEscalations = lambda *args: rows
            del ordered[:]
            provider._ConstructContentPieces()
            results.append([dict(system=piece.GetItemID(), jumps=piece.GetJumpsToSelfFromCurrentLocation(),
                                 instances=[site.GetItemID() for site in piece.GetSiteContentPieces()])
                            for piece in ordered])
    finally:
        journal.GetEscalations = prior
    return dict(station=session.stationid, liveRows=live_rows, results=results)


result = observe()
