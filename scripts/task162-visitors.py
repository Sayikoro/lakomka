import json, sys

mode, path = sys.argv[1], sys.argv[2]
d = json.load(open(path))["data"]
items = d["items"]

if mode == "paginate":
    assert len(items) <= 2, len(items)
    assert d["total"] >= 3, d["total"]
    assert d["pages"] >= 2, d["pages"]
    assert d["page"] == 1, d
elif mode == "human":
    assert len(items) >= 1, items
    for it in items:
        assert it["bot_visits"] < it["visits"], it
elif mode == "bot":
    assert len(items) >= 1, items
    for it in items:
        assert it["bot_visits"] >= it["visits"], it
else:
    raise SystemExit("unknown mode " + mode)
print("ok_" + mode)
