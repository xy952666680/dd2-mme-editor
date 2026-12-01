import zlib
def murmur3_32(data, seed=0):
    c1, c2 = 0xcc9e2d51, 0x1b873593
    h = seed & 0xFFFFFFFF
    n = len(data)//4*4
    for i in range(0, n, 4):
        k = int.from_bytes(data[i:i+4], 'little')
        k = (k*c1) & 0xFFFFFFFF; k = ((k<<15)|(k>>17)) & 0xFFFFFFFF; k = (k*c2) & 0xFFFFFFFF
        h ^= k; h = ((h<<13)|(h>>19)) & 0xFFFFFFFF; h = (h*5+0xe6546b64) & 0xFFFFFFFF
    tail = data[n:]
    if tail:
        k = int.from_bytes(tail, 'little')
        k = (k*c1) & 0xFFFFFFFF; k = ((k<<15)|(k>>17)) & 0xFFFFFFFF; k = (k*c2) & 0xFFFFFFFF
        h ^= k
    h ^= len(data); h ^= h>>16; h = (h*0x85ebca6b) & 0xFFFFFFFF
    h ^= h>>13; h = (h*0xc2b2ae35) & 0xFFFFFFFF; h ^= h>>16
    return h
def fnv1a(s):
    h = 0x811c9dc5
    for b in s:
        h ^= b; h = (h*0x01000193) & 0xFFFFFFFF
    return h
target = 3570460463
variants = []
for base in ["natives/stm/character/_kit/_equipment/tops/012/tops_012_bd_f.mesh.260421070",
             "character/_kit/_equipment/tops/012/tops_012_bd_f.mesh",
             "tops_012_bd_f.mesh.260421070", "tops_012_bd_f"]:
    variants.append(base)
tests = {}
for v in variants:
    b16 = v.encode('utf-16-le'); b8 = v.encode('utf-8')
    tests[f"mm3 utf16 {v}"] = murmur3_32(b16)
    tests[f"mm3 low(upper) {v}"] = murmur3_32(v.upper().encode('utf-16-le'))
    tests[f"mm3 utf8 {v}"] = murmur3_32(b8)
    tests[f"crc32 {v}"] = zlib.crc32(b8) & 0xFFFFFFFF
    tests[f"fnv1a {v}"] = fnv1a(b8)
    tests[f"fnv1a16 {v}"] = fnv1a(b16)
for k, val in tests.items():
    if val == target: print("HIT", k, val)
print("尝试", len(tests), "种组合，命中数见上（无输出=没命中）")
