import importlib.util, pathlib
MM = pathlib.Path(r'D:\Ohter\DD2ModTools\REME\REME\modules\asset_browser\hashing\mmh3\pymmh3.py')
spec = importlib.util.spec_from_file_location("pymmh3", MM)
mm = importlib.util.module_from_spec(spec); spec.loader.exec_module(mm)
h = lambda s: mm.hashUTF16(s) & 0xFFFFFFFF
target = 3570460463
cands = [
 "natives/stm/character/_kit/_equipment/tops/012/tops_012_bd_f.mesh.260421070",
 "tops_012_bd_f.mesh.260421070",
 "tops_012_bd_f",
 "character/_kit/_equipment/tops/012/tops_012_bd_f.mesh",
 "Character/_kit/_equipment/tops/012/tops_012_bd_f.mesh",
 "natives/stm/character/_kit/_equipment/tops/012/tops_012_bd_f.mesh",
 "character/_kit/_equipment/tops/012/tops_012_bd_f",
 "/character/_kit/_equipment/tops/012/tops_012_bd_f.mesh",
]
for c in cands:
    v = h(c)
    print(('*' if v == target else ' '), v, c)
