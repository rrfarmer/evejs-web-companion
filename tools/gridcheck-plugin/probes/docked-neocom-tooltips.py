"""The Neocom buttons' tooltips as the client loads them (BaseNeocomButton.LoadTooltipPanel into a TooltipPanel): for EVE
Mail, the wallet, the character sheet, the EVE button and the clock, each text in the panel with its class, font size,
boldness, colour and size, and the panel's size; the panel closed after each. The Neocom is created first where the
client has none (CreateNeocom). Nothing else is opened or changed."""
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

def measure():
    from eve.client.script.ui.control.tooltips import TooltipPanel
    neocom = sm.GetService('neocom')
    if getattr(neocom, 'neocomContainer', None) is None:
        neocom.CreateNeocom()
        blue.synchro.SleepWallclock(2000)
    nc = neocom.neocomContainer
    named = dict((text(getattr(c, 'name', '')), c) for c in nc.buttonCont.children)
    clock = [c for c in nc.mainCont.children if text(getattr(c, 'name', '')) == 'clockCont']
    out = {}
    for key, b in (('mail', named.get('mail')), ('wallet', named.get('wallet')), ('charactersheet', nc.charSheetBtn), ('eveMenu', nc.eveMenuBtn), ('clock', clock[0] if clock else None)):
        if b is None:
            out[key] = None
            continue
        def one():
            pn = TooltipPanel(parent=uicore.layer.abovemain, owner=b)
            b.LoadTooltipPanel(pn)
            blue.synchro.SleepWallclock(300)
            rows = []
            def walk(o, d=0):
                if d > 8:
                    return
                t = getattr(o, 'text', None)
                if isinstance(t, basestring) and t:
                    rows.append([type(o).__name__, text(t), safe(lambda: o.fontsize), safe(lambda: bool(getattr(o, 'bold', False))),
                                 safe(lambda: [round(x, 3) for x in o.GetRGBA()]), safe(lambda: list(o.GetAbsoluteSize()))])
                for c in (getattr(o, 'children', None) or []):
                    walk(c, d + 1)
            walk(pn)
            out[key] = dict(size=safe(lambda: list(pn.GetAbsoluteSize())), columns=safe(lambda: pn.columns), rows=rows)
            pn.Close()
        safe(one)
    return dict(station=session.stationid, tips=out)

result = safe(measure)
import json
result = safe(lambda: json.loads(json.dumps(result, default=lambda o: str(o)[:120])))
