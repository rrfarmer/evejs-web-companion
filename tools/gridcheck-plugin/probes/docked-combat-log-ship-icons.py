"""Measure ship icon frames and meta-group overlays in the native Combat Log."""
import blue
import evetypes
from carbonui import uiconst
from carbonui.uicore import uicore
from eve.client.script.ui.shared.neocom import charsheet
from eve.client.script.ui.shared.neocom.characterSheetWindow import CharacterSheetWindow
from eve.client.script.ui.util import uix
from utillib import KeyVal

pilot = session.charid
peer = 140000001

def report(kill_id, victim, attacker, hull, weapon):
    return KeyVal(killID=kill_id, killTime=blue.os.GetWallclockTime() - 10000000L,
                  solarSystemID=session.solarsystemid2, moonID=None,
                  victimCharacterID=victim, victimCorporationID=None, victimAllianceID=None,
                  victimFactionID=None, victimShipTypeID=hull, victimDamageTaken=53,
                  finalCharacterID=attacker, finalCorporationID=None, finalAllianceID=None,
                  finalFactionID=None, finalShipTypeID=17932, finalWeaponTypeID=weapon,
                  finalSecurityStatus=0, finalDamageDone=53,
                  killBlob='<attackers></attackers><items></items>')

fixtures = [('kills', report(99401, peer, pilot, 587, 484)),
            ('kills', report(99402, peer, pilot, 17932, 484)),
            ('kills', report(99403, peer, pilot, None, 484)),
            ('losses', report(99404, pilot, peer, 11371, 484))]
original = CharacterSheetWindow.GetIfOpen()
saved = settings.user.ui.Get('charsheet_condensedcombatlog', 0)
rows = []
try:
    if original is None:
        uicore.cmd.OpenCharactersheet()
    window = CharacterSheetWindow.GetIfOpen()
    window._StartLoadingPanel(charsheet.PANEL_STANDINGS, autoExpand=True)
    blue.synchro.SleepWallclock(650)
    settings.user.ui.Set('charsheet_condensedcombatlog', 0)
    window.interactionsPanel.LoadSubPanel(charsheet.PANEL_COMBATLOG)
    panel = window.interactionsPanel.combatLogPanel
    for mode, mail in fixtures:
        callback = panel.ShowCombatKills if mode == 'kills' else panel.ShowCombatLosses
        panel.ShowKillsEx([mail], callback, mode, 0)
        for _ in xrange(80):
            entry = next((node.panel for node in panel.scroll.GetNodes()
                          if getattr(node, 'panel', None) and getattr(node, 'mail', None) is mail), None)
            if entry is not None:
                break
            blue.synchro.SleepWallclock(50)
        else:
            raise RuntimeError('Combat Log row did not render')
        left = entry.sr.leftbox
        icon = entry.sr.icon
        overlay = entry.sr.techIcon
        relative = lambda box: [box.GetAbsolute()[0]-entry.GetAbsolute()[0],
                                box.GetAbsolute()[1]-entry.GetAbsolute()[1]] + list(box.GetAbsolute()[2:])
        meta_path, hint = uix.GetTechLevelIconPathAndHint(mail.victimShipTypeID)
        rows.append(dict(killID=mail.killID, height=entry.height, typeID=mail.victimShipTypeID,
                         name=evetypes.GetName(mail.victimShipTypeID) if mail.victimShipTypeID else None,
                         frame=relative(left), icon=relative(icon), overlay=relative(overlay),
                         overlayState=overlay.state, overlayTexture=getattr(overlay, 'texturePath', None),
                         overlayHint=overlay.hint, expectedTexture=meta_path, expectedHint=hint,
                         lineTops=[label.top for label in entry.sr.middlebox.children if label.text]))
finally:
    settings.user.ui.Set('charsheet_condensedcombatlog', saved)
    if not original and CharacterSheetWindow.GetIfOpen():
        CharacterSheetWindow.GetIfOpen().Close()
result = dict(station=session.stationid, hidden=uiconst.UI_HIDDEN, rows=rows)
