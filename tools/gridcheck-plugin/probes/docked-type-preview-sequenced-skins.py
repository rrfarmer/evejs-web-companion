"""Measure activated sequenced SKINs in the native Badger Preview panel."""
import blue
from cosmetics.client.shipSkinLicensesSvc import get_ship_skin_license_svc
from eve.client.script.ui.shared.preview import PreviewWnd
from eve.client.script.ui.shared.skins.defaultSkinSettings import clear_default_skin_for_hull, get_default_skin_id_for_hull, set_default_skin_for_hull
from eve.client.script.ui.shared.skins.skinPanel import SkinEntrySlot, ThirdPartySkinEntry
from utillib import KeyVal


def wait_for(predicate, message):
    for attempt in xrange(100):
        value = predicate()
        if value:
            return value
        blue.synchro.SleepWallclock(120)
    raise RuntimeError(message)


def skin_rows(group):
    return [slot.entry for slot in sorted(group._entries, key=group._GetEntrySortKey) if isinstance(slot, SkinEntrySlot)]


def row_names(group):
    return [row.skin.name for row in skin_rows(group)]


hull = 648
if session.charid != 140000003 or session.stationid != 60012607:
    raise RuntimeError('Expected the disposable Arnon pilot')

licenses = get_ship_skin_license_svc().get_my_licenses().values()
inventory = sorted([(license.skin_design.name, license.skin_design.ship_type_id, license.activated)
                    for license in licenses if license.skin_design.name.startswith('Preview ')])
previous = get_default_skin_id_for_hull(hull)
try:
    clear_default_skin_for_hull(hull)
    sm.GetService('preview').PreviewType(35832, animate=False)
    wnd = wait_for(PreviewWnd.GetIfOpen, 'No Preview')
    wait_for(lambda: wnd.title.text == 'Astrahus', 'No Astrahus view')
    wnd.OnDropData(None, [KeyVal(typeID=hull)])
    wait_for(lambda: wnd.title.text == 'Badger' and wnd.skinPanel.loaded, 'No Badger panel')
    group = wnd.skinPanel._licensedSkinGroup
    initial = row_names(group)
    row = next(row for row in skin_rows(group) if isinstance(row, ThirdPartySkinEntry))
    name = row.skin.name
    creator = row.skin.skin_data.creator_character_id
    detail = [(child.name, child.text) for child in row.textCont.children if child.name in ('durationText', 'madeBy')]
    unlicensed = row_names(wnd.skinPanel._unlicensedSkinGroup)
    row.SetDefaultSkin()
    reordered = wait_for(lambda: (wnd.skinPanel.loaded and row_names(wnd.skinPanel._licensedSkinGroup)[:1] == [name]
                                  and row_names(wnd.skinPanel._licensedSkinGroup)), 'Default SKIN did not sort first')
    painted_by_default = bool(wnd.skinController.previewed)
    row = next(row for row in skin_rows(wnd.skinPanel._licensedSkinGroup) if row.skin.name == name)
    row.OnClick()
    wait_for(lambda: getattr(getattr(wnd.previewContainer.context, 'skin', None), 'name', None) == name,
             'Sequenced skin did not preview')
    picked = wnd.skinController.previewed.name
    retained_zoom = not wnd.previewContainer.context.resetZoom
    row.OnClick()
    wait_for(lambda: wnd.skinController.previewed is None and wnd.previewContainer.context.skin is None, 'Preview did not clear')
finally:
    PreviewWnd.CloseIfOpen()
    if previous is None:
        clear_default_skin_for_hull(hull)
    else:
        set_default_skin_for_hull(hull, previous)

result = dict(station=session.stationid, pilot=session.charid, inventory=inventory, initial=initial,
              unlicensed=unlicensed, creator=creator, detail=detail, reordered=reordered,
              picked=picked, retainedZoom=retained_zoom, paintedByDefault=painted_by_default)
