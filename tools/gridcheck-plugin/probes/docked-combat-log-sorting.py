"""Measure all six condensed Combat Log header sorts on a temporary page."""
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
sort_key = 'scrollsortby_%s' % uiconst.SCROLLVERSION
saved_sort = dict(settings.user.ui.Get(sort_key, {}))
states = []

def get_rows(scroll):
    return [dict(id=node.mail.killID, cells=node.label.split('<t>')) for node in scroll.GetNodes()
            if getattr(node, 'mail', None)]

def capture(action, scroll):
    states.append(dict(action=action, by=scroll.GetSortBy(), reversed=bool(scroll.GetSortDirection()),
                       order=[row['id'] for row in get_rows(scroll)]))

try:
    if original is None:
        uicore.cmd.OpenCharactersheet()
    window = CharacterSheetWindow.GetIfOpen()
    window._StartLoadingPanel(charsheet.PANEL_STANDINGS, autoExpand=True)
    blue.synchro.SleepWallclock(650)
    settings.user.ui.Set('charsheet_condensedcombatlog', 1)
    sort_prefs = dict(saved_sort)
    sort_prefs.pop('charsheet_kills', None)
    settings.user.ui.Set(sort_key, sort_prefs)
    window.interactionsPanel.LoadSubPanel(charsheet.PANEL_COMBATLOG)
    panel = window.interactionsPanel.combatLogPanel
    cfg.eveowners = ProjectedOwners(owners, projected)
    cfg.allianceshortnames = ProjectedOwners(shortnames, projected)
    panel.ShowKillsEx(fixtures, panel.ShowCombatKills, 'kills', 0)
    scroll = panel.scroll
    headers = scroll.GetColumns()
    initial = get_rows(scroll)
    capture('initial', scroll)
    for header in headers:
        scroll.ChangeSortBy(header)
        capture('ascending', scroll)
        scroll.ChangeSortBy(header)
        capture('descending', scroll)
    panel.ShowKillsEx(fixtures, panel.ShowCombatKills, 'kills', 0)
    capture('reloaded', scroll)
finally:
    cfg.eveowners = owners
    cfg.allianceshortnames = shortnames
    settings.user.ui.Set(sort_key, saved_sort)
    settings.user.ui.Set('charsheet_condensedcombatlog', saved)
    if not original and CharacterSheetWindow.GetIfOpen():
        CharacterSheetWindow.GetIfOpen().Close()
result = dict(station=session.stationid, killTime=str(now), headers=headers, rows=initial, states=states)
