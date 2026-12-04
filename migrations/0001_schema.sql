-- QMS-VPR schema (Rev.00 MVP)
-- Every business table has created_at/created_by; all writes are recorded in audit_log. No hard delete: use status = 'VOID'.

CREATE TABLE users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL,                 -- TOP, HOT, RA, NPD, QCH, QC, WH, PU, HR, SALES, DCC, AUDITOR, STAFF, EXT
  pw_hash TEXT NOT NULL,
  salt TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  expires_at TEXT NOT NULL
);

CREATE TABLE audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts TEXT NOT NULL DEFAULT (datetime('now')),
  user_id INTEGER,
  user_name TEXT,
  entity TEXT NOT NULL,
  entity_id TEXT,
  action TEXT NOT NULL,               -- CREATE, UPDATE, VOID, SIGN, LOGIN ...
  old_json TEXT,
  new_json TEXT,
  reason TEXT,
  ip TEXT
);
CREATE INDEX idx_audit_entity ON audit_log(entity, entity_id);

CREATE TABLE counters (name TEXT PRIMARY KEY, value INTEGER NOT NULL);

-- Master data
CREATE TABLE suppliers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT UNIQUE NOT NULL, name TEXT NOT NULL, country TEXT,
  certificate TEXT, cert_expiry TEXT,
  asl_status TEXT NOT NULL DEFAULT 'APPROVED',   -- APPROVED, CONDITIONAL, SUSPENDED
  risk_level TEXT DEFAULT 'MEDIUM',
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  created_at TEXT NOT NULL DEFAULT (datetime('now')), created_by INTEGER
);

CREATE TABLE customers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
  min_remaining_pct INTEGER NOT NULL DEFAULT 50,   -- minimum remaining shelf life at dispatch (% of total)
  complaint_ack_days INTEGER NOT NULL DEFAULT 1,
  complaint_report_days INTEGER NOT NULL DEFAULT 7,
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  created_at TEXT NOT NULL DEFAULT (datetime('now')), created_by INTEGER
);

CREATE TABLE skus (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
  supplier_id INTEGER REFERENCES suppliers(id),
  fda_no TEXT, fda_expiry TEXT,
  shelf_life_days INTEGER NOT NULL DEFAULT 365,
  allergens TEXT,                     -- comma list (contains)
  may_contain TEXT,                   -- comma list (may contain)
  label_ref TEXT,                     -- approved Thai label reference / rev
  max_temp REAL NOT NULL DEFAULT 30,
  max_rh REAL NOT NULL DEFAULT 75,
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  created_at TEXT NOT NULL DEFAULT (datetime('now')), created_by INTEGER
);

-- Document control (SOP-VPR-QA-01)
CREATE TABLE documents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL, title TEXT NOT NULL,
  doc_type TEXT NOT NULL,             -- QM, SOP, WI, SD, FO
  dept TEXT NOT NULL,                 -- QA, QC, WH, PU, HR
  rev TEXT NOT NULL DEFAULT '00',
  status TEXT NOT NULL DEFAULT 'DRAFT', -- DRAFT, EFFECTIVE, OBSOLETE
  owner TEXT, parent_code TEXT,
  frequency TEXT, retention TEXT,     -- for forms
  effective_date TEXT, review_due TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), created_by INTEGER
);
CREATE INDEX idx_doc_code ON documents(code);

CREATE TABLE dars (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  no TEXT UNIQUE NOT NULL,
  doc_code TEXT NOT NULL, doc_title TEXT,
  req_type TEXT NOT NULL,             -- NEW, REVISE, CANCEL
  reason TEXT NOT NULL, change_desc TEXT,
  impact_food_safety TEXT,            -- Head of Technical impact assessment
  status TEXT NOT NULL DEFAULT 'SUBMITTED', -- SUBMITTED, REVIEWED, APPROVED, EFFECTIVE, REJECTED
  requested_by INTEGER, requested_at TEXT NOT NULL DEFAULT (datetime('now')),
  reviewed_by INTEGER, reviewed_at TEXT,
  approved_by INTEGER, approved_at TEXT,
  effective_date TEXT
);

CREATE TABLE doc_acks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  document_id INTEGER NOT NULL REFERENCES documents(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  ack_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(document_id, user_id)
);

-- Receiving & sorting (SOP-VPR-QC-01, FO-VPR-QC-01/02)
CREATE TABLE containers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  no TEXT UNIQUE NOT NULL,            -- RCV-YYYY-####
  container_no TEXT NOT NULL, seal_no TEXT NOT NULL,
  seal_intact INTEGER NOT NULL, condition_ok INTEGER NOT NULL, docs_ok INTEGER NOT NULL,
  supplier_id INTEGER REFERENCES suppliers(id),
  po_no TEXT, site TEXT DEFAULT 'Q19',
  result TEXT NOT NULL,               -- PASS, FAIL
  remarks TEXT, corrective TEXT,
  status TEXT NOT NULL DEFAULT 'OPEN',
  created_at TEXT NOT NULL DEFAULT (datetime('now')), created_by INTEGER
);

CREATE TABLE lots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sku_id INTEGER NOT NULL REFERENCES skus(id),
  lot_no TEXT NOT NULL,
  mfg_date TEXT, exp_date TEXT NOT NULL,
  container_id INTEGER REFERENCES containers(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')), created_by INTEGER,
  UNIQUE(sku_id, lot_no)
);

CREATE TABLE pallets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  pallet_no TEXT UNIQUE NOT NULL,     -- PL-YYYY-#####
  lot_id INTEGER NOT NULL REFERENCES lots(id),
  container_id INTEGER REFERENCES containers(id),
  qty_received INTEGER NOT NULL,      -- packs
  qty_available INTEGER NOT NULL DEFAULT 0,
  qty_rejected INTEGER NOT NULL DEFAULT 0,
  qty_dispatched INTEGER NOT NULL DEFAULT 0,
  location TEXT DEFAULT 'Q19',
  status TEXT NOT NULL DEFAULT 'QUARANTINE', -- QUARANTINE, HOLD, SORTED, RELEASED, DISPATCHED, REJECTED
  created_at TEXT NOT NULL DEFAULT (datetime('now')), created_by INTEGER
);

CREATE TABLE pallet_inspections (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  pallet_id INTEGER NOT NULL REFERENCES pallets(id),
  sample_size INTEGER NOT NULL DEFAULT 10,
  oprp1_label_ok INTEGER NOT NULL,     -- Thai label matches approved label
  oprp1_allergen_ok INTEGER NOT NULL,  -- allergen statement matches Allergen Matrix
  remaining_pct REAL NOT NULL,         -- OPRP-2 computed
  oprp2_ok INTEGER NOT NULL,
  critical INTEGER NOT NULL DEFAULT 0, major INTEGER NOT NULL DEFAULT 0, minor INTEGER NOT NULL DEFAULT 0,
  defects TEXT,
  result TEXT NOT NULL,               -- PASS, FAIL
  corrective TEXT,
  verified_by INTEGER, verified_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), created_by INTEGER
);

CREATE TABLE sortings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  pallet_id INTEGER NOT NULL REFERENCES pallets(id),
  qty_pulled INTEGER NOT NULL, qty_passed INTEGER NOT NULL, qty_rejected INTEGER NOT NULL,
  reject_reason TEXT,
  reject_disposition TEXT,            -- DESTROY, CLAIM, SECONDARY, DONATE
  post_sort_sample INTEGER, post_sort_defects INTEGER,
  status TEXT NOT NULL DEFAULT 'OPEN', -- OPEN, CLOSED
  released_by INTEGER, released_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), created_by INTEGER
);

-- Hold / NCR (SOP-VPR-QA-18, FO-VPR-QA-48/49)
CREATE TABLE ncrs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  no TEXT UNIQUE NOT NULL,
  pallet_id INTEGER REFERENCES pallets(id),
  lot_id INTEGER REFERENCES lots(id),
  source TEXT NOT NULL,               -- RECEIVING, SORTING, STORAGE, RETURN, COMPLAINT, ENV, OTHER
  description TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'MAJOR', -- CRITICAL, MAJOR, MINOR
  status TEXT NOT NULL DEFAULT 'OPEN', -- OPEN, DECIDED, CLOSED
  decision TEXT,                      -- DESTROY, RETURN_CLAIM, SORT_100, RELEASE
  decision_reason TEXT,
  decided_by INTEGER, decided_at TEXT,
  due_date TEXT NOT NULL,             -- 3 working days
  closed_by INTEGER, closed_at TEXT, close_evidence TEXT,
  capa_id INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), created_by INTEGER
);

-- Dispatch (traceability forward)
CREATE TABLE dispatches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  no TEXT UNIQUE NOT NULL,
  pallet_id INTEGER NOT NULL REFERENCES pallets(id),
  lot_id INTEGER NOT NULL REFERENCES lots(id),
  qty INTEGER NOT NULL,
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  branch TEXT, truck_no TEXT, truck_seal TEXT,
  truck_check_ok INTEGER NOT NULL DEFAULT 1,
  remaining_pct REAL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), created_by INTEGER
);

-- Warehouse temperature & humidity (FO-VPR-QA-29)
CREATE TABLE env_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  area TEXT NOT NULL, round TEXT NOT NULL,  -- AM / PM
  temp REAL NOT NULL, rh REAL NOT NULL,
  max_temp REAL NOT NULL, max_rh REAL NOT NULL,
  in_spec INTEGER NOT NULL,
  corrective TEXT,
  verified_by INTEGER, verified_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), created_by INTEGER
);

-- Complaints (SOP-VPR-QA-20)
CREATE TABLE complaints (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  no TEXT UNIQUE NOT NULL,
  customer_id INTEGER REFERENCES customers(id),
  sku_id INTEGER REFERENCES skus(id),
  lot_id INTEGER REFERENCES lots(id),
  category TEXT NOT NULL,             -- SAFETY, QUALITY
  complaint_type TEXT,                -- FOREIGN_MATTER, ALLERGEN, MOULD, LABEL, SHELF_LIFE, PACKAGING, OTHER
  description TEXT NOT NULL,
  qty INTEGER,
  ack_due TEXT, report_due TEXT,
  acked_at TEXT, reported_at TEXT,
  investigation TEXT, root_cause TEXT, response TEXT,
  status TEXT NOT NULL DEFAULT 'OPEN', -- OPEN, INVESTIGATING, RESPONDED, CLOSED
  capa_id INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), created_by INTEGER
);

-- CAPA (SOP-VPR-QA-21)
CREATE TABLE capas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  no TEXT UNIQUE NOT NULL,
  source TEXT NOT NULL,               -- INTERNAL_AUDIT, EXTERNAL_AUDIT, COMPLAINT, OPRP, VERIFICATION, RECALL, SCAR, NCR, OTHER
  source_ref TEXT,
  description TEXT NOT NULL,
  severity TEXT NOT NULL,             -- MAJOR, MINOR
  requirement TEXT,
  correction TEXT,
  why1 TEXT, why2 TEXT, why3 TEXT, why4 TEXT, why5 TEXT,
  root_cause TEXT,
  action_plan TEXT,
  owner TEXT,
  due_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'OPEN', -- OPEN, IN_PROGRESS, VERIFYING, CLOSED
  effectiveness TEXT, effective INTEGER,
  closed_by INTEGER, closed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), created_by INTEGER
);

-- Internal audit & gap assessment (SOP-VPR-QA-22)
CREATE TABLE gap_template (
  item_no INTEGER PRIMARY KEY,
  standard TEXT NOT NULL, clause TEXT NOT NULL,
  requirement TEXT NOT NULL, evidence TEXT
);

CREATE TABLE audits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  no TEXT UNIQUE NOT NULL,
  title TEXT NOT NULL,
  audit_type TEXT NOT NULL DEFAULT 'INTERNAL', -- INTERNAL, GAP, EXTERNAL
  scope TEXT, auditor TEXT NOT NULL, auditee TEXT,
  audit_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'OPEN', -- OPEN, REPORTED
  report_due TEXT,
  summary TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), created_by INTEGER
);

CREATE TABLE audit_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  audit_id INTEGER NOT NULL REFERENCES audits(id),
  item_no INTEGER NOT NULL,
  standard TEXT, clause TEXT, requirement TEXT, evidence_ref TEXT,
  score TEXT,                          -- C, P, N, NA
  finding TEXT,
  nc_grade TEXT,                       -- MAJOR, MINOR
  capa_id INTEGER
);
CREATE INDEX idx_audit_items ON audit_items(audit_id);

-- Traceability test / mock recall (FO-VPR-QA-47/52)
CREATE TABLE trace_tests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  no TEXT UNIQUE NOT NULL,
  test_type TEXT NOT NULL,             -- TRACE_TEST, MOCK_RECALL, RECALL
  lot_id INTEGER NOT NULL REFERENCES lots(id),
  started_at TEXT NOT NULL, finished_at TEXT,
  minutes REAL,
  qty_received INTEGER, qty_in_stock INTEGER, qty_dispatched INTEGER, qty_rejected INTEGER,
  balance_pct REAL,
  result TEXT, remarks TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), created_by INTEGER
);

CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, note TEXT);
INSERT INTO settings VALUES
 ('company_name','บริษัท แวลู่พลัส รีเทล จำกัด (ValuePlus Retail)',NULL),
 ('max_temp','30','เกณฑ์อุณหภูมิคลัง °C (SOP-VPR-QA-10)'),
 ('max_rh','75','เกณฑ์ความชื้นสัมพัทธ์คลัง % (SOP-VPR-QA-10)'),
 ('receiving_min_remaining_pct','50','อายุคงเหลือขั้นต่ำตอนตรวจรับ (OPRP-2) % ของอายุสินค้า — ปรับตามข้อกำหนดลูกค้า'),
 ('near_expiry_pct','33.3','แจ้งเตือนสินค้าใกล้หมดอายุเมื่อเหลือ < 1/3'),
 ('ncr_decision_working_days','3','NCR ต้องตัดสินภายใน (วันทำการ)'),
 ('capa_major_days','30',NULL),('capa_minor_days','60',NULL),
 ('audit_report_working_days','5',NULL);
