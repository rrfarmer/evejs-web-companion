"""Observe native page state after an interrupted Combat Log history read."""
import blue
from carbonui.uicore import uicore
from eve.client.script.ui.shared.neocom import charsheet
from eve.client.script.ui.shared.neocom.characterSheetWindow import CharacterSheetWindow
from utillib import KeyVal

age = 3 * const.HOUR + 22 * const.MIN
now = blue.os.GetWallclockTime()
pilot = session.charid
peer = 140000001
system_id = session.solarsystemid2


def report(kill_id, victim, attacker, hull, weapon):
    return KeyVal(killID=kill_id, killTime=now-age, solarSystemID=system_id, moonID=None,
                  victimCharacterID=victim, victimCorporationID=None, victimAllianceID=None,
                  victimFactionID=None, victimShipTypeID=hull, victimDamageTaken=53,
                  finalCharacterID=attacker, finalCorporationID=None, finalAllianceID=None,
                  finalFactionID=None, finalShipTypeID=587, finalWeaponTypeID=weapon,
                  finalSecurityStatus=0, finalDamageDone=53,
                  killBlob='<attackers></attackers><items></items>')


from carbonui import uiconst

first = 99300
kills = [report(kill_id, peer, pilot, 670 if kill_id % 2 else 587, 484)
         for kill_id in xrange(first, first - 60, -1)]
losses = [report(99190 - index, pilot, peer, 587, 484) for index in xrange(3)]
original = CharacterSheetWindow.GetIfOpen()
saved = settings.user.ui.Get('charsheet_condensedcombatlog', 0)
saved_mode = settings.user.ui.Get('CombatLogCombo', 0)
info = sm.GetService('info')
read_kills = info.GetKillsRecentKills
read_losses = info.GetKillsRecentLosses
calls = []
states = []
fail_cursor = None


def read(rows, mode, count, cursor):
    calls.append([mode, count, cursor])
    if cursor is not None and cursor == fail_cursor:
        raise RuntimeError('Projected history interruption')
    return [row for row in rows if not cursor or row.killID < cursor][:count]


def capture(action):
    visible = [node.mail.killID for node in panel.scroll.GetNodes() if getattr(node, 'mail', None)]
    controls = {}
    for button, key in zip(panel.btnContainer.children, ('next', 'previous')):
        if button.state != uiconst.UI_HIDDEN:
            controls[key] = dict(cursor=button.OnClick[1], label=button.hint,
                                 align='left' if button.align == uiconst.CENTERLEFT else 'right',
                                 width=button.width, height=button.height)
    states.append(dict(action=action, page=panel.combatPageNum, filter=panel.killReportQuickFilter.GetValue(),
                       rows=visible, controls=controls))


def click(index):
    callback, cursor, movement = panel.btnContainer.children[index].OnClick
    callback(cursor, movement)


try:
    if original is None:
        uicore.cmd.OpenCharactersheet()
    window = CharacterSheetWindow.GetIfOpen()
    window._StartLoadingPanel(charsheet.PANEL_STANDINGS, autoExpand=True)
    blue.synchro.SleepWallclock(650)
    settings.user.ui.Set('CombatLogCombo', 0)
    settings.user.ui.Set('charsheet_condensedcombatlog', 0)
    info.GetKillsRecentKills = lambda count, cursor: read(kills, 'kills', count, cursor)
    info.GetKillsRecentLosses = lambda count, cursor: read(losses, 'losses', count, cursor)
    window.interactionsPanel.LoadSubPanel(charsheet.PANEL_COMBATLOG)
    panel = window.interactionsPanel.combatLogPanel
    if not hasattr(panel, 'prevKillIDs'):
        panel.ShowKills()
    capture('first')
    fail_cursor = panel.btnContainer.children[0].OnClick[1]
    try:
        click(0)
    except RuntimeError as error:
        if str(error) != 'Projected history interruption':
            raise
    capture('interrupted-next')
    fail_cursor = None
    click(0)
    capture('retried-next')
    fail_cursor = panel.btnContainer.children[1].OnClick[1]
    try:
        click(1)
    except RuntimeError as error:
        if str(error) != 'Projected history interruption':
            raise
    capture('interrupted-previous')
    fail_cursor = None
    click(1)
    capture('retried-previous')
finally:
    info.GetKillsRecentKills = read_kills
    info.GetKillsRecentLosses = read_losses
    settings.user.ui.Set('CombatLogCombo', saved_mode)
    settings.user.ui.Set('charsheet_condensedcombatlog', saved)
    if not original and CharacterSheetWindow.GetIfOpen():
        CharacterSheetWindow.GetIfOpen().Close()
result = dict(station=session.stationid, calls=calls, states=states)
