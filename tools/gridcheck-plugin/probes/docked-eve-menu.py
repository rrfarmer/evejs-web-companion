"""The Neocom's EVE menu as the client holds it (neocomSvc.GetEveMenuBtnDataRoot): each group in order with its children in
order - id, label, type, whether visible / available where the button data says - then the bottom buttons."""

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

def measure():
    root = sm.GetService('neocom').GetEveMenuBtnDataRoot()
    out = []
    for group in children_of(root):
        row = describe(group)
        row['children'] = [describe(c) for c in children_of(group)]
        out.append(row)
    return dict(station=session.stationid, menu=out)

result = safe(measure)
