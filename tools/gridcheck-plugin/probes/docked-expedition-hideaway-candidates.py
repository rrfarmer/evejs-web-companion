"""Read Guristas Hideaway variants and preview their candidate expedition notices."""
import blue
import localization
from eve.client.script.parklife.transmissionMgr import Telecom, suppress_transmission_setting
from eve.common.script.sys.rowset import Rowset
from evedungeons.client.data import GetDungeon
from utillib import KeyVal


def describe(dungeon_id):
    dungeon = GetDungeon(dungeon_id)
    return dict(dungeonID=dungeon_id, nameID=dungeon.dungeonNameID,
                name=localization.GetByMessageID(dungeon.dungeonNameID),
                descriptionID=getattr(dungeon, 'descriptionID', None),
                archetype=dungeon.archetypeID, rooms=len(dungeon.rooms))


def observe():
    if not session.stationid or Telecom.GetIfOpen():
        raise RuntimeError('Expected a docked pilot and a closed transmission')
    journal = sm.GetService('journal')
    live = journal.GetEscalations(1)
    previous = journal.escalationRowset
    suppressed = suppress_transmission_setting.get()
    destination = describe(2400)
    target_system = 30000144
    cases = []
    try:
        suppress_transmission_setting.set(False)
        for source_id, message_id in [(14211, 1046442), (14212, 1046450)]:
            source = describe(source_id)
            instance_id = 7015018 + len(cases)
            columns = list(live.header)
            if 'solarSystemID' not in columns:
                columns.append('solarSystemID')
            payload = dict(
                instanceID=instance_id, solarSystemID=target_system,
                dungeon=KeyVal(instanceID=instance_id, destDungeonID=2400, solarSystemID=target_system),
                srcDungeon=KeyVal(dungeonID=source_id, dungeonNameID=source['nameID']),
                destDungeon=KeyVal(dungeonID=2400, dungeonNameID=destination['nameID']),
                journalEntryTemplateID=message_id, expiryTime=blue.os.GetWallclockTime() + 36000000000L)
            journal.escalationRowset = Rowset(columns, [[payload.get(column) for column in columns]])
            journal.OnEscalatingPathMessage(instance_id)
            for _ in xrange(80):
                popup = Telecom.GetIfOpen()
                if popup:
                    break
                blue.synchro.SleepWallclock(50)
            else:
                raise RuntimeError('Candidate transmission did not open')
            cases.append(dict(source=source, messageID=message_id, title=unicode(popup.sr.header.text),
                              text=unicode(popup.label.text), travelSystem=popup.sr.solarSystemID))
            popup.Close()
    finally:
        Telecom.CloseIfOpen()
        journal.escalationRowset = previous
        suppress_transmission_setting.set(suppressed)
    return dict(station=session.stationid, liveRows=len(live), header=list(live.header), cases=cases,
                destination=destination, regularSignature=describe(98), olderSources=[describe(2134), describe(2154)])


result = observe()
