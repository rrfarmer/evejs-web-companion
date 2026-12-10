"""Read the live New Eden Store view when opened for a SKIN product list."""
import blue
from eve.client.script.ui.view.viewStateConst import ViewState
from eve.client.script.ui.view.aurumstore.aurumStoreContainer import AurumStoreContainer, GetSortOrder

vgs = sm.GetService('vgsService')
views = sm.GetService('viewState')
view_name = ViewState.VirtualGoodsStore
store = vgs.GetStore()
cosmetics = sm.GetService('cosmeticsSvc')
sunesis = cosmetics.GetLicencesForTypeWithMaterial(42685, 3047)
pacifier = cosmetics.GetLicencesForTypeWithMaterial(44993, 3103)
rows = []
shown = []
listed = []
original_show = vgs.ShowOffer
view = views.GetView(view_name)


def track_offer(offer_id, category_id=None):
    shown.append([offer_id, category_id])
    return original_show(offer_id, category_id)


def sample(types):
    shown[:] = []
    listed[:] = []
    expected = store.SearchOffersByTypeIDs(types)
    start = str(views.GetCurrentView().name)
    vgs.OpenStore(typeIds=types)
    active = loaded = False
    for attempt in xrange(120):
        active = views.IsViewActive(view_name)
        loaded = active and view.IsLoaded()
        if loaded:
            break
        if attempt == 25 and not active and views.isOpeningView is None:
            vgs.OpenStore(typeIds=types)
        blue.synchro.SleepWallclock(100)
    container = getattr(view, 'storeContainer', None)
    grid = getattr(container, 'grid', None)
    grid_ids = [offer.id for offer in grid.GetOffers()] if loaded and grid else []
    return dict(types=types, expected=[offer.id for offer in expected], before=start, grid=grid_ids,
                active=active, loaded=loaded, shown=list(shown), listed=list(listed),
                page=getattr(container, 'page', None), current=str(views.GetCurrentView().name),
                opening=views.isOpeningView)


def store_state(view):
    container = view.storeContainer
    return (container.page, tuple(offer.id for offer in container.grid.GetOffers()),
            tuple(tuple(row) for row in shown))


original_set = AurumStoreContainer.SetOffers


def track_list(self, offers):
    listed.append([offer.id for offer in offers])
    return original_set(self, offers)


try:
    vgs.ShowOffer = track_offer
    AurumStoreContainer.SetOffers = track_list
    for types in (list(sunesis) + list(pacifier), sunesis):
        if views.IsViewActive(view_name):
            raise RuntimeError('Store was already active')
        rows.append(sample(types))
        if views.IsViewActive(view_name):
            before = store_state(view)
            vgs.OpenStore(typeIds=pacifier)
            blue.synchro.SleepWallclock(300)
            rows[-1]['reopenUnchanged'] = before == store_state(view)
            views.CloseSecondaryView()
            blue.synchro.SleepWallclock(200)
finally:
    AurumStoreContainer.SetOffers = original_set
    vgs.ShowOffer = original_show
    if views.IsViewActive(view_name):
        views.CloseSecondaryView()
result = dict(station=session.stationid, viewName=view_name, sort=GetSortOrder(), rows=rows)
