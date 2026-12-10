"""Measure modifier selection and clipboard ranges across Kill Report fitting sections."""
import blue
from carbonui import uiconst
from carbonui.control import scroll as scroll_module
from eve.client.script.ui.shared.killReport import KillReportWnd
from utillib import KeyVal


def observe():
    if not session.stationid or KillReportWnd.GetIfOpen():
        raise RuntimeError('Expected a docked pilot with no open Kill Report')
    blob = ('<attackers></attackers><items><i t=484 f=11 x=1/><i t=34 f=5 d=11 x=7/>'
            '<i t=681 f=5 s=2 d=1/><i t=681 f=5 s=1 x=1/></items>')
    mail = KeyVal(killID=99686, killTime=blue.os.GetWallclockTime(), solarSystemID=session.solarsystemid2,
                  moonID=None, victimCharacterID=session.charid, victimCorporationID=1000125,
                  victimAllianceID=None, victimFactionID=None, victimShipTypeID=587, victimDamageTaken=100,
                  finalCharacterID=140000001, finalCorporationID=1000043, finalAllianceID=None,
                  finalFactionID=None, finalShipTypeID=587, finalWeaponTypeID=484, finalSecurityStatus=0,
                  finalDamageDone=100, killBlob=blob, warID=None, iskLost=None, iskDestroyed=None,
                  bountyClaimed=None, loyaltyPoints=None, killRightSupplied=None)
    ui = scroll_module.uicore
    modifiers = set()
    copied = []

    class ProjectedUI(object):
        def __getattr__(self, name):
            if name == 'uilib':
                return KeyVal(Key=lambda code: code in modifiers)
            return getattr(ui, name)

    try:
        window = KillReportWnd.Open(windowID='KillReportWnd', killmail=mail)
        for _ in xrange(60):
            nodes = window.itemsScroll.GetNodes()
            items = [node for node in nodes if node.get('typeID')]
            if len(items) == 5:
                break
            blue.pyos.synchro.SleepWallclock(100)
        else:
            raise RuntimeError('Expected five fitting rows')
        scroll = window.itemsScroll
        states = []

        def snapshot(step):
            scroll_module.blue = KeyVal(pyos=KeyVal(SetClipboardData=lambda text: copied.append(unicode(text))))
            try:
                scroll.Copy()
            finally:
                scroll_module.blue = blue
            states.append(dict(step=step, items=[items.index(node) for node in scroll.GetSelected() if node in items],
                               headers=[node.label for node in scroll.GetSelected() if node not in items],
                               copy=copied[-1]))

        snapshot('none')
        for step, index, active in (
            ('single', 0, []), ('cross-section', 3, [uiconst.VK_SHIFT]), ('shrink', 1, [uiconst.VK_SHIFT]),
            ('toggle', 4, [uiconst.VK_CONTROL]), ('extend', 2, [uiconst.VK_CONTROL, uiconst.VK_SHIFT]),
            ('new-anchor', 3, [uiconst.VK_SHIFT]),
        ):
            modifiers.clear()
            modifiers.update(active)
            scroll_module.uicore = ProjectedUI()
            try:
                scroll.SelectNode(items[index])
            finally:
                scroll_module.uicore = ui
            snapshot(step)
        scroll.SelectAll()
        snapshot('all')
        return dict(station=session.stationid, killID=mail.killID, states=states)
    finally:
        scroll_module.uicore = ui
        KillReportWnd.CloseIfOpen('KillReportWnd')


result = observe()
