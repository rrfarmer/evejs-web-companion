"""Measure native fitting item pictures and tech badges in a populated Kill Report."""
import blue
from carbonui import uiconst
from eve.client.script.ui.shared.killReport import KillReportWnd
from utillib import KeyVal


def observe():
    if not session.stationid or KillReportWnd.GetIfOpen():
        raise RuntimeError('Expected a docked pilot with no open Kill Report')
    blob = ('<attackers><a c=140000001 r=1000043 s=587 w=484 d=523 t=-1.27/></attackers>'
            '<items><i t=34 f=5 d=11/><i t=17932 f=5 x=1/><i t=3293 f=5 s=1 x=1>'
            '<i t=11371 x=1/></i></items>')
    mail = KeyVal(killID=99621, killTime=blue.os.GetWallclockTime(), solarSystemID=session.solarsystemid2,
                  moonID=None, victimCharacterID=session.charid, victimCorporationID=1000125,
                  victimAllianceID=None, victimFactionID=None, victimShipTypeID=587, victimDamageTaken=1701,
                  finalCharacterID=140000001, finalCorporationID=1000043, finalAllianceID=None,
                  finalFactionID=None, finalShipTypeID=587, finalWeaponTypeID=484, finalSecurityStatus=-1.27,
                  finalDamageDone=523, killBlob=blob, warID=None, iskLost=None, iskDestroyed=None,
                  bountyClaimed=None, loyaltyPoints=None, killRightSupplied=None)
    try:
        window = KillReportWnd.Open(windowID='KillReportWnd', killmail=mail)
        for _ in xrange(45):
            blue.pyos.synchro.SleepWallclock(100)
            nodes = [node for node in window.itemsScroll.GetNodes() if node.get('typeID') and node.panel]
            if len(nodes) == 4:
                break
        else:
            raise RuntimeError('Expected the four fitting rows')
        rows = []
        for node in nodes:
            panel = node.panel
            icon = panel.sr.icon
            badge = panel.sr.techIcon
            x = icon.GetAbsolute()[0] - panel.GetAbsolute()[0]
            back = next(child for child in icon.parent.background if child.name == 'background')
            rows.append(dict(id=node.typeID, row=panel.height, icon=list(icon.GetAbsoluteSize()), x=x,
                             art=icon.texturePath, background=back.texturePath,
                             badge=badge.texturePath if badge.state != uiconst.UI_HIDDEN else None,
                             badgeSize=list(badge.GetAbsoluteSize()) if badge.state != uiconst.UI_HIDDEN else None,
                             quantity=unicode(panel.sr.qtyLabel.text)))
        return dict(station=session.stationid, killID=mail.killID, rows=rows)
    finally:
        KillReportWnd.CloseIfOpen('KillReportWnd')


result = observe()
