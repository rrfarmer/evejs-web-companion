"""The Neocom's EVE button and group buttons' highlight parts as the client builds them (BaseNeocomButton via ButtonEveMenu
and ButtonGroup): each one's data node - highlight state, new activity, blinking, its children's new activity - its
ButtonIndicator line, newActivityFill, blinkSprite and icon, and the EVE button's own black fill; and which EVE menu nodes
have new activity or blink. The Neocom is created first where the client has none (CreateNeocom). Nothing is changed."""
import blue

def safe(fn):
    try:
        return fn()
    except Exception as exc:
        return 'error: %s' % exc

def text(v):
    if v is None:
        return None
    try:
        return unicode(v)[:120].encode('utf-8')
    except Exception:
        return str(v)[:120]

def rgba(o):
    return safe(lambda: [round(x, 3) for x in o.GetRGBA()])

def part(o):
    if o is None:
        return None
    return dict(cls=type(o).__name__, name=text(getattr(o, 'name', None)), state=safe(lambda: o.state), display=safe(lambda: o.display),
                rect=safe(lambda: list(o.GetAbsolute())), rgba=rgba(o), opacity=safe(lambda: round(o.opacity, 3)),
                glow=safe(lambda: round(o.glowBrightness, 3)), blend=safe(lambda: o.blendMode), output=safe(lambda: o.outputMode),
                padding=safe(lambda: list(o.padding)), tex=safe(lambda: text(o.texturePath)),
                text=safe(lambda: text(o.text)) if hasattr(o, 'text') else None)

def measure():
    neocom = sm.GetService('neocom')
    if getattr(neocom, 'neocomContainer', None) is None:
        neocom.CreateNeocom()
        blue.synchro.SleepWallclock(2000)
    nc = neocom.neocomContainer
    out = {}
    groups = [c for c in nc.buttonCont.children if type(c).__name__ == 'ButtonGroup']
    for b in [nc.eveMenuBtn] + groups[:3]:
        d = getattr(b, 'btnData', None)
        ind = getattr(b, 'buttonIndicator', None)
        out[text(getattr(b, 'name', ''))] = dict(
            cls=type(b).__name__, rect=safe(lambda: list(b.GetAbsolute())),
            highlight=safe(lambda: d.highlightState), blinking=safe(lambda: bool(d.IsBlinking())), childNew=safe(lambda: d.HasAnyChildNewActivity()),
            fills=safe(lambda: [part(c) for c in b.background]), newActivity=safe(lambda: d.hasNewActivity), count=safe(lambda: d.GetItemCount()),
            badgeMax=safe(lambda: b.GetBadgeMaxValue()),
            icon=part(getattr(b, 'icon', None)), blink=part(getattr(b, 'blinkSprite', None)), fill=part(getattr(b, 'newActivityFill', None)),
            indicator=part(ind), line=part(getattr(ind, 'line', None)), content=part(getattr(ind, 'content', None)),
            bgFrame=part(getattr(ind, 'bgFrame', None)), label=part(getattr(ind, 'label', None)),
            indMax=safe(lambda: ind.maxValue), indValue=safe(lambda: ind.value),
            contentChildren=safe(lambda: [part(c) for c in ind.content.background]))
    root = nc.eveMenuBtnDataRoot
    lit = []
    def walk(n, depth=0):
        if depth > 4:
            return
        for c in (getattr(n, 'children', None) or []):
            if getattr(c, 'hasNewActivity', False) or safe(lambda: c.IsBlinking()) is True or safe(lambda: c.highlightState) != 1:
                lit.append([text(getattr(c, 'id', None)), safe(lambda: c.highlightState), getattr(c, 'hasNewActivity', None)])
            walk(c, depth + 1)
    walk(root)
    return dict(station=session.stationid, groups=len(groups), buttons=out, eveMenuLit=lit[:20])

result = safe(measure)
import json
result = safe(lambda: json.loads(json.dumps(result, default=lambda o: str(o)[:120])))
