-- Bloom → harvest stage guide (041), from the farm's Monthong sheet
-- (แผนดูแลทุเรียนหมอนทอง หลังดอกบาน, Dec 2026). Upserted on every db:migrate; a stage not
-- listed here is deactivated.
--
-- what to do (todo_*), the warning (caution_*) and the day range come from the farm's sheet.
-- The "what you'll see" lines (looks_*) are a DRAFT (Claude, from the usual durian signs) —
-- the farm corrects them and sends one photo per stage; `confirmed` stays FALSE (draft badge)
-- until they do. Burmese is machine-written; Nam to check.
-- Products: only registered ones are suggested (#10/#11 Ca-B, #2 12-12-17+Mg); 13-13-21 and
-- 0-0-50 aren't in the register yet (owner, 21 Dec) — the text names them.

INSERT INTO public.growth_stages (stage_id, sort, level, day_from, day_to, icon,
  name_th, name_my, name_en, looks_th, looks_my, looks_en, todo_th, todo_my, todo_en,
  caution_th, caution_my, caution_en, suggested_products, no_product, records_with, staff_approval, confirmed, active)
VALUES
('bloom', 1, 'tree', 0, 7, '🌸',
 'ดอกแรกบาน', 'ပထမဆုံး ပန်းပွင့်', 'First flowers opening',
 'ดอกสีขาวครีมเริ่มบานตอนเย็น มีกลิ่นแรง',
 'နို့နှစ်ရောင် ပန်းများ ညနေပိုင်း စပွင့်၊ အနံ့ပြင်း',
 'Creamy-white flowers opening in the evening, strong smell',
 'บันทึกวันดอกแรกบาน (ครั้งเดียว) ช่วยผสมเกสรช่วงหัวค่ำ ตรวจการติดผล',
 'ပထမဆုံး ပွင့်သည့်နေ့ကို (တစ်ကြိမ်) မှတ်ပါ၊ ညနေစောင်း ဝတ်မှုန်ကူးပေးပါ၊ အသီးတင်မှုကို စစ်ပါ',
 'Record the first-bloom day (once), help pollinate in the early evening, check that fruit is setting',
 'ห้ามพ่นยาฆ่าแมลงช่วงดอกบาน', 'ပန်းပွင့်ချိန်တွင် ပိုးသတ်ဆေး မဖျန်းရ', 'No insecticide while flowering',
 '{}', TRUE, 'bloom_log_v1', FALSE, FALSE, TRUE),

('flowers_drop', 2, 'tree', 8, 14, '🍃',
 'ดอกร่วง ผลเล็กเริ่มติด', 'ပန်းကြွေ၊ အသီးငယ် စတင်တင်', 'Flowers dropping, tiny fruit',
 'กลีบดอกและเกสรร่วง ดอกที่ไม่ติดผลหลุด เหลือตุ่มสีเขียวเล็ก ๆ บนก้าน',
 'ပွင့်ချပ်နှင့် ဝတ်ဆံများ ကြွေ၊ အသီးမတင်သော ပန်းများ ကျွံ၊ ရိုးပေါ်တွင် အစိမ်းရောင် အဖုလေးများ ကျန်',
 'Petals and stamens falling; flowers that didn''t set drop off; small green swellings stay on the stalk',
 'คัดดอกเสียและดอกแห้งออก ตรวจเพลี้ยไฟ ให้แคลเซียม-โบรอน เมื่อจำเป็นและได้รับอนุมัติ',
 'ပျက်စီး/ခြောက်နေသော ပန်းများ ဖယ်ပါ၊ ပေါက်ဖတ် (thrips) စစ်ပါ၊ လိုအပ်ပြီး ခွင့်ပြုချက်ရမှ ကယ်လ်ဆီယမ်-ဘိုရွန် ပေးပါ',
 'Remove damaged and dry flowers, check for thrips; Ca-B only when needed and approved',
 'อย่าตัดดอกดีหรือพ่นขณะยังมีดอกบาน', 'ကောင်းသောပန်း မဖြတ်ရ၊ ပန်းပွင့်နေစဉ် မဖျန်းရ', 'Don''t cut good flowers or spray while flowers are open',
 '{R10,R11}', FALSE, NULL, FALSE, FALSE, TRUE),

('thinning_1', 3, 'tree', 15, 28, '✂️',
 'ผลอ่อน — แต่งลูกครั้งที่ 1', 'အသီးနု — ပထမအကြိမ် အသီးချဲ', 'Young fruit — thinning round 1',
 'ผลอ่อนขนาดเล็กติดเป็นกลุ่ม หลายผลต่อช่อ บางผลเบี้ยวหรือเสีย',
 'အသီးနုလေးများ အစုလိုက်တင်၊ ခိုင်တစ်ခိုင်တွင် အသီးများစွာ၊ အချို့ ကောက်/ပျက်',
 'Small young fruit in clusters, several per bunch; some bent or damaged',
 'ตรวจผลอ่อน แต่งลูกครั้งที่ 1 (ช่วงวันที่ 22–28) ตรวจราแป้งและเพลี้ยไฟ',
 'အသီးနုများ စစ်ပါ၊ ပထမအကြိမ် အသီးချဲပါ (နေ့ ၂၂–၂၈)၊ မှိုဖြူနှင့် ပေါက်ဖတ် စစ်ပါ',
 'Check the young fruit, thin round 1 (about day 22–28), check for powdery mildew and thrips',
 'ตัดผลเสีย ผลเบี้ยว เมื่อผลร่วงธรรมชาติ', 'သဘာဝအတိုင်း အသီးကြွေချိန်တွင် ပျက်/ကောက်သော အသီးများ ဖြတ်ပါ', 'Cut damaged and bent fruit as the natural drop happens',
 '{}', TRUE, NULL, FALSE, FALSE, TRUE),

('thinning_2', 4, 'tree', 29, 42, '🌱',
 'ผลโตขึ้น — แต่งลูกครั้งที่ 2', 'အသီးကြီးလာ — ဒုတိယအကြိမ် အသီးချဲ', 'Fruit growing — thinning round 2',
 'ผลโตขึ้นชัดเจน เห็นหนาม ผลรูปร่างผิดปกติเห็นง่าย',
 'အသီးများ သိသိသာသာ ကြီးလာ၊ ဆူးများ မြင်ရ၊ ပုံမမှန်သော အသီးများ လွယ်လွယ် မြင်ရ',
 'Fruit clearly bigger with visible thorns; misshapen fruit easy to spot',
 'แต่งลูกครั้งที่ 2 ใส่ปุ๋ย 13-13-21 หรือ 12-12-17+2MgO ตามใบสั่งงาน เริ่มโยงกิ่ง (วันที่ 35–42)',
 'ဒုတိယအကြိမ် အသီးချဲပါ၊ အလုပ်အမိန့်အတိုင်း မြေဩဇာ 13-13-21 သို့မဟုတ် 12-12-17+2MgO ထည့်ပါ၊ အကိုင်းကြိုးချည် စတင်ပါ (နေ့ ၃၅–၄၂)',
 'Thin round 2, fertiliser 13-13-21 or 12-12-17+2MgO per the work order, start tying branches (about day 35–42)',
 'ไม่ไว้ผลบนกิ่งเล็ก ไม่รัดเชือกแน่น', 'အကိုင်းသေးပေါ်တွင် အသီး မထားရ၊ ကြိုးကို တင်းကျပ်စွာ မချည်ရ', 'No fruit left on small branches; don''t tie ropes tight',
 '{R2}', FALSE, NULL, FALSE, FALSE, TRUE),

('last_thinning', 5, 'tree', 43, 56, '🎗️',
 'แต่งลูกครั้งสุดท้าย — ผูกเชือกสี', 'နောက်ဆုံးအကြိမ် အသီးချဲ — ကြိုးအရောင် ချည်', 'Last thinning — tie the ribbons',
 'ผลแน่นบนกิ่ง แต่ละกลุ่มขนาดต่างกัน (ใช้แยกสีเชือก)',
 'အသီးများ အကိုင်းပေါ်တွင် ခိုင်မာ၊ အုပ်စုအလိုက် အရွယ်အစား မတူ (ကြိုးအရောင် ခွဲရန်)',
 'Fruit firm on the branch; groups differ in size (that''s how colours are assigned)',
 'โยงผล แต่งลูกครั้งที่ 3 แล้วผูกเชือกสีตามกลุ่ม (แดง = แก่ที่สุด → เหลือง → น้ำเงิน → ขาว) และนับผลแต่ละสี',
 'အသီးကြိုးဆွဲပါ၊ တတိယအကြိမ် အသီးချဲပြီး အုပ်စုအလိုက် ကြိုးအရောင်ချည်ပါ (အနီ = အရင့်ဆုံး → အဝါ → အပြာ → အဖြူ)၊ အရောင်တစ်ခုစီ၏ အသီးကို ရေတွက်ပါ',
 'Tie the fruit, thin round 3, then tie ribbons by group (red = most advanced → yellow → blue → white) and count each colour',
 'ให้หัวหน้าคนงานอนุมัติจำนวนผลก่อนตัดแต่ง', 'အသီးမချဲမီ အလုပ်သမားခေါင်းဆောင်က အသီးအရေအတွက်ကို ခွင့်ပြုရမည်', 'The supervisor approves the fruit count before thinning',
 '{}', TRUE, 'ribbon_tag_v1', FALSE, FALSE, TRUE),

('filling', 6, 'group', 57, 75, '🥭',
 'ผลกำลังขยาย', 'အသီး ကြီးထွားနေ', 'Fruit filling',
 'ผลหนักขึ้น เชือกรับน้ำหนัก อาจเห็นรูหนอนหรือขุยไม้',
 'အသီးများ လေးလာ၊ ကြိုးက အလေးချိန် ထမ်း၊ ပိုးတွင်းပေါက် သို့မဟုတ် သစ်မှုန့် တွေ့နိုင်',
 'Fruit getting heavy, ropes taking weight; maybe borer holes or sawdust',
 'ตรวจเชือก คัดผลเสีย (นับใหม่ถ้าผลร่วง) ตรวจหนอนเจาะผลและเมล็ด ใส่ 0-0-50 เมื่อจำเป็นเท่านั้น',
 'ကြိုးများ စစ်ပါ၊ ပျက်သောအသီး ဖယ်ပါ (အသီးကြွေလျှင် ပြန်ရေတွက်ပါ)၊ အသီးနှင့်အစေ့ ပိုးဖောက် စစ်ပါ၊ လိုအပ်မှသာ 0-0-50 ထည့်ပါ',
 'Check the ropes, remove bad fruit (recount if fruit dropped), check fruit and seed borers; 0-0-50 only if needed',
 'ห้ามเพิ่มปุ๋ยเอง ระวังกิ่งฉีก', 'မြေဩဇာ ကိုယ့်သဘောနဲ့ မထည့်ရ၊ အကိုင်းကွဲခြင်း သတိထားပါ', 'No extra fertiliser on your own; watch for branches splitting',
 '{}', TRUE, NULL, FALSE, FALSE, TRUE),

('near_full', 7, 'group', 76, 100, '🔍',
 'ผลใกล้โตเต็มที่', 'အသီး အပြည့်နီးပါး ကြီး', 'Fruit near full size',
 'ผลเกือบเต็มขนาด ตรวจจุดเน่า แมลง และใบอ่อนที่แตก',
 'အသီး အရွယ်အပြည့်နီးပါး၊ ပုပ်ကွက်၊ ပိုးမွှားနှင့် ရွက်နုထွက်ခြင်း စစ်ပါ',
 'Fruit near full size; check for rot spots, insects and new leaf flush',
 'ตรวจผลเน่า แมลง เชือก และการแตกใบอ่อน ไม่เร่งไนโตรเจน พ่นยาเมื่อพบปัญหาและได้รับอนุมัติ — พบปัญหาให้กด "แจ้งปัญหา"',
 'အသီးပုပ်၊ ပိုးမွှား၊ ကြိုးနှင့် ရွက်နုထွက်ခြင်း စစ်ပါ၊ နိုက်ထရိုဂျင် မမြှင့်ရ၊ ပြဿနာတွေ့ပြီး ခွင့်ပြုချက်ရမှ ဆေးဖျန်းပါ — ပြဿနာတွေ့လျှင် "ပြဿနာ သတင်းပို့" ကို နှိပ်ပါ',
 'Check for fruit rot, insects, ropes and leaf flush; no extra nitrogen; spray only if a problem is found and approved — found one? use "Report a problem"',
 'ตรวจระยะหยุดยาก่อนเก็บเกี่ยว (PHI)', 'ရိတ်သိမ်းမီ ဆေးရပ်ရမည့်ကာလ (PHI) ကို စစ်ပါ', 'Check the wait between spraying and harvest (PHI)',
 '{}', TRUE, NULL, FALSE, FALSE, TRUE),

('mature', 8, 'group', 101, 119, '⏳',
 'ผลดูแก่ — แจ้งหัวหน้า', 'အသီးရင့်ပုံရ — ခေါင်းဆောင်ကို အကြောင်းကြား', 'Looks mature — tell the supervisor',
 'ปลายหนามแห้งออกน้ำตาล ขั้วมีรอยวงแหวน เคาะแล้วเสียงกลวง เริ่มมีกลิ่น',
 'ဆူးဖျားများ ခြောက်ပြီး အညိုရောင်သန်း၊ အညှာတွင် ကွင်းရာပေါ်၊ ခေါက်ကြည့်လျှင် အသံလှိုင်၊ အနံ့ စထွက်',
 'Thorn tips dry and brownish, the stem joint (ขั้ว) shows a ring, a hollow sound when tapped, smell starting',
 'แจ้งหัวหน้าคนงาน หัวหน้าสุ่มตรวจความแก่และตัดสินว่าพร้อมเก็บหรือยัง',
 'အလုပ်သမားခေါင်းဆောင်ကို အကြောင်းကြားပါ — ခေါင်းဆောင်က ရင့်မှုကို နမူနာစစ်ပြီး ခူးရန် အသင့်ဖြစ်မဖြစ် ဆုံးဖြတ်မည်',
 'Tell the supervisor; they sample the fruit and decide whether it''s ready',
 'ห้ามตัดผลก่อนอนุมัติ', 'ခွင့်ပြုချက်မရမီ အသီး မခူးရ', 'Don''t cut before approval',
 '{}', TRUE, NULL, TRUE, FALSE, TRUE),

('harvest', 9, 'group', 120, 135, '🛒',
 'อนุมัติเก็บเกี่ยวแล้ว', 'ရိတ်သိမ်းရန် ခွင့်ပြုပြီး', 'Approved to harvest',
 'หัวหน้าอนุมัติให้เก็บสีนี้แล้ว', 'ဤအရောင်ကို ခူးရန် ခေါင်းဆောင် ခွင့်ပြုပြီး', 'The supervisor has approved this colour',
 'เก็บเกี่ยวสีนี้ แยกตามเกรด ครั้งสุดท้ายให้ติ๊ก "เก็บครั้งสุดท้าย"',
 'ဤအရောင်ကို အဆင့်အလိုက် ခူးပါ၊ နောက်ဆုံးအကြိမ်တွင် "နောက်ဆုံးခူးခြင်း" ကို အမှန်ခြစ်ပါ',
 'Harvest this colour by grade; tick "last pick" on its final round',
 'ไม่ตัดตามอายุอย่างเดียว ตรวจความแก่และเนื้อแห้ง', 'အသက်အရွယ်တစ်ခုတည်းဖြင့် မခူးရ၊ ရင့်မှုနှင့် အသားခြောက်မှု စစ်ပါ', 'Don''t judge by age alone — check maturity and dry flesh',
 '{}', TRUE, 'harvest_log_v1', FALSE, FALSE, TRUE)
ON CONFLICT (stage_id) DO UPDATE SET
  sort = EXCLUDED.sort, level = EXCLUDED.level, day_from = EXCLUDED.day_from, day_to = EXCLUDED.day_to, icon = EXCLUDED.icon,
  name_th = EXCLUDED.name_th, name_my = EXCLUDED.name_my, name_en = EXCLUDED.name_en,
  looks_th = EXCLUDED.looks_th, looks_my = EXCLUDED.looks_my, looks_en = EXCLUDED.looks_en,
  todo_th = EXCLUDED.todo_th, todo_my = EXCLUDED.todo_my, todo_en = EXCLUDED.todo_en,
  caution_th = EXCLUDED.caution_th, caution_my = EXCLUDED.caution_my, caution_en = EXCLUDED.caution_en,
  suggested_products = EXCLUDED.suggested_products, no_product = EXCLUDED.no_product,
  records_with = EXCLUDED.records_with, staff_approval = EXCLUDED.staff_approval,
  confirmed = EXCLUDED.confirmed, active = TRUE;

UPDATE public.growth_stages SET active = FALSE
WHERE stage_id NOT IN ('bloom', 'flowers_drop', 'thinning_1', 'thinning_2', 'last_thinning',
                       'filling', 'near_full', 'mature', 'harvest');
