"""Measure condensed Combat Log column resize and reset behavior."""
import blue
from carbonui import uiconst
from carbonui.uicore import uicore
from eve.client.script.ui.shared.neocom import charsheet
from eve.client.script.ui.shared.neocom.characterSheetWindow import CharacterSheetWindow
from utillib import KeyVal

pilot = session.charid
peer = 140000001
now = blue.os.GetWallclockTime() / 10000000 * 10000000

class ProjectedOwners(object):
    def __init__(self, source, projected):
        self.source = source
        self.projected = projected

    def Prime(self, ids):
        return self.source.Prime([owner_id for owner_id in ids if owner_id not in self.projected])

    def GetIfExists(self, owner_id):
        if owner_id in self.projected:
            return self.projected[owner_id]
        return self.source.GetIfExists(owner_id)

    def __getattr__(self, attr):
        return getattr(self.source, attr)

projected = {99009999: KeyVal(name='A Sort Alliance'), 99009998: KeyVal(name='Z Sort Alliance')}
owners = cfg.eveowners
shortnames = cfg.allianceshortnames
if any(owners.GetIfExists(owner_id) is not None for owner_id in projected):
    raise RuntimeError('Temporary alliance IDs are in use')

def report(kill_id, age, victim, hull, corporation, alliance, faction):
    return KeyVal(killID=kill_id, killTime=now-age*10000000L, solarSystemID=session.solarsystemid2,
                  moonID=None, victimCharacterID=victim, victimCorporationID=corporation,
                  victimAllianceID=alliance, victimFactionID=faction, victimShipTypeID=hull,
                  victimDamageTaken=53, finalCharacterID=pilot, finalCorporationID=None,
                  finalAllianceID=None, finalFactionID=None, finalShipTypeID=587,
                  finalWeaponTypeID=484, finalSecurityStatus=0, finalDamageDone=53,
                  killBlob='<attackers></attackers><items></items>')

fixtures = [report(99503, 15, peer, 587, 1000043, 99009999, 500001),
            report(99502, 30, pilot, 670, 1000125, 99009998, 500003),
            report(99501, 45, None, 17932, 1000043, None, None)]
original = CharacterSheetWindow.GetIfOpen()
saved = settings.user.ui.Get('charsheet_condensedcombatlog', 0)
width_key = 'columnWidths_%s' % uiconst.SCROLLVERSION
saved_widths = dict(settings.user.ui.Get(width_key, {}))
steps = []

def widths(scroll):
    stops = [0] + list(scroll.sr.tabs)
    return dict(zip(scroll.GetColumns(), [right - left for left, right in zip(stops, stops[1:])]))

def capture(action):
    steps.append(dict(action=action, widths=widths(scroll)))

def header(column):
    return next(control for control in scroll.GetHeadersChildren() if control.name == column)

def drag(column, delta):
    control = header(column)
    saved_x = uicore.uilib.x
    try:
        uicore.uilib.x = control.GetAbsolute()[0] + control.width - control.SCALE_HANDLE_SIZE // 2
        scroll._on_column_scale_start()
        uicore.uilib.x += delta
        scroll._on_column_scale_move(column, control)
        scroll._on_column_scale_end(column, control)
    finally:
        uicore.uilib.x = saved_x
    blue.synchro.SleepWallclock(100)

try:
    if original is None:
        uicore.cmd.OpenCharactersheet()
    window = CharacterSheetWindow.GetIfOpen()
    window._StartLoadingPanel(charsheet.PANEL_STANDINGS, autoExpand=True)
    blue.synchro.SleepWallclock(650)
    settings.user.ui.Set('charsheet_condensedcombatlog', 1)
    prefs = dict(saved_widths)
    prefs.pop('charsheet_kills', None)
    settings.user.ui.Set(width_key, prefs)
    window.interactionsPanel.LoadSubPanel(charsheet.PANEL_COMBATLOG)
    panel = window.interactionsPanel.combatLogPanel
    cfg.eveowners = ProjectedOwners(owners, projected)
    cfg.allianceshortnames = ProjectedOwners(shortnames, projected)
    panel.ShowKillsEx(fixtures, panel.ShowCombatKills, 'kills', 0)
    scroll = panel.scroll
    capture('initial')
    handles = {col: header(col)._scaler.width for col in scroll.GetColumns()}
    drag('Date', 60)
    capture('grow-date')
    drag('Date', -300)
    capture('minimum-date')
    drag('Corporation', 34)
    capture('grow-corporation')
    panel.ShowKillsEx(fixtures, panel.ShowCombatKills, 'kills', 0)
    capture('reloaded')
    header('Corporation')._scaler.OnDblClick()
    capture('fit-corporation')
    header('Date').OnDblClick()
    capture('fit-date')
finally:
    cfg.eveowners = owners
    cfg.allianceshortnames = shortnames
    settings.user.ui.Set(width_key, saved_widths)
    settings.user.ui.Set('charsheet_condensedcombatlog', saved)
    if not original and CharacterSheetWindow.GetIfOpen():
        CharacterSheetWindow.GetIfOpen().Close()
result = dict(station=session.stationid, killTime=str(now), handles=handles, steps=steps)