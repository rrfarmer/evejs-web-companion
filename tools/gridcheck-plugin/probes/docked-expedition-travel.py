"""Measure the docked fleet commander's remote expedition action and refusal."""
import blue
from eve.client.script.parklife.transmissionMgr import Telecom
from utillib import KeyVal

if session.stationid != 60012607 or session.charid != 140000003 or session.fleetid:
    raise RuntimeError('Expected the disposable solo Arnon observer')


def wait_for(predicate, message):
    for attempt in xrange(100):
        value = predicate()
        if value:
            return value
        blue.synchro.SleepWallclock(150)
    raise RuntimeError(message)


journal = sm.GetService('journal')
rows = journal.GetEscalations(1)
entry = next(row for row in rows if row.dungeon.solarSystemID == 30000142)
fleet = sm.GetService('fleet')
starmap = sm.GetService('starmap')


def transmission():
    Telecom.CloseIfOpen()
    # The wire row nests the destination under dungeon. Telecom's action reads the flattened field.
    displayed = KeyVal(instanceID=entry.instanceID, solarSystemID=entry.dungeon.solarSystemID,
                       dungeon=entry.dungeon, destDungeon=entry.destDungeon, srcDungeon=entry.srcDungeon,
                       journalEntryTemplateID=entry.journalEntryTemplateID)
    journal.PopupDungeonDescription(KeyVal(rec=displayed))
    return wait_for(Telecom.GetIfOpen, 'No expedition transmission')


try:
    journal.OnEscalatingPathMessage(entry.instanceID)
    wire_window = wait_for(Telecom.GetIfOpen, 'No wire-row transmission')
    wire_button = wire_window.sr.bottom.FindChild('ok_dialog_button').label
    window = transmission()
    solo_button = window.sr.bottom.FindChild('ok_dialog_button').label
    fleet.CreateFleet()
    wait_for(lambda: session.fleetid and fleet.IsCommanderOrBoss(), 'Fleet commander state unavailable')
    window = transmission()
    commander_button = window.sr.bottom.FindChild('ok_dialog_button').label
    before = list(starmap.GetWaypoints())
    refusal = None
    try:
        window.SetFleetDestination()
    except UserError as error:
        refusal = error.msg
    after = list(starmap.GetWaypoints())
    retained = Telecom.GetIfOpen() is window
finally:
    Telecom.CloseIfOpen()
    if session.fleetid:
        fleet.LeaveFleet()

result = dict(station=session.stationid, pilot=session.charid, destination=30000142, solo=solo_button,
              commander=commander_button, refusal=refusal, before=before, after=after, retained=retained,
              wireButton=wire_button)
