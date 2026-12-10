"""Read the live New Eden Store availability for SKIN material hull rows."""
from itertools import chain
import blue
import localization
from eve.client.script.ui.view.viewStateConst import ViewState


cosmetics = sm.GetService('cosmeticsSvc')
vgs = sm.GetService('vgsService')
store = vgs.GetStore()
offers = store.GetOffers()
samples = []
for material_id in (12, 67, 3047, 3103):
    skins = cosmetics.static.GetSkinsForMaterialID(material_id)
    hull_ids = sorted(set(chain.from_iterable(skin.types for skin in skins)))
    rows = []
    for hull_id in hull_ids:
        license_ids = cosmetics.GetLicencesForTypeWithMaterial(hull_id, material_id)
        matches = store.SearchOffersByTypeIDs(license_ids) if license_ids else []
        rows.append(dict(hullID=hull_id, licenseIDs=license_ids, offerIDs=sorted(offer.id for offer in matches)))
    samples.append(dict(materialID=material_id, hullCount=len(rows), rows=rows))

opened = []
original_show_offer = vgs.ShowOffer


def record_offer(offer_id, category_id=None):
    opened.append(offer_id)
    return original_show_offer(offer_id, category_id)


try:
    vgs.ShowOffer = record_offer
    vgs.OpenStore(typeIds=cosmetics.GetLicencesForTypeWithMaterial(42685, 3047))
    for attempt in xrange(100):
        if opened:
            break
        blue.synchro.SleepWallclock(100)
    active = vgs.viewState.IsViewActive(ViewState.VirtualGoodsStore)
finally:
    vgs.ShowOffer = original_show_offer
    vgs.CloseView()

result = dict(station=session.stationid, totalOffers=len(offers), materials=samples, opened=opened, storeActive=active,
              plexLabel=localization.GetByLabel('UI/Skins/BuyWithAur'),
              iskLabel=localization.GetByLabel('UI/Skins/BuyWithIsk'))
