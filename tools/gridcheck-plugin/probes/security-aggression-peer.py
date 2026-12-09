"""Undock the disposable native peer for the staged high-security combat interaction."""
import blue


def measure():
    if session.charid not in (140000001, 140000006) or session.stationid != 60012607:
        raise RuntimeError('Expected the disposable native Arnon pilot')
    before = sm.GetService('crimewatchSvc').GetSecurityStatusTransactions()
    uicore.cmd.CmdExitStation()
    for _ in range(180):
        park = sm.GetService('michelle').GetBallpark()
        if session.solarsystemid == 30005001 and session.shipid and park and park.GetBall(session.shipid):
            break
        blue.pyos.synchro.SleepWallclock(150)
    else:
        raise RuntimeError('The native peer did not enter the staged Arnon scene')
    return dict(pilot=session.charid, corporation=session.corpid, system=session.solarsystemid, ship=session.shipid,
                initialHistory=len(before), docked=bool(session.stationid))


result = measure()
