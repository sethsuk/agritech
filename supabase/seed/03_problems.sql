-- Problem catalog: products, problem types and their treatment / follow-up steps.
-- Applied by scripts/migrate.ts after the migrations (024_problems.sql creates the tables).
--
-- Sources (Dec 2026): the farm's confirmation sheet (TH), its product register (59
-- products — product_id 'R46' is register #46), and the farm's ChatGPT SOPs per problem
-- group. Only root rot weeks 1–5 are confirmed by the farm (confirmed = TRUE); every other
-- step is a DRAFT shown with a badge until the farm reviews it in the app.
--
-- No doses anywhere: the farm deferred mixing rates ("next phase"). Steps name suggested
-- products; workers record what they actually used.
--
-- Burmese (`_my`) repeats the Thai text until the farm provides translations.
--
-- Rows are upserted. Anything no longer listed here is deactivated (not deleted — old
-- cases and logs still point at it).

UPDATE public.products SET active = FALSE;
UPDATE public.problem_types SET active = FALSE;
UPDATE public.problem_steps SET active = FALSE;

-- ---------------------------------------------------------------------------------
-- Products (register number, name, form, label rate for reference)
-- ---------------------------------------------------------------------------------
INSERT INTO public.products (product_id, name_th, name_my, name_en, form, label_rate_th, label_rate_en, sort_order, active)
SELECT id, th, th, en, form, rate_th, rate_en, ord, TRUE FROM (VALUES
  ('R1',  '#1 CHARLEEPHATE 16-16-16 + กำมะถัน 2%', '#1 CHARLEEPHATE 16-16-16 + sulfur 2%', 'granule',
          'พ่นใบ 50–100 กรัม/น้ำ 20 ลิตร ทุก 7–14 วัน หรือหว่านรอบทรงพุ่ม', 'Foliar 50–100 g / 20 L every 7–14 days, or broadcast around the canopy', 1),
  ('R7',  '#7 เวก้า แมกนีเซียมคีเลต 30,000 ppm', '#7 Vega magnesium chelate 30,000 ppm', 'liquid', 'ตามฉลาก', 'Per label', 7),
  ('R8',  '#8 ถุงทอง สังกะสี (Zn 10%)', '#8 Thung Thong zinc (Zn 10%)', 'liquid', '10–30 ซีซี/น้ำ 20 ลิตร ทุก 7–10 วัน', '10–30 cc / 20 L every 7–10 days', 8),
  ('R9',  '#9 โปรแม็กซ์ แมกนีเซียม + โบรอน', '#9 Promax magnesium + boron', 'liquid', '20 ซีซี/น้ำ 20 ลิตร ทุก 7–14 วัน', '20 cc / 20 L every 7–14 days', 9),
  ('R10', '#10 โฟแมกซ์ แคลเซียมโบรอน 400', '#10 Fomax calcium-boron 400', 'liquid', '50–100 ซีซี/น้ำ 200 ลิตร 1–2 ครั้ง ห่างกัน 7–10 วัน', '50–100 cc / 200 L, 1–2 times 7–10 days apart', 10),
  ('R11', '#11 นูริช ตราเจียไต๋ (Ca 7% B 1%)', '#11 Nourish, Chia Tai (Ca 7% B 1%)', 'liquid', '30 ซีซี/น้ำ 20 ลิตร ทุก 7–14 วัน', '30 cc / 20 L every 7–14 days', 11),
  ('R18', '#18 โกรว์รูธ (เร่งราก)', '#18 Grow Root (root stimulant)', 'powder', 'ราดโคน 20–40 กรัม/น้ำ 20 ลิตร ทุก 5–7 วัน', 'Soil drench 20–40 g / 20 L every 5–7 days', 18),
  ('R20', '#20 เอชริน ฮิวมิค', '#20 Echrin humic', 'powder', 'ราดโคน 10–20 กรัม (หรือ 20–30 ซีซี)/น้ำ 20 ลิตร ทุก 15–30 วัน', 'Soil drench 10–20 g (or 20–30 cc) / 20 L every 15–30 days', 20),
  ('R22', '#22 มิสเตอร์วิน อะมิโน ฮิวมิค', '#22 Mr. Win amino humic', 'granule', '1–3 กก./ต้น ทุก 1–2 เดือน', '1–3 kg per tree every 1–2 months', 22),
  ('R23', '#23 แมกนีเซียม คีเลตอะมิโน', '#23 Magnesium amino chelate', 'liquid', '20–30 ซีซี/น้ำ 20 ลิตร', '20–30 cc / 20 L', 23),
  ('R27', '#27 อะบาเมกติน 1.8% EC', '#27 Abamectin 1.8% EC', 'liquid', 'ตามฉลาก', 'Per label', 27),
  ('R28', '#28 อะบาเมกติน 1.8% EC (กลุ่ม 6)', '#28 Abamectin 1.8% EC (group 6)', 'liquid', 'ตามฉลาก', 'Per label', 28),
  ('R31', '#31 อิมิดาโคลพริด 10% SL (กลุ่ม 4A)', '#31 Imidacloprid 10% SL (group 4A)', 'liquid', 'ตามฉลาก', 'Per label', 31),
  ('R32', '#32 ฟิโพรนิล (กลุ่ม 2B)', '#32 Fipronil (group 2B)', 'liquid', 'ตามฉลาก', 'Per label', 32),
  ('R33', '#33 ฟิโพรนิล 5% SC', '#33 Fipronil 5% SC', 'liquid', 'ตามฉลาก', 'Per label', 33),
  ('R34', '#34 ฟิโพรนิล 5% SC (ทะเบียน 163-2559)', '#34 Fipronil 5% SC (reg. 163-2559)', 'liquid', 'ตามฉลาก', 'Per label', 34),
  ('R37', '#37 อิมิดาโคลพริด 10% SL (ทะเบียน 588-2569)', '#37 Imidacloprid 10% SL (reg. 588-2569)', 'liquid', 'ตามฉลาก', 'Per label', 37),
  ('R38', '#38 ไทอะมีทอกแซม 25% WG (กลุ่ม 4A)', '#38 Thiamethoxam 25% WG (group 4A)', 'powder', 'ตามฉลาก', 'Per label', 38),
  ('R39', '#39 เฮกซะโคนาโซล 5% SC', '#39 Hexaconazole 5% SC', 'liquid', '20–30 ซีซี/น้ำ 20 ลิตร เมื่อเริ่มพบโรค', '20–30 cc / 20 L when disease first appears', 39),
  ('R42', '#42 คลอโรทาโลนิล 75% WP (กล่องม่วง)', '#42 Chlorothalonil 75% WP (purple box)', 'powder', 'ตามฉลาก', 'Per label', 42),
  ('R43', '#43 คลอโรบิน (คลอโรทาโลนิล + อะซอกซีสโตรบิน)', '#43 Chlorobin (chlorothalonil + azoxystrobin)', 'liquid', 'ตามฉลาก', 'Per label', 43),
  ('R44', '#44 แมนโคเซบ 80% WP', '#44 Mancozeb 80% WP', 'powder', '30–50 กรัม/น้ำ 20 ลิตร ทุก 5–7 วัน', '30–50 g / 20 L every 5–7 days', 44),
  ('R46', '#46 ฟอสอีทิล-อะลูมิเนียม 80%', '#46 Fosetyl-aluminium 80%', 'powder',
          'พ่นใบ/ลำต้น 30–50 กรัม/น้ำ 20 ลิตร ทุก 1–2 เดือน; ทาแผล 80–150 กรัม/น้ำ 1 ลิตร', 'Spray 30–50 g / 20 L every 1–2 months; wound paint 80–150 g / 1 L', 46),
  ('R47', '#47 เมทาแลกซิล 25% WP (ตรากระรอกแดง)', '#47 Metalaxyl 25% WP (red squirrel)', 'powder', 'ตามฉลาก (ทาแผลหรือพ่น)', 'Per label (wound paint or spray)', 47),
  ('R55', '#55 โดโลไมท์ 100% ตรามั่งคั่ง', '#55 Dolomite 100%', 'powder', 'ใช้เมื่อดินเป็นกรด (pH ต่ำกว่า 5.5)', 'Only for acidic soil (pH below 5.5)', 55),
  -- Added 9 Dec 2026 from the farm's register sheet ("Durian_Orchard_Inventory"), so every
  -- product on the shelf can be picked. Label rates are the sheet's, shortened.
  ('R2',  '#2 ดวงตะวันเพชร 12-12-17 + Mg + S', '#2 Duang Tawan Phet 12-12-17 + Mg + S', 'granule', 'หว่านรอบทรงพุ่ม 0.5–2 กก./ต้น ทุก 15–20 วัน', 'Broadcast 0.5–2 kg per tree every 15–20 days', 2),
  ('R3',  '#3 หมีไรเดอร์ ปุ๋ยอินทรีย์เคมี 6-3-18', '#3 Bear Rider organo-chemical 6-3-18', 'granule', '1–3 กก./ต้น ทุก 15–20 วัน', '1–3 kg per tree every 15–20 days', 3),
  ('R4',  '#4 อะโกรเฟต 0-0-60 โพแทสเซียมคลอไรด์', '#4 Agrophate 0-0-60 potassium chloride', 'granule', '0.5–1 กก./ต้น (หลีกเลี่ยงในทุเรียน)', '0.5–1 kg per tree (avoid on durian)', 4),
  ('R5',  '#5 ปุ๋ยเกล็ดมรกต ตรารุ่งอรุณ 5-25-35', '#5 Morakot foliar 5-25-35 (Rung Arun)', 'powder', 'พ่นใบ 30–100 กรัม/น้ำ 20 ลิตร ทุก 7–14 วัน', 'Foliar 30–100 g / 20 L every 7–14 days', 5),
  ('R6',  '#6 เวสโก้ ปุ๋ยเกล็ด 30-20-10 + TE', '#6 Vesco foliar 30-20-10 + TE', 'powder', 'พ่นใบ 50–100 กรัม/น้ำ 20 ลิตร ทุก 7–10 วัน', 'Foliar 50–100 g / 20 L every 7–10 days', 6),
  ('R12', '#12 อามานี่ (อะมิโน + ธาตุเสริม)', '#12 Amani (amino + micronutrients)', 'liquid', '10–20 ซีซี/น้ำ 20 ลิตร', '10–20 cc / 20 L', 12),
  ('R13', '#13 Power Gold สาหร่ายเปิดตาดอก', '#13 Power Gold seaweed (flower buds)', 'liquid', '20–40 ซีซี/น้ำ 20 ลิตร ทุก 7–10 วัน', '20–40 cc / 20 L every 7–10 days', 13),
  ('R14', '#14 สติมูเรล (อะมิโน 18 ชนิด)', '#14 Stimurel (18 amino acids)', 'liquid', '20–50 ซีซี/น้ำ 20 ลิตร', '20–50 cc / 20 L', 14),
  ('R15', '#15 อามีน่า สาหร่ายเปิดตาดอก', '#15 Amina seaweed (flower buds)', 'liquid', '20 ซีซี/น้ำ 20 ลิตร', '20 cc / 20 L', 15),
  ('R16', '#16 อามีน่า อะมิโนทางด่วน', '#16 Amina express amino', 'liquid', '20 ซีซี/น้ำ 20 ลิตร ทุก 7–10 วัน', '20 cc / 20 L every 7–10 days', 16),
  ('R17', '#17 อัพไซส์ จัมโบ้ AAA (ขยายผล)', '#17 Upsize Jumbo AAA (fruit size)', 'liquid', '20–30 ซีซี/น้ำ 20 ลิตร ทุก 10–15 วัน', '20–30 cc / 20 L every 10–15 days', 17),
  ('R19', '#19 บี-สตาร์ท (เร่งราก ฟื้นต้น)', '#19 B-Start (roots, recovery)', 'liquid', '60–80 ซีซี/น้ำ 20 ลิตร ทุก 5–7 วัน', '60–80 cc / 20 L every 5–7 days', 19),
  ('R21', '#21 อะมิโนฮิวมิก ตราสิงโตน้ำเงิน', '#21 Amino humic (blue lion)', 'granule', 'หว่าน 1–5 กก./ต้น เดือนละครั้ง', 'Broadcast 1–5 kg per tree monthly', 21),
  ('R24', '#24 บีที ชนิดน้ำ (ฆ่าหนอน)', '#24 Bt liquid (caterpillars)', 'liquid', '50–100 ซีซี/น้ำ 20 ลิตร', '50–100 cc / 20 L', 24),
  ('R25', '#25 บิวเวอเรีย + เมตาไรเซียม ชนิดน้ำ', '#25 Beauveria + Metarhizium liquid', 'liquid', 'พ่นช่วงเย็นเท่านั้น ตามฉลาก', 'Spray in the evening only; per label', 25),
  ('R26', '#26 กัปตัน เมธา+บิว Extra Plus', '#26 Captain Metha+Beau Extra Plus', 'powder', '50 กรัม/น้ำ 20–25 ลิตร', '50 g / 20–25 L', 26),
  ('R29', '#29 ลูเฟนนูรอน + อีมาเมกตินเบนโซเอต', '#29 Lufenuron + emamectin benzoate', 'liquid', 'ตามฉลาก', 'Per label', 29),
  ('R30', '#30 อีมา-เอ็กซ์ อีมาเมกตินเบนโซเอต 5% WG', '#30 Ema-X emamectin benzoate 5% WG', 'powder', '5–15 กรัม/น้ำ 20 ลิตร', '5–15 g / 20 L', 30),
  ('R35', '#35 ฟลอนิคามิด 50% WG (กลุ่ม 29)', '#35 Flonicamid 50% WG (group 29)', 'powder', 'ตามฉลาก', 'Per label', 35),
  ('R36', '#36 ไซเพอร์เมทริน 35% EC (กลุ่ม 3A)', '#36 Cypermethrin 35% EC (group 3A)', 'liquid', '5–25 ซีซี/น้ำ 20 ลิตร', '5–25 cc / 20 L', 36),
  ('R40', '#40 เฮกซะโคนาโซล 5% SC (ทะเบียน 2142-2565)', '#40 Hexaconazole 5% SC (reg. 2142-2565)', 'liquid', '20–30 ซีซี/น้ำ 20 ลิตร เมื่อเริ่มพบโรค', '20–30 cc / 20 L when disease first appears', 40),
  ('R41', '#41 เฮกซะโคนาโซล 5% SC (ฉลากน้ำเงิน)', '#41 Hexaconazole 5% SC (blue label)', 'liquid', '20–30 ซีซี/น้ำ 20 ลิตร เมื่อเริ่มพบโรค', '20–30 cc / 20 L when disease first appears', 41),
  ('R45', '#45 โกลเทนเอ็ม 80 แมนโคเซบ 80% WP', '#45 Golten M 80 mancozeb 80% WP', 'powder', '30–50 กรัม/น้ำ 20 ลิตร ทุก 5–7 วัน', '30–50 g / 20 L every 5–7 days', 45),
  ('R48', '#48 บอร์นวาน่า 80 WG ฟอสอีทิล-อะลูมิเนียม', '#48 Bornvana 80 WG fosetyl-aluminium', 'powder', 'พ่น 30–50 กรัม/น้ำ 20 ลิตร; ทาแผล 80–150 กรัม/น้ำ 1 ลิตร', 'Spray 30–50 g / 20 L; wound paint 80–150 g / 1 L', 48),
  ('R49', '#49 ฟอสอีทิล-อะลูมิเนียม 80% WP', '#49 Fosetyl-aluminium 80% WP', 'powder', 'พ่น 50 กรัม/น้ำ 20 ลิตร; ทาแผล 80–150 กรัม/น้ำ 1 ลิตร', 'Spray 50 g / 20 L; wound paint 80–150 g / 1 L', 49),
  ('R50', '#50 อาลีเอท 80 WG ฟอสอีทิล-อะลูมิเนียม', '#50 Aliette 80 WG fosetyl-aluminium', 'powder', 'ตามฉลาก (พ่นหรือทาแผล)', 'Per label (spray or wound paint)', 50),
  ('R51', '#51 โกลฟอส-อี ฟอสอีทิล-อะลูมิเนียม', '#51 Glophos-E fosetyl-aluminium', 'powder', 'ตามฉลาก (พ่นหรือทาแผล)', 'Per label (spray or wound paint)', 51),
  ('R52', '#52 ออกซิน NAA 4.5% (ขั้วเหนียว)', '#52 Auxin NAA 4.5% (fruit set)', 'liquid', '3–5 ซีซี/น้ำ 20 ลิตร', '3–5 cc / 20 L', 52),
  ('R53', '#53 แพกโคลบิวทราซอล 25% SC', '#53 Paclobutrazol 25% SC', 'liquid', '80–120 ซีซี/น้ำ 20 ลิตร ระยะใบเพสลาด', '80–120 cc / 20 L at semi-mature leaf stage', 53),
  ('R54', '#54 ไฮบริด เอสบี (ปรับสภาพน้ำ)', '#54 Hybrid SB (water conditioner)', 'liquid', '10–40 ซีซี/น้ำ 20 ลิตร ตามความกระด้างของน้ำ', '10–40 cc / 20 L depending on water hardness', 54),
  ('R56', '#56 แพ็คดิค โกลด์ แพกโคลบิวทราซอล 25% SC', '#56 Pacdic Gold paclobutrazol 25% SC', 'liquid', '60–120 ซีซี/น้ำ 20 ลิตร ตามอายุต้น', '60–120 cc / 20 L by tree age', 56),
  ('R57', '#57 โซเดียมไนโตรฟีโนเลต', '#57 Sodium nitrophenolate', 'powder', 'ตามฉลาก', 'Per label', 57),
  ('R58', '#58 วีตอล (สารจับใบ)', '#58 Vitol (sticker / spreader)', 'liquid', '10–20 ซีซี/น้ำ 20 ลิตร', '10–20 cc / 20 L', 58),
  -- Added 21 Dec 2026 (owner): products the plans call for that the farm has but the sheet
  -- didn't list, so no step needs "other". Generic names until the farm sends the package
  -- names and photos; #59+ are this app's numbers, not the farm sheet's.
  ('R59', '#59 ไตรโคเดอร์มา (ชีวภัณฑ์)', '#59 Trichoderma (biological)', 'powder', 'ตามฉลาก (ราดโคนหรือคลุกปุ๋ยหมัก)', 'Per label (soil drench or mixed into compost)', 59),
  ('R60', '#60 ปุ๋ยหมัก (หมักจนสลายดี)', '#60 Compost (fully rotted)', 'granule', 'ใส่รอบทรงพุ่ม ไม่กองชิดโคนต้น', 'Spread around the canopy, not against the trunk', 60),
  ('R61', '#61 กำมะถันผง (ปรับดิน)', '#61 Sulfur powder (soil)', 'powder', 'ใช้ตามผลตรวจดินเท่านั้น', 'Only the amount the soil test says', 61),
  ('R62', '#62 เหล็กคีเลต Fe-EDDHA', '#62 Iron chelate Fe-EDDHA', 'powder', 'ตามฉลาก เมื่อใบเหลืองเส้นเขียว', 'Per label, for yellow leaves with green veins', 62)
) AS v(id, th, en, form, rate_th, rate_en, ord)
ON CONFLICT (product_id) DO UPDATE SET
  name_th = EXCLUDED.name_th, name_my = EXCLUDED.name_my, name_en = EXCLUDED.name_en,
  form = EXCLUDED.form, label_rate_th = EXCLUDED.label_rate_th, label_rate_en = EXCLUDED.label_rate_en,
  sort_order = EXCLUDED.sort_order, active = TRUE;

-- Group (the register's 4 groups + other), the bottle/bag as seen on the shelf (only where the
-- sheet describes it; _my is in 04), and the zone-spray kinds each product is listed under.
-- The kind mapping is a DRAFT read from the sheet's "รายละเอียด" column, for the farm to confirm.
UPDATE public.products p SET
  product_group = v.grp, package_th = v.pkg_th, package_en = v.pkg_en, spray_kinds = v.kinds
FROM (VALUES
  ('R1',  'fertiliser',  'กระสอบ 50 กก.', '50 kg sack', '{}'::text[]),
  ('R2',  'fertiliser',  NULL, NULL, '{fruit_enlarge}'),
  ('R3',  'fertiliser',  'กระสอบ 50 กก.', '50 kg sack', '{fruit_enlarge}'),
  ('R4',  'fertiliser',  'กระสอบ 50 กก.', '50 kg sack', '{}'),
  ('R5',  'fertiliser',  'ถุง 1 กก.', '1 kg bag', '{flower_bud,fruit_enlarge}'),
  ('R6',  'fertiliser',  NULL, NULL, '{}'),
  ('R7',  'fertiliser',  NULL, NULL, '{}'),
  ('R8',  'fertiliser',  NULL, NULL, '{flower_bud}'),  -- ถุงทอง is the brand (a bottle)
  ('R9',  'fertiliser',  NULL, NULL, '{}'),
  ('R10', 'fertiliser',  NULL, NULL, '{}'),
  ('R11', 'fertiliser',  'ตราเจียไต๋', 'Chia Tai brand', '{}'),
  ('R12', 'fertiliser',  NULL, NULL, '{}'),
  ('R13', 'fertiliser',  NULL, NULL, '{flower_bud}'),
  ('R14', 'fertiliser',  NULL, NULL, '{}'),
  ('R15', 'fertiliser',  NULL, NULL, '{flower_bud}'),
  ('R16', 'fertiliser',  NULL, NULL, '{}'),
  ('R17', 'fertiliser',  NULL, NULL, '{fruit_enlarge}'),
  ('R18', 'fertiliser',  'ขวด 900 กรัม', '900 g bottle', '{}'),
  ('R19', 'fertiliser',  NULL, NULL, '{}'),
  ('R20', 'fertiliser',  NULL, NULL, '{}'),
  ('R21', 'fertiliser',  'กระสอบ ตราสิงโตน้ำเงิน', 'sack, blue lion brand', '{root_rot}'),
  ('R22', 'fertiliser',  NULL, NULL, '{}'),
  ('R23', 'fertiliser',  NULL, NULL, '{}'),
  ('R24', 'insecticide', NULL, NULL, '{insecticide,worm}'),
  ('R25', 'insecticide', NULL, NULL, '{insecticide}'),
  ('R26', 'insecticide', 'ถุง 500 กรัม', '500 g bag', '{insecticide,leafhopper}'),
  ('R27', 'insecticide', 'ขวดฉลากฟ้า', 'blue-label bottle', '{insecticide,worm,leafhopper}'),
  ('R28', 'insecticide', NULL, NULL, '{insecticide,worm,leafhopper}'),
  ('R29', 'insecticide', NULL, NULL, '{insecticide,worm}'),
  ('R30', 'insecticide', NULL, NULL, '{insecticide,worm}'),
  ('R31', 'insecticide', NULL, NULL, '{insecticide}'),
  ('R32', 'insecticide', 'ขวดฉลากชมพู', 'pink-label bottle', '{insecticide,leafhopper}'),
  ('R33', 'insecticide', NULL, NULL, '{insecticide,leafhopper}'),
  ('R34', 'insecticide', NULL, NULL, '{insecticide,leafhopper}'),
  ('R35', 'insecticide', 'ถุงฉลากแดง', 'red-label bag', '{insecticide,leafhopper}'),
  ('R36', 'insecticide', NULL, NULL, '{insecticide,worm,leafhopper}'),
  ('R37', 'insecticide', NULL, NULL, '{insecticide}'),
  ('R38', 'insecticide', NULL, NULL, '{insecticide,leafhopper}'),
  ('R39', 'fungicide',   'ขวดขาวฝาแดง', 'white bottle, red cap', '{fungicide}'),
  ('R40', 'fungicide',   'ขวดฟ้าฝาเหลือง', 'blue bottle, yellow cap', '{fungicide}'),
  ('R41', 'fungicide',   'ขวดขาวฝาทอง', 'white bottle, gold cap', '{fungicide}'),
  ('R42', 'fungicide',   'กล่องม่วง', 'purple box', '{fungicide}'),
  ('R43', 'fungicide',   NULL, NULL, '{fungicide}'),
  ('R44', 'fungicide',   'กล่องเขียว', 'green box', '{fungicide}'),
  ('R45', 'fungicide',   'ถุงเหลือง', 'yellow bag', '{fungicide}'),
  ('R46', 'root_rot',    NULL, NULL, '{root_rot}'),
  ('R47', 'root_rot',    'ตรากระรอกแดง', 'red squirrel brand', '{root_rot}'),
  ('R48', 'root_rot',    NULL, NULL, '{root_rot}'),
  ('R49', 'root_rot',    'ถุงเขียว', 'green bag', '{root_rot}'),
  ('R50', 'root_rot',    'ด้านหน้ามีรูปทุเรียน', 'durian picture on the front', '{root_rot}'),
  ('R51', 'root_rot',    NULL, NULL, '{root_rot}'),
  ('R52', 'other',       NULL, NULL, '{hormone}'),
  ('R53', 'other',       NULL, NULL, '{hormone}'),
  ('R54', 'other',       NULL, NULL, '{}'),
  ('R55', 'other',       'กระสอบ', 'sack', '{}'),
  ('R56', 'other',       NULL, NULL, '{hormone}'),
  ('R57', 'other',       'ฉลากภาษาจีน', 'Chinese label', '{hormone}'),
  ('R58', 'other',       NULL, NULL, '{}'),
  ('R59', 'root_rot',    NULL, NULL, '{root_rot}'),
  ('R60', 'fertiliser',  NULL, NULL, '{}'),
  ('R61', 'other',       NULL, NULL, '{}'),
  ('R62', 'fertiliser',  NULL, NULL, '{}')
) AS v(id, grp, pkg_th, pkg_en, kinds)
WHERE p.product_id = v.id;

-- Every active product has a group (a product added above without a row here fails loudly).
DO $$
DECLARE bad TEXT;
BEGIN
  SELECT string_agg(product_id, ', ') INTO bad FROM public.products WHERE active AND product_group IS NULL;
  IF bad IS NOT NULL THEN
    RAISE EXCEPTION 'products without a group: %', bad;
  END IF;
END $$;

-- ---------------------------------------------------------------------------------
-- Problem types (grouped for the picker; 'unknown' = "not sure", for the crew lead to diagnose)
-- ---------------------------------------------------------------------------------
INSERT INTO public.problem_types (problem_type_id, problem_group, name_th, name_my, name_en,
  symptoms_th, symptoms_my, symptoms_en, close_criteria_th, close_criteria_my, close_criteria_en, icon, sort_order, active)
SELECT id, grp, th, th, en, sym_th, sym_th, sym_en, close_th, close_th, close_en, icon, ord, TRUE FROM (VALUES
  -- Disease
  ('root_rot', 'disease', 'รากเน่า', 'Root rot',
   'ใบเหลืองและร่วง รากดำ', 'Leaves yellow and drop; roots black',
   'ใบหยุดร่วง มีรากใหม่ ต้นไม่ทรุด', 'Leaf drop stops, new roots, tree no longer declining', '🫚', 10),
  ('base_rot', 'disease', 'โคนเน่า / ลำต้นเน่า', 'Base / trunk rot',
   'แผลน้ำเยิ้มที่โคนหรือลำต้น ใบร่วง', 'Oozing wound at the base or trunk; leaf drop',
   'แผลหยุดขยาย ไม่มีน้ำเยิ้มใหม่', 'Wound stops spreading, no new oozing', '🪵', 11),
  ('leaf_spot', 'disease', 'โรคใบจุด (เชื้อรา)', 'Fungal leaf spot',
   'ใบเป็นจุดสีน้ำตาลหรือดำ ขอบใบแห้ง แผลขยายจนใบร่วง', 'Brown or black spots, dry leaf edges, spots spread until leaves drop',
   'ไม่มีแผลใหม่ ใบใหม่ปกติ', 'No new spots, new leaves normal', '🍂', 12),
  ('leaf_blight', 'disease', 'โรคใบติด', 'Leaf blight',
   'ใบซีดคล้ายน้ำร้อนลวก ขอบแผลน้ำตาลเข้ม มีเส้นใยคล้ายใยแมงมุมเชื่อมใบที่ติดกัน', 'Scalded-looking leaves with dark edges; cobweb-like threads stick leaves together',
   'ไม่มีใบติดหรือใบไหม้เพิ่ม', 'No new stuck or blighted leaves', '🕸️', 13),
  ('pink_disease', 'disease', 'โรคราสีชมพู', 'Pink disease',
   'ใบเหลืองร่วงเป็นหย่อมในพุ่ม เส้นใยขาวแล้วเปลี่ยนเป็นชมพูบนกิ่ง เนื้อใต้เปลือกสีน้ำตาล', 'Patches of yellow, dropping leaves inside the canopy; white then pink threads on branches; brown tissue under the bark',
   'ไม่มีเส้นใยหรือกิ่งแห้งเพิ่ม', 'No new threads or dead branches', '🩷', 14),
  ('dieback', 'disease', 'โรคกิ่งแห้ง', 'Branch dieback',
   'ปลายยอดเหลืองทั้งใบและสลัดใบ แผลสีน้ำตาลที่ปลายกิ่ง', 'Shoot tips yellow and shed leaves; brown lesions at branch tips',
   'ไม่มีกิ่งแห้งเพิ่ม ยอดใหม่ปกติ', 'No new dying branches, new shoots normal', '🥀', 15),
  ('fruit_rot', 'disease', 'โรคผลเน่า', 'Fruit rot',
   'ผลมีแผลสีน้ำตาลหรือดำ แผลขยาย อาจพบเส้นใยสีขาวบนผล', 'Brown or black patches on fruit that spread; sometimes white threads on the fruit',
   'ไม่พบผลเน่าเพิ่มต่อเนื่องอย่างน้อย 14 วัน', 'No new rotting fruit for at least 14 days in a row', '🥭', 16),
  ('sunburn', 'disease', 'ใบไหม้จากแดดเผา', 'Sunburn (leaf scorch)',
   'ใบซีด ขอบใบหรือปลายใบแห้งไหม้เป็นสีน้ำตาล โดยเฉพาะด้านที่รับแดด (ไม่ได้เกิดจากแมลง)', 'Pale leaves; leaf edges or tips dry and burn brown, mostly on the sunny side (not caused by insects)',
   'ไม่มีใบไหม้เพิ่ม ใบชุดใหม่สมบูรณ์ (ใบที่ไหม้แล้วไม่กลับมาเขียว)', 'No new scorch and the new leaves are healthy (burnt leaves never turn green again)', '☀️', 17),
  -- Pest
  ('trunk_beetle', 'pest', 'มอดเจาะลำต้น', 'Shot-hole (bark) beetle',
   'รูเล็ก 1–2 มม. ตามลำต้น มีขุยไม้ละเอียด มักพบในต้นที่เป็นรากเน่าโคนเน่า', 'Small 1–2 mm holes with fine sawdust, often on trees with root or base rot',
   'ไม่มีขุยใหม่หรือรูใหม่', 'No new sawdust or holes', '🪲', 30),
  ('longhorn_borer', 'pest', 'หนอนด้วงหนวดยาวเจาะลำต้น', 'Longhorn stem borer',
   'ขุยไม้ละเอียดหรือของเหลวสีน้ำตาลแดงไหลจากรอยทำลายที่ลำต้น', 'Fine frass or red-brown ooze from damage on the trunk',
   'ไม่มีขุยใหม่ แผลแห้งไม่ขยาย', 'No new frass, wound dry and not spreading', '🐛', 31),
  ('fruit_borer', 'pest', 'หนอนเจาะผล', 'Fruit borer',
   'รูเล็กบนเปลือกผลใกล้ขั้ว พบมาก ก.พ.–พ.ค.', 'Small holes in the rind near the stalk; common Feb–May',
   'ไม่พบหนอนหรือไข่ใหม่', 'No new larvae or eggs', '🐛', 32),
  ('thrips', 'pest', 'เพลี้ยไฟ', 'Thrips',
   'ใบอ่อนหงิก เส้นกลางใบน้ำตาล ดอกร่วง หนามผลติดกัน', 'Curled young leaves, brown midribs, flower drop, fruit spines stuck together',
   'ไม่พบแมลงเพิ่ม ยอดใหม่ปกติ', 'No more insects, new shoots normal', '🦟', 33),
  ('leafhopper', 'pest', 'เพลี้ยจั๊กจั่น', 'Leafhopper',
   'แมลงตัวเล็กกระโดดได้ ใบอ่อนหงิกงอ ขอบใบแห้ง หรือยอดชะงัก', 'Small jumping insects; young leaves curl, leaf edges dry, or shoots stop growing',
   'จำนวนเพลี้ยลดลง ไม่พบความเสียหายใหม่ที่ยอดอ่อน', 'Fewer insects and no new damage on young shoots', '🦗', 34),
  ('mealybug', 'pest', 'เพลี้ยแป้ง', 'Mealybug',
   'กลุ่มแมลงสีขาวคล้ายแป้ง มีมดและราดำ ตามกิ่ง ขั้วผล ซอกผล', 'White, floury clusters with ants and sooty mould on branches, fruit stalks and between fruit',
   'ไม่พบแมลงมีชีวิตเพิ่ม', 'No more live insects', '🐜', 35),
  ('psyllid', 'pest', 'เพลี้ยไก่แจ้', 'Durian psyllid',
   'ตัวอ่อนและปุยขาวบนใบอ่อน ใบหงิกงอ ยอดแห้ง', 'Nymphs and white fluff on young leaves; leaves curl, shoots dry',
   'ไม่พบแมลงเพิ่ม ยอดใหม่ปกติ', 'No more insects, new shoots normal', '🪰', 36),
  ('scale', 'pest', 'เพลี้ยหอย', 'Scale insects',
   'ตุ่มสีน้ำตาล ขาว หรือดำ เกาะตามใบ กิ่ง ลำต้น ใบเหลือง ต้นโทรม บางชนิดมีน้ำหวาน ราดำ และมด', 'Brown, white or black bumps on leaves, branches and trunk; yellow leaves, weak tree; some kinds bring honeydew, sooty mould and ants',
   'ไม่พบเพลี้ยมีชีวิตเพิ่มหรือการระบาดไปยังกิ่งใหม่ (เปลือกที่ตายแล้วอาจยังติดอยู่)', 'No more live insects and no spread to new branches (dead shells may stay stuck on)', '🐚', 37),
  ('red_mite', 'pest', 'ไรแดง', 'Red mite',
   'ใบซีดเป็นจุดละเอียด มีคราบคล้ายฝุ่นสีขาว', 'Leaves finely speckled and pale, with a white dusty film',
   'ไม่พบไรเพิ่ม ใบใหม่ปกติ', 'No more mites, new leaves normal', '🕷️', 38),
  ('moles', 'pest', 'สัตว์ขุดรู / ตุ่น', 'Burrowing animals / moles',
   'โพรงใกล้โคน รอยกัดราก', 'Burrows near the base, gnawed roots',
   'ไม่มีโพรงใหม่ รากฟื้น', 'No new burrows, roots recovering', '🐀', 39),
  -- Soil & nutrients
  ('stunting', 'soil_nutrient', 'แคระแกร็น', 'Stunted growth',
   'ใบเล็ก ต้นไม่โต', 'Small leaves, tree not growing',
   'แตกยอดและรากใหม่ เติบโตต่อเนื่อง', 'New shoots and roots, steady growth', '🌱', 50),
  ('nutrient_deficiency', 'soil_nutrient', 'ขาดธาตุอาหาร', 'Nutrient deficiency',
   'ใบผิดสี เช่น เหลืองระหว่างเส้นใบ (Mg) ใบเล็กข้อสั้น (Zn)', 'Off-colour leaves, e.g. yellow between veins (Mg), small leaves and short internodes (Zn)',
   'ใบชุดใหม่ดีขึ้น', 'The next flush of leaves is healthier', '🧪', 51),
  ('soil_acidic', 'soil_nutrient', 'ดินเป็นกรด (pH ต่ำ)', 'Acidic soil (low pH)',
   'pH ต่ำกว่า 5.5 (เป้าหมาย 5.5–6.5)', 'pH below 5.5 (target 5.5–6.5)',
   'pH กลับสู่ 5.5–6.5', 'pH back to 5.5–6.5', '🟥', 52),
  ('soil_alkaline', 'soil_nutrient', 'ดินเป็นด่าง (pH สูง)', 'Alkaline soil (high pH)',
   'ใบอ่อนเหลืองแต่เส้นใบเขียว ใบเล็ก ต้นโตช้า pH ดินสูงกว่า 7.0', 'Young leaves yellow with green veins, small leaves, slow growth; soil pH above 7.0',
   'pH กลับสู่ 5.5–6.5 ใบใหม่สีปกติ', 'pH back to 5.5–6.5 and new leaves a normal colour', '🟦', 53),
  -- Other
  -- Physical damage (owner, 21 Dec 2026): wind, a falling tree/branch, a vehicle or a tool — not disease or insects.
  ('trunk_damage', 'other', 'ลำต้นหรือกิ่งใหญ่หัก/ฉีก (ถูกกระแทก)', 'Broken or split trunk (physical damage)',
   'ลำต้นหรือกิ่งใหญ่หัก แตก หรือเปลือกฉีกขาด จากลม ต้นไม้หรือกิ่งล้มทับ รถ หรือเครื่องมือ (ไม่ได้เกิดจากโรคหรือแมลง)', 'The trunk or a main branch is broken, split, or has bark torn off by wind, a falling tree or branch, a vehicle or a tool (not by disease or insects)',
   'แผลแห้ง มีเปลือกใหม่ (แคลลัส) งอกเข้ามาจากขอบแผล ไม่มีแผลเน่า น้ำเยิ้ม หรือรูมอด ยอดใหม่ปกติ', 'The wound is dry with new bark (callus) growing in from the edges; no rot, oozing or borer holes; new shoots are normal', '💥', 60),
  ('leaf_flush', 'other', 'แตกใบอ่อนช่วงออกดอก/ติดผล', 'Leaf flush during flowering / fruiting',
   'แตกใบอ่อนในช่วงออกดอกหรือติดผล อาจทำให้ดอกหรือผลร่วง', 'New leaves flushing while flowering or fruiting, which can make flowers or fruit drop',
   'ใบเข้าสู่ระยะเพสลาด ไม่แตกยอดชุดใหม่ผิดปกติ', 'Leaves have hardened off, no unusual new flush', '🌿', 70),
  ('unknown', 'other', 'ไม่แน่ใจ', 'Not sure',
   'อธิบายอาการในหมายเหตุ หัวหน้าคนงานจะตรวจและระบุปัญหา', 'Describe what you see in the note; the supervisor will check and diagnose',
   NULL, NULL, '❓', 99)
) AS v(id, grp, th, en, sym_th, sym_en, close_th, close_en, icon, ord)
ON CONFLICT (problem_type_id) DO UPDATE SET
  problem_group = EXCLUDED.problem_group,
  name_th = EXCLUDED.name_th, name_my = EXCLUDED.name_my, name_en = EXCLUDED.name_en,
  symptoms_th = EXCLUDED.symptoms_th, symptoms_my = EXCLUDED.symptoms_my, symptoms_en = EXCLUDED.symptoms_en,
  close_criteria_th = EXCLUDED.close_criteria_th, close_criteria_my = EXCLUDED.close_criteria_my,
  close_criteria_en = EXCLUDED.close_criteria_en,
  icon = EXCLUDED.icon, sort_order = EXCLUDED.sort_order, active = TRUE;

-- ---------------------------------------------------------------------------------
-- Steps: (step_id, problem, kind, day, Thai action, English action, suggested products, confirmed)
-- Day 0 = the day the problem is reported. "Week N" in the farm's sheet = day 7×(N−1).
-- ---------------------------------------------------------------------------------
INSERT INTO public.problem_steps (step_id, problem_type_id, kind, day_offset, action_th, action_my, action_en,
  suggested_products, confirmed, active)
SELECT id, pt, kind, day, th, th, en, prods, conf, TRUE FROM (VALUES
  -- Root rot — the farm confirmed weeks 1–5
  ('root_rot_w1', 'root_rot', 'treat', 0, 'ตรวจราก ความชื้น การระบายน้ำ เปิดโคนต้น งดปุ๋ยชั่วคราว', 'Check roots, moisture and drainage; open up the trunk base; pause fertiliser', '{}'::text[], TRUE),
  ('root_rot_c3', 'root_rot', 'check', 3, 'ตรวจอาการใบและโคนต้น', 'Check the leaves and the trunk base', '{}', FALSE),
  ('root_rot_w2', 'root_rot', 'treat', 7, 'ประเมินเชื้อ (ไฟทอปธอรา) และใช้ยาตามฉลาก', 'Assess for Phytophthora and apply a fungicide per its label', '{R46,R47}', TRUE),
  ('root_rot_w3', 'root_rot', 'check', 14, 'ตรวจใบร่วงและรากฝอย', 'Check leaf drop and fine roots', '{}', TRUE),
  ('root_rot_w4', 'root_rot', 'treat', 21, 'ใช้ชีวภัณฑ์ไตรโคเดอร์มา', 'Apply Trichoderma', '{R59}', TRUE),
  ('root_rot_w5', 'root_rot', 'treat', 28, 'ตรวจรากใหม่ ปรับสภาพดิน', 'Check new roots; condition the soil', '{R20,R22}', TRUE),
  ('root_rot_w6', 'root_rot', 'treat', 35, 'เริ่มปุ๋ยปริมาณต่ำเมื่อรากฟื้น', 'Start low-rate fertiliser once roots recover', '{R1}', FALSE),
  ('root_rot_w7', 'root_rot', 'check', 42, 'ตรวจยอดใหม่', 'Check new shoots', '{}', FALSE),
  ('root_rot_w8', 'root_rot', 'check', 49, 'ประเมินปิดปัญหา', 'Assess whether the problem can be closed', '{}', FALSE),

  -- Base / trunk rot
  ('base_rot_w1', 'base_rot', 'treat', 0, 'เปิดโคนให้โปร่ง ถ่ายภาพและวัดขนาดแผล', 'Open up the base; photograph and measure the wound', '{}', FALSE),
  ('base_rot_c3', 'base_rot', 'check', 3, 'ตรวจว่าแผลขยายหรือมีน้ำเยิ้มใหม่', 'Check whether the wound grew or oozes again', '{}', FALSE),
  ('base_rot_w2', 'base_rot', 'treat', 7, 'ทาแผลหรือพ่นยาตามฉลาก (ผู้ชำนาญเป็นผู้ถากแผล)', 'Paint the wound or spray per the label (an expert scrapes the wound)', '{R46,R47}', FALSE),
  ('base_rot_w3', 'base_rot', 'check', 14, 'วัดขอบแผลซ้ำ', 'Re-measure the wound edge', '{}', FALSE),
  ('base_rot_w4', 'base_rot', 'check', 21, 'ตรวจเนื้อเยื่อใหม่', 'Check for new tissue', '{}', FALSE),
  ('base_rot_w5', 'base_rot', 'check', 28, 'ตรวจราก', 'Check the roots', '{}', FALSE),
  ('base_rot_w6', 'base_rot', 'treat', 35, 'บำรุงต้นเมื่อโรคหยุด', 'Feed the tree once the disease has stopped', '{R1}', FALSE),
  ('base_rot_w8', 'base_rot', 'check', 49, 'ประเมินปิดปัญหา', 'Assess whether the problem can be closed', '{}', FALSE),

  -- Fungal leaf spot / blight / pink disease / dieback (farm's leaf & branch fungus SOP)
  ('leaf_spot_d0', 'leaf_spot', 'treat', 0, 'ตัดและเก็บใบ/กิ่งที่เป็นโรคออกจากแปลง พ่นยาตามชนิดโรคและฉลาก (สลับกลุ่มสาร)', 'Cut and remove diseased leaves/branches; spray per disease and label (rotate chemical groups)', '{R39,R42,R43,R44}', FALSE),
  ('leaf_spot_c3', 'leaf_spot', 'check', 3, 'ตรวจว่าแผลขยายหรือมีใบไหม้เพิ่ม', 'Check whether spots spread or more leaves burn', '{}', FALSE),
  ('leaf_spot_c7', 'leaf_spot', 'check', 7, 'ประเมินผล ถ้ายังลุกลามแจ้งหัวหน้าเพื่อพ่นสารต่างกลุ่ม', 'Assess; if still spreading, tell the supervisor (spray a different group)', '{}', FALSE),
  ('leaf_spot_c14', 'leaf_spot', 'check', 14, 'ตรวจใบ กิ่ง ลำต้น และโคนต้นอีกครั้ง', 'Re-check leaves, branches, trunk and base', '{}', FALSE),
  ('leaf_spot_c21', 'leaf_spot', 'check', 21, 'ตรวจใบใหม่', 'Check new leaves', '{}', FALSE),
  ('leaf_spot_c28', 'leaf_spot', 'check', 28, 'ประเมินปิดปัญหา', 'Assess whether the problem can be closed', '{}', FALSE),

  ('leaf_blight_d0', 'leaf_blight', 'treat', 0, 'เก็บใบที่ติดกันและเป็นโรคออก ตัดแต่งให้โปร่ง พ่นยาตามฉลาก', 'Remove stuck, diseased leaves; thin the canopy; spray per label', '{R39,R43,R44}', FALSE),
  ('leaf_blight_c3', 'leaf_blight', 'check', 3, 'ตรวจใบไหม้หรือใบติดเพิ่ม', 'Check for more blighted or stuck leaves', '{}', FALSE),
  ('leaf_blight_c7', 'leaf_blight', 'check', 7, 'ประเมินผล ถ้ายังลุกลามแจ้งหัวหน้า', 'Assess; if still spreading, tell the supervisor', '{}', FALSE),
  ('leaf_blight_c14', 'leaf_blight', 'check', 14, 'ตรวจใบและกิ่งข้างเคียง', 'Check nearby leaves and branches', '{}', FALSE),
  ('leaf_blight_c28', 'leaf_blight', 'check', 28, 'ประเมินปิดปัญหา', 'Assess whether the problem can be closed', '{}', FALSE),

  ('pink_disease_d0', 'pink_disease', 'treat', 0, 'ตัดกิ่งที่เป็นโรคออกและนำไปเผา ฆ่าเชื้อกรรไกรก่อนเปลี่ยนต้น', 'Cut out and burn infected branches; disinfect shears before the next tree', '{}', FALSE),
  ('pink_disease_c7', 'pink_disease', 'check', 7, 'ตรวจเส้นใยสีขาว/ชมพูบนกิ่งอื่น', 'Check other branches for white/pink threads', '{}', FALSE),
  ('pink_disease_c14', 'pink_disease', 'check', 14, 'ตรวจกิ่งแห้งเพิ่ม', 'Check for more dying branches', '{}', FALSE),
  ('pink_disease_c28', 'pink_disease', 'check', 28, 'ประเมินปิดปัญหา', 'Assess whether the problem can be closed', '{}', FALSE),

  ('dieback_d0', 'dieback', 'treat', 0, 'ตัดแต่งกิ่งที่เป็นโรคและนำไปเผา พ่นยาตามฉลาก', 'Prune and burn diseased branches; spray per label', '{R39,R42,R43,R44}', FALSE),
  ('dieback_c7', 'dieback', 'check', 7, 'ตรวจกิ่งแห้งเพิ่ม', 'Check for more dying branches', '{}', FALSE),
  ('dieback_c14', 'dieback', 'check', 14, 'ตรวจยอดใหม่', 'Check new shoots', '{}', FALSE),
  ('dieback_c28', 'dieback', 'check', 28, 'ประเมินปิดปัญหา', 'Assess whether the problem can be closed', '{}', FALSE),

  -- Fruit rot, sunburn, leafhopper, scale, alkaline soil: from the farm's SOP of 7 Dec 2026
  -- (ChatGPT-drafted, so still shown as drafts until the farm confirms them in the app).
  ('fruit_rot_d0', 'fruit_rot', 'treat', 0, 'ถ่ายรูปและนับผลที่เป็นโรค ตัดผลเน่าออก เก็บออกจากแปลง (ห้ามทิ้งใต้ต้น) ตรวจผลที่เหลือ กิ่ง ลำต้น โคนต้น และดูว่ามีหนอนเจาะผลร่วมด้วยหรือไม่', 'Photograph and count the rotting fruit; cut it off and take it out of the plot (never leave it under the tree); check the other fruit, branches, trunk and base, and whether fruit borers are involved', '{}', FALSE),
  ('fruit_rot_d0b', 'fruit_rot', 'treat', 0, 'ปรับการระบายน้ำ ลดความชื้นในทรงพุ่ม ถ้าเป็นไฟทอปธอรา ใช้ยาที่ขึ้นทะเบียนตามฉลาก ตรวจระยะเว้นก่อนเก็บเกี่ยว (PHI) ก่อนใช้', 'Improve drainage and reduce damp in the canopy; if it is Phytophthora, use a registered product per label, checking the pre-harvest interval (PHI) first', '{R46,R47}', FALSE),
  ('fruit_rot_c3', 'fruit_rot', 'check', 3, 'ตรวจผลเน่าเพิ่ม', 'Check for more rotting fruit', '{}', FALSE),
  ('fruit_rot_c7', 'fruit_rot', 'check', 7, 'ตรวจผลเน่าเพิ่ม', 'Check for more rotting fruit', '{}', FALSE),
  ('fruit_rot_w3', 'fruit_rot', 'treat', 14, 'ประเมินว่าต้องใช้ยาซ้ำหรือไม่ ถ้าใช้ให้หมุนเวียนกลุ่มสารตามฉลาก ตรวจ PHI ก่อนใช้', 'Decide whether a repeat treatment is needed; if so rotate the chemical group per label and check the PHI', '{R46,R47}', FALSE),
  ('fruit_rot_c14', 'fruit_rot', 'check', 14, 'ตรวจผลเน่าเพิ่ม', 'Check for more rotting fruit', '{}', FALSE),
  ('fruit_rot_c21', 'fruit_rot', 'check', 21, 'ประเมินปิดปัญหา (ไม่พบผลเน่าเพิ่ม 14 วันติดต่อกัน)', 'Assess closing (no new rotting fruit for 14 days in a row)', '{}', FALSE),

  -- One first step (T-107): shade netting for young trees was its own to-do on every sunburnt tree.
  ('sunburn_d0', 'sunburn', 'treat', 0, 'ตรวจความชื้นดินและระบบน้ำ ตรวจรากและโคนต้นว่ามีโรคร่วมหรือไม่ ปรับการให้น้ำให้สม่ำเสมอ ไม่ให้แห้งจัดหรือแฉะ · เฉพาะต้นเล็กที่โดนแดดจัด: ขึงสแลนพรางแสง 30–50% คลุมดินด้วยฟางหรือหญ้าแห้ง เว้นระยะจากโคนต้น ห้ามตัดใบที่ยังมีส่วนเขียวออก', 'Check soil moisture and the water system; check roots and trunk base for disease too; water evenly, never bone-dry or waterlogged. Young trees only, in strong sun: put up 30–50% shade netting; mulch with straw or dry grass, away from the trunk; do not cut off leaves that are still partly green', '{}', FALSE),
  ('sunburn_c3', 'sunburn', 'check', 3, 'ตรวจว่ามีใบไหม้เพิ่มหรือไม่', 'Check for new scorched leaves', '{}', FALSE),
  ('sunburn_c7', 'sunburn', 'check', 7, 'ตรวจว่ามีใบไหม้เพิ่มหรือไม่', 'Check for new scorched leaves', '{}', FALSE),
  ('sunburn_w3', 'sunburn', 'treat', 14, 'เมื่อรากสมบูรณ์และต้นไม่ขาดน้ำ พิจารณาบำรุงด้วยปุ๋ยสูตรเสมอ อะมิโน หรือสาหร่ายทะเลตามฉลาก (ห้ามเร่งปุ๋ยเคมีขณะต้นขาดน้ำ)', 'Once roots are healthy and the tree is not short of water, consider a balanced fertiliser, amino acids or seaweed per label (never push chemical fertiliser while the tree is short of water)', '{R1}', FALSE),
  ('sunburn_c14', 'sunburn', 'check', 14, 'ตรวจใบชุดใหม่', 'Check the new leaves', '{}', FALSE),
  ('sunburn_c30', 'sunburn', 'check', 30, 'ประเมินปิดปัญหา', 'Assess whether the problem can be closed', '{}', FALSE),

  -- Borers and beetles
  ('trunk_beetle_d0', 'trunk_beetle', 'treat', 0, 'ปัดขุยไม้ ทำเครื่องหมายรู ตัดกิ่งที่ถูกทำลายรุนแรงไปเผา ตรวจรากเน่าโคนเน่าด้วย ใช้ยาตามฉลากถ้าจำเป็น', 'Brush off sawdust, mark the holes, cut and burn badly damaged branches, also check for root/base rot; insecticide per label if needed', '{R32,R33,R34}', FALSE),
  ('trunk_beetle_c3', 'trunk_beetle', 'check', 3, 'ตรวจขุยไม้ใหม่', 'Check for new sawdust', '{}', FALSE),
  ('trunk_beetle_c7', 'trunk_beetle', 'check', 7, 'ตรวจรูใหม่', 'Check for new holes', '{}', FALSE),
  ('trunk_beetle_c14', 'trunk_beetle', 'check', 14, 'ตรวจขุยและรูใหม่', 'Check for new sawdust and holes', '{}', FALSE),
  ('trunk_beetle_c21', 'trunk_beetle', 'check', 21, 'ตรวจขุยและรูใหม่', 'Check for new sawdust and holes', '{}', FALSE),
  ('trunk_beetle_c30', 'trunk_beetle', 'check', 30, 'ประเมินปิดปัญหา', 'Assess whether the problem can be closed', '{}', FALSE),

  ('longhorn_borer_d0', 'longhorn_borer', 'treat', 0, 'ทำเครื่องหมายรู ให้ผู้ชำนาญเปิดเปลือกส่วนที่เสียและเอาหนอนออก ห้ามถากเปลือกดีเป็นบริเวณกว้าง ใช้ยาตามฉลาก', 'Mark the holes; an expert opens only damaged bark and removes larvae (never strip healthy bark); insecticide per label', '{R31,R37,R38,R32}', FALSE),
  ('longhorn_borer_c3', 'longhorn_borer', 'check', 3, 'ตรวจขุยไม้หรือมูลหนอนใหม่', 'Check for new frass', '{}', FALSE),
  ('longhorn_borer_c7', 'longhorn_borer', 'check', 7, 'ตรวจทุกจุด ประเมินแผลและการลุกลาม', 'Check every spot; assess the wound and spread', '{}', FALSE),
  ('longhorn_borer_c14', 'longhorn_borer', 'check', 14, 'ตรวจการฟื้นตัวของแผล สีใบ และอาการเหี่ยว', 'Check wound healing, leaf colour and wilting', '{}', FALSE),
  ('longhorn_borer_c21', 'longhorn_borer', 'check', 21, 'ตรวจหนอนและโรคแทรกซ้อน', 'Check for larvae and secondary disease', '{}', FALSE),
  ('longhorn_borer_c30', 'longhorn_borer', 'check', 30, 'ประเมินผลการรักษา', 'Assess the treatment', '{}', FALSE),
  ('longhorn_borer_c60', 'longhorn_borer', 'check', 60, 'ประเมินเนื้อเยื่อใหม่และปิดปัญหา', 'Assess new tissue; close if healed', '{}', FALSE),

  ('fruit_borer_d0', 'fruit_borer', 'treat', 0, 'ตรวจผลใกล้ขั้ว เก็บไข่และหนอนไปเผาทำลาย', 'Check fruit near the stalk; collect eggs and larvae and burn them', '{}', FALSE),
  ('fruit_borer_c3', 'fruit_borer', 'check', 3, 'ตรวจไข่และหนอนใหม่', 'Check for new eggs and larvae', '{}', FALSE),
  ('fruit_borer_c7', 'fruit_borer', 'check', 7, 'ตรวจไข่และหนอนใหม่', 'Check for new eggs and larvae', '{}', FALSE),
  ('fruit_borer_c14', 'fruit_borer', 'check', 14, 'ประเมินปิดปัญหา', 'Assess whether the problem can be closed', '{}', FALSE),

  -- Sap-sucking insects and mites
  ('thrips_d0', 'thrips', 'treat', 0, 'ตรวจยอดอ่อน ช่อดอก ผลอ่อน ใช้ยาเมื่อพบการระบาดจริง เลี่ยงการพ่นช่วงดอกบาน', 'Check young shoots, flowers and young fruit; spray only on a real outbreak, never on open flowers', '{R27,R28,R32,R33,R34}', FALSE),
  ('thrips_c3', 'thrips', 'check', 3, 'ตรวจแมลงบนยอดและดอก', 'Check shoots and flowers for insects', '{}', FALSE),
  ('thrips_c7', 'thrips', 'check', 7, 'ตรวจแมลงบนยอดและดอก', 'Check shoots and flowers for insects', '{}', FALSE),
  ('thrips_c14', 'thrips', 'check', 14, 'ประเมินปิดปัญหา', 'Assess whether the problem can be closed', '{}', FALSE),

  ('leafhopper_d0', 'leafhopper', 'treat', 0, 'ตรวจใต้ใบอ่อนและยอด ถ่ายรูปตัวแมลงให้ชัด (เพลี้ยจักจั่นกับเพลี้ยไก่แจ้คล้ายกัน) สำรวจต้นข้างเคียง กำจัดวัชพืชที่เป็นแหล่งอาศัย ถ้าระบาดและเสียหายเพิ่ม พ่นยาตามฉลาก (ห้ามพ่นช่วงดอกบาน)', 'Check under young leaves and shoots; photograph the insect clearly (leafhoppers and psyllids look alike); check neighbouring trees; clear weeds they live in; if the outbreak and damage grow, spray per label (never while flowers are open)', '{R31,R37}', FALSE),
  ('leafhopper_c3', 'leafhopper', 'check', 3, 'ตรวจแมลงบนยอดอ่อน', 'Check young shoots for insects', '{}', FALSE),
  ('leafhopper_c7', 'leafhopper', 'check', 7, 'ตรวจจำนวนแมลงหลังรักษา ถ้าต้องพ่นซ้ำ ให้สลับกลุ่มยา (IRAC)', 'Count insects after treatment; if a repeat spray is needed, switch chemical group (IRAC)', '{}', FALSE),
  ('leafhopper_c14', 'leafhopper', 'check', 14, 'ประเมินปิดปัญหา', 'Assess whether the problem can be closed', '{}', FALSE),

  ('mealybug_d0', 'mealybug', 'treat', 0, 'กำจัดเพลี้ยที่พบ ควบคุมมด ตัดแต่งกิ่งให้โปร่ง', 'Remove the mealybugs, control ants, thin the canopy', '{R31,R37}', FALSE),
  ('mealybug_c7', 'mealybug', 'check', 7, 'ตรวจกิ่ง ขั้วผล ซอกผล', 'Check branches, fruit stalks and between fruit', '{}', FALSE),
  ('mealybug_c14', 'mealybug', 'check', 14, 'ตรวจแมลงมีชีวิตและมด', 'Check for live insects and ants', '{}', FALSE),
  ('mealybug_c21', 'mealybug', 'check', 21, 'ประเมินปิดปัญหา', 'Assess whether the problem can be closed', '{}', FALSE),

  ('psyllid_d0', 'psyllid', 'treat', 0, 'พ่นยาตามฉลากให้ทั่วยอดอ่อนและใต้ใบเมื่อพบการระบาด', 'On an outbreak, spray young shoots and leaf undersides per label', '{R31,R37,R38}', FALSE),
  ('psyllid_c3', 'psyllid', 'check', 3, 'ตรวจตัวอ่อนบนใบอ่อน', 'Check young leaves for nymphs', '{}', FALSE),
  ('psyllid_c7', 'psyllid', 'check', 7, 'ตรวจตัวอ่อนบนใบอ่อน', 'Check young leaves for nymphs', '{}', FALSE),
  ('psyllid_c14', 'psyllid', 'check', 14, 'ประเมินปิดปัญหา', 'Assess whether the problem can be closed', '{}', FALSE),

  ('scale_d0', 'scale', 'treat', 0, 'ตรวจใต้ใบ กิ่งอ่อน กิ่งแก่ ลำต้น ระบาดน้อย: ใช้แปรงอ่อนขัดออกโดยไม่ทำลายเปลือก ระบาดหนัก: ตัดกิ่งออก ควบคุมมดที่ช่วยปกป้องเพลี้ย', 'Check leaf undersides, young and old branches and the trunk; light: brush off with a soft brush without damaging the bark; heavy: cut the branch off; control the ants that protect them', '{}', FALSE),
  ('scale_d0b', 'scale', 'treat', 0, 'ถ้าระบาดมาก พ่นสารฆ่าแมลงตามฉลาก (ไม่พ่นตอนแดดจัดหรือตอนต้นขาดน้ำ)', 'If heavy, spray an insecticide per its label (not in strong sun or on a thirsty tree)', '{R31,R37,R38}', FALSE),
  ('scale_c3', 'scale', 'check', 3, 'ตรวจตัวอ่อนและเพลี้ยที่ยังมีชีวิต (ดูว่ายังมีชีวิต ไม่ใช่นับเปลือก)', 'Check for nymphs and live insects (whether they are alive, not just counting shells)', '{}', FALSE),
  ('scale_c7', 'scale', 'check', 7, 'ตรวจตัวอ่อนและเพลี้ยที่ยังมีชีวิต', 'Check for nymphs and live insects', '{}', FALSE),
  ('scale_c14', 'scale', 'check', 14, 'ตรวจเพลี้ยมีชีวิตและการระบาดไปกิ่งใหม่', 'Check for live insects and spread to new branches', '{}', FALSE),
  ('scale_c21', 'scale', 'check', 21, 'ประเมินปิดปัญหา', 'Assess whether the problem can be closed', '{}', FALSE),

  ('red_mite_d0', 'red_mite', 'treat', 0, 'ตรวจใบด้วยแว่นขยาย ใช้ยากำจัดไรตามฉลาก ลดฝุ่นในแปลง', 'Check leaves with a magnifier; use a miticide per label; reduce dust in the plot', '{R27,R28}', FALSE),
  ('red_mite_c3', 'red_mite', 'check', 3, 'ตรวจไรบนหน้าใบ', 'Check leaf surfaces for mites', '{}', FALSE),
  ('red_mite_c7', 'red_mite', 'check', 7, 'ตรวจไรบนหน้าใบ', 'Check leaf surfaces for mites', '{}', FALSE),
  ('red_mite_c14', 'red_mite', 'check', 14, 'ประเมินปิดปัญหา', 'Assess whether the problem can be closed', '{}', FALSE),

  ('moles_w1', 'moles', 'treat', 0, 'ระบุชนิดสัตว์ ดักหรือป้องกัน ใส่ลูกเหม็นที่รูแล้วปิดโพรง (ไม่ใช้ยาเบื่อโดยไม่ควบคุม)', 'Identify the animal; trap or deter it; put mothballs in the holes and seal the burrows (no uncontrolled poison)', '{}', FALSE),
  ('moles_w2', 'moles', 'check', 7, 'ตรวจโพรงใหม่ ซ่อมดิน', 'Check for new burrows; repair the soil', '{}', FALSE),
  ('moles_w3', 'moles', 'check', 14, 'ตรวจรากและใบ', 'Check roots and leaves', '{}', FALSE),
  ('moles_w4', 'moles', 'check', 21, 'ประเมินปิดปัญหา', 'Assess whether the problem can be closed', '{}', FALSE),

  -- Soil and nutrients (follow-up runs longer: up to 90 days)
  ('stunting_w1', 'stunting', 'treat', 0, 'ตรวจราก pH ดิน แสง น้ำ และวัชพืช ยังไม่เร่งปุ๋ย', 'Check roots, soil pH, light, water and weeds; no fertiliser push yet', '{}', FALSE),
  ('stunting_w2', 'stunting', 'treat', 7, 'ปรับดินและการให้น้ำ', 'Adjust soil and watering', '{R20,R22}', FALSE),
  ('stunting_w3', 'stunting', 'treat', 14, 'กระตุ้นราก', 'Stimulate roots', '{R18}', FALSE),
  ('stunting_w4', 'stunting', 'treat', 21, 'ปุ๋ยปริมาณต่ำเมื่อรากแข็งแรง', 'Low-rate fertiliser once roots are strong', '{R1}', FALSE),
  ('stunting_w5', 'stunting', 'treat', 28, 'ตรวจและแก้ธาตุที่ขาด', 'Check and fix missing nutrients', '{R8,R9,R23}', FALSE),
  ('stunting_c42', 'stunting', 'check', 42, 'วัดความสูง ตรวจยอดและราก', 'Measure height; check shoots and roots', '{}', FALSE),
  ('stunting_c56', 'stunting', 'check', 56, 'ประเมินปิดปัญหา หรือส่งตรวจดินและโรคเพิ่ม', 'Assess closing, or send soil/disease samples for testing', '{}', FALSE),
  ('stunting_c90', 'stunting', 'check', 90, 'ประเมินการเติบโต', 'Assess growth', '{}', FALSE),

  ('nutrient_deficiency_w1', 'nutrient_deficiency', 'treat', 0, 'ตรวจราก pH และอาการใบ', 'Check roots, pH and leaf symptoms', '{}', FALSE),
  ('nutrient_deficiency_w2', 'nutrient_deficiency', 'treat', 7, 'แก้เฉพาะธาตุที่ยืนยัน', 'Correct only the confirmed nutrient', '{R7,R8,R9,R10,R11,R23}', FALSE),
  ('nutrient_deficiency_c14', 'nutrient_deficiency', 'check', 14, 'ตรวจใบชุดใหม่', 'Check the new leaves', '{}', FALSE),
  ('nutrient_deficiency_c30', 'nutrient_deficiency', 'check', 30, 'ตรวจใบชุดใหม่', 'Check the new leaves', '{}', FALSE),
  ('nutrient_deficiency_c60', 'nutrient_deficiency', 'check', 60, 'ประเมินผลการแก้ธาตุ', 'Assess the correction', '{}', FALSE),
  ('nutrient_deficiency_c90', 'nutrient_deficiency', 'check', 90, 'ประเมินปิดปัญหา', 'Assess whether the problem can be closed', '{}', FALSE),

  ('soil_acidic_d0', 'soil_acidic', 'treat', 0, 'วัด pH ความชื้น EC ตรวจรากและทางระบายน้ำ', 'Measure pH, moisture and EC; check roots and drainage', '{}', FALSE),
  ('soil_acidic_d7', 'soil_acidic', 'treat', 7, 'ปรับดินตามผลตรวจ (โดโลไมท์ถ้า pH ต่ำกว่า 5.5)', 'Adjust the soil per the test (dolomite if pH below 5.5)', '{R55,R20}', FALSE),
  ('soil_acidic_c14', 'soil_acidic', 'check', 14, 'ตรวจความชื้นและอาการต้น', 'Check moisture and the tree', '{}', FALSE),
  ('soil_acidic_c30', 'soil_acidic', 'check', 30, 'วัด pH ซ้ำ', 'Re-measure pH', '{}', FALSE),
  ('soil_acidic_c60', 'soil_acidic', 'check', 60, 'วัด pH ซ้ำ พิจารณาปรับเพิ่ม', 'Re-measure pH; consider further adjustment', '{}', FALSE),
  ('soil_acidic_c90', 'soil_acidic', 'check', 90, 'ประเมินปิดปัญหา', 'Assess whether the problem can be closed', '{}', FALSE),

  ('soil_alkaline_d0', 'soil_alkaline', 'treat', 0, 'เก็บดินหลายจุดรอบทรงพุ่มวัด pH ตรวจ pH น้ำที่ใช้รด หยุดใส่ปูนขาว โดโลไมท์ และขี้เถ้า แจ้งหัวหน้าคนงาน', 'Take soil from several spots around the canopy and measure pH; check the pH of the watering water; stop lime, dolomite and ash; tell the supervisor', '{}', FALSE),
  ('soil_alkaline_w2', 'soil_alkaline', 'treat', 7, 'เพิ่มอินทรียวัตถุด้วยปุ๋ยหมักที่สลายตัวสมบูรณ์ ถ้าผลตรวจดินแนะนำ ใช้กำมะถันผงตามปริมาณที่คำนวณ ใบเหลืองเส้นเขียว: เหล็กคีเลต Fe-EDDHA (ห้ามเทกรดลงดิน)', 'Add fully rotted compost; if the soil test says so, apply the calculated amount of sulfur powder; yellow leaves with green veins: Fe-EDDHA iron chelate (never pour acid on the soil)', '{R60,R61,R62}', FALSE),
  ('soil_alkaline_c14', 'soil_alkaline', 'check', 14, 'ตรวจอาการใบ', 'Check the leaves', '{}', FALSE),
  ('soil_alkaline_c30', 'soil_alkaline', 'check', 30, 'วัด pH ซ้ำ ปรับแผนตามผลตรวจ', 'Re-measure pH; adjust the plan to the result', '{}', FALSE),
  ('soil_alkaline_c60', 'soil_alkaline', 'check', 60, 'วัด pH ซ้ำ ปรับแผนตามผลตรวจ', 'Re-measure pH; adjust the plan to the result', '{}', FALSE),
  ('soil_alkaline_c90', 'soil_alkaline', 'check', 90, 'ประเมินปิดปัญหา', 'Assess whether the problem can be closed', '{}', FALSE),

  -- Leaf flush during flowering / fruiting
  ('leaf_flush_d0', 'leaf_flush', 'treat', 0, 'ประเมินสัดส่วนยอดอ่อน งดสารกระตุ้นยอดและไนโตรเจน แจ้งหัวหน้าคนงาน', 'Estimate how much is flushing; stop shoot stimulants and nitrogen; tell the supervisor', '{}', FALSE),
  ('leaf_flush_c3', 'leaf_flush', 'check', 3, 'ตรวจการร่วงของดอกและผลอ่อน', 'Check for flower and young-fruit drop', '{}', FALSE),
  ('leaf_flush_c7', 'leaf_flush', 'check', 7, 'ประเมินสมดุลใบกับผล ตรวจแมลงบนใบอ่อน', 'Assess the leaf/fruit balance; check young leaves for insects', '{}', FALSE),
  ('leaf_flush_c14', 'leaf_flush', 'check', 14, 'ตรวจว่าใบเข้าระยะเพสลาด ประเมินปิดปัญหา', 'Check the leaves have hardened off; assess closing', '{}', FALSE),

  -- Broken / split trunk (draft, 21 Dec 2026): seal the wound against Phytophthora and borers, watch, then help recovery.
  ('trunk_damage_d0', 'trunk_damage', 'treat', 0, 'ทำให้ปลอดภัย ตัดส่วนที่หักห้อยออกด้วยรอยตัดเรียบและเฉียงใต้รอยหัก ถ้าลำต้นแตกแต่ยังติดกันให้ประกบแล้วมัดหรือค้ำไว้ แต่งเปลือกที่ฉีกให้ขอบเรียบ ทาแผลทั้งหมดด้วยยาทาแผลตามฉลาก ค้ำกิ่งที่มีผล ถ่ายรูปแผล ถ้าลำต้นหลักหักต่ำกว่ากิ่งแรกหรือหักเกินครึ่ง แจ้งหัวหน้าคนงาน (อาจต้องปลูกแทน)', 'Make it safe. Cut a hanging or snapped part off with a clean, sloped cut just below the break; if the trunk is split but still attached, close the split and tie or brace it. Trim torn bark back to a clean edge. Paint the whole wound with wound paint per the label. Prop branches that carry fruit. Photograph the wound. If the main trunk snapped below the first branches or more than half of it is broken, tell the supervisor (the tree may need replacing)', '{R48,R49,R50,R51,R47}', FALSE),
  ('trunk_damage_c3', 'trunk_damage', 'check', 3, 'ตรวจว่าแผลแห้ง ไม่มีน้ำเยิ้มหรือกลิ่นเปรี้ยว ที่มัดหรือค้ำยังแน่นดี', 'Check the wound is dry, with no oozing or sour smell, and the tie or brace is holding', '{}', FALSE),
  ('trunk_damage_d7', 'trunk_damage', 'treat', 7, 'ทาแผลซ้ำตรงที่ยาหลุดหรือถูกฝนชะ ถ้าต้นติดผลมาก ปลิดผลออกบางส่วนเพื่อลดน้ำหนักที่แผล', 'Repaint any spot that is bare or washed off by rain; if the tree carries a heavy fruit load, remove some fruit to take weight off the wound', '{R48,R49}', FALSE),
  ('trunk_damage_c14', 'trunk_damage', 'check', 14, 'ตรวจน้ำเยิ้มหรือแผลเน่าที่ขอบแผล และขุยไม้หรือรูเล็ก ถ้าพบแจ้งหัวหน้าคนงาน (อาจเปลี่ยนเป็นโคนเน่าหรือมอดเจาะลำต้น)', 'Look for oozing or rot at the wound edge, and for sawdust or small holes; if found, tell the supervisor (it may be base rot or trunk beetle)', '{}', FALSE),
  ('trunk_damage_c21', 'trunk_damage', 'check', 21, 'ตรวจเปลือกใหม่ที่งอกจากขอบแผล และตรวจใบ', 'Check new bark is growing in from the wound edges, and check the leaves', '{}', FALSE),
  ('trunk_damage_d28', 'trunk_damage', 'treat', 28, 'ช่วยให้ต้นฟื้น ราดโคนด้วยสารเร่งรากหรือฮิวมิค', 'Help recovery: soil drench a root/recovery or humic product', '{R19,R20}', FALSE),
  ('trunk_damage_c42', 'trunk_damage', 'check', 42, 'ประเมินปิดปัญหา', 'Assess whether the problem can be closed', '{}', FALSE),
  -- Not sure: a follow-up photo while the crew lead diagnoses
  ('unknown_c3', 'unknown', 'check', 3, 'ถ่ายรูปติดตามอาการ ระหว่างรอหัวหน้าคนงานระบุปัญหา', 'Take follow-up photos while the supervisor diagnoses', '{}', FALSE)
) AS v(id, pt, kind, day, th, en, prods, conf)
ON CONFLICT (step_id) DO UPDATE SET
  problem_type_id = EXCLUDED.problem_type_id, kind = EXCLUDED.kind, day_offset = EXCLUDED.day_offset,
  action_th = EXCLUDED.action_th, action_my = EXCLUDED.action_my, action_en = EXCLUDED.action_en,
  suggested_products = EXCLUDED.suggested_products, confirmed = EXCLUDED.confirmed, active = TRUE;

-- Hands-on treat steps: no product picker on the form (040; owner, 21 Dec 2026). The step's
-- instructions are shown above the form; the worker sends photos of the work and a note.
-- Steps that need a product the register lacks (root_rot_w4, scale_d0b, soil_alkaline_w2)
-- keep the picker until the farm names what it buys.
UPDATE public.problem_steps SET no_product = step_id IN (
  'root_rot_w1', 'base_rot_w1', 'pink_disease_d0', 'fruit_rot_d0', 'sunburn_d0',
  'sunburn_d0b', -- retired (T-107), but a correction of an old record still reads this
  'fruit_borer_d0', 'scale_d0', 'moles_w1', 'stunting_w1', 'nutrient_deficiency_w1',
  'soil_acidic_d0', 'soil_alkaline_d0', 'leaf_flush_d0'
);

-- Days allowed before a step is overdue (T-107). A plan starts the moment its report is sorted,
-- so the first treatment gets 3 days — the same as the farm's follow-up visit at level 2 — or it
-- would be "overdue" the next morning. A level 3–4 problem still shows as overdue after a day,
-- through its daily follow-up. The farm can change the number here.
UPDATE public.problem_steps SET grace_days = CASE WHEN kind = 'treat' AND day_offset = 0 THEN 3 ELSE 0 END;

-- Every suggested product must exist (suggested_products is an array, so no real FK).
DO $$
DECLARE bad TEXT;
BEGIN
  SELECT string_agg(DISTINCT s.step_id || ':' || p, ', ') INTO bad
  FROM public.problem_steps s CROSS JOIN LATERAL unnest(s.suggested_products) p
  WHERE s.active AND NOT EXISTS (SELECT 1 FROM public.products WHERE product_id = p AND active);
  IF bad IS NOT NULL THEN
    RAISE EXCEPTION 'problem_steps suggest unknown products: %', bad;
  END IF;
END $$;
