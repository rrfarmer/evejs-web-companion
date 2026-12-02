"""The Neocom's EVE menu as the client holds it (neocomSvc.GetEveMenuBtnDataRoot): each group in order with its children in
order - id, label, type, whether visible / available where the button data says - then the bottom buttons; read with the
menu's panel open (neocomSvc.ShowEveMenu; the Neocom first created where the client has none - CreateNeocom): the root, and the open panel's texts in order (each group hovered to list
its entries), then the panel shut (ToggleEveMenu)."""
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
        return unicode(v)[:80].encode('utf-8')
    except Exception:
        return str(v)[:80]

def label_of(node):
    for attr in ('label', '_label'):
        v = getattr(node, attr, None)
        if v:
            return text(v)
    if hasattr(node, 'GetLabel'):
        return safe(lambda: text(node.GetLabel()))
    return None

def flag(node, names):
    for n in names:
        if hasattr(node, n):
            v = getattr(node, n)
            return safe(lambda: bool(v() if callable(v) else v))
    return None

def children_of(node):
    if hasattr(node, 'GetChildren'):
        got = safe(lambda: list(node.GetChildren()))
        if isinstance(got, list) and got:
            return got
    v = getattr(node, '_children', None)
    return list(v) if v is not None else []

def describe(node):
    return dict(id=safe(lambda: text(node.id)), label=label_of(node), cls=type(node).__name__, btnType=safe(lambda: node.btnType),
                visible=flag(node, ('IsVisible', 'isVisible', 'visible')), available=flag(node, ('IsAvailable', 'isAvailable')),
                cmd=safe(lambda: text(getattr(node, 'cmdName', None))))

def panel_texts(o, out, depth=0):
    if depth > 16:
        return
    t = getattr(o, 'text', None)
    if isinstance(t, basestring) and t and safe(lambda: bool(o.display)) is True:
        out.append([type(o).__name__, text(t)])
    for c in (getattr(o, 'children', None) or []):
        panel_texts(c, out, depth + 1)

def measure():
    neocom = sm.GetService('neocom')
    created = False
    if getattr(neocom, 'neocomContainer', None) is None:
        neocom.CreateNeocom()
        created = True
        blue.synchro.SleepWallclock(2000)
    panel = neocom.ShowEveMenu()
    blue.synchro.SleepWallclock(1500)
    texts = []
    safe(lambda: panel_texts(panel, texts))
    groups = []
    def find_groups(o, depth=0):
        if depth > 16:
            return
        btn = getattr(o, 'btnData', None)
        if btn is not None and safe(lambda: btn.btnType) is not None and 'Group' in type(btn).__name__:
            groups.append(o)
        for c in (getattr(o, 'children', None) or []):
            find_groups(c, depth + 1)
    safe(lambda: find_groups(panel))
    hovered = []
    for g in groups:
        safe(lambda: g.OnMouseEnter())
        blue.synchro.SleepWallclock(700)
        sub = []
        for p in safe(lambda: list(uicore.layer.abovemain.children)) or []:
            if p is not panel and 'Panel' in type(p).__name__:
                safe(lambda: panel_texts(p, sub))
        hovered.append(dict(group=safe(lambda: text(g.btnData.label)), entries=sub))
        safe(lambda: g.OnMouseExit())
    root = neocom.GetEveMenuBtnDataRoot()
    out = []
    for group in children_of(root):
        row = describe(group)
        row['children'] = [describe(c) for c in children_of(group)]
        out.append(row)
    safe(lambda: neocom.ToggleEveMenu())
    blue.synchro.SleepWallclock(500)
    return dict(station=session.stationid, created=created, menu=out, panel=safe(lambda: type(panel).__name__), texts=texts, hovered=hovered)

result = safe(measure)
