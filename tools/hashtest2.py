def murmur3_32(data: bytes, seed=0):
    c1, c2 = 0xcc9e2d51, 0x1b873593
    h = seed & 0xFFFFFFFF
    n = len(data) // 4 * 4
    for i in range(0, n, 4):
        k = int.from_bytes(data[i:i+4], 'little')
        k = (k * c1) & 0xFFFFFFFF
        k = ((k << 15) | (k >> 17)) & 0xFFFFFFFF
        k = (k * c2) & 0xFFFFFFFF
        h ^= k
        h = ((h << 13) | (h >> 19)) & 0xFFFFFFFF
        h = (h * 5 + 0xe6546b64) & 0xFFFFFFFF
    tail = data[n:]
    if tail:
        k = int.from_bytes(tail, 'little')
        k = (k * c1) & 0xFFFFFFFF
        k = ((k << 15) | (k >> 17)) & 0xFFFFFFFF
        k = (k * c2) & 0xFFFFFFFF
        h ^= k
    h ^= len(data)
    h ^= h >> 16
    h = (h * 0x85ebca6b) & 0xFFFFFFFF
    h ^= h >> 13
    h = (h * 0xc2b2ae35) & 0xFFFFFFFF
    h ^= h >> 16
    return h

targets = {3570460463: "tops_012_bd_f.gpuc", 135205692: "helm_001_f.gpuc"}
bases = ["tops_012_bd_f", "helm_001_f"]
paths = []
for b in bases:
    paths += [
        b, b + ".mesh", b + ".mesh.260421070",
        "natives/stm/character/_kit/_equipment/tops/012/" + b + ".mesh.260421070",
        "character/_kit/_equipment/tops/012/" + b + ".mesh",
        "Character/_kit/_equipment/tops/012/" + b + ".mesh",
    ]
encs = {
    "utf16le": lambda s: s.encode("utf-16-le"),
    "utf8": lambda s: s.encode("utf-8"),
    "ascii": lambda s: s.encode("ascii", "ignore"),
}
for p in paths:
    for ename, enc in encs.items():
        v = murmur3_32(enc(p))
        if v in targets:
            print("HIT", targets[v], "|", ename, "|", p, "=", v)
print("done")
