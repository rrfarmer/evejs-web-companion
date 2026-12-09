"""Read a fresh, server-authored aggression line in the native docked Character Sheet."""
import blue
from eve.client.script.ui.shared.neocom.characterSheetWindow import CharacterSheetWindow
from localization import GetByLabel


def measure():
    if session.charid != 140000003 or session.stationid != 60012607:
        raise RuntimeError('Expected the docked staged attacker')
    history = sm.GetService('crimewatchSvc').GetSecurityStatusTransactions()
    event = next(row for row in history if row.eventTypeID == 379 and row.otherOwnerID == 140000001)
    CharacterSheetWindow.OpenSecurityStatus()
    for _ in range(45):
        wnd = CharacterSheetWindow.GetIfOpen()
        parent = wnd and getattr(wnd, 'interactionsPanel', None)
        panel = parent and getattr(parent, 'securityStatusPanel', None)
        if panel and panel.scroll.GetNodes():
            break
        blue.pyos.synchro.SleepWallclock(120)
    else:
        raise RuntimeError('Native Security Status panel did not load the staged history')
    try:
        expected = GetByLabel('UI/Generic/FormatStandingTransactions/subjectCombatAgression')
        nodes = panel.scroll.GetNodes()
        row = next(node for node in nodes if expected in node.text)
        return dict(pilot=session.charid, station=session.stationid, subject=expected, text=row.text,
                    hint=row.hint, details=row.details, order=[node.text for node in nodes],
                    event=dict(kind=event.eventTypeID, date=str(event.eventDate), value=event.newValue,
                               change=event.modification, peer=event.otherOwnerID, ship=event.otherTypeID,
                               location=event.locationID))
    finally:
        wnd.Close()


result = measure()
