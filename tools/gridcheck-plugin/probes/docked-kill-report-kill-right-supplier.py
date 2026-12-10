"""Read the Kill Report kill-right supplier card for docked reports."""
import blue
from eve.client.script.ui.shared.killReport import KillReportWnd
from utillib import KeyVal


def observe():
    if not session.stationid or KillReportWnd.GetIfOpen():
        raise RuntimeError('Expected a docked pilot with no open Kill Report')
    rows = []
    for index, supplier in enumerate((None, 140000002, 140000003)):
        mail = KeyVal(killID=99650 + index, killTime=blue.os.GetWallclockTime(), solarSystemID=session.solarsystemid2,
                      moonID=None, victimCharacterID=session.charid, victimCorporationID=1000125,
                      victimAllianceID=None, victimFactionID=None, victimShipTypeID=587, victimDamageTaken=100,
                      finalCharacterID=140000001, finalCorporationID=1000043, finalAllianceID=None,
                      finalFactionID=None, finalShipTypeID=587, finalWeaponTypeID=484, finalSecurityStatus=0,
                      finalDamageDone=100, killBlob='<attackers></attackers><items><i t=34 f=5 d=1/></items>',
                      warID=None, iskLost=None, iskDestroyed=None, bountyClaimed=None,
                      loyaltyPoints=None, killRightSupplied=supplier)
        try:
            window = KillReportWnd.Open(windowID='KillReportWnd', killmail=mail)
            for _ in xrange(70):
                blue.pyos.synchro.SleepWallclock(100)
                if window.involvedParties.text and (not supplier or window.behalfCont.nameLabel.text):
                    break
            else:
                raise RuntimeError('Expected a populated Kill Report')
            row = dict(killID=mail.killID, supplier=supplier, shown=bool(window.killedOnBehalfCont.display))
            if row['shown']:
                panel = window.behalfCont
                info = sm.GetService('corp').GetInfoWindowDataForChar(supplier)
                portrait = panel.behalfCont.children[0]
                corpLogo = panel.corpCont.children[0]
                allianceLogo = panel.allianceCont.children[0]
                row.update(corporation=info.corpID, alliance=info.allianceID,
                           label=unicode(window.killedOnBehalfCont.children[0].text),
                           names=[unicode(entry.text) for entry in (panel.nameLabel, panel.corpLabel, panel.allianceLabel)
                                  if entry.display],
                           portraitHint=unicode(portrait.hint), corpHint=unicode(corpLogo.hint),
                           allianceHint=unicode(allianceLogo.hint), allianceArt=allianceLogo.texturePath,
                           sizes=[panel.behalfCont.width, panel.corpCont.width, panel.allianceCont.width])
            rows.append(row)
        finally:
            KillReportWnd.CloseIfOpen('KillReportWnd')
    return dict(station=session.stationid, cases=rows)


result = observe()