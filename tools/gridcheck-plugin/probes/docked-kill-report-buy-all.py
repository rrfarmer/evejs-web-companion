"""Read Buy All quantities and native Multi Buy eligibility without placing orders."""
import blue
from eve.client.script.ui.shared import killReport
from eve.client.script.ui.shared.market.buyMultiFromBase import MultiBuy
from utillib import KeyVal


def observe():
    window_type = killReport.KillReportWnd
    if not session.stationid or window_type.GetIfOpen():
        raise RuntimeError('Expected a docked pilot with no open Kill Report')
    blob = ('<attackers></attackers><items><i t=34 f=5 d=11 x=7/><i t=3293 f=5 x=1>'
            '<i t=35 d=9/></i><i t=587 f=5 d=2/><i t=681 f=5 s=2 d=1/>'
            '<i t=44992 f=5 d=4/></items>')
    output = []
    original = killReport.BuyMultipleTypesWithQty

    def capture(wanted, *args):
        eligibility = KeyVal(cannotTradeItemList=[])
        allowed = [(type_id, qty) for type_id, qty in wanted.iteritems()
                   if MultiBuy.IsBuyable.im_func(eligibility, KeyVal(typeID=type_id, qty=qty))]
        output.append(dict(wanted=sorted(wanted.items()), eligible=sorted(allowed),
                           nonmarket=sorted(item.typeID for item in eligibility.cannotTradeItemList)))

    try:
        killReport.BuyMultipleTypesWithQty = capture
        for index, hull in enumerate((587, 670)):
            mail = KeyVal(killID=99642 + index, killTime=blue.os.GetWallclockTime(), solarSystemID=session.solarsystemid2,
                          moonID=None, victimCharacterID=session.charid, victimCorporationID=1000125,
                          victimAllianceID=None, victimFactionID=None, victimShipTypeID=hull, victimDamageTaken=100,
                          finalCharacterID=140000001, finalCorporationID=1000043, finalAllianceID=None,
                          finalFactionID=None, finalShipTypeID=587, finalWeaponTypeID=484, finalSecurityStatus=0,
                          finalDamageDone=100, killBlob=blob, warID=None, iskLost=None, iskDestroyed=None,
                          bountyClaimed=None, loyaltyPoints=None, killRightSupplied=None)
            try:
                window = window_type.Open(windowID='KillReportWnd', killmail=mail)
                for _ in xrange(60):
                    blue.pyos.synchro.SleepWallclock(100)
                    if window.involvedParties.text and window.buttonCont.display:
                        break
                else:
                    raise RuntimeError('Expected Buy All on the populated Kill Report')
                window.BuyAll()
                output[-1].update(killID=mail.killID, fitting=[bool(window.savefittingBtn.display),
                                                               bool(window.simulateFittingBtn.display)])
            finally:
                window_type.CloseIfOpen('KillReportWnd')
        return dict(station=session.stationid, cases=output)
    finally:
        killReport.BuyMultipleTypesWithQty = original


result = observe()