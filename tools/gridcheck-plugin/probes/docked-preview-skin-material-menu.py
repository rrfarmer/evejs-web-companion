"""Measure where first-party SKIN row commands open in native Preview."""
import blue
from carbonui.uicore import uicore
from eve.client.script.ui.shared.info.panels.PanelSkinMaterial import PanelSkinMaterial
from eve.client.script.ui.shared.market.marketbase import RegionalMarket
from eve.client.script.ui.shared.preview import PreviewWnd
from eve.client.script.ui.shared.skins.skinPanel import SkinEntrySlot
from utillib import KeyVal


def wait_for(predicate, message):
    for attempt in xrange(100):
        value = predicate()
        if value:
            return value
        blue.synchro.SleepWallclock(120)
    raise RuntimeError(message)


def find_panel(parent):
    if isinstance(parent, PanelSkinMaterial):
        return parent
    for child in getattr(parent, 'children', []):
        panel = find_panel(child)
        if panel:
            return panel


def current_info(material_id):
    for window in uicore.registry.GetWindows():
        content = getattr(window, 'info_content', None)
        if content and getattr(content, 'type_id', None) == 34870 and getattr(content, 'item_id', None) == material_id:
            if not window.isLoading:
                return window


def inspect_row(row):
    row.ShowMaterialInfo()
    window = wait_for(lambda: current_info(row.skin.materialID), 'Material info did not open')
    initial_tab = window.info_content.maintabs.GetSelectedID()
    window.info_content.maintabs.ShowPanelByName('Attributes')
    def loaded():
        panel = find_panel(window.GetMainArea())
        return panel if panel and len(panel.scroll.GetNodes()) > 1 else None
    panel = wait_for(loaded, 'Attributes did not load')
    info_rows = panel.scroll.GetNodes()
    sample = dict(materialID=row.skin.materialID, name=row.skin.name, caption=window.GetCaption(),
                  header=window.info_content.captionText, heading=info_rows[0].label,
                  initialTab=initial_tab[0] if initial_tab else None,
                  hulls=[dict(typeID=node.typeID, name=node.label) for node in info_rows[1:]],
                  menu=[entry[0] for entry in row.GetMenu() if entry and entry[0] in ('Show Info', 'View Market Details')])
    window.Close()
    licenses = sm.GetService('cosmeticsSvc').GetLicencesForTypeWithMaterial(648, row.skin.materialID)
    row.OpenMarketWindow()
    market = wait_for(RegionalMarket.GetIfOpen, 'Regional Market did not open')
    loaded = wait_for(lambda: market.sr.market.sr.marketdata.children and market.sr.market.sr.marketdata.children[0].GetInvTypeID(),
                      'Market type did not load')
    sample['marketTypeID'] = loaded
    sample['licenses'] = list(licenses)
    RegionalMarket.CloseIfOpen()
    return sample


try:
    sm.GetService('preview').PreviewType(35832, animate=False)
    wnd = wait_for(PreviewWnd.GetIfOpen, 'No structure Preview')
    wait_for(lambda: wnd.title.text == 'Astrahus', 'No structure model')
    wnd.OnDropData(None, [KeyVal(typeID=648)])
    wait_for(lambda: wnd.title.text == 'Badger' and wnd.skinPanel.loaded, 'No Badger SKIN panel')
    slots = wnd.skinPanel._unlicensedSkinGroup._entries
    rows = [inspect_row(next(slot.entry for slot in slots if isinstance(slot, SkinEntrySlot) and slot.entry.skin.materialSetID == target))
            for target in (12, 75)]
finally:
    PreviewWnd.CloseIfOpen()
    RegionalMarket.CloseIfOpen()

result = dict(station=session.stationid, rows=rows)
