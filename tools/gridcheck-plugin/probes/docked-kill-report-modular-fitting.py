"""Measure the native fitting hull after Simulate Fitting from a strategic cruiser Kill Report."""
import blue
from eve.client.script.ui.shared import killReport
from eve.client.script.ui.shared.fittingScreen.fittingWnd import FittingWindow
from utillib import KeyVal


FITS = (
    [(125, 45625), (126, 45589), (127, 45601), (128, 45613)],
    [(125, 45625), (126, 45590), (127, 45601), (128, 45613)],
    [(125, 45625), (126, 45590), (127, 45601)],
)


def wait_for(read, note):
    for attempt in xrange(120):
        value = read()
        if value:
            return value
        blue.synchro.SleepWallclock(100)
    raise RuntimeError('Timed out waiting for %s' % note)


def active_controller(expected):
    wnd = FittingWindow.GetIfOpen()
    controller = wnd.controller if wnd else None
    if not controller or not controller.IsSimulated() or controller.typeID != 29984:
        return
    item = controller.dogmaLocation.dogmaItems.get(controller.itemID)
    if item is None:
        return
    fitted = sorted((module.flagID, module.typeID) for module in item.GetFittedItems().values()
                    if 125 <= module.flagID <= 128)
    return controller if fitted == expected else None


def observe():
    ghost = sm.GetService('ghostFittingSvc')
    rows = []
    try:
        for index, fit in enumerate(FITS):
            ghost.TryExitSimulation(askQuestion=False)
            blob = '<attackers></attackers><items>%s</items>' % ''.join(
                '<i t=%s f=%s x=1/>' % (module, flag) for flag, module in fit)
            kill_id = 99680 + index
            mail = KeyVal(killID=kill_id, killTime=blue.os.GetWallclockTime(), solarSystemID=session.solarsystemid2,
                          moonID=None, victimCharacterID=session.charid, victimCorporationID=1000125,
                          victimAllianceID=None, victimFactionID=None, victimShipTypeID=29984, victimDamageTaken=100,
                          finalCharacterID=140000001, finalCorporationID=1000043, finalAllianceID=None,
                          finalFactionID=None, finalShipTypeID=587, finalWeaponTypeID=484, finalSecurityStatus=0,
                          finalDamageDone=100, killBlob=blob, warID=None, iskLost=None, iskDestroyed=None,
                          bountyClaimed=None, loyaltyPoints=None, killRightSupplied=None)
            report = killReport.KillReportWnd.Open(windowID='KillReportWnd', killmail=mail)
            wait_for(lambda: report.involvedParties.text and report.simulateFittingBtn.display, 'Simulate Fitting')
            report.SimulateFitting()
            active = wait_for(lambda: active_controller(fit), 'simulated subsystem slots')
            model = active.GetModel()
            rows.append(dict(killID=kill_id, typeID=active.typeID, fitted=fit,
                             geometry=model.mesh.geometryResPath if model else None))
            report.Close()
    finally:
        killReport.KillReportWnd.CloseIfOpen('KillReportWnd')
        ghost.TryExitSimulation(askQuestion=False)
        FittingWindow.CloseIfOpen()
    return dict(station=session.stationid, rows=rows)


result = observe()
