"""Measure licensed first-party SKIN rows and default controls in native Preview."""
import blue
from eve.client.script.ui.shared.preview import PreviewWnd
from eve.client.script.ui.shared.skins.defaultSkinSettings import clear_default_skin_for_hull, get_default_skin_id_for_hull, set_default_skin_for_hull
from eve.client.script.ui.shared.skins.skinPanel import SkinEntrySlot
from utillib import KeyVal

HULL = 648
SELECTED = 2331


def wait_for(predicate, message):
    for attempt in xrange(100):
        value = predicate()
        if value:
            return value
        blue.synchro.SleepWallclock(120)
    raise RuntimeError(message)


def open_panel():
    sm.GetService('preview').PreviewType(35832, animate=False)
    wnd = wait_for(PreviewWnd.GetIfOpen, 'No Preview')
    wait_for(lambda: wnd.title.text == 'Astrahus', 'No Astrahus view')
    wnd.OnDropData(None, [KeyVal(typeID=HULL)])
    wait_for(lambda: wnd.title.text == 'Badger' and wnd.skinPanel.loaded, 'No Badger panel')
    return wnd


def entries(group):
    return [slot.entry for slot in sorted(group._entries, key=group._GetEntrySortKey) if isinstance(slot, SkinEntrySlot)]


def snapshot(wnd):
    return [dict(skinID=row.skin.skinID, name=row.skin.name, material=row.skin.materialSetID)
            for row in entries(wnd.skinPanel._licensedSkinGroup)]


if session.charid != 140000003 or session.stationid != 60012607:
    raise RuntimeError('Expected the disposable Arnon pilot')
previous = get_default_skin_id_for_hull(HULL)
try:
    clear_default_skin_for_hull(HULL)
    wnd = open_panel()
    initial = snapshot(wnd)
    unlicensed = len(entries(wnd.skinPanel._unlicensedSkinGroup))
    row = next(row for row in entries(wnd.skinPanel._licensedSkinGroup) if row.skin.skinID == SELECTED)
    hint = row.defaultButtonIcon.hint
    row.SetDefaultSkin()
    wait_for(lambda: wnd.skinPanel.loaded and snapshot(wnd)[0]['skinID'] == SELECTED, 'Default row did not sort first')
    after_set = get_default_skin_id_for_hull(HULL)
    reordered = snapshot(wnd)
    previewed_when_set = wnd.skinController.previewed
    PreviewWnd.CloseIfOpen()
    wnd = open_panel()
    reopened_order = snapshot(wnd)
    row = next(row for row in entries(wnd.skinPanel._licensedSkinGroup) if row.skin.skinID == SELECTED)
    remove_hint = row.removeDefaultButtonIcon.hint
    row.RemoveDefaultSkin()
    cleared_order = snapshot(wnd)
    after_clear = get_default_skin_id_for_hull(HULL)
    row.OnClick()
    wait_for(lambda: getattr(getattr(wnd.previewContainer.context, 'skin', None), 'materialSetID', None) == 12, 'Licensed SKIN did not preview')
    picked = wnd.skinController.previewed.skinID
finally:
    PreviewWnd.CloseIfOpen()
    if previous is None:
        clear_default_skin_for_hull(HULL)
    else:
        set_default_skin_for_hull(HULL, previous)

result = dict(station=session.stationid, pilot=session.charid, initial=initial, unlicensed=unlicensed,
              reordered=reordered, reopened=reopened_order, immediateClearOrder=cleared_order,
              set=after_set, cleared=after_clear, picked=picked, hint=hint, removeHint=remove_hint,
              previewedWhenSet=bool(previewed_when_set))
