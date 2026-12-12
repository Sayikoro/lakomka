import json, sys

data = json.load(open(sys.argv[1]))["data"]
v = data["visitors"]
assert v["total"] >= 3, v
assert v["humans"] >= 1, v
assert v["bots"] >= 1, v
assert v["returned"] >= 1, v
utm = data["utm_sources"]
row = [r for r in utm if r["source"] == "test-162"]
assert row, utm
assert row[0]["visits"] >= 2, row
assert row[0]["visitors"] >= 1, row
print("summary_ok")
