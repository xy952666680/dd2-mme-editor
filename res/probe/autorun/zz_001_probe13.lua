-- 001 probe13: 导出 头盔/披风/背包/面饰/内衣 的样式表与全部字段（给 MME 编辑器扩展用）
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

local res = { styles = {}, enums = {}, missing = {} }
local rev = {}
local ENUMS = {
	"app.HelmStyle", "app.MantleStyle", "app.BackpackStyle", "app.FacewearStyle", "app.UnderwearStyle",
	"app.HelmMeshID", "app.HelmSkinID", "app.MantleMeshID", "app.MantleSkinID",
	"app.BackpackMeshID", "app.BackpackSkinID", "app.Gender",
	"app.HelmPartsEnable", "app.MantlePartsEnable",
}
for _, tn in ipairs(ENUMS) do
	local fwd, rv = enum_table(tn)
	local short = tn:gsub("^app%.", "")
	if #fwd == 0 then res.missing[#res.missing + 1] = short end
	rev[short] = rv
end

local function resolve(num)
	local hits = {}
	for short, rv in pairs(rev) do
		if short ~= "Gender" and rv[num] and (short:find("MeshID") or short:find("SkinID")) then
			hits[#hits + 1] = rv[num]
		end
	end
	return (#hits > 0) and hits[1] or nil
end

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

local ticks, done = 0, false
re.on_application_entry("UpdateBehavior", function()
	if done then return end
	ticks = ticks + 1
	if ticks % 180 ~= 0 then return end
	local mgr = sdk.get_managed_singleton("app.CharacterEditManager")
	if mgr == nil then return end
	local ok, err = pcall(function()
		local genders = { { 2776536455, "Male" }, { 1910070090, "Female" } }
		local jobs = {
			{ db = "_HelmDB",      kind = "HelmStyle",      style_key = "_HelmStyle",      prefix = "Helm" },
			{ db = "_MantleDB",    kind = "MantleStyle",    style_key = "_MantleStyle",    prefix = "Mantle" },
			{ db = "_BackpackDB",  kind = "BackpackStyle",  style_key = "_BackpackStyle",  prefix = "Backpack" },
			{ db = "_FacewearDB",  kind = "FacewearStyle",  style_key = "_Style",  alt_key = "_FacewearStyle", prefix = "Facewear" },
			{ db = "_UnderwearDB", kind = "UnderwearStyle", style_key = "_Style", alt_key = "_UnderwearStyle", prefix = "Underwear" },
		}
		local filled = 0
		for _, job in ipairs(jobs) do
			local style_rev = rev[job.kind] or {}
			for _, gpair in ipairs(genders) do
				local gnum, gname = gpair[1], gpair[2]
				local db = mgr[job.db] and mgr[job.db][gnum]
				if db ~= nil and db:call("get_Count") > 0 then
					filled = filled + 1
					for _, eo in pairs(db._entries) do
						local e = eo.value
						if e ~= nil then
							local raw = nil
							pcall(function() raw = tonumber(e[job.style_key]) end)
							if raw == nil and job.alt_key then pcall(function() raw = tonumber(e[job.alt_key]) end) end
							if raw ~= nil then
								local sname = style_rev[raw] or ("Unknown_" .. tostring(raw))
								local key = job.prefix .. "|" .. sname .. "|" .. gname
								local row = {
									style_name = sname, gender = gname,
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
		res.count = 0
		for _ in pairs(res.styles) do res.count = res.count + 1 end
		res.db_ok = filled > 0
	end)
	if ok and res.db_ok then
		done = true
		json.dump_file("001_probe13.json", res)
		print("[001probe13] ok styles=" .. tostring(res.count))
	elseif ticks > 14400 then
		done = true
		json.dump_file("001_probe13.json", res)
		print("[001probe13] timeout, partial=" .. tostring(res.count))
	else
		print("[001probe13] retry: " .. tostring(err))
	end
end)
