"""Measure selected and unselected subsystem Show Info entry points in native Preview."""
import blue
from eve.client.script.ui.shared.preview import PreviewWnd
from eve.client.script.ui.station.assembleModularShip import AssembleShip
from utillib import KeyVal


def wait_for(read, description):
    for attempt in xrange(120):
        value = read()
        if value:
            return value
        blue.synchro.SleepWallclock(100)
    raise RuntimeError('Timed out waiting for %s' % description)


def observe():
    type_id = 29984
    preview = sm.GetService('preview')
    info_service = sm.GetService('info')
    original_show_info = info_service.ShowInfo
    calls = []

    def capture_show_info(request_type, item_id=None, *args, **kwargs):
        window = original_show_info(request_type, item_id, *args, **kwargs)
        calls.append((request_type, item_id, window))
        return window

    wnd = preview.PreviewType(35832, animate=False)
    info_service.ShowInfo = capture_show_info
    try:
        wait_for(lambda: wnd.title.text, 'structure Preview')
        wnd.OnDropData(None, [KeyVal(typeID=type_id)])
        chooser = wait_for(lambda: AssembleShip.GetIfOpen('PreviewSubSystems'), 'subsystem picker')
        wait_for(lambda: getattr(wnd.previewContainer.context, 'typeID', None) == type_id,
                 'Tengu model')
        selected = chooser.getSubSystems()
        rows = []
        for subsystem in (45589, 45590, 45603):
            row = wait_for(lambda: next((node.panel for node in chooser.scroll.GetNodes()
                                         if node.typeID == subsystem and node.panel is not None), None),
                           'subsystem row %s' % subsystem)
            icon = row.sr.infoicon
            icon.OnClick()
            request_type, item_id, info = wait_for(
                lambda: next((call for call in calls if call[0] == subsystem and call[2]), None),
                'subsystem Show Info %s' % subsystem)
            def window_type():
                content = getattr(info, 'info_content', None)
                return getattr(content, 'type_id', None) or getattr(info, 'typeID', None)

            shown_type = wait_for(window_type, 'loaded subsystem Info %s' % subsystem)
            rows.append(dict(typeID=subsystem, selected=subsystem in selected.values(),
                             windowType=shown_type, requestedType=request_type, itemID=item_id,
                             icon=icon.default_texturePath, stable=chooser.getSubSystems() == selected))
            info.Close()
        return dict(station=session.stationid, typeID=type_id, rows=rows,
                    selected=selected.items(), stillOpen=PreviewWnd.GetIfOpen() is wnd)
    finally:
        info_service.ShowInfo = original_show_info
        PreviewWnd.CloseIfOpen()


result = observe()
