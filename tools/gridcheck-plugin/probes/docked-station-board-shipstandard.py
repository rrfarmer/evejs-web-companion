"""A board in a station hangar (no Upwell dock flight): a fresh GM Rifter given and activated, then the new hull's
shipStandard controller (each machine's state, every variable) sampled each 0.25 s for 30 s from the activation."""
import blue

def wait_for(predicate, tries=600, ms=100):
    for _ in xrange(tries):
        try:
            if predicate():
                return True
        except Exception:
            pass
        blue.synchro.SleepWallclock(ms)
    return False

def vec(value):
    try:
        return round(float(value), 3)
    except Exception:
        return str(value)[:60]

def safe(fn):
    try:
        return fn()
    except Exception as exc:
        return 'error: %s' % exc

def std(ship):
    out = {}
    for c in (getattr(ship, 'controllers', None) or []):
        c = getattr(c, 'controller', None) or c
        if str(getattr(c, 'name', '')) != 'shipStandard':
            continue
        out['state'] = [str(getattr(m.currentState, 'name', None)) for m in c.stateMachines]
        out['vars'] = dict((str(v.name), vec(v.value)) for v in c.variables)
    return out

def measure():
    if not session.stationid:
        return {'fixtureError': 'not in a station'}
    slash = sm.RemoteSvc('slash')
    view = sm.GetService('viewState').GetView('hangar')
    inv = sm.GetService('invCache').GetInventory(const.containerHangar)
    before = set(i.itemID for i in inv.List(const.flagHangar) if i.typeID == 587)
    given = str(slash.SlashCmd('/ship Rifter'))
    blue.synchro.SleepWallclock(3000)
    items = [i for i in inv.List(const.flagHangar) if i.typeID == 587 and i.itemID not in before]
    if not items:
        return {'fixtureError': 'no new Rifter', 'given': given}
    item = items[-1]
    oldModel = getattr(view, 'activeShipModel', None)
    boarded = safe(lambda: str(sm.GetService('station').TryActivateShip(item)))
    samples = []
    t0 = blue.os.GetWallclockTime()
    for _ in xrange(120):
        model = getattr(view, 'activeShipModel', None)
        entry = dict(ms=(blue.os.GetWallclockTime() - t0) / 10000, shipid=session.shipid, newModel=model is not None and model is not oldModel)
        if model is not None and model is not oldModel:
            entry['std'] = safe(lambda: std(model))
        samples.append(entry)
        blue.synchro.SleepWallclock(250)
    return dict(item=item.itemID, boarded=boarded, samples=samples)

result = measure()
