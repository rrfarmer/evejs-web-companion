"""Check Character Sheet lifetime when docked item Preview is activated."""
import blue
import evetypes
from eve.client.script.ui.shared.neocom.characterSheetWindow import CharacterSheetWindow
from eve.client.script.ui.shared.preview import PreviewWnd
from utillib import KeyVal

def wait_for(predicate, message):
    for attempt in xrange(200):
        value = predicate()
        if value:
            return value
        blue.synchro.SleepWallclock(100)
    raise RuntimeError(message)

def wait_for_type(wnd, type_id):
    title = evetypes.GetName(type_id)
    wait_for(lambda: wnd.title.text == title, 'Preview did not show %s' % title)

def is_sheet_open():
    return CharacterSheetWindow.GetIfOpen() is not None

space_type, apparel_type = 35832, 4061
preview = sm.GetService('preview')
try:
    CharacterSheetWindow.Open()
    wnd = preview.PreviewType(space_type, animate=False)
    wait_for_type(wnd, space_type)
    kept_on_space = is_sheet_open()
    wnd.OnDropData(None, [KeyVal(typeID=apparel_type)])
    wait_for_type(wnd, apparel_type)
    closed_on_apparel = not is_sheet_open()
    sheet = CharacterSheetWindow.Open()
    kept_preview_on_sheet = PreviewWnd.GetIfOpen() is wnd
    wnd.OnDropData(None, [KeyVal(typeID=apparel_type)])
    wait_for(lambda: not is_sheet_open(), 'Dropping the same type did not close the sheet')
    closed_on_repeat = not is_sheet_open()
    sheet = CharacterSheetWindow.Open()
    sheet.Minimize(animate=False)
    preview.PreviewType(apparel_type, animate=False)
    wait_for(lambda: not is_sheet_open(), 'Opening the same type did not close the minimized sheet')
    closed_minimized = not is_sheet_open()
    same_window = PreviewWnd.GetIfOpen() is wnd
finally:
    PreviewWnd.CloseIfOpen()
    CharacterSheetWindow.CloseIfOpen()

result = dict(station=session.stationid, keptOnSpace=kept_on_space, closedOnApparel=closed_on_apparel,
              keptPreviewOnSheet=kept_preview_on_sheet, closedOnRepeat=closed_on_repeat,
              closedMinimized=closed_minimized, sameWindow=same_window)
