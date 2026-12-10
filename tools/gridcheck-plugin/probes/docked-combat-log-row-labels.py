"""Measure full-width Combat Log labels for a kill and a loss."""
import blue
from carbonui.uicore import uicore
from eve.client.script.ui.shared.neocom import charsheet
from eve.client.script.ui.shared.neocom.charsheet.charSheetUtil import GetCombatEntries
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


fixtures = [report(99021, peer, pilot, 670, 484), report(99022, pilot, peer, 587, 484)]
original = CharacterSheetWindow.GetIfOpen()
saved = settings.user.ui.Get('charsheet_condensedcombatlog', 0)
rows = []
try:
    window = original or uicore.cmd.OpenCharactersheet() or CharacterSheetWindow.GetIfOpen()
    window = CharacterSheetWindow.GetIfOpen()
    window._StartLoadingPanel(charsheet.PANEL_STANDINGS, autoExpand=True)
    blue.synchro.SleepWallclock(650)
    window.interactionsPanel.LoadSubPanel(charsheet.PANEL_COMBATLOG)
    panel = window.interactionsPanel.combatLogPanel
    settings.user.ui.Set('charsheet_condensedcombatlog', 0)
    for index, mail in enumerate(fixtures):
        mode = 'kills' if index == 0 else 'losses'
        panel.ShowKillsEx([mail], panel.ShowCombatKills if index == 0 else panel.ShowCombatLosses, mode, 0)
        for _ in xrange(80):
            nodes = panel.scroll.GetNodes()
            entry = next((node.panel for node in nodes if getattr(node, 'panel', None)
                          and getattr(node, 'mail', None) is mail), None)
            if entry is not None:
                break
            blue.synchro.SleepWallclock(50)
        else:
            raise RuntimeError('Combat Log row did not render')
        rows.append(dict(killID=mail.killID, mode=mode, height=entry.height,
                         labels=[label.text for label in entry.sr.middlebox.children if label.text]))
    settings.user.ui.Set('charsheet_condensedcombatlog', 1)
    compact, headers = GetCombatEntries([fixtures[1]])
    compact_labels = compact[0].label.split('<t>')
finally:
    settings.user.ui.Set('charsheet_condensedcombatlog', saved)
    if not original and CharacterSheetWindow.GetIfOpen():
        CharacterSheetWindow.GetIfOpen().Close()
result = dict(station=session.stationid, system=system_id, pilot=pilot, peer=peer, age=age, rows=rows, compact=compact_labels)
