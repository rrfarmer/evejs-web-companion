"""Measure installed SKIN licenses dropped into an existing native Preview."""
import blue
from eve.client.script.ui.shared.preview import PreviewWnd
from utillib import KeyVal


def ready(type_id, material_set_id=None):
    for attempt in xrange(100):
        wnd = PreviewWnd.GetIfOpen()
        if wnd:
            ctx = wnd.previewContainer.context
            skin = getattr(ctx, 'skin', None)
            if getattr(ctx, 'typeID', None) == type_id and getattr(skin, 'materialSetID', None) == material_set_id and wnd.title.text:
                return wnd
        blue.synchro.SleepWallclock(120)
    raise RuntimeError('Preview did not load for %s / %s' % (type_id, material_set_id))


try:
    sm.GetService('preview').PreviewType(35832, animate=False)
    wnd = ready(35832)
    rows = []
    for license_id in (38009, 39089):
        skin = sm.GetService('cosmeticsSvc').GetSkinByLicenseType(license_id)
        wnd.OnDropData(None, [KeyVal(typeID=license_id)])
        loaded = ready(skin.types[0], skin.materialSetID)
        rows.append(dict(licenseID=license_id, typeID=loaded.typeID, hullID=loaded.previewContainer.context.typeID,
                         title=loaded.title.text, subtitle=loaded.subtitle.text, skinID=skin.skinID,
                         materialSetID=skin.materialSetID, types=list(skin.types), reused=loaded is wnd,
                         panelEnabled=loaded.IsPanelEnabled()))
    wnd.OnDropData(None, [KeyVal(typeID=648)])
    stock = ready(648)
    cleared = dict(typeID=stock.typeID, title=stock.title.text, reused=stock is wnd,
                   skin=bool(stock.previewContainer.context.skin))
finally:
    PreviewWnd.CloseIfOpen()

result = dict(station=session.stationid, rows=rows, cleared=cleared)
