"""Read the location menus from Agency escalation system cards and site rows."""
import gametime
from eve.client.script.ui.shared.agencyNew.contentProviders.contentProviderEscalations import ContentProviderEscalations
from utillib import KeyVal


def labels(entries):
    result = []
    for entry in entries:
        if not entry:
            continue
        label = entry[0] if isinstance(entry, (list, tuple)) else entry
        if hasattr(label, 'GetLabelPath'):
            label = label.GetLabelPath()
        else:
            label = getattr(label, 'labelPath', label)
        result.append(unicode(label))
    return result


def observe():
    if not session.stationid:
        raise RuntimeError('Expected a docked pilot')
    provider = ContentProviderEscalations()
    try:
        samples = []
        for index, system in enumerate((session.solarsystemid2, 30000144)):
            instance = 7014940 + index
            row = KeyVal(dungeon=KeyVal(instanceID=instance, solarSystemID=system),
                         destDungeon=KeyVal(dungeonID=10977, dungeonNameID=713713, difficulty=4, factionID=500016),
                         expiryTime=gametime.GetWallclockTime() + 600000000)
            site = provider.ConstructEscalationContentPiece(row)
            card = provider.AppendEscalationSystemContentPiece(system, [site])
            samples.append(dict(system=system, instance=instance, card=labels(card.GetMenu()), site=labels(site.GetMenu())))
        return dict(station=session.stationid, samples=samples, live=len(sm.GetService('journal').GetEscalations()))
    finally:
        sm.UnregisterNotify(provider)


result = observe()
