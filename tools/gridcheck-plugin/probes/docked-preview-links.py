"""Measure native link-registry routing for structure, ship and SKIN Preview links."""
import blue
from evelink.client.registry import Registry
from eve.client.script.ui.shared.info.shipInfoConst import TAB_SKINS
from eve.client.script.ui.shared.preview import PreviewWnd, parse_preview_url, register_link_handlers


def wait_for(predicate, message):
    for attempt in xrange(200):
        value = predicate()
        if value:
            return value
        blue.synchro.SleepWallclock(100)
    raise RuntimeError(message)


registry = Registry()
register_link_handlers(registry)
handler = registry.get_handler_for('preview:35832')
info_service = sm.GetService('info')
rows = []
try:
    for url in ('preview:35832', 'preview:4061', 'preview:648', 'preview:38009'):
        type_id = parse_preview_url(url)
        registry.get_handler_for(url)(url)
        if type_id in (648, 38009):
            want_skin = type_id == 38009

            def matching_ship():
                for window in info_service._GetOpenWindowsForType(648):
                    if window.typeID == 648 and window._selectedTab == TAB_SKINS:
                        skin = (window.params or {}).get('skin')
                        if bool(skin) == want_skin:
                            return window
                return None

            window = wait_for(matching_ship, 'Ship information SKINs tab did not open')
            skin = (window.params or {}).get('skin')
            rows.append(dict(typeID=type_id, window='shipInfo', hull=window.typeID,
                             tab='skins', material=skin.materialSetID if skin else None))
        else:
            wnd = wait_for(lambda: PreviewWnd.GetIfOpen() and PreviewWnd.GetIfOpen().typeID == type_id and
                           PreviewWnd.GetIfOpen().title.text and PreviewWnd.GetIfOpen(), 'Object Preview did not open')
            rows.append(dict(typeID=type_id, window='previewWnd', title=wnd.title.text))
finally:
    PreviewWnd.CloseIfOpen()
    for window in list(info_service._GetOpenWindowsForType(648)):
        window.Close()

result = dict(pilot=session.charid, station=session.stationid, hint=handler.get_hint('preview:35832'),
              bold=handler.bold, rows=rows)
