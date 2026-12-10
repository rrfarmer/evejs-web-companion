"""Measure security lines written by the native Kill Report copy action."""
import re

import blue
from eve.client.script.ui.shared.killReportUtil import CleanKillMail
from eve.common.script.util.eveCommonUtils import CombatLog_CopyText
from utillib import KeyVal


def observe():
    if not session.stationid:
        raise RuntimeError('Expected a docked pilot')
    blob = ('<attackers><a c=140000002 r=1000043 s=11371 w=484 d=900 t=0/>'
            '<a c=140000003 r=1000125 s=587 w=2881 d=200 t=1.20/>'
            '<a c=140000002 r=1000043 s=11371 w=484 d=100 t=-2.345/>'
            '<a c=140000003 r=1000125 s=587 w=2881 d=50/></attackers>'
            '<items><i t=34 f=5 d=11/></items>')
    cases = []
    for index, security in enumerate((-1.27, None, -0.04, 1.24)):
        mail = KeyVal(killID=99795 + index, killTime=blue.os.GetWallclockTime(),
                      solarSystemID=session.solarsystemid2, moonID=None,
                      victimCharacterID=session.charid, victimCorporationID=1000125,
                      victimAllianceID=None, victimFactionID=None, victimShipTypeID=11371,
                      victimDamageTaken=1550, finalCharacterID=140000001,
                      finalCorporationID=1000043, finalAllianceID=None, finalFactionID=None,
                      finalShipTypeID=587, finalWeaponTypeID=2881, finalSecurityStatus=security,
                      finalDamageDone=300, killBlob=blob, warID=None, iskLost=None,
                      iskDestroyed=None, bountyClaimed=None, loyaltyPoints=None,
                      killRightSupplied=None)
        copied = CleanKillMail(CombatLog_CopyText(mail))
        cases.append(dict(killID=mail.killID, input=security,
                          security=re.findall(r'^Security: ([^\r\n]+)', copied, re.M)))
    return dict(station=session.stationid, cases=cases)


result = observe()
