import json, re, collections, urllib.request
d = json.load(open(r"C:/Users/xy952/d3.json", encoding="utf-8"))
ext = collections.defaultdict(set)
for line in open(r"C:/Users/xy952/dd2-mod-kit/dd2.list", encoding="utf-8", errors="ignore"):
    m = re.search(r"/([a-z0-9_]+)\.(chain|clsp|gpuc)\.", line)
    if m: ext[m.group(2)].add(m.group(1))
h2n = {r[1]: r[0] for r in d["res"]}
def tab(flag_idx, label):
    c = collections.Counter()
    for s in d["styles"]:
        for k, v in s["p"].items():
            n = h2n.get(int(v[0]))
            if not n: continue
            f = v[flag_idx]
            c[(f, "clsp" if n in ext["clsp"] else "-")] += 1
    print(label, dict(c))
tab(6, "UseChain ")
tab(7, "UseGpuCloth ")
tab(8, "UseShellFur ")
