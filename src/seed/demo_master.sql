-- DEMO master data (ข้อมูลตัวอย่างเพื่อทดลองระบบ ลบหรือแก้ไขก่อนใช้งานจริง)
INSERT INTO suppliers (code,name,country,certificate,cert_expiry,asl_status,risk_level) VALUES
 ('DEMO-SUP-01','Demo Biscuit Co., Ltd.','Malaysia','FSSC 22000','2027-08-31','APPROVED','MEDIUM'),
 ('DEMO-SUP-02','Demo Bakery Industries','Indonesia','BRCGS Food','2027-03-15','APPROVED','MEDIUM'),
 ('DEMO-SUP-03','Demo Confectionery Ltd.','China','HACCP / GMP','2027-01-20','CONDITIONAL','HIGH');
INSERT INTO customers (code,name,min_remaining_pct,complaint_ack_days,complaint_report_days) VALUES
 ('7-11','7-Eleven (CP ALL) — ตั้งค่าตามข้อกำหนด QA ลูกค้า',67,1,7),
 ('DEMO-CUS-02','ลูกค้าค้าส่ง (ตัวอย่าง)',50,1,7);
INSERT INTO skus (code,name,supplier_id,fda_no,fda_expiry,shelf_life_days,allergens,may_contain,label_ref,max_temp,max_rh) VALUES
 ('DEMO-SKU-001','บิสกิตสอดไส้ช็อกโกแลต 30 g',1,'DEMO-10-1-00000-1-0001',NULL,365,'ธัญพืชที่มีกลูเตน,นม,ถั่วเหลือง','ถั่วลิสง','LBL-001 Rev.01',30,75),
 ('DEMO-SKU-002','เวเฟอร์รสนม 25 g',1,'DEMO-10-1-00000-1-0002',NULL,300,'ธัญพืชที่มีกลูเตน,นม','ถั่วเปลือกแข็ง','LBL-002 Rev.00',30,75),
 ('DEMO-SKU-003','ขนมปังกรอบเนย 40 g',2,'DEMO-10-1-00000-1-0003',NULL,240,'ธัญพืชที่มีกลูเตน,นม,ไข่',NULL,'LBL-003 Rev.00',30,75),
 ('DEMO-SKU-004','เค้กโรลสตรอว์เบอร์รี 20 g',2,'DEMO-10-1-00000-1-0004',NULL,180,'ธัญพืชที่มีกลูเตน,นม,ไข่,ถั่วเหลือง',NULL,'LBL-004 Rev.00',30,75),
 ('DEMO-SKU-005','ช็อกโกแลตเคลือบถั่ว 35 g',3,'DEMO-10-1-00000-1-0005',NULL,365,'ถั่วลิสง,นม,ถั่วเหลือง','ถั่วเปลือกแข็ง','LBL-005 Rev.00',28,70);
