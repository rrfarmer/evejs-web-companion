"""The docked hull's shipStandard controller as the client holds it: each state machine's states, each state's actions
(their class and the animation / layer / variable they name) and transitions (target and condition expression), the
variables and their defaults, and the machines' current states. Read only."""
import blue

def safe(fn):
    try:
        return fn()
    except Exception as exc:
        return 'error: %s' % exc

def text(v):
    try:
        return unicode(v)[:200].encode('utf-8')
    except Exception:
        return str(v)[:200]

def standard(model):
    for c in (getattr(model, 'controllers', None) or []):
        c = getattr(c, 'controller', None) or c
        if str(getattr(c, 'name', '')) == 'shipStandard':
            return c
    return None

ATTRS = ('name', 'animation', 'animationName', 'layer', 'layerName', 'mask', 'loops', 'loopCount', 'variable', 'value', 'condition', 'expression', 'target', 'targetState', 'path', 'attribute', 'duration', 'delay')

def obj(o):
    d = {'cls': type(o).__name__}
    for a in ATTRS:
        if hasattr(o, a):
            v = safe(lambda: getattr(o, a))
            d[a] = text(getattr(v, 'name', v)) if not isinstance(v, (int, float)) else v
    return d

def measure():
    view = sm.GetService('viewState').GetView('hangar')
    model = None
    for _ in xrange(30):
        model = getattr(view, 'activeShipModel', None)
        if model is not None:
            break
        blue.synchro.SleepWallclock(500)
    if model is None:
        return {'fixtureError': 'no active ship model'}
    c = standard(model)
    if c is None:
        return {'fixtureError': 'no shipStandard'}
    machines = []
    for m in c.stateMachines:
        states = []
        for s in m.states:
            states.append(dict(name=text(s.name), actions=[obj(a) for a in (getattr(s, 'actions', None) or [])],
                               transitions=[obj(t) for t in (getattr(s, 'transitions', None) or [])],
                               finalizers=[obj(f) for f in (getattr(s, 'finalizers', None) or [])]))
        machines.append(dict(name=text(getattr(m, 'name', '')), current=text(getattr(m.currentState, 'name', None)), states=states))
    return dict(ship=session.shipid, variables=[(text(v.name), safe(lambda: float(v.value)), safe(lambda: float(getattr(v, 'defaultValue', 0)))) for v in c.variables],
                machines=machines, dir=[a for a in dir(c.stateMachines[0].states[0]) if not a.startswith('_')][:40] if c.stateMachines else None)

result = safe(measure)
import json
result = safe(lambda: json.loads(json.dumps(result, default=lambda o: str(o)[:120])))
