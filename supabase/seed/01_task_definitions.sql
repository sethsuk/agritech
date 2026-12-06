-- Seven task definitions for the pilot.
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

-- Case forms (027). Seeded INACTIVE: their field types (problem_picker, product_picker) ship
-- with the worker UI in T-026, which switches them on. The upsert below never touches
-- `active`, so re-seeding keeps whatever T-026 / a manager set. A plan step's kind picks the
-- form: inspect → case_inspection_v1, apply → treatment_application_v1, other → case_checklist_v1.
-- Burmese labels need a native speaker's check.
INSERT INTO public.task_definitions
  (task_def_id, task_type, display_name_th, display_name_my, display_name_en, icon,
   photo_policy_mode, requires_qr_scan, min_completion_seconds, min_qr_to_submit_seconds, fields, active)
VALUES
('problem_report_v1', 'problem_report',
 'แจ้งปัญหาต้น', 'သစ်ပင်ပြဿနာ သတင်းပို့ရန်', 'Report a problem', '🚩',
 'always', TRUE, 10, 15,
 '[
   {"field_id":"problem_code","type":"problem_picker","label_icon":"🩺",
    "label":{"th":"ปัญหาที่พบ","my":"တွေ့ရှိသော ပြဿနာ","en":"Problem found"},
    "required":true},
   {"field_id":"severity","type":"severity_picker","label_icon":"⚠️",
    "label":{"th":"ระดับความรุนแรง","my":"ပြင်းထန်မှု အဆင့်","en":"Severity"},
    "required":true,
    "options":[
      {"value":"1","icon":"🟡","label":{"th":"1 เริ่มมีปัญหา","my":"၁ စတင်ဖြစ်","en":"1 Starting"}},
      {"value":"2","icon":"🟠","label":{"th":"2 ปานกลาง","my":"၂ အလယ်အလတ်","en":"2 Moderate"}},
      {"value":"3","icon":"🔴","label":{"th":"3 รุนแรง","my":"၃ ပြင်းထန်","en":"3 Severe"}},
      {"value":"4","icon":"🆘","label":{"th":"4 วิกฤต","my":"၄ အရေးပေါ်","en":"4 Critical"}}
    ]}
 ]', FALSE),
('case_inspection_v1', 'case_inspection',
 'ตรวจติดตามอาการ', 'ရောဂါ ဆက်လက်စစ်ဆေးခြင်း', 'Follow-up inspection', '🔍',
 'always', TRUE, 10, 15,
 '[
   {"field_id":"severity","type":"severity_picker","label_icon":"⚠️",
    "label":{"th":"ระดับความรุนแรงตอนนี้","my":"ယခု ပြင်းထန်မှု အဆင့်","en":"Severity now"},
    "required":true,
    "options":[
      {"value":"1","icon":"🟡","label":{"th":"1 เริ่มมีปัญหา","my":"၁ စတင်ဖြစ်","en":"1 Starting"}},
      {"value":"2","icon":"🟠","label":{"th":"2 ปานกลาง","my":"၂ အလယ်အလတ်","en":"2 Moderate"}},
      {"value":"3","icon":"🔴","label":{"th":"3 รุนแรง","my":"၃ ပြင်းထန်","en":"3 Severe"}},
      {"value":"4","icon":"🆘","label":{"th":"4 วิกฤต","my":"၄ အရေးပေါ်","en":"4 Critical"}}
    ]},
   {"field_id":"propose_close","type":"toggle","label_icon":"✅",
    "label":{"th":"ต้นฟื้นแล้ว เสนอปิดปัญหา","my":"သစ်ပင် ပြန်ကောင်းပြီ၊ ပိတ်ရန် အဆိုပြုမည်","en":"Tree has recovered: propose closing"},
    "hint":{"th":"ผู้จัดการจะเป็นผู้ยืนยันปิดปัญหา","my":"မန်နေဂျာက အတည်ပြု ပိတ်ပါမည်","en":"A manager confirms the closure"},
    "required":false}
 ]', FALSE),
('treatment_application_v1', 'treatment_application',
 'ใส่ยา / ปุ๋ยตามแผนรักษา', 'ကုသမှုအစီအစဉ်အတိုင်း ဆေး/မြေဩဇာ ထည့်ခြင်း', 'Apply treatment', '💊',
 'always', TRUE, 15, 20,
 '[
   {"field_id":"product_id","type":"product_picker","label_icon":"🧴",
    "label":{"th":"ผลิตภัณฑ์ที่ใช้","my":"အသုံးပြုသော ထုတ်ကုန်","en":"Product used"},
    "required":true},
   {"field_id":"product_amount","type":"numeric_counter","label_icon":"⚖️",
    "label":{"th":"ปริมาณที่ใช้","my":"အသုံးပြုသော ပမာဏ","en":"Amount used"},
    "required":true,"min":0.1,"max":200,"step":0.1},
   {"field_id":"product_unit","type":"dropdown","label_icon":"📏",
    "label":{"th":"หน่วย","my":"ယူနစ်","en":"Unit"},
    "required":true,
    "options":[
      {"value":"L","icon":"💧","label":{"th":"ลิตร (น้ำยาผสม)","my":"လီတာ (ရောစပ်ရည်)","en":"Litres of mix"}},
      {"value":"kg","icon":"⚖️","label":{"th":"กิโลกรัม","my":"ကီလိုဂရမ်","en":"Kilograms"}},
      {"value":"g","icon":"🥄","label":{"th":"กรัม","my":"ဂရမ်","en":"Grams"}}
    ]}
 ]', FALSE),
('case_checklist_v1', 'case_checklist',
 'งานตามแผนรักษา', 'ကုသမှုအစီအစဉ် လုပ်ငန်း', 'Treatment plan task', '📋',
 'always', TRUE, 10, 15,
 '[
   {"field_id":"done","type":"toggle","label_icon":"✅",
    "label":{"th":"ทำเสร็จแล้ว","my":"ပြီးပါပြီ","en":"Done"},
    "required":true}
 ]', FALSE)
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
