"""Read the native Kill Report fitting header order, dimensions and art."""
import blue
from carbonui.primitives.container import Container
from fsdBuiltData.common.iconIDs import GetIconFile
from eve.client.script.ui.shared.killReport import ItemsHeader, KillReportWnd
from utillib import KeyVal


def observe():
    if not session.stationid or KillReportWnd.GetIfOpen():
        raise RuntimeError('Expected a docked pilot with no open Kill Report')
    flags = (27, 19, 11, 92, 125, 180, 87, 5, 89, 133)
    blob = '<attackers><a c=140000001 r=1000043 s=587 w=484 d=523 t=-1.27/></attackers><items>'
    blob += ''.join('<i t=34 f=%d d=1/>' % flag for flag in flags) + '</items>'
    mail = KeyVal(killID=99622, killTime=blue.os.GetWallclockTime(), solarSystemID=session.solarsystemid2,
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
            nodes = [node for node in window.itemsScroll.GetNodes() if node.get('iconID')]
            if len(nodes) == len(flags):
                break
        else:
            raise RuntimeError('Expected the fitting headers, received %s' % [node.get('label') for node in nodes])
        root = Container()
        headers = []
        try:
            for node in nodes:
                panel = ItemsHeader(parent=root, height=27)
                panel.Startup(window.itemsScroll)
                panel.Load(node)
                icon = panel.sr.icon
                headers.append(dict(label=unicode(node.label), iconID=node.iconID,
                                    path=icon.texturePath or GetIconFile(node.iconID), height=node.height,
                                    icon=[icon.width, icon.height], labelX=panel.sr.label.left))
        finally:
            root.Close()
        return dict(station=session.stationid, killID=mail.killID, headers=headers)
    finally:
        KillReportWnd.CloseIfOpen('KillReportWnd')


result = observe()
