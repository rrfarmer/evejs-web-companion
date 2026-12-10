"""Measure Kill Report victim and attacker tech badges in a docked client."""
import blue
from carbonui import const as uiconst
from carbonui.primitives.container import Container
from eve.client.script.ui.shared.killReport import KillContainerEntry, KillReportWnd
from utillib import KeyVal


def badge(sprite, picture):
    return dict(picture=[picture.width, picture.height], size=[sprite.width, sprite.height],
                offset=[sprite.left, sprite.top], path=sprite.texturePath or None,
                visible=sprite.state != uiconst.UI_HIDDEN)


def corner(picture):
    return badge(next(child for child in picture.children if child.name == 'techIcon'), picture)


def observe():
    if not session.stationid or KillReportWnd.GetIfOpen():
        raise RuntimeError('Expected a docked pilot with no open Kill Report')
    blob = ('<attackers><a c=140000002 r=1000043 s=11371 w=2881 d=900 t=0/>'
            '<a c=140000003 r=1000125 s=587 w=2881 d=200 t=0/></attackers>'
            '<items><i t=34 f=5 d=11/></items>')
    mail = KeyVal(killID=99623, killTime=blue.os.GetWallclockTime(), solarSystemID=session.solarsystemid2,
                  moonID=None, victimCharacterID=session.charid, victimCorporationID=1000125,
                  victimAllianceID=None, victimFactionID=None, victimShipTypeID=11371, victimDamageTaken=1500,
                  finalCharacterID=140000001, finalCorporationID=1000043, finalAllianceID=None,
                  finalFactionID=None, finalShipTypeID=17932, finalWeaponTypeID=484, finalSecurityStatus=-1.27,
                  finalDamageDone=400, killBlob=blob, warID=None, iskLost=None, iskDestroyed=None,
                  bountyClaimed=None, loyaltyPoints=None, killRightSupplied=None)
    try:
        window = KillReportWnd.Open(windowID='KillReportWnd', killmail=mail)
        for _ in xrange(70):
            blue.pyos.synchro.SleepWallclock(100)
            nodes = window.killersScroll.GetNodes()
            if nodes and window.finalBlowCont.weaponCont.children:
                break
        else:
            raise RuntimeError('Expected final blow, top damage and one additional attacker')
        root = Container()
        try:
            panel = KillContainerEntry(parent=root, height=74)
            panel.Startup(window.killersScroll)
            panel.Load(nodes[0])
            victim = corner(window.shipCont)
            victim['picture'] = list(next(child for child in window.shipCont.children if child.name != 'techIcon').GetAbsoluteSize())
            return dict(station=session.stationid, killID=mail.killID, victim=victim,
                        final=[corner(window.finalBlowCont.shipCont), corner(window.finalBlowCont.weaponCont)],
                        top=[corner(window.topDamageCont.shipCont), corner(window.topDamageCont.weaponCont)],
                        other=[badge(panel.shipTechIcon, panel.shipTechIcon.parent),
                               badge(panel.weaponTechIcon, panel.weaponTechIcon.parent)])
        finally:
            root.Close()
    finally:
        KillReportWnd.CloseIfOpen('KillReportWnd')


result = observe()
