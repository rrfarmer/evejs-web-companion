"""Read Kill Report cards for a shared NPC identity on the docked client."""
import blue
from eve.client.script.ui.shared.killReport import KillReportWnd
from eve.common.script.util.eveCommonUtils import CombatLog_CopyText, GetKillMailInfo
from utillib import KeyVal


def observe():
    if not session.stationid or KillReportWnd.GetIfOpen():
        raise RuntimeError('Expected a docked pilot with no open Kill Report')
    blob = ('<attackers><a r=500010 f=500010 s=587 w=2881 d=900 t=0/>'
            '<a r=500010 f=500010 s=587 w=2881 d=100 t=0/>'
            '<a c=140000002 r=1000043 s=11371 w=484 d=200 t=0/></attackers>'
            '<items><i t=34 f=5 d=11/></items>')
    mail = KeyVal(killID=99794, killTime=blue.os.GetWallclockTime(), solarSystemID=session.solarsystemid2,
                  moonID=None, victimCharacterID=session.charid, victimCorporationID=1000125,
                  victimAllianceID=None, victimFactionID=None, victimShipTypeID=11371, victimDamageTaken=1500,
                  finalCharacterID=None, finalCorporationID=500010, finalAllianceID=None,
                  finalFactionID=500010, finalShipTypeID=587, finalWeaponTypeID=2881, finalSecurityStatus=0,
                  finalDamageDone=300, killBlob=blob, warID=None, iskLost=None, iskDestroyed=None,
                  bountyClaimed=None, loyaltyPoints=None, killRightSupplied=None)
    attackers, _ = GetKillMailInfo(mail)
    try:
        window = KillReportWnd.Open(windowID='KillReportWnd', killmail=mail)
        for _ in xrange(70):
            blue.pyos.synchro.SleepWallclock(100)
            nodes = window.killersScroll.GetNodes()
            if nodes and window.topDamageCont.damageLabel.text:
                break
        else:
            raise RuntimeError('Expected NPC attacker cards')
        return dict(station=session.stationid, killID=mail.killID,
                    parties=unicode(window.involvedParties.text),
                    copy=unicode(CombatLog_CopyText(mail)),
                    final=unicode(window.finalBlowCont.damageLabel.text),
                    top=unicode(window.topDamageCont.damageLabel.text),
                    others=[node.killer.killerDamageDone for node in nodes],
                    parsed=[(damage, a.finalBlow) for damage, a in attackers])
    finally:
        KillReportWnd.CloseIfOpen('KillReportWnd')


result = observe()
