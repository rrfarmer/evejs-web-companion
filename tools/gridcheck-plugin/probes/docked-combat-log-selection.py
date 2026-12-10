"""Measure native Combat Log row selection, clipboard and report activation."""
import blue
from carbonui import uiconst
from carbonui.control import scroll as scroll_module
from carbonui.primitives.container import Container
from eve.client.script.ui.shared import killReportUtil
from eve.client.script.ui.shared.neocom.charsheet import charSheetUtil
from eve.client.script.ui.shared.neocom.charsheet.combatLogPanel import CombatLogPanel
from utillib import KeyVal


def observe():
    if not session.stationid:
        raise RuntimeError('Expected a docked pilot')
    report_time = 134436229230000000L
    reports = [
        KeyVal(killID=99650 + index, killTime=report_time + index * 10000000L,
               solarSystemID=session.solarsystemid2, moonID=None, victimCharacterID=140000001,
               victimCorporationID=1000043, victimAllianceID=None, victimFactionID=500001,
               victimShipTypeID=hull, victimDamageTaken=53, finalCharacterID=session.charid,
               finalCorporationID=session.corpid, finalAllianceID=None, finalFactionID=None,
               finalShipTypeID=587, finalWeaponTypeID=484, finalSecurityStatus=0,
               finalDamageDone=53, killBlob='<attackers></attackers><items></items>')
        for index, hull in enumerate((587, 670, 11371, 17932))
    ]
    host = Container(parent=uicore.layer.main, width=800, height=430)
    ui = scroll_module.uicore
    original_report = killReportUtil.OpenKillReport
    original_condensed_report = charSheetUtil.OpenKillReport
    key = 'charsheet_condensedcombatlog'
    saved = settings.user.ui.Get(key, 0)
    modifiers = set()
    opened = []
    copied = []

    class ProjectedUI(object):
        def __getattr__(self, name):
            if name == 'uilib':
                return KeyVal(Key=lambda code: code in modifiers)
            return getattr(ui, name)

    def project_open(mail):
        opened.append(dict(id=mail.killID, separate=uiconst.VK_SHIFT in modifiers))

    def copy(scroll):
        before = len(copied)
        try:
            scroll_module.blue = KeyVal(pyos=KeyVal(SetClipboardData=lambda text: copied.append(unicode(text))))
            scroll.Copy()
        finally:
            scroll_module.blue = blue
        return copied[-1] if before != len(copied) else None

    try:
        killReportUtil.OpenKillReport = project_open
        charSheetUtil.OpenKillReport = project_open
        modes = []
        for condensed in (0, 1):
            settings.user.ui.Set(key, condensed)
            panel = CombatLogPanel(parent=host)
            try:
                panel.prevKillIDs = []
                panel.ShowKillsEx(reports, panel.ShowCombatKills, 'kills', 0)
                scroll = panel.scroll
                nodes = scroll.GetNodes()
                for _ in xrange(40):
                    if all(node.panel for node in nodes):
                        break
                    blue.pyos.synchro.SleepWallclock(50)
                if len(nodes) != len(reports) or not all(node.panel for node in nodes):
                    raise RuntimeError('Expected four visible fixture rows')
                full_copy = copy(scroll)
                selections = []
                for action, index, active in (
                    ('single', 1, []), ('range', 3, [uiconst.VK_SHIFT]),
                    ('toggle', 2, [uiconst.VK_CONTROL]), ('reset', 0, []),
                ):
                    modifiers.clear()
                    modifiers.update(active)
                    try:
                        scroll_module.uicore = ProjectedUI()
                        entry = nodes[index].panel
                        if not condensed:
                            entry.OnMouseDown(uiconst.MOUSELEFT)
                        entry.OnClick()
                    finally:
                        scroll_module.uicore = ui
                    selections.append(dict(action=action, ids=[node.mail.killID for node in scroll.GetSelected()],
                                           copy=copy(scroll)))
                single_opens = len(opened)
                try:
                    scroll_module.uicore = ProjectedUI()
                    nodes[0].panel.OnDblClick()
                    modifiers.add(uiconst.VK_SHIFT)
                    nodes[1].panel.OnDblClick()
                finally:
                    scroll_module.uicore = ui
                    modifiers.clear()
                modes.append(dict(condensed=bool(condensed), order=[node.mail.killID for node in nodes],
                                  fullCopy=full_copy, selections=selections, singleOpens=single_opens,
                                  opened=opened[:]))
                del opened[:]
            finally:
                panel.Close()
        return dict(station=session.stationid, modes=modes)
    finally:
        scroll_module.uicore = ui
        killReportUtil.OpenKillReport = original_report
        charSheetUtil.OpenKillReport = original_condensed_report
        settings.user.ui.Set(key, saved)
        host.Close()


result = observe()
