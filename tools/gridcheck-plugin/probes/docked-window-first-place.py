"""Where the client opens a window it has no registered place for: for the notepad (NotepadWindow, default 400 x 300,
default_left / default_top '__center__'), the calculator (Calculator, default 240 x 160, default_left 0, default_top 0) and the
primary inventory (InventoryPrimary, default 600 x 450, default_left 80, default_top '__center__'; reopened after if it was open),
the window's entry in settings.char.windows windowSizesAndPositions_1 kept and taken out, the window opened (Window.Open),
its left / top / width / height read, closed, and the entry put back as it was."""
import blue
import copy

def safe(fn):
    try:
        return fn()
    except Exception as exc:
        return 'error: %s' % exc

def measure():
    from eve.client.script.ui.shared.neocom.notepad import NotepadWindow
    from eve.client.script.ui.shared.neocom.calculator import Calculator
    from eve.client.script.ui.shared.inventory.invWindow import InventoryPrimary
    out = dict(desktop=safe(lambda: [uicore.desktop.width, uicore.desktop.height]))
    all_ = settings.char.windows.Get('windowSizesAndPositions_1', {})
    for name, cls in (('notepad', NotepadWindow), ('calculator', Calculator), ('inventory', InventoryPrimary)):
        windowID = cls.default_windowID
        kept = copy.deepcopy(all_.get(windowID)) if windowID in all_ else None
        row = dict(windowID=windowID, kept=safe(lambda: list(kept) if kept is not None else None),
                   defaults=safe(lambda: [cls.default_left, cls.default_top, cls.default_width, cls.default_height]))
        wasOpen = safe(lambda: cls.GetIfOpen() is not None) is True
        row['wasOpen'] = wasOpen
        try:
            cls.CloseIfOpen()
            blue.synchro.SleepWallclock(300)
            if windowID in all_:
                del all_[windowID]
                settings.char.windows.Set('windowSizesAndPositions_1', all_)
            row['defaultSizeAndPosition'] = safe(lambda: list(cls.GetDefaultSizeAndPosition()))
            wnd = cls.Open()
            blue.synchro.SleepWallclock(1200)
            row['opened'] = safe(lambda: [wnd.left, wnd.top, wnd.width, wnd.height])
            row['abs'] = safe(lambda: list(wnd.GetAbsolute()))
            safe(lambda: wnd.Close())
            blue.synchro.SleepWallclock(500)
        finally:
            all_ = settings.char.windows.Get('windowSizesAndPositions_1', {})
            if kept is not None:
                all_[windowID] = kept
            elif windowID in all_:
                del all_[windowID]
            settings.char.windows.Set('windowSizesAndPositions_1', all_)
            row['restored'] = safe(lambda: list(all_[windowID]) if windowID in all_ else None)
            if wasOpen:
                safe(lambda: cls.Open())
        out[name] = row
    return out

result = safe(measure)
