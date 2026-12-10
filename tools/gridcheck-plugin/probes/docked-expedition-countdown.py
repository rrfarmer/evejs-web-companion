"""Observe native countdown formatting and the Agency provider's expiry boundary."""
import blue
import gametime
from eve.client.script.ui.shared.agencyNew.contentProviders.contentProviderEscalations import ContentProviderEscalations
from utillib import KeyVal


def observe():
    if not session.stationid:
        raise RuntimeError('Expected a docked pilot')
    journal = sm.GetService('journal')
    now = gametime.GetWallclockTime()
    instance = 7014938
    system = session.solarsystemid2
    def row(id_value, expiry):
        return KeyVal(dungeon=KeyVal(instanceID=id_value, solarSystemID=system),
                      destDungeon=KeyVal(dungeonID=10977, dungeonNameID=713713, difficulty=4, factionID=500016),
                      expiryTime=expiry)
    active = row(instance, now + 9000000)
    later = row(instance + 1, now + 600000000)
    provider = ContentProviderEscalations()
    journal.GetEscalations = lambda *args: [active, later]
    try:
        before = provider.GetEscalationContentPieces()
        duration = provider.ConstructEscalationContentPiece(later)
        formats = []
        for remaining in (2500000, 31250000, 611250000):
            duration.GetTimeRemaining = lambda: remaining
            formats.append(unicode(duration.GetExpiryTimeShort()))
        blue.pyos.synchro.SleepWallclock(1150)
        after = provider.GetEscalationContentPieces()
        expired = provider.ConstructEscalationContentPiece(active)
        return dict(station=session.stationid, system=system, before=[site.itemID for site in before],
                    after=[site.itemID for site in after], short=formats,
                    expired=expired.IsExpired(), disabled=unicode(expired.GetPrimaryActionDisabledHint()))
    finally:
        del journal.GetEscalations
        sm.UnregisterNotify(provider)


result = observe()
