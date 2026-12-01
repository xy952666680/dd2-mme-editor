import time, urllib.request
P = "http://127.0.0.1:51236"
def t(url, n=3):
    out = []
    for _ in range(n):
        s = time.perf_counter()
        with urllib.request.urlopen(url) as r:
            d = r.read()
        out.append((time.perf_counter() - s) * 1000)
    return f"{min(out):.0f} ms (size {len(d)//1024} KB)"
print("mesh  tops_012_bd_f :", t(P + "/api/mesh?name=tops_012_bd_f"))
print("mesh  pants_900_wl_f:", t(P + "/api/mesh?name=pants_900_wl_f"))
print("mdf   tops_012_bd_f :", t(P + "/api/mdf?name=tops_012_bd_f"))
print("deps  tops_012_bd_f :", t(P + "/api/deps?mesh=tops_012_bd_f"))
print("materials           :", t(P + "/api/materials?mesh=tops_012_bd_f"))
print("data  (全部样式)     :", t(P + "/api/data", 1))
