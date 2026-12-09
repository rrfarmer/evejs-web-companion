"""List the installed client's local corporation and capsuleer delivery stacks."""
from eve.client.script.ui.services import inventorysvc

venue = session.stationid or session.structureid
if not venue or not session.corpid:
    raise RuntimeError('Run with a docked pilot in a corporation')

inv_cache = sm.GetService('invCache')

def list_deliveries(container, flag):
    return [dict(itemID=row.itemID, typeID=row.typeID, ownerID=row.ownerID,
                 locationID=row.locationID, flagID=row.flagID, stacksize=row.stacksize)
            for row in inv_cache.GetInventory(container, session.corpid).List(flag)]

result = dict(character=session.charid, corporation=session.corpid, venue=venue,
              corporation_role=inventorysvc.HasCorpDeliveryRoles(),
              capsuleer_role=inventorysvc.HasCorpProjectManagerRoles(),
              corporation_rows=list_deliveries(const.containerCorpMarket, const.flagCorpDeliveries),
              capsuleer_rows=list_deliveries(const.containerCapsuleerDeliveries, const.flagCapsuleerDeliveries))
