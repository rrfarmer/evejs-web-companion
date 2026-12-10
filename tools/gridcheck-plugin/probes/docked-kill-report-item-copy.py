"""Read the native Kill Report item clipboard for no selection and two explicit rows."""
import blue
from carbonui.util.various_unsorted import GetClipboardData
from eve.client.script.ui.shared.killReport import KillReportWnd
from utillib import KeyVal


def observe():
    if not session.stationid or KillReportWnd.GetIfOpen():
        raise RuntimeError('Expected a docked pilot with no open Kill Report')
    blob = ('<attackers></attackers><items><i t=484 f=11 x=1/><i t=34 f=5 d=11 x=7/>'
            '<i t=681 f=5 s=2 d=1/><i t=681 f=5 s=1 x=1/></items>')
    mail = KeyVal(killID=99641, killTime=blue.os.GetWallclockTime(), solarSystemID=session.solarsystemid2,
                  moonID=None, victimCharacterID=session.charid, victimCorporationID=1000125,
                  victimAllianceID=None, victimFactionID=None, victimShipTypeID=587, victimDamageTaken=100,
                  finalCharacterID=140000001, finalCorporationID=1000043, finalAllianceID=None,
                  finalFactionID=None, finalShipTypeID=587, finalWeaponTypeID=484, finalSecurityStatus=0,
                  finalDamageDone=100, killBlob=blob, warID=None, iskLost=None, iskDestroyed=None,
                  bountyClaimed=None, loyaltyPoints=None, killRightSupplied=None)
    existing = GetClipboardData()
    try:
        window = KillReportWnd.Open(windowID='KillReportWnd', killmail=mail)
        for _ in xrange(60):
            blue.pyos.synchro.SleepWallclock(100)
            nodes = [node for node in window.itemsScroll.GetNodes() if node.get('typeID')]
            if len(nodes) == 5:
                break
        else:
            raise RuntimeError('Expected five fitting rows')
        window.itemsScroll.DeselectAll()
        window.itemsScroll.Copy()
        all_items = unicode(GetClipboardData())
        window.itemsScroll.SelectAll()
        window.itemsScroll.Copy()
        select_all = unicode(GetClipboardData())
        selected = [node for node in nodes if int(node.typeID) == 484 or (int(node.typeID) == 681 and node.qtyDestroyed)]
        window.itemsScroll.SelectNodes(selected)
        window.itemsScroll.Copy()
        return dict(station=session.stationid, killID=mail.killID, all=all_items, selectAll=select_all,
                    selected=unicode(GetClipboardData()))
    finally:
        KillReportWnd.CloseIfOpen('KillReportWnd')
        blue.pyos.SetClipboardData(existing or u'')


result = observe()