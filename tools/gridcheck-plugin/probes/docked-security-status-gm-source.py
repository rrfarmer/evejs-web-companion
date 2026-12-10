"""Separate the available GM modification producer from the native rollback event ID."""

import blue
from carbon.common.script.sys.serviceConst import ROLE_ADMIN, ROLE_GMH, ROLE_GML
from carbonui.uicore import uicore
from eve.client.script.ui.shared.neocom import charsheet
from eve.client.script.ui.shared.neocom.characterSheetWindow import CharacterSheetWindow
from eve.common.script.mgt import appLogConst as log_const


def measure():
    if session.charid != 140000003 or session.stationid != 60012607:
        raise RuntimeError('Start on the disposable Arnon Security Status fixture')
    gm = bool(session.role & (ROLE_GML | ROLE_GMH | ROLE_ADMIN))
    if not gm:
        raise RuntimeError('The fixture does not have its expected GM role')

    crimewatch = sm.GetService('crimewatchSvc')
    slash = sm.GetService('slash')
    slash.FetchRemoteCommandList()
    commands = list(slash.remoteCommandList or [])
    relevant = [name for name in commands if 'secstatus' in name.lower() or 'rollback' in name.lower()]
    modification_id = log_const.eventSecStatusGmModification
    rollback_id = log_const.eventSecStatusGmRollback
    if 'secstatus' not in commands:
        raise RuntimeError('The fixture did not advertise its existing security status command')

    def history():
        return [dict(event=row.eventTypeID, eventDate=str(row.eventDate), modification=row.modification,
                     newValue=row.newValue) for row in crimewatch.GetSecurityStatusTransactions()]

    before = history()
    if not any(row['event'] == log_const.eventSecStatusIllegalAggression for row in before):
        raise RuntimeError('The fixture is missing the prior aggression history')
    target = -1.75 if not before or before[0]['newValue'] != -1.75 else -1.5
    change = '/secstatus %.2f' % target
    reply = slash.SlashCmd(change)
    after = history()
    if (len(after) != len(before) + 1 or after[1:] != before or
            after[0]['event'] != modification_id or after[0]['newValue'] != target):
        raise RuntimeError('The existing GM command did not append its expected modification event')
    slash.SlashCmd(change)
    repeated = history()
    if repeated != after:
        raise RuntimeError('An unchanged security status appended a duplicate row')

    opening = CharacterSheetWindow.GetIfOpen()
    if not opening:
        uicore.cmd.OpenCharactersheet()
    window = CharacterSheetWindow.GetIfOpen()
    try:
        window._StartLoadingPanel(charsheet.PANEL_SECURITYSTATUS, autoExpand=True)
        for _ in range(60):
            panel = getattr(getattr(window, 'interactionsPanel', None), 'securityStatusPanel', None)
            if panel and panel.scroll.GetNodes():
                break
            blue.pyos.synchro.SleepWallclock(150)
        else:
            raise RuntimeError('The live Security Status panel did not load')
        panel.LoadPanel()
        rows = [dict(text=node.text, hint=node.hint, details=node.details) for node in panel.scroll.GetNodes()]
    finally:
        if not opening:
            window.Close()

    return dict(pilot=session.charid, station=session.stationid, gm=gm, commands=len(commands), relevant=relevant,
                modificationID=modification_id, rollbackID=rollback_id, target=target, reply=str(reply),
                before=before, after=after, repeated=repeated, rows=rows)


result = measure()
