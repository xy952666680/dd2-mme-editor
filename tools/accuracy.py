import json, re, collections
d = json.load(open(r"C:/Users/xy952/d3.json", encoding="utf-8"))
clsp = set()
for line in open(r"C:/Users/xy952/dd2-mod-kit/dd2.list", encoding="utf-8", errors="ignore"):
    m = re.search(r"/([a-z0-9_]+)\.clsp\.", line)
    if m: clsp.add(m.group(1))
h2n = {r[1]: r[0] for r in d["res"]}
for idx, label in [(6, "UseChain"), (7, "UseGpuCloth"), (8, "UseShellFur")]:
    agree = total = 0
    for s in d["styles"]:
        for k, v in s["p"].items():
            if v[idx] not in ("0", "1"): continue
            n = h2n.get(int(v[0]))
            if not n: continue
            pred = "1" if n in clsp else "0"
            total += 1
            if pred == v[idx]: agree += 1
    print(f"{label}: 按 clsp 预测一致率 {agree}/{total} = {agree/total*100:.1f}%")
