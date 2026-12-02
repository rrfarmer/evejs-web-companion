"""The Neocom buttons' highlight parts as the client builds them (BaseNeocomButton): for a few bar buttons, the button's
highlight state and new activity, its ButtonIndicator (the line, the content tab, its frames and label), its blinkSprite
and newActivityFill, and the icon - class, state, display, size, place, colour, opacity, glow, blend mode, padding. The
Neocom is created first where the client has none (CreateNeocom). Nothing is changed."""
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
    for b in list(nc.buttonCont.children)[:6] + [nc.charSheetBtn]:
        d = getattr(b, 'btnData', None)
        ind = getattr(b, 'buttonIndicator', None)
        out[text(getattr(b, 'name', ''))] = dict(
            cls=type(b).__name__, rect=safe(lambda: list(b.GetAbsolute())),
            highlight=safe(lambda: d.highlightState), newActivity=safe(lambda: d.hasNewActivity), count=safe(lambda: d.GetItemCount()),
            badgeMax=safe(lambda: b.GetBadgeMaxValue()),
            icon=part(getattr(b, 'icon', None)), blink=part(getattr(b, 'blinkSprite', None)), fill=part(getattr(b, 'newActivityFill', None)),
            indicator=part(ind), line=part(getattr(ind, 'line', None)), content=part(getattr(ind, 'content', None)),
            bgFrame=part(getattr(ind, 'bgFrame', None)), label=part(getattr(ind, 'label', None)),
            indMax=safe(lambda: ind.maxValue), indValue=safe(lambda: ind.value),
            contentChildren=safe(lambda: [part(c) for c in ind.content.background]))
    return dict(station=session.stationid, buttons=out)

result = safe(measure)
import json
result = safe(lambda: json.loads(json.dumps(result, default=lambda o: str(o)[:120])))
