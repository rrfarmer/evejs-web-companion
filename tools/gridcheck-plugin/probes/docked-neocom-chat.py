"""The Neocom's chat button (ButtonChat) and the panel it opens (ToggleNeocomPanel -> PanelGroup of BtnDataNodeChat): the
button's place, highlight state, item count (blinking chat windows) and indicator; the panel's class and place, and each
row's class, place, label, icon (texture, place, colour) and indicator; the open chat windows' names and captions and
whether each blinks. The Neocom's closes (CloseAllPanels, ClosePanel, OnGlobalMouseDown, OnNeocomButtonsRecreated) are
held while the panel is read, then the panel is closed. Nothing is sent; nothing else is opened or changed."""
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

def measure():
    neocom = sm.GetService('neocom')
    if getattr(neocom, 'neocomContainer', None) is None:
        neocom.CreateNeocom()
        blue.synchro.SleepWallclock(2000)
    nc = neocom.neocomContainer
    chat = [c for c in nc.buttonCont.children if type(c).__name__ == 'ButtonChat']
    if not chat:
        return dict(err='no chat button', names=[text(c.name) for c in nc.buttonCont.children])
    b = chat[0]
    d = b.btnData
    from chat.client.window import BaseChatWindow
    wnds = [w for w in uicore.registry.GetWindows() if isinstance(w, BaseChatWindow)]
    out = dict(button=dict(rect=safe(lambda: list(b.GetAbsolute())), highlight=safe(lambda: d.highlightState), count=safe(lambda: d.GetItemCount()),
                           line=safe(lambda: [list(b.buttonIndicator.line.GetAbsolute()), rgba(b.buttonIndicator.line)]),
                           icon=safe(lambda: [text(b.icon.texturePath), list(b.icon.GetAbsolute()), rgba(b.icon)])),
               windows=[[text(w.name), text(safe(lambda: w.GetCaption())), bool(getattr(w, 'isBlinking', False)), safe(lambda: bool(w.InStack())), safe(lambda: bool(w.IsMinimized()))] for w in wnds])
    held = dict(closeAll=neocom.CloseAllPanels, closePanel=neocom.ClosePanel, mouseDown=neocom.OnGlobalMouseDown, recreated=neocom.OnNeocomButtonsRecreated)
    neocom.CloseAllPanels = lambda *a, **k: None
    neocom.ClosePanel = lambda *a, **k: None
    neocom.OnGlobalMouseDown = lambda *a, **k: True
    neocom.OnNeocomButtonsRecreated = lambda *a, **k: None
    try:
        b.ToggleNeocomPanel()
        blue.synchro.SleepWallclock(900)
        pn = getattr(b, '_openNeocomPanel', None)
        def row(r):
            lab = getattr(r, 'label', None)
            ic = getattr(r, 'icon', None)
            ind = getattr(r, 'buttonIndicator', None)
            return dict(cls=type(r).__name__, rect=safe(lambda: list(r.GetAbsolute())), label=safe(lambda: text(lab.text)),
                        labelRect=safe(lambda: list(lab.GetAbsolute())), labelRgba=rgba(lab) if lab else None, fontsize=safe(lambda: lab.fontsize),
                        icon=safe(lambda: [text(ic.texturePath), list(ic.GetAbsolute()), rgba(ic)]),
                        ind=safe(lambda: [list(ind.GetAbsolute()), ind.opacity]) if ind else None)
        out['panel'] = safe(lambda: dict(cls=type(pn).__name__, rect=list(pn.GetAbsolute()), rows=[row(r) for r in pn.main.children]))
        def cp():
            pn.Close()
            if pn in neocom.currPanels:
                neocom.currPanels.remove(pn)
            b._openNeocomPanel = None
        safe(cp)
    finally:
        neocom.CloseAllPanels = held['closeAll']
        neocom.ClosePanel = held['closePanel']
        neocom.OnGlobalMouseDown = held['mouseDown']
        neocom.OnNeocomButtonsRecreated = held['recreated']
    out['station'] = session.stationid
    return out

result = safe(measure)
import json
result = safe(lambda: json.loads(json.dumps(result, default=lambda o: str(o)[:120])))
