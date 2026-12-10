"""Measure portrait and ship hints and the Kill Report victim's affiliation."""
import blue
from eve.client.script.ui.shared.killReport import KillReportWnd
from utillib import KeyVal


def observe():
    if not session.stationid or KillReportWnd.GetIfOpen():
        raise RuntimeError('Expected a docked pilot with no open Kill Report')
    fixtures = [(140000002, 1000171, None, None), (140000003, 98000000, 99000000, 500001),
                (140000002, 1000171, None, 500002), (None, 1000125, None, None)]
    rows = []
    for index, (character, corporation, alliance, faction) in enumerate(fixtures):
        mail = KeyVal(killID=99710 + index, killTime=blue.os.GetWallclockTime(), solarSystemID=session.solarsystemid2,
                      moonID=None, victimCharacterID=character, victimCorporationID=corporation,
                      victimAllianceID=alliance, victimFactionID=faction, victimShipTypeID=587, victimDamageTaken=100,
                      finalCharacterID=140000001, finalCorporationID=1000043, finalAllianceID=None,
                      finalFactionID=None, finalShipTypeID=587, finalWeaponTypeID=484, finalSecurityStatus=0,
                      finalDamageDone=100, killBlob='<attackers></attackers><items><i t=34 f=5 d=1/></items>',
                      warID=None, iskLost=None, iskDestroyed=None, bountyClaimed=None, loyaltyPoints=None,
                      killRightSupplied=None)
        try:
            window = KillReportWnd.Open(windowID='KillReportWnd', killmail=mail)
            for _ in xrange(70):
                blue.pyos.synchro.SleepWallclock(100)
                if window.involvedParties.text:
                    break
            else:
                raise RuntimeError('Expected populated Kill Report')
            portrait = window.guyCont.children[0]
            ship = next(child for child in window.shipCont.children if child.name != 'techIcon')
            corp = window.victimCorpLogoCont.children[0]
            logo = window.victimAllianceLogoCont.children[0]
            rows.append(dict(killID=mail.killID, name=unicode(window.victimName.text), ship=unicode(window.shipName.text),
                             portraitHint=unicode(portrait.hint), shipHint=unicode(ship.hint),
                             corporationHint=unicode(corp.hint), corporationArt=getattr(corp, 'texturePath', None),
                             affiliationHint=unicode(logo.hint), affiliationArt=logo.texturePath,
                             affiliationAlpha=logo.opacity, affiliationLabel=unicode(window.victimAllianceName.text),
                             drag=[portrait.GetDragData()[0].mail.killID, ship.GetDragData()[0].mail.killID]))
        finally:
            KillReportWnd.CloseIfOpen('KillReportWnd')
    return dict(station=session.stationid, cases=rows)


result = observe()
