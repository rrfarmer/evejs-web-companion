"""Capture native copied Combat Log text and ESI URLs for populated mail rows."""
import blue
from eve.client.script.ui.control.entries.kill_mail import KillMail
from eve.client.script.ui.shared.neocom.charsheet.charSheetUtil import GetCombatText
from eve.client.script.ui.shared.killReportUtil import CleanKillMail
from eve.common.script.util.esiUtils import GetESIKillmailUrl
from utillib import KeyVal

when = blue.os.GetWallclockTime() / 10000000 * 10000000
pilot = session.charid
peer = 140000001
ship_blob = ('<attackers><a c=140000001 r=1000043 s=587 w=484 d=523 t=-1.27/>'
             '<a r=1000125 s=17932 d=124/><a s=670 d=5/></attackers>'
             '<items><i t=34 f=5 s=0 d=11 x=7/><i t=3293 f=5 s=1 x=1>'
             '<i t=35 d=9/><i t=36 x=2/></i><i t=17464 f=180 x=1/>'
             '<i t=681 f=5 s=2 d=1/><i t=484 f=11 x=1/></items>')
structure_blob = '<attackers></attackers><items><i t=34 f=5 d=3/></items>'
ship = KeyVal(killID=99601, killTime=when, solarSystemID=session.solarsystemid2, moonID=None,
              victimCharacterID=peer, victimCorporationID=1000043, victimAllianceID=None,
              victimFactionID=500001, victimShipTypeID=587, victimDamageTaken=1701,
              finalCharacterID=pilot, finalCorporationID=1000125, finalAllianceID=None,
              finalFactionID=None, finalShipTypeID=11371, finalWeaponTypeID=484,
              finalSecurityStatus=-1.27, finalDamageDone=1060, killBlob=ship_blob)
structure = KeyVal(killID=99602, killTime=when, solarSystemID=session.solarsystemid2, moonID=None,
                   victimCharacterID=None, victimCorporationID=1000125, victimAllianceID=None,
                   victimFactionID=None, victimShipTypeID=35832, victimDamageTaken=1580,
                   finalCharacterID=None, finalCorporationID=1000043, finalAllianceID=None,
                   finalFactionID=None, finalShipTypeID=17932, finalWeaponTypeID=None,
                   finalSecurityStatus=None, finalDamageDone=1580, killBlob=structure_blob)

class ExpandedRow(object):
    def __init__(self, mail):
        self.sr = KeyVal(node=KeyVal(mail=mail))

rows = []
for mail in (ship, structure):
    expanded = CleanKillMail(KillMail.GetCombatText.im_func(ExpandedRow(mail)))
    condensed = CleanKillMail(GetCombatText(mail))
    rows.append(dict(killID=mail.killID, expanded=expanded, condensed=condensed,
                     external=GetESIKillmailUrl(mail)))
result = dict(station=session.stationid, when=str(when), rows=rows)
