"""Read copied Kill Report item lines for singleton and stack cases."""
import blue
from eve.client.script.ui.shared.killReportUtil import CleanKillMail
from eve.common.script.util.eveCommonUtils import CombatLog_CopyText
from utillib import KeyVal


def observe():
    if not session.stationid:
        raise RuntimeError('Expected a docked pilot')
    blob = ('<attackers></attackers><items>'
            '<i t=34 f=5 d=1 s=2/>'
            '<i t=35 f=5 x=3 s=2/>'
            '<i t=687 f=5 d=1 s=2/>'
            '<i t=688 f=5 x=2 s=2/>'
            '<i t=17363 f=5 x=1><i t=36 f=5 x=1 s=2/><i t=687 f=5 d=2 s=2/></i>'
            '</items>')
    mail = KeyVal(killID=99799, killTime=blue.os.GetWallclockTime(),
                  solarSystemID=session.solarsystemid2, moonID=None,
                  victimCharacterID=session.charid, victimCorporationID=1000125,
                  victimAllianceID=None, victimFactionID=None, victimShipTypeID=11371,
                  victimDamageTaken=300, finalCharacterID=140000001,
                  finalCorporationID=1000043, finalAllianceID=None, finalFactionID=None,
                  finalShipTypeID=587, finalWeaponTypeID=2881, finalSecurityStatus=0,
                  finalDamageDone=300, killBlob=blob, warID=None, iskLost=None,
                  iskDestroyed=None, bountyClaimed=None, loyaltyPoints=None,
                  killRightSupplied=None)
    copied = CleanKillMail(CombatLog_CopyText(mail))
    lines = copied.split('Destroyed items:\r\n', 1)[1].strip('\r\n').split('\r\n')
    return dict(station=session.stationid, killID=mail.killID, items=lines)


result = observe()
