"""Measure the live first-party SKIN drawer in native Preview."""
import blue
from eve.client.script.ui.shared.preview import PreviewWnd
from eve.client.script.ui.shared.skins.skinPanel import SkinEntrySlot
from utillib import KeyVal


def wait_for(predicate, label):
    for attempt in xrange(120):
        value = predicate()
        if value:
            return value
        blue.synchro.SleepWallclock(120)
    raise RuntimeError(label)


def open_badger():
    sm.GetService('preview').PreviewType(35832, animate=False)
    wnd = wait_for(PreviewWnd.GetIfOpen, 'No structure Preview')
    wait_for(lambda: wnd.title.text == 'Astrahus', 'No structure title')
    structure = dict(enabled=wnd.IsPanelEnabled(), expanded=bool(wnd.IsPanelExpanded()))
    wnd.OnDropData(None, [KeyVal(typeID=648)])
    wait_for(lambda: wnd.title.text == 'Badger' and wnd.skinPanel.loaded, 'Badger panel did not load')
    return wnd, structure


def group_rows(group):
    rows = sorted(group._entries, key=group._GetEntrySortKey)
    return [dict(skinID=row.entry.skin.skinID, material=row.entry.skin.materialSetID, name=row.entry.skin.name)
            for row in rows if isinstance(row, SkinEntrySlot)]


original_preference = settings.user.ui.Get('previewPanel', 1)
try:
    settings.user.ui.Set('previewPanel', 1)
    wnd, structure = open_badger()
    panel = wnd.skinPanel
    blue.synchro.SleepWallclock(450)
    opening = dict(expanded=bool(wnd.IsPanelExpanded()), width=wnd.sidePanelWrapper.width, paragon=bool(panel._paragonHubSection.display))
    licensed = dict(label=panel._licensedSkinGroup.label.text, rows=group_rows(panel._licensedSkinGroup),
                    collapsed=getattr(panel._licensedSkinGroup, 'collapsed', None))
    unlicensed = dict(label=panel._unlicensedSkinGroup.label.text, rows=group_rows(panel._unlicensedSkinGroup),
                      collapsed=getattr(panel._unlicensedSkinGroup, 'collapsed', None))
    row = next(row.entry for row in panel._unlicensedSkinGroup._entries if isinstance(row, SkinEntrySlot) and row.entry.skin.materialSetID == 12)
    row.OnClick()
    wait_for(lambda: getattr(getattr(wnd.previewContainer.context, 'skin', None), 'materialSetID', None) == 12, 'SKIN selection failed')
    selected = wnd.skinController.previewed.materialSetID
    row.OnClick()
    wait_for(lambda: wnd.skinController.previewed is None and getattr(wnd.previewContainer.context, 'skin', None) is None, 'Second selection did not clear')
    wnd.ToggleSidePanel()
    blue.synchro.SleepWallclock(450)
    collapsed_width = wnd.sidePanelWrapper.width
    collapsed = bool(wnd.IsPanelExpanded())
    PreviewWnd.CloseIfOpen()
    reopened, _ = open_badger()
    restored = bool(reopened.IsPanelExpanded())
    reopened.ToggleSidePanel()
    blue.synchro.SleepWallclock(450)
    reopened_width = reopened.sidePanelWrapper.width
finally:
    PreviewWnd.CloseIfOpen()
    settings.user.ui.Set('previewPanel', original_preference)

result = dict(station=session.stationid, structure=structure, opening=opening, licensed=licensed, unlicensed=unlicensed,
              selected=selected, cleared=True, collapsed=collapsed, collapsedWidth=collapsed_width,
              restored=restored, reopenedWidth=reopened_width)
