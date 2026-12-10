"""Read installed expedition transmission IDs and successive native Journal notices."""
import blue
import localization
from eve.client.script.parklife.transmissionMgr import Telecom, suppress_transmission_setting
from eve.common.script.sys.rowset import Rowset
from evedungeons.client.data import GetDungeon
from utillib import KeyVal


def observe():
    if not session.stationid:
        raise RuntimeError('Expected a docked pilot')
    journal = sm.GetService('journal')
    live = journal.GetEscalations(1)
    previous = journal.escalationRowset
    suppression = suppress_transmission_setting.get()
    template = GetDungeon(10977)
    instance = 7014980
    ids = [721438, 721441, 721444, 721447, 721455, 721459, 721460, 721462, 721464, 721466, 722467]
    localized = [localization.GetByMessageID(message_id) for message_id in ids]
    expiry = blue.os.GetWallclockTime() + 8 * 36000000000L
    columns = list(live.header)
    for column in ('solarSystemID', 'pathStep'):
        if column not in columns:
            columns.append(column)
    steps = []
    first = None
    try:
        suppress_transmission_setting.set(False)
        for system, body_id in [(30000144, 722467), (30002187, 713716)]:
            position = KeyVal(instanceID=instance, destDungeonID=10977, solarSystemID=system)
            destination = KeyVal(dungeonID=10977, dungeonNameID=template.dungeonNameID)
            fields = dict(instanceID=instance, dungeon=position, srcDungeon=None, destDungeon=destination,
                          journalEntryTemplateID=body_id, expiryTime=expiry, solarSystemID=system, pathStep=0)
            journal.escalationRowset = Rowset(columns, [[fields.get(column) for column in columns]])
            journal.OnEscalatingPathMessage(instance)
            for _ in xrange(80):
                popup = Telecom.GetIfOpen()
                if popup and popup.label.text == localization.GetByMessageID(body_id):
                    break
                blue.pyos.synchro.SleepWallclock(50)
            else:
                raise RuntimeError('Expected the native authored expedition notice')
            steps.append(dict(system=system, bodyID=body_id, text=unicode(popup.label.text),
                              title=unicode(popup.sr.header.text), travelSystem=popup.sr.solarSystemID,
                              reused=popup is first))
            first = popup
        return dict(station=session.stationid, liveRows=len(live), instance=instance, ids=ids,
                    duplicateText=len(set(localized)) == 1, dungeonID=template.dungeonID,
                    nameID=template.dungeonNameID, steps=steps)
    finally:
        Telecom.CloseIfOpen()
        suppress_transmission_setting.set(suppression)
        journal.escalationRowset = previous


result = observe()
