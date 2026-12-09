"""Read the native link menus for plain systems and staged mission bookmark URLs."""
import carbonui.text.styles
import localization
from carbonui import const as uiconst
from carbonui.control.contextMenu.menuDataFactory import CreateMenuDataFromRawTuples
from carbonui.primitives.container import Container


def read_menu(host, system, suffix=''):
    name = unicode(cfg.evelocations.Get(system).locationName)
    url = 'showinfo:5//%s%s' % (system, suffix)
    label = carbonui.text.styles.TextBody(parent=host, text='<url=%s>%s</url>' % (url, name))
    label._mouseOverUrl = url
    data = CreateMenuDataFromRawTuples(label.GetMenu())
    return dict(url=url, system=system, menu=[dict(path=row.GetLabelPath(), text=unicode(row.GetText()))
                                             for row in data.GetEntries() if row is not None])


def observe():
    if session.stationid != 60000457 or session.solarsystemid2 != 30000143:
        raise RuntimeError('Start docked in the staged Niyabainen station')
    host = Container(parent=uicore.layer.main, state=uiconst.UI_HIDDEN)
    try:
        local = 30000143
        remote = 30000144
        bookmark = '//125.5//-2048//75//3017115,3018699//0//'
        return dict(pilot=session.charid, station=session.stationid, language=localization.util.GetLanguageID(),
                    local=read_menu(host, local), remote=read_menu(host, remote),
                    localDungeon=read_menu(host, local, bookmark + 'dungeon'),
                    remoteDungeon=read_menu(host, remote, bookmark + 'dungeon'),
                    remoteAgentHome=read_menu(host, remote, bookmark + 'agenthomebase'))
    finally:
        host.Close()


result = observe()
