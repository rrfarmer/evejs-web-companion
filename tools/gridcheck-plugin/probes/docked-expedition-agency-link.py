"""Measure the path-step Agency link in the native expedition transmission."""
import re
import blue
import localization
from eve.client.script.parklife.transmissionMgr import Telecom, suppress_transmission_setting
from eve.client.script.ui.shared.agencyNew.ui.agencyWnd import AgencyWndNew
from eve.common.script.sys.rowset import Rowset
from evedungeons.client.data import GetDungeon
from evelink.client.handlers.local_service.handler import handle_local_service_link
from utillib import KeyVal

journal = sm.GetService('journal')
live = journal.GetEscalations(1)
previous = journal.escalationRowset
saved_suppression = suppress_transmission_setting.get()
existing_agency = AgencyWndNew.GetIfOpen()
instance = 7014932
dungeon = GetDungeon(10977)
destination = KeyVal(dungeonID=10977, dungeonNameID=dungeon.dungeonNameID)
position = KeyVal(instanceID=instance, destDungeonID=10977, solarSystemID=session.solarsystemid2)
expiry = blue.os.GetWallclockTime() + 36000000000L
body = GetDungeon(120).dungeonNameID
label = localization.GetByLabel('UI/Agency/OpenAgencyForDetails')
states = []
agency_group = None
try:
    suppress_transmission_setting.set(False)
    for step in (0, 1):
        Telecom.CloseIfOpen()
        journal.escalationRowset = Rowset(list(live.header)+['pathStep'],
            [[instance, position, None, destination, body, expiry, step]])
        journal.OnEscalatingPathMessage(instance)
        for _ in xrange(80):
            popup = Telecom.GetIfOpen()
            if popup:
                break
            blue.synchro.SleepWallclock(50)
        else:
            raise RuntimeError('Expected a native expedition transmission')
        message = popup.label.text
        match = re.search(r'<url=([^>]+)>', message)
        if match is None:
            match = re.search(r'<a href="([^"]+)">', message)
        link = match.group(1) if match else None
        states.append(dict(pathStep=step, message=message, url=link))
        if link:
            handle_local_service_link(link)
            for _ in xrange(80):
                agency = AgencyWndNew.GetIfOpen()
                group = getattr(agency, 'contentGroup', None)
                if group and group.contentGroupID == 45:
                    agency_group = group.contentGroupID
                    break
                blue.synchro.SleepWallclock(50)
            if agency_group is None:
                raise RuntimeError('Agency link did not open Escalations')
            retained = Telecom.GetIfOpen() is popup
finally:
    Telecom.CloseIfOpen()
    if existing_agency is None:
        AgencyWndNew.CloseIfOpen()
    suppress_transmission_setting.set(saved_suppression)
    journal.escalationRowset = previous
result = dict(station=session.stationid, baseColumns=list(live.header), instance=instance, label=label,
              states=states, agencyGroup=agency_group, transmissionRetained=retained)
