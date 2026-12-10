"""Measure Combat Log row drag links through the native editor."""
import blue
from carbonui.uicore import uicore
from eve.client.script.ui.control.eveEditPlainText import EditPlainText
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


fixtures = [report(99111, peer, pilot, 670, 484), report(99112, None, pilot, 35832, 484)]
fixtures[1].victimCorporationID = 1000043
original = CharacterSheetWindow.GetIfOpen()
saved = settings.user.ui.Get('charsheet_condensedcombatlog', 0)
edit = None
rows = []
try:
    if original is None:
        uicore.cmd.OpenCharactersheet()
    window = CharacterSheetWindow.GetIfOpen()
    window._StartLoadingPanel(charsheet.PANEL_STANDINGS, autoExpand=True)
    blue.synchro.SleepWallclock(650)
    window.interactionsPanel.LoadSubPanel(charsheet.PANEL_COMBATLOG)
    panel = window.interactionsPanel.combatLogPanel
    edit = EditPlainText(parent=uicore.layer.main, width=400, height=100)
    links = []
    edit.AddLink = lambda text, url: links.append(dict(text=text, url=url))
    for condensed in (0, 1):
        settings.user.ui.Set('charsheet_condensedcombatlog', condensed)
        panel.ShowKillsEx(fixtures, panel.ShowCombatKills, 'kills', 0)
        for mail in fixtures:
            expected = 'listentry.KillMailCondensed' if condensed else 'listentry.KillMail'
            for _ in xrange(80):
                entry = next((node.panel for node in panel.scroll.GetNodes()
                              if getattr(node, 'panel', None) and getattr(node, 'mail', None) is mail
                              and node.panel.__guid__ == expected), None)
                if entry is not None:
                    break
                blue.synchro.SleepWallclock(50)
            else:
                raise RuntimeError('Combat Log row did not render')
            links[:] = []
            nodes = entry.GetDragData()
            edit.OnDropDataDelegate(None, nodes)
            rows.append(dict(killID=mail.killID, condensed=bool(condensed), guid=entry.__guid__,
                             dragCount=len(nodes), links=links[:]))
finally:
    if edit is not None:
        edit.Close()
    settings.user.ui.Set('charsheet_condensedcombatlog', saved)
    if not original and CharacterSheetWindow.GetIfOpen():
        CharacterSheetWindow.GetIfOpen().Close()
result = dict(station=session.stationid, killTime=str(fixtures[0].killTime), rows=rows)
