"""The native pilot's mission journal (agentMgr.GetMyJournalDetails) as the client holds it: each mission's state, type,
title, agent, expiry and bookmarks; nothing is accepted or changed."""
import blue

def safe(fn):
    try:
        return fn()
    except Exception as exc:
        return 'error: %s' % exc

def measure():
    details = sm.RemoteSvc('agentMgr').GetMyJournalDetails()
    missions = details[0] if isinstance(details, (list, tuple)) and details else details
    out = []
    for m in (missions or []):
        row = {}
        for i, v in enumerate(m if isinstance(m, (list, tuple)) else [m]):
            row[str(i)] = str(v)[:200]
        out.append(row)
    return dict(count=len(out), missions=out[:10], raw=str(details)[:1500], station=session.stationid, character=session.charid)

result = safe(measure)
