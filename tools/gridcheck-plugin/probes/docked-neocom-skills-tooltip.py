"""The Neocom skills button's tooltip as the client builds it (ButtonSkills.ConstructTooltipPanel -> ButtonSkillsTooltipPanel,
parented to abovemain): each text in the panel with its class, font size, boldness, colour and place, the non-text parts
(SkillBar, SkillPlanProgressIndicator, sprites, fills, frames) with their class and place, and the panel's size, columns,
cell spacing and margin; the button's skill and plan; the panel closed after. The Neocom is created first where the client
has none (CreateNeocom). Nothing is changed."""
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
        return unicode(v)[:160].encode('utf-8')
    except Exception:
        return str(v)[:160]

PARTS = ('SkillBar', 'SkillPlanProgressIndicator', 'Sprite', 'Fill', 'Frame')

def measure():
    neocom = sm.GetService('neocom')
    if getattr(neocom, 'neocomContainer', None) is None:
        neocom.CreateNeocom()
        blue.synchro.SleepWallclock(2000)
    nc = neocom.neocomContainer
    b = nc.skillPlannerBtn
    out = dict(skill=safe(lambda: text(b.skill.GetDescription()) if b.skill else None),
               plan=safe(lambda: text(b.skillPlan.GetName()) if b.skillPlan else None))
    def one():
        pn = b.ConstructTooltipPanel()
        pn.SetParent(uicore.layer.abovemain)
        blue.synchro.SleepWallclock(600)
        rows = []
        def walk(o, d=0):
            if d > 10:
                return
            t = getattr(o, 'text', None)
            n = type(o).__name__
            if isinstance(t, basestring) and t:
                rows.append([n, text(t), safe(lambda: o.fontsize), safe(lambda: bool(getattr(o, 'bold', False))),
                             safe(lambda: [round(x, 3) for x in o.GetRGBA()]), safe(lambda: list(o.GetAbsolute()))])
            elif n in PARTS and d < 7:
                rows.append([n, safe(lambda: text(o.texturePath)) if n == 'Sprite' else None, None, None,
                             safe(lambda: [round(x, 3) for x in o.GetRGBA()]), safe(lambda: list(o.GetAbsolute()))])
            for c in (getattr(o, 'children', None) or []):
                walk(c, d + 1)
        walk(pn)
        out['panel'] = dict(size=safe(lambda: list(pn.GetAbsoluteSize())), columns=safe(lambda: pn.columns),
                            spacing=safe(lambda: list(pn.cellSpacing)), margin=safe(lambda: list(pn.margin)), rows=rows)
        pn.Close()
    out['err'] = safe(one)
    return dict(station=session.stationid, tip=out)

result = safe(measure)
import json
result = safe(lambda: json.loads(json.dumps(result, default=lambda o: str(o)[:120])))
