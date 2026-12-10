"""Read native system and hostile controls for selected Agency escalations."""
from carbonui.primitives.container import Container
from eve.client.script.ui.shared.agencyNew.ui.contentPageInfoConts.systemInfoContainer import SystemInfoContainer
from eve.client.script.ui.shared.agencyNew.ui.controls.enemyInfoCont import EnemyInfoCont
from eve.client.script.ui.shared.agencyNew.contentPieces.escalationContentPiece import EscalationContentPiece
from utillib import KeyVal


def observe():
    if not session.stationid:
        raise RuntimeError('Expected a docked pilot')
    root = Container()
    system = session.solarsystemid2
    caption = SystemInfoContainer(parent=root)
    enemy = EnemyInfoCont(parent=root)
    info = sm.GetService('info')
    calls = []
    def record(typeID, itemID, **kwargs):
        calls.append([typeID, itemID])
    info.ShowInfo = record
    try:
        caption.UpdateContentPiece(KeyVal(solarSystemID=system))
        icon = caption.systemInfoIcon
        icon.OnClick()
        system_control = dict(size=[icon.width, icon.height], texture=icon.texturePath, target=calls[-1])
        samples = []
        for owner_id in (500016, 1000043, 500021):
            row = KeyVal(destDungeon=KeyVal(factionID=owner_id))
            site = EscalationContentPiece(escalationSite=row, solarSystemID=system)
            enemy.Update(site.GetEnemyOwnerID(), site.GetEnemyOwnerTypeID())
            sprite = enemy.enemySprite
            sample = dict(id=owner_id, type=site.GetEnemyOwnerTypeID(),
                          label=unicode(enemy.enemyLabel.text), visible=bool(sprite.display), offset=enemy.enemyLabel.left)
            if sprite.display:
                sprite.OnClick()
                drop = sprite.GetDragData()[0]
                sample.update(size=[sprite.width, sprite.height], texture=sprite.icon.texturePath, target=calls[-1],
                              dragType=drop.info.typeID, dragID=drop.itemID)
            samples.append(sample)
        return dict(station=session.stationid, system=system, systemControl=system_control, hostiles=samples)
    finally:
        del info.ShowInfo
        root.Close()


result = observe()
