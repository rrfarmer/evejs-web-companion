from carbonui.control.link import Link
from carbonui.util.bunch import Bunch
from eve.client.script.ui.shared.neocom.evemail import NewNewMessage

draft = NewNewMessage.Open(windowID='gridcheckMailPreviewLinkDrop')
rows = []
try:
    for typeID, text in [(4061, 'Preview Sterling'), (38009, 'Preview Badger SKIN')]:
        url = 'preview:%d' % typeID
        link = Bunch(url=url, linkText=text)
        nodes = Link.GetDragData.im_func(link)
        draft.messageedit.OnDropData(None, nodes)
        rows.append({'url': nodes[0].url, 'text': nodes[0].displayText,
                     'guid': nodes[0].__guid__})
    body = draft.messageedit.GetValue()
finally:
    draft.Close()
result = {'station': session.stationid, 'rows': rows, 'body': body}
