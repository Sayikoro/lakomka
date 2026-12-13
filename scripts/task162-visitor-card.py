import json, sys

mode, path = sys.argv[1], sys.argv[2]

if mode == "detail":
    d = json.load(open(path))["data"]
    v, s, tl, pages, types = d["visitor"], d["sessions"], d["timeline"], d["pages"], d["event_types"]
    assert v["vid"].startswith("t162"), v["vid"]
    assert v["visits"] == 2, v
    assert v["pageviews"] == 4, v
    assert len(s) >= 2, len(s)
    sids = {x["id"] for x in s}
    assert all(e["session_id"] in sids for e in tl), "в таймлайне чужие сессии"
    assert types.get("pageview", 0) >= 4, types
    paths = {p["path"] for p in pages}
    assert "/catalog" in paths, paths
    cat = next(p for p in pages if p["path"] == "/catalog")
    assert cat["views"] == 2 and cat["visits"] == 2, cat
    # визиты в карточке идут в хронологическом порядке (first_seen ASC)
    fs = [x["first_seen"] for x in s]
    assert fs == sorted(fs), fs
elif mode == "error":
    j = json.load(open(path))
    assert "error" in j, j
else:
    raise SystemExit("unknown mode " + mode)
print("ok_" + mode)
