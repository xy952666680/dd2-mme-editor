-- 001 probe12: 全量导出 上衣/裤子 样式 -> 中文名 + 各分件网格/材质(含名字)
local function enum_table(tn)
	local fwd, rev = {}, {}
	local t = sdk.find_type_definition(tn)
	if t == nil then return fwd, rev end
	for _, f in ipairs(t:get_fields()) do
		local ok, n, v = pcall(function() return f:get_name(), f:get_data(nil) end)
		if ok and v ~= nil and n ~= "value__" then
			local num = tonumber(v); if num then fwd[n] = num; rev[num] = n end
		end
	end
	return fwd, rev
end

local res = { styles = {}, enums = {} }
local rev = {}
local ENUMS = {
	"app.TopsStyle", "app.TopsWbMeshID", "app.TopsWbSkinID", "app.TopsBdSkinID",
	"app.TopsBtMeshID", "app.TopsAmMeshID", "app.TopsBdMeshID", "app.TopsAmSkinID",
	"app.TopsBtSkinID", "app.PantsStyle", "app.PantsLgMeshID", "app.PantsWlMeshID",
	"app.PantsLgSkinID", "app.PantsWlSkinID", "app.Gender",
}
for _, tn in ipairs(ENUMS) do
	local fwd, rv = enum_table(tn)
	local short = tn:gsub("^app%.", "")
	res.enums[short] = (#fwd > 0) and "ok" or "missing"
	rev[short] = rv
end

-- 综合反查：任意短名 -> 样式名
local function resolve(num)
	local hits = {}
	for short, rv in pairs(rev) do
		if short ~= "TopsStyle" and short ~= "PantsStyle" and short ~= "Gender" and rv[num] then
			hits[#hits+1] = rv[num]
		end
	end
	return (#hits > 0) and hits[1] or nil
end

local function item_name_for(style_kind, style_value)
	local im = sdk.get_managed_singleton("app.ItemManager")
	if im == nil then return nil end
	local fn = "getItemData(app." .. style_kind .. ")"
	local ok, p = pcall(function() return im:call(fn, style_value) end)
	if not ok or p == nil then return nil end
	local ok2, nm = pcall(function() return p:call("get_Name") end)
	if not ok2 or nm == nil then
		ok2, nm = pcall(function() return p._Name end)
	end
	if not ok2 or nm == nil then return nil end
	nm = tostring(nm)
	if nm == "" or nm == "Invalid" then return nil end
	return nm
end

local ticks, done = 0, false
re.on_application_entry("UpdateBehavior", function()
	if done then return end
	ticks = ticks + 1
	if ticks % 180 ~= 0 then return end
	local mgr = sdk.get_managed_singleton("app.CharacterEditManager")
	if mgr == nil then return end
	local ok, err = pcall(function()
		local g = rev["Gender"] or {}
		local genders = {}
		for num, nm in pairs(g) do if nm == "Female" or nm == "Male" then genders[#genders+1] = {num, nm} end end
		if #genders == 0 then genders = { {1910070090, "Female"} } end

		local jobs = {
			{ db = "_TopsDB", kind = "TopsStyle", style_key = "_TopsStyle", prefix = "Tops" },
			{ db = "_PantsDB", kind = "PantsStyle", style_key = "_PantsStyle", prefix = "Pants" },
		}

		for _, job in ipairs(jobs) do
			for _, gpair in ipairs(genders) do
				local gnum, gname = gpair[1], gpair[2]
				local db = mgr[job.db][gnum]
				if db ~= nil and db:call("get_Count") > 0 then
					local style_rev = rev[job.kind] or {}
					for _, eo in pairs(db._entries) do
						local e = eo.value
						if e ~= nil then
							local raw = nil
							pcall(function() raw = tonumber(e[job.style_key]) end)
							if raw ~= nil then
								local sname = style_rev[raw] or ("Unknown_" .. tostring(raw))
								local key = job.prefix .. "|" .. sname .. "|" .. gname
								local row = { style_name = sname, gender = gname, style_no = tonumber((sname:match("_(%d+)$"))) }
								pcall(function() row.item = item_name_for(job.kind, raw) end)
								for _, f in ipairs(e:get_type_definition():get_fields()) do
									local ok4, fn, fv = pcall(function() return f:get_name(), e[f:get_name()] end)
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
		res.count = 0
		for _ in pairs(res.styles) do res.count = res.count + 1 end
		res.db_ok = true
	end)
	if ok and res.db_ok then
		done = true
		json.dump_file("001_probe12.json", res)
		print("[001probe12] ok styles=" .. tostring(res.count))
	elseif ticks > 14400 then
		done = true
		json.dump_file("001_probe12.json", res)
		print("[001probe12] timeout, partial=" .. tostring(res.count))
	else
		print("[001probe12] retry: " .. tostring(err))
	end
end)
