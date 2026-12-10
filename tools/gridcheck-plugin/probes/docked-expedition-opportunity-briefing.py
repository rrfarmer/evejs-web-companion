"""Measure the native Opportunities expedition briefing section."""
import blue
import carbonui.text.styles
import eveui
import localization
from carbonui.primitives.container import Container
from jobboard.client.ui.pages.details_page import DetailsSection


def observe():
    if not session.stationid:
        raise RuntimeError('Expected a docked pilot')
    live = sm.GetService('journal').GetEscalations()
    root = Container(parent=uicore.layer.main, align=eveui.Align.top_left, width=260, height=500)
    samples = []
    try:
        for message_id in (62618, 114288):
            section = DetailsSection(parent=root, title=localization.GetByLabel('UI/Common/Expeditions'),
                                     max_content_height=100)
            content = section.content_container
            text = carbonui.text.styles.TextBody(parent=content, align=eveui.Align.to_top,
                                                 text=localization.GetByMessageID(message_id))
            blue.pyos.synchro.SleepWallclock(350)
            def read():
                return dict(height=content.GetAbsoluteSize()[1], full=content.GetAutoSize()[1],
                            toggle=bool(section._expand_container.display), icon=section._caret_icon.texturePath)
            collapsed = read()
            expanded = None
            restored = None
            if collapsed['toggle']:
                section._toggle_expand()
                blue.pyos.synchro.SleepWallclock(300)
                expanded = read()
                section._toggle_expand()
                blue.pyos.synchro.SleepWallclock(300)
                restored = read()
            samples.append(dict(messageID=message_id, title=unicode(section.header.text), markup=unicode(text.text),
                                collapsed=collapsed, expanded=expanded, restored=restored))
            section.Close()
        return dict(station=session.stationid, live=len(live), width=root.width, samples=samples)
    finally:
        root.Close()


result = observe()
