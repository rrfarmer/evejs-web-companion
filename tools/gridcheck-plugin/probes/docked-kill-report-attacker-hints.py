"""Read Kill Report damage labels and weapon hints on the docked client."""
import blue
from carbonui.primitives.container import Container
from eve.client.script.ui.shared.killReport import KillContainerEntry, KillReportWnd
from utillib import KeyVal


def detail(label, portrait, weapon):
    return dict(damage=unicode(label.text or ''), weapon=unicode(weapon.hint) if weapon else None,
                portrait=unicode(portrait.hint or ''))


def observe():
    if not session.stationid or KillReportWnd.GetIfOpen():
        raise RuntimeError('Expected a docked pilot with no open Kill Report')
    blob = ('<attackers><a c=140000002 r=1000043 s=11371 w=2881 d=1267 t=0/>'
            '<a c=140000003 r=1000125 s=587 d=2 t=0/></attackers>'
            '<items><i t=34 f=5 d=11/></items>')
    cases = []
    for index, damage in enumerate((1701, 0)):
        mail = KeyVal(killID=99634 + index, killTime=blue.os.GetWallclockTime(), solarSystemID=session.solarsystemid2,
                      moonID=None, victimCharacterID=session.charid, victimCorporationID=1000125,
                      victimAllianceID=None, victimFactionID=None, victimShipTypeID=11371, victimDamageTaken=damage,
                      finalCharacterID=140000001, finalCorporationID=1000043, finalAllianceID=None,
                      finalFactionID=None, finalShipTypeID=17932, finalWeaponTypeID=484, finalSecurityStatus=0,
                      finalDamageDone=432, killBlob=blob, warID=None, iskLost=None, iskDestroyed=None,
                      bountyClaimed=None, loyaltyPoints=None, killRightSupplied=None)
        try:
            window = KillReportWnd.Open(windowID='KillReportWnd', killmail=mail)
            for _ in xrange(70):
                blue.pyos.synchro.SleepWallclock(100)
                nodes = window.killersScroll.GetNodes()
                if nodes and window.topDamageCont.damageLabel.text:
                    break
            else:
                raise RuntimeError('Expected final blow, top damage and one additional attacker')
            root = Container()
            try:
                panel = KillContainerEntry(parent=root, height=74)
                panel.Startup(window.killersScroll)
                panel.Load(nodes[0])
                case = dict(killID=mail.killID)
                for key, card in (('final', window.finalBlowCont), ('top', window.topDamageCont)):
                    weapon = next(child for child in card.weaponCont.children if child.name != 'techIcon')
                    case[key] = detail(card.damageLabel, card.killerCont.children[0], weapon)
                case['other'] = detail(panel.damageLabel, panel.killerLogo,
                                       panel.weaponLogo if panel.weaponCont.display else None)
                cases.append(case)
            finally:
                root.Close()
        finally:
            KillReportWnd.CloseIfOpen('KillReportWnd')
    return dict(station=session.stationid, cases=cases)


result = observe()