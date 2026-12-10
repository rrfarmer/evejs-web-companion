"""Read the Kill Report payout order and visibility for four docked cases."""
import blue
from eve.client.script.ui.shared.killReport import KillReportWnd
from utillib import KeyVal


def observe():
    if not session.stationid or KillReportWnd.GetIfOpen():
        raise RuntimeError('Expected a docked pilot with no open Kill Report')
    rows = []
    cases = ((0, 555, 0, 0), (1250005.1, 0, 42499.1, 1250),
             (None, 911.1, 0, 500), (35001, None, 5550, 0))
    for index, (worth, destroyed, bounty, loyalty) in enumerate(cases):
        mail = KeyVal(killID=99630 + index, killTime=blue.os.GetWallclockTime(), solarSystemID=session.solarsystemid2,
                      moonID=None, victimCharacterID=session.charid, victimCorporationID=1000125,
                      victimAllianceID=None, victimFactionID=None, victimShipTypeID=587, victimDamageTaken=100,
                      finalCharacterID=140000001, finalCorporationID=1000043, finalAllianceID=None,
                      finalFactionID=None, finalShipTypeID=587, finalWeaponTypeID=484, finalSecurityStatus=0,
                      finalDamageDone=100, killBlob='<attackers></attackers><items><i t=34 f=5 d=1/></items>',
                      warID=None, iskLost=worth, iskDestroyed=destroyed, bountyClaimed=bounty,
                      loyaltyPoints=loyalty, killRightSupplied=None)
        try:
            window = KillReportWnd.Open(windowID='KillReportWnd', killmail=mail)
            for _ in xrange(70):
                blue.pyos.synchro.SleepWallclock(100)
                if window.involvedParties.text:
                    break
            else:
                raise RuntimeError('Expected a populated Kill Report')
            totals = [window.totalWorthLabel]
            if window.totalPayoutCont.display:
                labels = {'pendCont': window.pendLabel, 'lpCont': window.totalLPLabel,
                          'bountyCont': window.totalBountyLabel}
                totals.extend(labels[child.name] for child in window.totalPayoutCont.children
                              if child.name in labels and child.display)
            rows.append(dict(killID=mail.killID, rows=[dict(
                label=unicode(next(sibling for sibling in total.parent.children if sibling is not total).text),
                value=unicode(total.text)) for total in totals]))
        finally:
            KillReportWnd.CloseIfOpen('KillReportWnd')
    return dict(station=session.stationid, cases=rows)


result = observe()