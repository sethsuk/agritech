-- Care plan types and their steps (030). Applied by scripts/migrate.ts after the migrations.
--
-- Source: the farm's แผนฟื้นฟูทุเรียนหลังเก็บเกี่ยว_ไร่ทิพย์ว.xlsx (Dec 2026, trees_data/),
-- sheet "แผนงาน 120 วัน": Day 0 = the tree's last harvest. Thai text is the farm's; English and
-- Burmese are translations (Burmese machine-made — to be checked by a Burmese speaker).
-- staff_only = the sheet gives the step to the crew lead (หัวหน้าคนงาน) or farm manager
-- (ผู้จัดการไร่), both the supervisor (manager) role in the app.
-- No doses: the sheet's own fertiliser notes say rates are examples to be set by the
-- manager per tree; workers record what they actually used.
--
-- Rows are upserted; anything no longer listed is deactivated (old plans and logs keep it).

UPDATE public.care_plan_steps SET active = FALSE;

INSERT INTO public.care_plan_types (plan_type_id, name_th, name_my, name_en, icon, length_days, active)
VALUES ('post_harvest', 'แผนฟื้นฟูหลังเก็บเกี่ยว', 'ခူးဆွတ်ပြီး ပြန်လည်ထူထောင်ရေး အစီအစဉ်', 'Post-harvest recovery plan', '🌱', 120, TRUE)
ON CONFLICT (plan_type_id) DO UPDATE SET
  name_th = EXCLUDED.name_th, name_my = EXCLUDED.name_my, name_en = EXCLUDED.name_en,
  icon = EXCLUDED.icon, length_days = EXCLUDED.length_days, active = TRUE;

INSERT INTO public.care_plan_steps (step_id, plan_type_id, start_day, end_day, task_def_id,
  title_th, title_my, title_en, detail_th, detail_my, detail_en, note_th, note_my, note_en,
  staff_only, sort_order, repeat_days, active)
SELECT id, 'post_harvest', s, e, def, t_th, t_my, t_en, d_th, d_my, d_en, n_th, n_my, n_en, staff, ord,
  -- PH-08 repeats: still found → sprayed → re-check 7 days later, until clear (farm, Dec 2026).
  CASE WHEN id = 'PH-08' THEN 7 END, TRUE FROM (VALUES
  ('PH-01', 1, 1, 'care_group_v1',
   'ตรวจสภาพต้นและแบ่งกลุ่ม', 'အပင်အခြေအနေ စစ်ဆေး၍ အုပ်စုခွဲခြင်း', 'Check the tree and set its group',
   'สแกน QR ประจำต้น ถ่ายภาพ และจัดกลุ่ม A/B/C/D ตามความสมบูรณ์และอาการโรค',
   'အပင်၏ QR ကို စကင်ဖတ်ပါ၊ ဓာတ်ပုံရိုက်ပါ၊ ကျန်းမာမှုနှင့် ရောဂါလက္ခဏာအလိုက် A/B/C/D အုပ်စုခွဲပါ',
   'Scan the tree''s QR, take photos, and set group A/B/C/D by vigour and disease symptoms',
   NULL, NULL, NULL, TRUE, 1),
  ('PH-02', 1, 3, 'care_task_v1',
   'ตัดแต่งกิ่งและทำความสะอาด', 'အကိုင်းခုတ်ပြီး သန့်ရှင်းရေးလုပ်ခြင်း', 'Prune and clean up',
   'ตัดกิ่งแห้ง/เป็นโรค/ซ้อน เก็บผลเน่าและเศษกิ่งออก ฆ่าเชื้ออุปกรณ์ระหว่างต้น',
   'ခြောက်/ရောဂါရှိ/ထပ်နေသော အကိုင်းများကို ခုတ်ပါ၊ အသီးပုပ်နှင့် အကိုင်းအစအနများကို ဖယ်ရှားပါ၊ အပင်တစ်ပင်မှ တစ်ပင် ကိရိယာကို ပိုးသတ်ပါ',
   'Cut dry, diseased and crossing branches; remove rotten fruit and debris; disinfect tools between trees',
   'ต้นโทรมไม่ควรตัดแต่งหนัก', 'အားနည်းသော အပင်ကို အများကြီး မခုတ်ပါနှင့်', 'Don''t prune weak trees hard',
   FALSE, 2),
  ('PH-03', 3, 7, 'care_task_v1',
   'ตรวจโรค ราก และโคนต้น', 'ရောဂါ၊ အမြစ်နှင့် ပင်ခြေ စစ်ဆေးခြင်း', 'Check for disease, roots and trunk base',
   'ตรวจแผลโคน รากฝอย อาการเหี่ยว ใบร่วง และบันทึกภาพ',
   'ပင်ခြေအနာ၊ အမြစ်မွှား၊ ညှိုးခြင်း၊ အရွက်ကြွေခြင်းကို စစ်ဆေးပြီး ဓာတ်ပုံ မှတ်တမ်းတင်ပါ',
   'Check base wounds, fine roots, wilting and leaf drop, and record photos',
   'ต้นกลุ่ม C/D แยกแผนรักษา — พบโรคให้แจ้งปัญหา', 'C/D အုပ်စု အပင်များကို သီးခြား ကုသပါ — ရောဂါတွေ့လျှင် ပြဿနာ သတင်းပို့ပါ', 'Group C/D trees get a separate treatment plan — report any disease as a problem',
   FALSE, 3),
  ('PH-04', 7, 7, 'care_task_v1',
   'ตรวจ pH และความชื้นดิน', 'မြေ pH နှင့် စိုထိုင်းဆ စစ်ဆေးခြင်း', 'Check soil pH and moisture',
   'วัด pH ความชื้น และตรวจการระบายน้ำในบริเวณทรงพุ่ม',
   'ရွက်အုပ်အောက် မြေ၏ pH နှင့် စိုထိုင်းဆကို တိုင်းပြီး ရေစီးဆင်းမှုကို စစ်ဆေးပါ',
   'Measure pH and moisture and check drainage under the canopy',
   'เป้าหมาย pH โดยทั่วไปประมาณ 5.5–6.5 — นอกช่วงนี้ให้บันทึกการตรวจดิน', 'pH ပစ်မှတ် ယေဘုယျ 5.5–6.5 — အပြင်ဘက်ဆိုလျှင် မြေစစ်ဆေးမှုကို မှတ်တမ်းတင်ပါ', 'Target pH is usually about 5.5–6.5 — outside it, also log a soil check',
   FALSE, 4),
  ('PH-05', 8, 14, 'care_task_v1',
   'ฟื้นฟูระบบราก', 'အမြစ်စနစ် ပြန်လည်ထူထောင်ခြင်း', 'Restore the roots',
   'ปรับความชื้น ระบายน้ำ เพิ่มอินทรียวัตถุที่สลายตัวดี และจัดการโรคตามการวินิจฉัย',
   'စိုထိုင်းဆနှင့် ရေစီးဆင်းမှုကို ချိန်ညှိပါ၊ ကောင်းစွာဆွေးပြီးသော အော်ဂဲနစ်ပစ္စည်း ထည့်ပါ၊ ရောဂါရှာဖွေချက်အတိုင်း ကုသပါ',
   'Adjust moisture and drainage, add well-rotted organic matter, and treat disease as diagnosed',
   'หลีกเลี่ยงปุ๋ยเข้มข้นเมื่อรากเสีย', 'အမြစ်ပျက်နေလျှင် ပြင်းသော မြေဩဇာကို ရှောင်ပါ', 'Avoid strong fertiliser while roots are damaged',
   FALSE, 5),
  ('PH-06', 15, 15, 'care_task_v1',
   'ประเมินก่อนให้ปุ๋ย', 'မြေဩဇာ မပေးမီ အကဲဖြတ်ခြင်း', 'Assess before fertilising',
   'ประเมินความพร้อมของราก ความชื้น และผลวิเคราะห์ดิน/ใบก่อนกำหนดสูตรและอัตรา',
   'ဖော်မြူလာနှင့် နှုန်း မသတ်မှတ်မီ အမြစ်အသင့်ဖြစ်မှု၊ စိုထိုင်းဆနှင့် မြေ/အရွက် စစ်ဆေးချက်ကို အကဲဖြတ်ပါ',
   'Assess root readiness, moisture and soil/leaf analysis before setting the formula and rate',
   NULL, NULL, NULL, TRUE, 6),
  ('PH-07', 15, 30, 'care_task_v1',
   'กระตุ้นใบชุดที่ 1', 'ပထမ အရွက်အကြိမ် လှုံ့ဆော်ခြင်း', 'Push the first leaf flush',
   'ให้ธาตุอาหารสมดุลตามผลประเมิน ติดตามยอดและใบอ่อน',
   'အကဲဖြတ်ချက်အတိုင်း မျှတသော အာဟာရ ပေးပါ၊ အညွန့်နှင့် အရွက်နုကို စောင့်ကြည့်ပါ',
   'Give balanced nutrients per the assessment; watch the shoots and young leaves',
   'ไม่จำเป็นต้องใช้สารเสริมทุกชนิดพร้อมกัน', 'ဖြည့်စွက်ဆေး အားလုံးကို တစ်ပြိုင်နက် သုံးရန် မလိုပါ', 'No need to use every supplement at once',
   FALSE, 7),
  ('PH-08', 15, 45, 'care_pest_check_v1',
   'ตรวจแมลงและโรคใบ', 'အင်းဆက်နှင့် အရွက်ရောဂါ စစ်ဆေးခြင်း', 'Check for insects and leaf disease',
   'ตรวจเพลี้ยไก่แจ้ เพลี้ยไฟ ไรแดง และโรคใบในช่วงใบอ่อน ถ้ายังพบให้พ่นยา แล้วตรวจซ้ำหลังพ่น 7 วัน จนหาย',
   'အရွက်နု ထွက်ချိန်တွင် ဆစ်လစ်ပိုး၊ ပေါက်ဖတ်ပိုး၊ ပိုးနီနှင့် အရွက်ရောဂါကို စစ်ဆေးပါ၊ တွေ့နေဆဲဆိုလျှင် ဆေးဖျန်းပြီး ၇ ရက်အကြာ ပျောက်သည်အထိ ပြန်စစ်ပါ',
   'Check for psyllids, thrips, red mites and leaf disease while leaves are young; if still found, spray and re-check 7 days later, until gone',
   'ใช้สารตามฉลากและเมื่อจำเป็น — พบแมลง/โรคให้แจ้งปัญหา', 'လိုအပ်မှသာ တံဆိပ်အတိုင်း ဆေးသုံးပါ — ပိုး/ရောဂါ တွေ့လျှင် ပြဿနာ သတင်းပို့ပါ', 'Use products per label and only when needed — report pests or disease as a problem',
   FALSE, 8),
  ('PH-09', 30, 30, 'care_task_v1',
   'ประเมินการแตกใบ', 'အရွက်ထွက်မှု အကဲဖြတ်ခြင်း', 'Assess the leaf flush',
   'บันทึกจำนวนยอด/ใบใหม่ สีใบ ความสม่ำเสมอ และปัญหาแมลง',
   'အညွန့်/အရွက်အသစ် အရေအတွက်၊ အရွက်အရောင်၊ ညီညာမှုနှင့် အင်းဆက်ပြဿနာကို မှတ်တမ်းတင်ပါ',
   'Record the number of new shoots/leaves, leaf colour, evenness and insect problems',
   NULL, NULL, NULL, TRUE, 9),
  ('PH-10', 45, 45, 'care_task_v1',
   'ตรวจความสมบูรณ์ใบชุดที่ 1', 'ပထမ အရွက်အကြိမ် ပြည့်စုံမှု စစ်ဆေးခြင်း', 'Check the first leaf flush has matured',
   'ประเมินว่าใบชุดแรกแก่และสมบูรณ์ก่อนเริ่มกระตุ้นชุดถัดไป',
   'နောက်တစ်ကြိမ် မလှုံ့ဆော်မီ ပထမ အရွက်များ ရင့်ပြီး ပြည့်စုံပြီလား အကဲဖြတ်ပါ',
   'Assess whether the first flush is mature and complete before pushing the next one',
   NULL, NULL, NULL, TRUE, 10),
  ('PH-11', 46, 75, 'care_task_v1',
   'พัฒนาใบชุดที่ 2', 'ဒုတိယ အရွက်အကြိမ် ဖွံ့ဖြိုးစေခြင်း', 'Grow the second leaf flush',
   'ดำเนินการเมื่อใบชุดแรกแก่แล้ว ดูแลน้ำ ธาตุอาหาร และป้องกันแมลง',
   'ပထမ အရွက်များ ရင့်ပြီးမှ လုပ်ပါ၊ ရေ၊ အာဟာရကို ဂရုစိုက်ပြီး အင်းဆက်ကို ကာကွယ်ပါ',
   'Once the first flush has matured: look after water and nutrients and guard against insects',
   NULL, NULL, NULL, FALSE, 11),
  ('PH-12', 75, 75, 'care_task_v1',
   'ตรวจความสมบูรณ์ใบชุดที่ 2', 'ဒုတိယ အရွက်အကြိမ် ပြည့်စုံမှု စစ်ဆေးခြင်း', 'Check the second leaf flush',
   'บันทึกจำนวนชุดใบ สีใบ ความหนาแน่น และอาการผิดปกติ',
   'အရွက်အကြိမ် အရေအတွက်၊ အရွက်အရောင်၊ သိပ်သည်းမှုနှင့် ပုံမှန်မဟုတ်သော လက္ခဏာကို မှတ်တမ်းတင်ပါ',
   'Record the number of flushes, leaf colour, density and anything abnormal',
   NULL, NULL, NULL, TRUE, 12),
  ('PH-13', 76, 90, 'care_task_v1',
   'บำรุงและสะสมอาหาร', 'အာဟာရ ဖြည့်ပြီး သိုလှောင်စေခြင်း', 'Feed and build reserves',
   'ลดการเร่งไนโตรเจนเมื่อใบสมบูรณ์ ปรับธาตุอาหารตามผลวิเคราะห์',
   'အရွက် ပြည့်စုံလျှင် နိုက်ထရိုဂျင် လျှော့ပါ၊ စစ်ဆေးချက်အတိုင်း အာဟာရကို ချိန်ညှိပါ',
   'Ease off nitrogen once leaves are complete; adjust nutrients per the analysis',
   'หลีกเลี่ยงการใช้สูตรเร่งดอกโดยอัตโนมัติ', 'ပန်းပွင့်အောင် တွန်းသော ဖော်မြူလာကို အလိုအလျောက် မသုံးပါနှင့်', 'Don''t automatically use a flower-forcing formula',
   FALSE, 13),
  ('PH-14', 90, 90, 'care_task_v1',
   'ตรวจสุขภาพต้นและระบบราก', 'အပင်ကျန်းမာရေးနှင့် အမြစ်စနစ် စစ်ဆေးခြင်း', 'Check tree health and roots',
   'ประเมินราก โรค ความสมบูรณ์ทรงพุ่ม และความพร้อมของระบบน้ำ',
   'အမြစ်၊ ရောဂါ၊ ရွက်အုပ် ပြည့်စုံမှုနှင့် ရေပေးစနစ် အသင့်ဖြစ်မှုကို အကဲဖြတ်ပါ',
   'Assess the roots, disease, canopy and whether the watering system is ready',
   NULL, NULL, NULL, TRUE, 14),
  ('PH-15', 120, 120, 'care_approval_v1',
   'อนุมัติเข้าสู่แผนทำดอก', 'ပန်းပွင့်အစီအစဉ်သို့ အတည်ပြုခြင်း', 'Approve for the flowering plan',
   'ตรวจ Checklist และสภาพอากาศ/ฤดูกาลก่อนอนุมัติเป็นรายต้น',
   'အပင်တစ်ပင်ချင်း အတည်မပြုမီ စစ်ဆေးစာရင်းနှင့် ရာသီဥတု/ရာသီကို စစ်ဆေးပါ',
   'Go through the checklist and the weather/season before approving each tree',
   'ไม่อนุมัติต้นที่โรคยังลุกลาม', 'ရောဂါ ဆက်ပျံ့နေသော အပင်ကို အတည်မပြုပါနှင့်', 'Never approve a tree whose disease is still spreading',
   TRUE, 15)
) AS v(id, s, e, def, t_th, t_my, t_en, d_th, d_my, d_en, n_th, n_my, n_en, staff, ord)
ON CONFLICT (step_id) DO UPDATE SET
  plan_type_id = EXCLUDED.plan_type_id, start_day = EXCLUDED.start_day, end_day = EXCLUDED.end_day,
  task_def_id = EXCLUDED.task_def_id,
  title_th = EXCLUDED.title_th, title_my = EXCLUDED.title_my, title_en = EXCLUDED.title_en,
  detail_th = EXCLUDED.detail_th, detail_my = EXCLUDED.detail_my, detail_en = EXCLUDED.detail_en,
  note_th = EXCLUDED.note_th, note_my = EXCLUDED.note_my, note_en = EXCLUDED.note_en,
  staff_only = EXCLUDED.staff_only, sort_order = EXCLUDED.sort_order, repeat_days = EXCLUDED.repeat_days, active = TRUE;

-- Check / assess / hands-on steps on the shared care_task form: no product picker (040;
-- owner, 21 Dec 2026). PH-05, 07, 11 and 13 apply fertiliser or organic matter and keep it.
UPDATE public.care_plan_steps SET no_product = step_id IN (
  'PH-02', 'PH-03', 'PH-04', 'PH-06', 'PH-09', 'PH-10', 'PH-12', 'PH-14'
);
