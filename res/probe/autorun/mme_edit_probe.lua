-- MME 编辑探针: 一次导出全部装备样式（上衣/裤子/头盔/披风/背包/面饰/内衣）
-- 输出：reframework/data/mme_edit_probe.json
-- 说明：原来的 probe12 + probe13 合并成这一份；分类靠 key 前缀（Tops|Tops_205|Female），
--       编辑器按前缀分流，所以单文件即可。
local function enum_table(tn)
	local fwd, rev = {}, {}
	local t = sdk.find_type_definition(tn)
	if t == nil then return fwd, rev end
	for _, f in ipairs(t:get_fields()) do
		local ok, n, v = pcall(function() return f:get_name(), f:get_data(nil) end)
		if ok and v ~= nil and n ~= "value__" then
			local num = tonumber(v)
			if num then fwd[n] = num; rev[num] = n end
		end
	end
	return fwd, rev
end

local res = { styles = {}, enums = {}, missing = {}, enum_names = {} }
local rev = {}

local ENUMS = {
	-- 上衣 / 裤子
	"app.TopsStyle", "app.TopsWbMeshID", "app.TopsWbSkinID", "app.TopsBdSkinID",
	"app.TopsBtMeshID", "app.TopsAmMeshID", "app.TopsBdMeshID", "app.TopsAmSkinID",
	"app.TopsBtSkinID", "app.PantsStyle", "app.PantsLgMeshID", "app.PantsWlMeshID",
	"app.PantsLgSkinID", "app.PantsWlSkinID", "app.Gender",
	-- 头盔 / 披风 / 背包 / 面饰 / 内衣
	"app.HelmStyle", "app.MantleStyle", "app.BackpackStyle", "app.FacewearStyle", "app.UnderwearStyle",
	"app.HelmMeshID", "app.HelmSkinID", "app.MantleMeshID", "app.MantleSkinID",
	"app.BackpackMeshID", "app.BackpackSkinID",
	"app.HelmPartsEnable", "app.MantlePartsEnable",
}

for _, tn in ipairs(ENUMS) do
	local fwd, rv = enum_table(tn)
	local short = tn:gsub("^app%.", "")
	if #fwd == 0 then
		res.missing[#res.missing + 1] = short
		res.enums[short] = "missing"
	else
		res.enums[short] = "ok"
		res.enum_names[short] = fwd          -- 名称 -> 数值，用来核对“某个编号到底是不是样式”
	end
	rev[short] = rv
end

-- 数字 -> 名字：只在 MeshID / SkinID 里反查，避开样式号撞车
local function resolve(num)
	local hits = {}
	for short, rv in pairs(rev) do
		if short ~= "Gender" and rv[num] and (short:find("MeshID") or short:find("SkinID")) then
			hits[#hits + 1] = rv[num]
		end
	end
	return (#hits > 0) and hits[1] or nil
end

-- 物品名（跟着游戏当前语言）
local function item_name_for(kind, style_value)
	local im = sdk.get_managed_singleton("app.ItemManager")
	if im == nil then return nil end
	local ok, p = pcall(function() return im:call("getItemData(app." .. kind .. ")", style_value) end)
	if not ok or p == nil then return nil end
	local ok2, nm = pcall(function() return p:call("get_Name") end)
	if not ok2 or nm == nil then ok2, nm = pcall(function() return p._Name end) end
	if not ok2 or nm == nil then return nil end
	nm = tostring(nm)
	if nm == "" or nm == "Invalid" then return nil end
	return nm
end

local JOBS = {
	{ db = "_TopsDB",      kind = "TopsStyle",      style_key = "_TopsStyle",      prefix = "Tops" },
	{ db = "_PantsDB",     kind = "PantsStyle",     style_key = "_PantsStyle",     prefix = "Pants" },
	{ db = "_HelmDB",      kind = "HelmStyle",      style_key = "_HelmStyle",      prefix = "Helm" },
	{ db = "_MantleDB",    kind = "MantleStyle",    style_key = "_MantleStyle",    prefix = "Mantle" },
	{ db = "_BackpackDB",  kind = "BackpackStyle",  style_key = "_BackpackStyle",  prefix = "Backpack" },
	{ db = "_FacewearDB",  kind = "FacewearStyle",  style_key = "_Style", alt_key = "_FacewearStyle", prefix = "Facewear" },
	{ db = "_UnderwearDB", kind = "UnderwearStyle", style_key = "_Style", alt_key = "_UnderwearStyle", prefix = "Underwear" },
}

local ticks, done = 0, false
re.on_application_entry("UpdateBehavior", function()
	if done then return end
	ticks = ticks + 1
	if ticks % 180 ~= 0 then return end

	local mgr = sdk.get_managed_singleton("app.CharacterEditManager")
	if mgr == nil then return end

	local ok, err = pcall(function()
		-- 性别枚举：能读到就用游戏的，读不到退回已知的两个常量
		local genders = {}
		local g = rev["Gender"] or {}
		for num, nm in pairs(g) do
			if nm == "Female" or nm == "Male" then genders[#genders + 1] = { num, nm } end
		end
		if #genders == 0 then
			genders = { { 2776536455, "Male" }, { 1910070090, "Female" } }
		end

		local filled = 0
		for _, job in ipairs(JOBS) do
			local style_rev = rev[job.kind] or {}
			local db_by_gender = mgr[job.db]
			if db_by_gender ~= nil then
				for _, gpair in ipairs(genders) do
					local gnum, gname = gpair[1], gpair[2]
					local db = db_by_gender[gnum]
					if db ~= nil and db:call("get_Count") > 0 then
						filled = filled + 1
						for _, eo in pairs(db._entries) do
							local e = eo.value
							if e ~= nil then
								local raw = nil
								pcall(function() raw = tonumber(e[job.style_key]) end)
								if raw == nil and job.alt_key then
									pcall(function() raw = tonumber(e[job.alt_key]) end)
								end
								if raw ~= nil then
									local sname = style_rev[raw] or ("Unknown_" .. tostring(raw))
									local key = job.prefix .. "|" .. sname .. "|" .. gname
									local row = {
										style_name = sname,
										gender = gname,
										style_no = tonumber((sname:match("_(%d+)$"))),
									}
									pcall(function() row.item = item_name_for(job.kind, raw) end)
									for _, f in ipairs(e:get_type_definition():get_fields()) do
										local fn = f:get_name()
										local ok4, fv = pcall(function() return e[fn] end)
										if ok4 and fv ~= nil then
											local num = tonumber(fv)
											row[fn] = num ~= nil and num or tostring(fv)
											if num ~= nil and (fn:find("MeshID") or fn:find("SkinID")) then
												local rn = resolve(num)
												if rn then row[fn .. "@"] = rn end
											end
										end
									end
									res.styles[key] = row
								end
							end
						end
					end
				end
			end
		end

		res.count, res.named = 0, 0
		for _, row in pairs(res.styles) do
			res.count = res.count + 1
			if row.item ~= nil then res.named = res.named + 1 end
		end
		res.db_ok = filled > 0
	end)

	if ok and res.db_ok then
		done = true
		json.dump_file("mme_edit_probe.json", res)
		print("[mme_edit_probe] ok styles=" .. tostring(res.count) .. " named=" .. tostring(res.named))
	elseif ticks > 14400 then
		done = true
		json.dump_file("mme_edit_probe.json", res)
		print("[mme_edit_probe] timeout, partial=" .. tostring(res.count))
	else
		print("[mme_edit_probe] retry: " .. tostring(err))
	end
end)
