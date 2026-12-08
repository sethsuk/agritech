-- Task definitions for the pilot.
-- Applied automatically by scripts/migrate.ts after the migrations run.
--
-- `fields` stays JSONB on purpose: each task type has a structurally different set
-- of inputs. Everything with a fixed shape (display name per language, icon) is a
-- real column.

INSERT INTO public.task_definitions
  (task_def_id, task_type, display_name_th, display_name_my, display_name_en, icon,
   photo_policy_mode, requires_qr_scan, min_completion_seconds, min_qr_to_submit_seconds, fields)
VALUES

-- 1. Fertilizer application
('fertilizer_application_v1', 'fertilizer',
 'ใส่ปุ๋ย', 'မြေဩဇာထည့်ခြင်း', 'Fertilizer application', '🌱',
 'never', TRUE, 12, 20,
 '[
   {"field_id":"fertilizer_type","type":"dropdown","label_icon":"🧪",
    "label":{"th":"ชนิดปุ๋ย","my":"မြေဩဇာအမျိုးအစား","en":"Fertilizer type"},
    "required":true,
    "options":[
      {"value":"NPK-16-16-16","icon":"⚗️","label":{"th":"NPK 16-16-16","my":"NPK 16-16-16","en":"NPK 16-16-16"}},
      {"value":"NPK-8-24-24","icon":"🌸","label":{"th":"NPK 8-24-24","my":"NPK 8-24-24","en":"NPK 8-24-24"}},
      {"value":"organic_compost","icon":"🍂","label":{"th":"ปุ๋ยหมัก","my":"မြေဩဇာ","en":"Organic compost"}}
    ]},
   {"field_id":"amount_kg","type":"numeric_counter","label_icon":"⚖️",
    "label":{"th":"ปริมาณ (กก.)","my":"ပမာဏ (ကီလို)","en":"Amount (kg)"},
    "required":true,"min":0.5,"max":50,"warn_above":20,"step":0.5}
 ]'
),

-- 2. Watering
('watering_v1', 'watering',
 'รดน้ำ', 'ရေလောင်းခြင်း', 'Watering', '💧',
 'never', TRUE, 8, 15,
 '[
   {"field_id":"duration_minutes","type":"numeric_counter","label_icon":"⏱️",
    "label":{"th":"ระยะเวลา (นาที)","my":"အချိန် (မိနစ်)","en":"Duration (minutes)"},
    "required":true,"min":5,"max":120,"warn_above":60,"step":5}
 ]'
),

-- 3. Bloom logging
('bloom_log_v1', 'bloom_log',
 'บันทึกการออกดอก', 'ပန်းပွင့်မှတ်တမ်း', 'Bloom logging', '🌸',
 'never', TRUE, 15, 25,
 '[
   {"field_id":"color","type":"color_picker","label_icon":"🎨",
    "label":{"th":"สีเชือก","my":"အရောင်","en":"Ribbon color"},
    "required":true,
    "options":[
      {"value":"red","icon":"🔴","label":{"th":"แดง","my":"အနီ","en":"Red"}},
      {"value":"blue","icon":"🔵","label":{"th":"น้ำเงิน","my":"အပြာ","en":"Blue"}},
      {"value":"yellow","icon":"🟡","label":{"th":"เหลือง","my":"အဝါ","en":"Yellow"}},
      {"value":"white","icon":"⚪","label":{"th":"ขาว","my":"အဖြူ","en":"White"}}
    ]},
   {"field_id":"flower_count","type":"numeric_counter","label_icon":"🌼",
    "label":{"th":"จำนวนดอก","my":"ပန်းအရေအတွက်","en":"Flower count"},
    "required":true,"min":0,"max":500,"warn_above":200,"step":1}
 ]'
),

-- 4. Pest inspection
('pest_inspection_v1', 'pest_inspection',
 'ตรวจหาศัตรูพืช', 'ပိုးမွှားစစ်ဆေးခြင်း', 'Pest inspection', '🐛',
 'never', TRUE, 15, 25,
 '[
   {"field_id":"severity","type":"severity_picker","label_icon":"⚠️",
    "label":{"th":"ความรุนแรง","my":"ပြင်းထန်မှု","en":"Severity"},
    "required":true,
    "options":[
      {"value":"none","icon":"✅","label":{"th":"ไม่พบ","my":"မရှိ","en":"None"}},
      {"value":"mild","icon":"🟡","label":{"th":"เล็กน้อย","my":"အနည်းငယ်","en":"Mild"}},
      {"value":"moderate","icon":"🟠","label":{"th":"ปานกลาง","my":"အလယ်အလတ်","en":"Moderate"}},
      {"value":"severe","icon":"🔴","label":{"th":"รุนแรง","my":"ပြင်းထန်","en":"Severe"}}
    ]}
 ]'
),

-- 5. Soil acidity check
('soil_acidity_check_v1', 'soil_check',
 'ตรวจค่ากรดดิน', 'မြေဆီလွှာစစ်ဆေးခြင်း', 'Soil acidity check', '🧪',
 'never', TRUE, 15, 25,
 '[
   {"field_id":"ph","type":"numeric_counter","label_icon":"🧪",
    "label":{"th":"ค่า pH","my":"pH တန်ဖိုး","en":"pH"},
    "required":true,"min":0,"max":14,"warn_below":5.5,"warn_above":6.5,"step":0.1},
   {"field_id":"moisture_pct","type":"numeric_counter","label_icon":"💧",
    "label":{"th":"ความชื้น (%)","my":"စိုထိုင်းမှု (%)","en":"Moisture (%)"},
    "required":true,"min":0,"max":100,"warn_above":90,"step":1}
 ]'
),

-- 6. Fruit-count check — repeatable recount of the fruit still on a set. Accounts for
--    flowers that never set fruit and fruit that drops later; the server rejects a count
--    higher than what should remain (fruit drops, it doesn't appear).
('fruit_count_v1', 'fruit_check',
 'นับผลที่ติด', 'အသီးအရေအတွက် စစ်ဆေးခြင်း', 'Fruit count check', '🔢',
 'never', TRUE, 10, 20,
 '[
   {"field_id":"set_id","type":"set_picker","label_icon":"🎗️",
    "label":{"th":"เลือกชุด (สีเชือก)","my":"အစု ရွေးပါ (ကြိုးအရောင်)","en":"Choose set (ribbon)"},
    "required":true},
   {"field_id":"fruit_count","type":"numeric_counter","label_icon":"🥭",
    "label":{"th":"จำนวนผลที่เหลือบนต้น","my":"ပင်ပေါ်ရှိ အသီးအရေအတွက်","en":"Fruit still on the tree"},
    "required":true,"min":0,"max":500,"step":1}
 ]'
),

-- 7. Harvest logging — always against one of the tree's open sets.
('harvest_log_v1', 'harvest',
 'บันทึกการเก็บเกี่ยว', 'ရိတ်သိမ်းမှတ်တမ်း', 'Harvest logging', '🛒',
 'never', TRUE, 20, 30,
 '[
   {"field_id":"set_id","type":"set_picker","label_icon":"🎗️",
    "label":{"th":"เลือกชุด (สีเชือก)","my":"အစု ရွေးပါ (ကြိုးအရောင်)","en":"Choose set (ribbon)"},
    "required":true},
   {"field_id":"grade_counts","type":"grade_counter","label_icon":"🥭",
    "label":{"th":"จำนวนผลตามเกรด","my":"အဆင့်အလိုက် အသီးအရေအတွက်","en":"Fruit count by grade"},
    "required":true,"required_unless":"final_pick","min":0,"max":200,"step":1,
    "options":[
      {"value":"A","icon":"🥇","label":{"th":"A","my":"A","en":"A"}},
      {"value":"B","icon":"🥈","label":{"th":"B","my":"B","en":"B"}},
      {"value":"C","icon":"🥉","label":{"th":"C","my":"C","en":"C"}},
      {"value":"reject","icon":"❌","label":{"th":"ไม่ผ่าน","my":"ပယ်ဖျက်","en":"Reject"}}
    ]},
   {"field_id":"final_pick","type":"toggle","label_icon":"🏁",
    "label":{"th":"เก็บครั้งสุดท้ายของชุดนี้","my":"ဤအစု၏ နောက်ဆုံးခူးခြင်း","en":"Last pick for this set"},
    "hint":{"th":"ผลที่เหลือจะนับเป็นผลที่เสียไป และปิดชุดนี้","my":"ကျန်ရှိသော အသီးများကို ဆုံးရှုံးမှုအဖြစ် မှတ်ပြီး အစုကို ပိတ်မည်","en":"Any fruit left is counted as lost and the set is closed"},
    "required":false}
 ]'
),

-- 8. Report a problem — opens a problem case on the tree; its treatment plan starts at
--    once and the crew lead (a manager account) is alerted (024_problems.sql). The problem
--    list (problem_picker) comes from the problem_types table.
('problem_report_v1', 'problem_report',
 'แจ้งปัญหา', 'ပြဿနာ သတင်းပို့ခြင်း', 'Report a problem', '🩺',
 'never', TRUE, 15, 20,
 '[
   {"field_id":"problem_type","type":"problem_picker","label_icon":"🩺",
    "label":{"th":"ปัญหาที่พบ (เลือกได้หลายข้อ)","my":"တွေ့ရှိသော ပြဿနာ (အများရွေးနိုင်)","en":"Problems found (pick all that apply)"},
    "hint":{"th":"โรคคล้ายกันแยกไม่ออก เลือก “ไม่แน่ใจ” ถ่ายรูปจุดที่สงสัย บันทึกแล้วกด “ส่งรูปเข้าไลน์กลุ่ม” ให้กลุ่มทิพย์วิมานช่วยดู","my":"ဆင်တူရောဂါများကို ခွဲမရလျှင် “မသေချာ” ကို ရွေးပါ၊ သံသယရှိသောနေရာကို ဓာတ်ပုံရိုက်ပါ၊ မှတ်ပြီးနောက် “LINE အုပ်စုသို့ ဓာတ်ပုံ ပို့” ကို နှိပ်ပြီး တိဗ်ဝိမာန် အုပ်စုကို ကူကြည့်ခိုင်းပါ","en":"Cannot tell similar diseases apart? Choose “Not sure”, photograph the doubtful spot, and after saving tap “Send the photos to the LINE group” for the Thipwiman group to look"},
    "required":true},
   {"field_id":"location","type":"multi_choice","label_icon":"📍",
    "label":{"th":"พบที่ส่วนไหน (เลือกได้หลายข้อ)","my":"ဘယ်နေရာမှာ တွေ့သလဲ (အများရွေးနိုင်)","en":"Where on the tree (pick all that apply)"},
    "required":true,
    "options":[
      {"value":"leaf","icon":"🍃","label":{"th":"ใบ","my":"အရွက်","en":"Leaves"}},
      {"value":"shoot","icon":"🌱","label":{"th":"ยอดอ่อน","my":"အညွန့်","en":"Young shoots"}},
      {"value":"branch","icon":"🌿","label":{"th":"กิ่ง","my":"အကိုင်း","en":"Branches"}},
      {"value":"trunk","icon":"🪵","label":{"th":"ลำต้น","my":"ပင်စည်","en":"Trunk"}},
      {"value":"base","icon":"⬇️","label":{"th":"โคนต้น","my":"ပင်ခြေ","en":"Trunk base"}},
      {"value":"root","icon":"🫚","label":{"th":"ราก","my":"အမြစ်","en":"Roots"}},
      {"value":"flower","icon":"🌸","label":{"th":"ดอก","my":"ပန်း","en":"Flowers"}},
      {"value":"fruit","icon":"🥭","label":{"th":"ผล","my":"အသီး","en":"Fruit"}}
    ]},
   {"field_id":"severity","type":"severity_picker","label_icon":"⚠️",
    "label":{"th":"ความรุนแรง","my":"ပြင်းထန်မှု","en":"Severity"},
    "hint":{"th":"1 = บางใบ/บางกิ่ง · 2 = หลายกิ่ง · 3 = ทั่วต้น · 4 = ต้นทรุด กิ่งแห้ง","my":"1 = အရွက်/အကိုင်းအနည်းငယ် · 2 = အကိုင်းများစွာ · 3 = တစ်ပင်လုံး · 4 = အပင်ယိုယွင်း၊ အကိုင်းခြောက်","en":"1 = a few leaves/branches · 2 = several branches · 3 = the whole tree · 4 = tree declining, branches dying"},
    "required":true,
    "options":[
      {"value":"1","icon":"🟢","label":{"th":"1 เล็กน้อย","my":"1 အနည်းငယ်","en":"1 Mild"}},
      {"value":"2","icon":"🟡","label":{"th":"2 ปานกลาง","my":"2 အလယ်အလတ်","en":"2 Moderate"}},
      {"value":"3","icon":"🟠","label":{"th":"3 รุนแรง","my":"3 ပြင်းထန်","en":"3 Severe"}},
      {"value":"4","icon":"🔴","label":{"th":"4 วิกฤต","my":"4 အရေးပေါ်","en":"4 Critical"}}
    ]},
   {"field_id":"photo_spot","type":"photo","label_icon":"📸",
    "label":{"th":"รูปจุดที่เป็น (1–4 รูป)","my":"ထိခိုက်သည့်နေရာ ဓာတ်ပုံ (၁–၄ ပုံ)","en":"Photos of the affected spot (1–4)"},
    "required":true,"max_photos":4},
   {"field_id":"photo_tree","type":"photo","label_icon":"🌳",
    "label":{"th":"รูปทั้งต้น","my":"အပင်တစ်ပင်လုံး ဓာတ်ပုံ","en":"Photo of the whole tree"},"required":false},
   {"field_id":"photo_base","type":"photo","label_icon":"⬇️",
    "label":{"th":"รูปโคนต้น","my":"ပင်ခြေ ဓာတ်ပုံ","en":"Photo of the trunk base"},"required":false},
   {"field_id":"note","type":"text","label_icon":"📝",
    "label":{"th":"หมายเหตุ","my":"မှတ်ချက်","en":"Note"},"required":false}
 ]'
),

-- 9. Treatment — what was actually applied for one problem case (opened from the case's
--    to-do on the tree page, never on its own). No prescribed doses: the farm records the
--    products (several when mixed together), the amount and a photo of the mix and its ratio.
('problem_treat_v1', 'problem_treat',
 'บันทึกการรักษา', 'ကုသမှု မှတ်တမ်း', 'Log a treatment', '💊',
 'never', TRUE, 15, 20,
 '[
   {"field_id":"product","type":"product_picker","label_icon":"🧴",
    "label":{"th":"ผลิตภัณฑ์ที่ใช้","my":"အသုံးပြုသည့် ထုတ်ကုန်","en":"Product used"},
    "hint":{"th":"ใส่ใต้ทรงพุ่ม ไม่ราดชิดโคนต้น","my":"ရွက်အုပ်အောက်တွင် ထည့်ပါ၊ ပင်ခြေနားကပ်၍ မလောင်းပါနှင့်","en":"Apply under the canopy, not against the trunk base"},
    "required":true},
   {"field_id":"amount","type":"numeric_counter","label_icon":"⚖️",
    "label":{"th":"ปริมาณที่ใช้","my":"အသုံးပြုသည့် ပမာဏ","en":"Amount used"},
    "hint":{"th":"ถ้าผสมหลายตัว เขียนปริมาณของแต่ละตัวในหมายเหตุ","my":"အများအပြား ရောသုံးလျှင် တစ်ခုချင်းစီ၏ ပမာဏကို မှတ်ချက်တွင် ရေးပါ","en":"If you mixed several products, write the amount of each in the note"},
    "required":false,"min":0,"max":10000,"step":0.5},
   {"field_id":"unit","type":"dropdown","label_icon":"📏",
    "label":{"th":"หน่วย","my":"ယူနစ်","en":"Unit"},
    "required":false,
    "options":[
      {"value":"g","icon":"⚖️","label":{"th":"กรัม","my":"ဂရမ်","en":"grams"}},
      {"value":"kg","icon":"🧱","label":{"th":"กิโลกรัม","my":"ကီလိုဂရမ်","en":"kg"}},
      {"value":"cc","icon":"🧪","label":{"th":"ซีซี","my":"စီစီ","en":"cc / ml"}},
      {"value":"L","icon":"🪣","label":{"th":"ลิตร","my":"လီတာ","en":"litres"}}
    ]},
   {"field_id":"photo_mix","type":"photo","label_icon":"📸",
    "label":{"th":"รูปผลิตภัณฑ์และอัตราผสม (หรืองานที่ทำ)","my":"ထုတ်ကုန်နှင့် ရောစပ်နှုန်း ဓာတ်ပုံ (သို့) လုပ်ဆောင်ချက်","en":"Photo of the product and mixing ratio (or the work done)"},
    "required":true},
   {"field_id":"photo_after","type":"photo","label_icon":"🌳",
    "label":{"th":"รูปหลังทำ","my":"ပြီးနောက် ဓာတ်ပုံ","en":"Photo after"},"required":false},
   {"field_id":"note","type":"text","label_icon":"📝",
    "label":{"th":"หมายเหตุ","my":"မှတ်ချက်","en":"Note"},"required":false}
 ]'
),

-- 10. Follow-up check on a problem case. "Looks recovered" proposes closing; only the
--     crew lead (manager) closes the case.
('problem_check_v1', 'problem_check',
 'ตรวจติดตามอาการ', 'နောက်ဆက်တွဲ စစ်ဆေးခြင်း', 'Follow-up check', '🔍',
 'never', TRUE, 10, 15,
 '[
   {"field_id":"outcome","type":"severity_picker","label_icon":"📈",
    "label":{"th":"อาการเทียบกับครั้งก่อน","my":"ယခင်နှင့် နှိုင်းယှဉ်လျှင်","en":"Compared with last time"},
    "required":true,
    "options":[
      {"value":"better","icon":"✅","label":{"th":"ดีขึ้น","my":"ကောင်းလာ","en":"Better"}},
      {"value":"same","icon":"➖","label":{"th":"เท่าเดิม","my":"အတူတူ","en":"Same"}},
      {"value":"worse","icon":"🔻","label":{"th":"แย่ลง","my":"ဆိုးလာ","en":"Worse"}}
    ]},
   {"field_id":"severity","type":"severity_picker","label_icon":"⚠️",
    "label":{"th":"ความรุนแรงตอนนี้","my":"ယခု ပြင်းထန်မှု","en":"Severity now"},
    "hint":{"th":"1 = บางใบ/บางกิ่ง · 2 = หลายกิ่ง · 3 = ทั่วต้น · 4 = ต้นทรุด กิ่งแห้ง","my":"1 = အရွက်/အကိုင်းအနည်းငယ် · 2 = အကိုင်းများစွာ · 3 = တစ်ပင်လုံး · 4 = အပင်ယိုယွင်း၊ အကိုင်းခြောက်","en":"1 = a few leaves/branches · 2 = several branches · 3 = the whole tree · 4 = tree declining, branches dying"},
    "required":true,
    "options":[
      {"value":"1","icon":"🟢","label":{"th":"1 เล็กน้อย","my":"1 အနည်းငယ်","en":"1 Mild"}},
      {"value":"2","icon":"🟡","label":{"th":"2 ปานกลาง","my":"2 အလယ်အလတ်","en":"2 Moderate"}},
      {"value":"3","icon":"🟠","label":{"th":"3 รุนแรง","my":"3 ပြင်းထန်","en":"3 Severe"}},
      {"value":"4","icon":"🔴","label":{"th":"4 วิกฤต","my":"4 အရေးပေါ်","en":"4 Critical"}}
    ]},
   {"field_id":"photo_check","type":"photo","label_icon":"📸",
    "label":{"th":"รูปจุดที่เป็นตอนนี้","my":"ယခု ထိခိုက်နေရာ ဓာတ်ပုံ","en":"Photo of the spot now"},"required":true},
   {"field_id":"ready_to_close","type":"toggle","label_icon":"🏁",
    "label":{"th":"ดูหายแล้ว เสนอปิดปัญหา","my":"ပြန်ကောင်းပြီ — ပိတ်ရန် အဆိုပြု","en":"Looks recovered — propose closing"},
    "hint":{"th":"หัวหน้าคนงานจะตรวจและปิดปัญหา","my":"ကြီးကြပ်သူက စစ်ဆေးပြီး ပိတ်မည်","en":"The supervisor checks and closes the problem"},
    "required":false},
   {"field_id":"note","type":"text","label_icon":"📝",
    "label":{"th":"หมายเหตุ","my":"မှတ်ချက်","en":"Note"},"required":false}
 ]'
),

-- 11–13. Care plan steps (030) — opened from a plan's to-do on the tree page, never on their
--    own. Which step a log belongs to is signed into its token; the step's text is shown above
--    the form. care_task: any regular step (what was used, if anything, and photos of the work).
('care_task_v1', 'care_task',
 'บันทึกงานตามแผน', 'အစီအစဉ်အတိုင်း လုပ်ငန်း မှတ်တမ်း', 'Log a plan step', '🗓️',
 'never', TRUE, 10, 15,
 '[
   {"field_id":"product","type":"product_picker","label_icon":"🧴",
    "label":{"th":"ปุ๋ย/สาร/วัสดุที่ใช้ (ถ้ามี)","my":"အသုံးပြုသည့် မြေဩဇာ/ဆေး/ပစ္စည်း (ရှိလျှင်)","en":"Fertiliser / product / material used (if any)"},
    "hint":{"th":"ไม่มีในรายการ เลือก “อื่น ๆ” แล้วเขียนในหมายเหตุ","my":"စာရင်းတွင် မပါလျှင် “အခြား” ကို ရွေးပြီး မှတ်ချက်တွင် ရေးပါ","en":"Not listed? Choose “Other” and write it in the note"},
    "required":false},
   {"field_id":"amount","type":"numeric_counter","label_icon":"⚖️",
    "label":{"th":"ปริมาณที่ใช้","my":"အသုံးပြုသည့် ပမာဏ","en":"Amount used"},
    "hint":{"th":"ถ้าผสมหลายตัว เขียนปริมาณของแต่ละตัวในหมายเหตุ","my":"အများအပြား ရောသုံးလျှင် တစ်ခုချင်းစီ၏ ပမာဏကို မှတ်ချက်တွင် ရေးပါ","en":"If you mixed several products, write the amount of each in the note"},
    "required":false,"min":0,"max":10000,"step":0.5},
   {"field_id":"unit","type":"dropdown","label_icon":"📏",
    "label":{"th":"หน่วย","my":"ယူနစ်","en":"Unit"},
    "required":false,
    "options":[
      {"value":"g","icon":"⚖️","label":{"th":"กรัม","my":"ဂရမ်","en":"grams"}},
      {"value":"kg","icon":"🧱","label":{"th":"กิโลกรัม","my":"ကီလိုဂရမ်","en":"kg"}},
      {"value":"cc","icon":"🧪","label":{"th":"ซีซี","my":"စီစီ","en":"cc / ml"}},
      {"value":"L","icon":"🪣","label":{"th":"ลิตร","my":"လီတာ","en":"litres"}}
    ]},
   {"field_id":"photo_work","type":"photo","label_icon":"📸",
    "label":{"th":"รูปงานที่ทำ (1–4 รูป)","my":"လုပ်ဆောင်ချက် ဓာတ်ပုံ (၁–၄ ပုံ)","en":"Photos of the work (1–4)"},
    "required":true,"max_photos":4},
   {"field_id":"note","type":"text","label_icon":"📝",
    "label":{"th":"ผลหลังทำ / หมายเหตุ","my":"ရလဒ် / မှတ်ချက်","en":"Result / note"},"required":false}
 ]'
),

-- care_group: day 1 — the tree's health group A–D, which steers the rest of the plan
-- (group C/D trees get a separate treatment plan). Group meanings: the farm's (Dec 2026).
('care_group_v1', 'care_group',
 'ตรวจสภาพต้นและแบ่งกลุ่ม', 'အပင်အခြေအနေ စစ်ဆေး၍ အုပ်စုခွဲခြင်း', 'Check the tree and set its group', '🏷️',
 'never', TRUE, 10, 15,
 '[
   {"field_id":"health_group","type":"severity_picker","label_icon":"🏷️",
    "label":{"th":"กลุ่มต้น","my":"အပင်အုပ်စု","en":"Tree group"},
    "hint":{"th":"ตามความสมบูรณ์และอาการโรค — กลุ่ม C/D แยกแผนรักษา (แจ้งปัญหาด้วย)","my":"ကျန်းမာမှုနှင့် ရောဂါလက္ခဏာအလိုက် — C/D အုပ်စုကို သီးခြား ကုသမည် (ပြဿနာကိုလည်း သတင်းပို့ပါ)","en":"By vigour and disease — group C/D trees get a separate treatment plan (report the problem too)"},
    "required":true,
    "options":[
      {"value":"A","icon":"🟢","label":{"th":"A สมบูรณ์ดี","my":"A ကျန်းမာကောင်းမွန်","en":"A Healthy"}},
      {"value":"B","icon":"🟡","label":{"th":"B เริ่มมีโรคเล็กน้อย","my":"B ရောဂါ အနည်းငယ် စတင်ရှိ","en":"B Early, mild disease"}},
      {"value":"C","icon":"🟠","label":{"th":"C มีโรคปานกลาง หลายอย่าง","my":"C ရောဂါ အလယ်အလတ်၊ အမျိုးမျိုး","en":"C Moderate disease, several kinds"}},
      {"value":"D","icon":"🔴","label":{"th":"D อาการหนัก ต้องเฝ้าระวัง","my":"D လက္ခဏာ ပြင်းထန် — စောင့်ကြည့်ရမည်","en":"D Severe — watch closely"}}
    ]},
   {"field_id":"photo_tree","type":"photo","label_icon":"📸",
    "label":{"th":"รูปต้น (1–4 รูป)","my":"အပင် ဓာတ်ပုံ (၁–၄ ပုံ)","en":"Photos of the tree (1–4)"},
    "required":true,"max_photos":4},
   {"field_id":"note","type":"text","label_icon":"📝",
    "label":{"th":"หมายเหตุ","my":"မှတ်ချက်","en":"Note"},"required":false}
 ]'
),

-- care_pest_check: a REPEATING step (PH-08, farm's answer Dec 2026) — check for insects and
-- leaf disease; if still found, spray and the app asks for a re-check 7 days later
-- (care_plan_steps.repeat_days); once gone (with photos), a supervisor confirms it.
('care_pest_check_v1', 'care_pest_check',
 'ตรวจแมลงและโรคใบ', 'အင်းဆက်နှင့် အရွက်ရောဂါ စစ်ဆေးခြင်း', 'Insect and leaf-disease check', '🐛',
 'never', TRUE, 10, 15,
 '[
   {"field_id":"found","type":"multi_choice","label_icon":"🔍",
    "label":{"th":"พบอะไรบ้าง (เลือกได้หลายข้อ)","my":"ဘာတွေ တွေ့သလဲ (အများရွေးနိုင်)","en":"What did you find (pick all that apply)"},
    "required":true,
    "options":[
      {"value":"psyllid","icon":"🪰","label":{"th":"เพลี้ยไก่แจ้","my":"ဆစ်လစ်ပိုး","en":"Psyllids"}},
      {"value":"thrips","icon":"🦟","label":{"th":"เพลี้ยไฟ","my":"ပေါက်ဖတ်ပိုး","en":"Thrips"}},
      {"value":"red_mite","icon":"🕷️","label":{"th":"ไรแดง","my":"ပိုးနီ","en":"Red mites"}},
      {"value":"leaf_disease","icon":"🍂","label":{"th":"โรคใบ","my":"အရွက်ရောဂါ","en":"Leaf disease"}},
      {"value":"other","icon":"📝","label":{"th":"อื่น ๆ (เขียนในหมายเหตุ)","my":"အခြား (မှတ်ချက်တွင် ရေးပါ)","en":"Other (write it in the note)"}},
      {"value":"none","icon":"✅","label":{"th":"ไม่พบ","my":"မတွေ့ပါ","en":"Nothing found"}}
    ]},
   {"field_id":"product","type":"product_picker","label_icon":"🧴",
    "label":{"th":"สารที่พ่น (ถ้าพ่น)","my":"ဖျန်းသည့် ဆေး (ဖျန်းလျှင်)","en":"Product sprayed (if sprayed)"},
    "hint":{"th":"ใช้สารตามฉลากและเมื่อจำเป็น ไม่พ่นตอนดอกบาน","my":"လိုအပ်မှသာ တံဆိပ်အတိုင်း သုံးပါ၊ ပန်းပွင့်ချိန် မဖျန်းပါနှင့်","en":"Use products per label and only when needed; never spray open flowers"},
    "required":false},
   {"field_id":"amount","type":"numeric_counter","label_icon":"⚖️",
    "label":{"th":"ปริมาณที่ใช้","my":"အသုံးပြုသည့် ပမာဏ","en":"Amount used"},
    "required":false,"min":0,"max":10000,"step":0.5},
   {"field_id":"unit","type":"dropdown","label_icon":"📏",
    "label":{"th":"หน่วย","my":"ယူနစ်","en":"Unit"},
    "required":false,
    "options":[
      {"value":"g","icon":"⚖️","label":{"th":"กรัม","my":"ဂရမ်","en":"grams"}},
      {"value":"kg","icon":"🧱","label":{"th":"กิโลกรัม","my":"ကီလိုဂရမ်","en":"kg"}},
      {"value":"cc","icon":"🧪","label":{"th":"ซีซี","my":"စီစီ","en":"cc / ml"}},
      {"value":"L","icon":"🪣","label":{"th":"ลิตร","my":"လီတာ","en":"litres"}}
    ]},
   {"field_id":"photo_check","type":"photo","label_icon":"📸",
    "label":{"th":"รูปใบ/ยอดที่ตรวจ (1–4 รูป)","my":"စစ်ဆေးသည့် အရွက်/အညွန့် ဓာတ်ပုံ (၁–၄ ပုံ)","en":"Photos of the leaves/shoots checked (1–4)"},
    "required":true,"max_photos":4},
   {"field_id":"outcome","type":"severity_picker","label_icon":"🏁",
    "label":{"th":"ผลการตรวจ","my":"စစ်ဆေးမှု ရလဒ်","en":"Result"},
    "required":true,
    "options":[
      {"value":"spray_again","icon":"🔁","label":{"th":"ยังพบ — พ่นแล้ว ตรวจซ้ำอีก 7 วัน","my":"တွေ့နေဆဲ — ဖျန်းပြီး၊ ၇ ရက်အကြာ ပြန်စစ်","en":"Still found — sprayed, re-check in 7 days"}},
      {"value":"clear","icon":"✅","label":{"th":"หายแล้ว — ส่งให้หัวหน้าคนงานยืนยัน","my":"ပျောက်ပြီ — ကြီးကြပ်သူထံ အတည်ပြုရန် ပို့","en":"Gone — send to the supervisor to confirm"}}
    ]},
   {"field_id":"note","type":"text","label_icon":"📝",
    "label":{"th":"หมายเหตุ","my":"မှတ်ချက်","en":"Note"},"required":false}
 ]'
),

-- care_approval: day 120 — the farm's readiness checklist before the tree enters the
-- flowering plan. "Approve" closes the plan; "not yet" leaves the step to do again.
('care_approval_v1', 'care_approval',
 'ตรวจความพร้อมก่อนทำดอก', 'ပန်းပွင့်ရန် အသင့်ဖြစ်မှု စစ်ဆေးခြင်း', 'Ready-for-flowering check', '✅',
 'never', TRUE, 15, 20,
 '[
   {"field_id":"leaf_flushes","type":"toggle","label_icon":"🍃",
    "label":{"th":"ใบใหม่อย่างน้อย 2 ชุดสมบูรณ์","my":"အရွက်အသစ် အနည်းဆုံး ၂ ကြိမ် ပြည့်စုံ","en":"At least 2 complete new leaf flushes"},"required":true},
   {"field_id":"leaves_mature","type":"toggle","label_icon":"🌿",
    "label":{"th":"ใบแก่ สีเขียวสม่ำเสมอ","my":"အရွက်ရင့်ပြီး အစိမ်းရောင် ညီညာ","en":"Leaves mature, evenly green"},"required":true},
   {"field_id":"no_new_flush","type":"toggle","label_icon":"🚫",
    "label":{"th":"ไม่มีการแตกยอดอ่อนชุดใหม่","my":"အညွန့်နု အသစ် မထွက်","en":"No new flush of young shoots"},"required":true},
   {"field_id":"fine_roots","type":"toggle","label_icon":"🫚",
    "label":{"th":"มีรากฝอยที่สมบูรณ์","my":"အမြစ်မွှား ကျန်းမာ","en":"Healthy fine roots"},"required":true},
   {"field_id":"no_active_rot","type":"toggle","label_icon":"🩺",
    "label":{"th":"ไม่มีแผลรากเน่า/โคนเน่าที่กำลังลุกลาม","my":"ပျံ့နေသော အမြစ်ပုပ်/ပင်ခြေပုပ် အနာ မရှိ","en":"No spreading root or base rot"},"required":true},
   {"field_id":"no_deficiency","type":"toggle","label_icon":"🧪",
    "label":{"th":"ไม่มีอาการขาดธาตุอาหารชัดเจน","my":"အာဟာရ ချို့တဲ့ လက္ခဏာ ထင်ရှားစွာ မရှိ","en":"No clear nutrient deficiency"},"required":true},
   {"field_id":"no_wilting","type":"toggle","label_icon":"🥀",
    "label":{"th":"ไม่มีอาการเหี่ยวหรือใบร่วงผิดปกติ","my":"ညှိုးခြင်း သို့မဟုတ် ပုံမှန်မဟုတ်သော အရွက်ကြွေခြင်း မရှိ","en":"No wilting or unusual leaf drop"},"required":true},
   {"field_id":"water_ready","type":"toggle","label_icon":"💧",
    "label":{"th":"ระบบน้ำและการระบายน้ำพร้อม","my":"ရေပေးစနစ်နှင့် ရေစီးဆင်းမှု အသင့်","en":"Watering and drainage ready"},"required":true},
   {"field_id":"decision","type":"severity_picker","label_icon":"🏁",
    "label":{"th":"ผลการตรวจ","my":"စစ်ဆေးမှု ရလဒ်","en":"Decision"},
    "hint":{"th":"พิจารณาร่วมกับสภาพอากาศและฤดูกาล ไม่ใช่ผ่าน Checklist อย่างเดียว — ไม่อนุมัติต้นที่โรคยังลุกลาม","my":"ရာသီဥတုနှင့် ရာသီကိုပါ ထည့်စဉ်းစားပါ — ရောဂါ ဆက်ပျံ့နေသော အပင်ကို အတည်မပြုပါနှင့်","en":"Weigh the weather and season too, not just the checklist — never approve a tree whose disease is still spreading"},
    "required":true,
    "options":[
      {"value":"approved","icon":"✅","label":{"th":"อนุมัติเข้าแผนทำดอก","my":"ပန်းပွင့်အစီအစဉ်သို့ အတည်ပြု","en":"Approve for flowering"}},
      {"value":"not_ready","icon":"⏳","label":{"th":"ยังไม่พร้อม — ตรวจใหม่ภายหลัง","my":"မအသင့်သေး — နောက်မှ ပြန်စစ်","en":"Not ready yet — check again later"}}
    ]},
   {"field_id":"photo_tree","type":"photo","label_icon":"📸",
    "label":{"th":"รูปต้น (1–4 รูป)","my":"အပင် ဓာတ်ပုံ (၁–၄ ပုံ)","en":"Photos of the tree (1–4)"},
    "required":true,"max_photos":4},
   {"field_id":"note","type":"text","label_icon":"📝",
    "label":{"th":"หลักฐาน/หมายเหตุ","my":"အထောက်အထား/မှတ်ချက်","en":"Evidence / note"},"required":false}
 ]'
)

-- Upsert so re-seeding applies field/definition edits instead of being skipped as a
-- duplicate. Without this, migrate.ts silently skips existing rows and DB stays stale.
ON CONFLICT (task_def_id) DO UPDATE SET
  task_type                = EXCLUDED.task_type,
  display_name_th          = EXCLUDED.display_name_th,
  display_name_my          = EXCLUDED.display_name_my,
  display_name_en          = EXCLUDED.display_name_en,
  icon                     = EXCLUDED.icon,
  photo_policy_mode        = EXCLUDED.photo_policy_mode,
  requires_qr_scan         = EXCLUDED.requires_qr_scan,
  min_completion_seconds   = EXCLUDED.min_completion_seconds,
  min_qr_to_submit_seconds = EXCLUDED.min_qr_to_submit_seconds,
  fields                   = EXCLUDED.fields;

-- Retired tasks — deactivated, not deleted, so their old logs and alerts stay readable:
--   pest inspection → "Report a problem" (pests are a problem group there);
--   per-tree watering → the daily zone watering routine on /today (the farm waters by zone,
--   with root/base-rot trees listed to water less — 024 zone_routine_logs).
UPDATE public.task_definitions SET active = FALSE WHERE task_def_id IN ('pest_inspection_v1', 'watering_v1');
-- The problem forms are live (the upsert above doesn't touch `active`, so a row created
-- inactive by an earlier experiment would otherwise stay hidden).
UPDATE public.task_definitions SET active = TRUE
WHERE task_def_id IN ('problem_report_v1', 'problem_treat_v1', 'problem_check_v1',
                      'care_task_v1', 'care_group_v1', 'care_pest_check_v1', 'care_approval_v1');
