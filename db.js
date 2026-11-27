const { Pool } = require("pg");
require("dotenv").config();

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
});

const ROLE_DEFINITIONS = [
  {
    code: "CEO",
    title: "Chief Executive Officer (CEO)",
    title_km: "អគ្គនាយកប្រតិបត្តិ (CEO)",
    level: 1,
    reports_to: null,
    department: "Executive",
    permissions: ["*"],
    description: "Executive oversight across factory operations, approvals, financials, and QMS compliance."
  },
  {
    code: "FACTORY_MANAGER",
    title: "Factory Manager",
    title_km: "ប្រធានគ្រប់គ្រងរោងចក្រ",
    level: 2,
    reports_to: "CEO",
    department: "Factory Management",
    permissions: ["dashboard", "purchase", "approve_purchase", "assembly", "approve_assembly", "shipment", "transfer", "cr_note", "adjustment", "approve_adjustment", "reports", "setup", "qms"],
    description: "Oversees all factory production, warehouse, QA/QMA coordination, and approves operational documents."
  },
  {
    code: "PRODUCTION_MANAGER",
    title: "Production Manager",
    title_km: "ប្រធានផ្នែកផលិតកម្ម",
    level: 3,
    reports_to: "FACTORY_MANAGER",
    department: "Production & Blending",
    permissions: ["dashboard", "assembly", "bom", "reports", "setup_read"],
    description: "Manages blending formulas (BOMs) per Supplier Raw, executes production/assembly orders, monitors WIP & wastage."
  },
  {
    code: "QMA",
    title: "QMA (Quality Management Assurance)",
    title_km: "ប្រធានគ្រប់គ្រងប្រព័ន្ធគុណភាព (QMA)",
    level: 3,
    reports_to: "FACTORY_MANAGER",
    department: "Quality Management",
    permissions: ["dashboard", "qms", "approve_supplier", "approve_bom", "qa_release", "reports", "setup_read"],
    description: "Qualifies suppliers and formulas, oversees NC/CAPA resolution, and validates QMS compliance."
  },
  {
    code: "QA",
    title: "QA (Quality Assurance)",
    title_km: "ផ្នែកត្រួតពិនិត្យគុណភាព (QA)",
    level: 4,
    reports_to: "QMA",
    department: "Quality Assurance Lab",
    permissions: ["dashboard", "qa_inspect", "purchase_qa", "assembly_qa", "cr_note_qa", "qms", "reports"],
    description: "Inspects incoming Raw Materials (COA), releases WIP/LUBE batches, and quarantines off-spec goods into NC."
  },
  {
    code: "WAREHOUSE_MANAGER",
    title: "Warehouse Manager",
    title_km: "ប្រធានឃ្លាំង និងដឹកជញ្ជូន",
    level: 3,
    reports_to: "FACTORY_MANAGER",
    department: "Warehouse & Logistics",
    permissions: ["dashboard", "purchase", "shipment", "transfer", "cr_note", "adjustment", "reports", "setup_read"],
    description: "Manages PO receiving, raw/pac/carton storage, delivery to Tela stations, customer shipments, and adjustments."
  },
  {
    code: "SOFTWARE_ENG",
    title: "Software Engineering (Coding)",
    title_km: "វិស្វករសូហ្វវែរ (Coding & Admin)",
    level: 3,
    reports_to: "CEO",
    department: "IT & Software Engineering",
    permissions: ["*"],
    description: "Maintains Telalube codebase, master code setup (RAW/LUBE/PAC/CTN/NC/WIP), RBAC users, and diagnostics."
  },
  {
    code: "QMS_AUDITOR",
    title: "QMS Check Code / Inspector",
    title_km: "ផ្នែកត្រួតពិនិត្យកូដ និងប្រព័ន្ធ QMS",
    level: 3,
    reports_to: "QMA",
    department: "QMS Verification",
    permissions: ["dashboard", "qms", "qms_check", "reports", "setup_read"],
    description: "Runs QMS system verification checks, stock ledger reconciliation, formula conservation, and code audits."
  }
];

let schemaVerified = false;

async function initDB(force = false) {
  if (schemaVerified && !force) return;
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL is not configured in environment variables.");
  }
  const client = await pool.connect();
  try {
    if (!force) {
      const check = await client.query(
        "SELECT to_regclass('public.qms_audits') AS qms_tbl, to_regclass('public.users') AS users_tbl"
      );
      if (check.rows[0].qms_tbl && check.rows[0].users_tbl) {
        const uCnt = await client.query("SELECT COUNT(*) FROM users");
        if (parseInt(uCnt.rows[0].count, 10) > 0) {
          schemaVerified = true;
          return;
        }
      }
    }
    await client.query("BEGIN");

    // 1. Legacy products table (keep compatibility)
    await client.query(`
      CREATE TABLE IF NOT EXISTS products (
        id SERIAL PRIMARY KEY,
        code VARCHAR(50) UNIQUE NOT NULL,
        description VARCHAR(255) NOT NULL,
        date_added TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    // 2. Users (Organizational RBAC)
    await client.query(`
      CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY,
        username VARCHAR(80) UNIQUE NOT NULL,
        password VARCHAR(120) NOT NULL,
        full_name VARCHAR(150) NOT NULL,
        role VARCHAR(50) NOT NULL DEFAULT 'WAREHOUSE_MANAGER',
        department VARCHAR(100),
        active BOOLEAN DEFAULT TRUE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    // 3. Locations & Tela Stations
    await client.query(`
      CREATE TABLE IF NOT EXISTS locations (
        code VARCHAR(30) PRIMARY KEY,
        name VARCHAR(150) NOT NULL,
        type VARCHAR(30) NOT NULL DEFAULT 'WAREHOUSE', -- WAREHOUSE, STATION, QUARANTINE
        province VARCHAR(80),
        address TEXT,
        active BOOLEAN DEFAULT TRUE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    // 4. Master Items / Codes (RAW, LUBE, PAC, CTN, NC, WIP, CHEM, SEMI, OTHER)
    await client.query(`
      CREATE TABLE IF NOT EXISTS items (
        id SERIAL PRIMARY KEY,
        code VARCHAR(50) UNIQUE NOT NULL,
        category VARCHAR(30) NOT NULL, -- RAW, LUBE, PAC, CTN, NC, WIP, CHEM, SEMI, OTHER
        sub_code VARCHAR(30),
        description VARCHAR(255) NOT NULL,
        stock_unit VARCHAR(30) NOT NULL DEFAULT 'Litre',
        volume_density NUMERIC(12, 4) DEFAULT 1.0000,
        alternate_item VARCHAR(50),
        min_stock NUMERIC(14, 2) DEFAULT 0,
        default_cost NUMERIC(14, 4) DEFAULT 0,
        default_price NUMERIC(14, 4) DEFAULT 0,
        primary_supplier_code VARCHAR(30),
        inactive BOOLEAN DEFAULT FALSE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    // 5. Item UOM Conversions
    await client.query(`
      CREATE TABLE IF NOT EXISTS item_uoms (
        id SERIAL PRIMARY KEY,
        item_code VARCHAR(50) REFERENCES items(code) ON DELETE CASCADE,
        uom_name VARCHAR(40) NOT NULL,
        conversion_factor NUMERIC(14, 6) NOT NULL DEFAULT 1,
        is_stocking_unit BOOLEAN DEFAULT FALSE,
        UNIQUE(item_code, uom_name)
      );
    `);

    // 6. Suppliers & Supplier Raw Material Catalog
    await client.query(`
      CREATE TABLE IF NOT EXISTS suppliers (
        code VARCHAR(30) PRIMARY KEY,
        name VARCHAR(180) NOT NULL,
        short_name VARCHAR(80),
        group_code VARCHAR(40) DEFAULT 'Local',
        vat_tin VARCHAR(60),
        address TEXT,
        phone VARCHAR(60),
        qa_status VARCHAR(30) DEFAULT 'APPROVED', -- APPROVED, PENDING, BLOCKED
        comments TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS supplier_raw_items (
        id SERIAL PRIMARY KEY,
        supplier_code VARCHAR(30) REFERENCES suppliers(code) ON DELETE CASCADE,
        item_code VARCHAR(50) REFERENCES items(code) ON DELETE CASCADE,
        supplier_raw_grade VARCHAR(120),
        unit VARCHAR(30) DEFAULT 'Litre',
        unit_cost NUMERIC(14, 4) DEFAULT 0,
        lead_time_days INTEGER DEFAULT 7,
        qa_approved BOOLEAN DEFAULT TRUE,
        UNIQUE(supplier_code, item_code)
      );
    `);

    // 7. Customers
    await client.query(`
      CREATE TABLE IF NOT EXISTS customers (
        code VARCHAR(30) PRIMARY KEY,
        name VARCHAR(180) NOT NULL,
        group_code VARCHAR(40) DEFAULT 'CORP',
        vat_tin VARCHAR(60),
        address TEXT,
        phone VARCHAR(60),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    // 8. Stock Balances & Immutable Stock Ledger
    await client.query(`
      CREATE TABLE IF NOT EXISTS stock_balances (
        id SERIAL PRIMARY KEY,
        item_code VARCHAR(50) REFERENCES items(code) ON DELETE CASCADE,
        location_code VARCHAR(30) REFERENCES locations(code) ON DELETE CASCADE,
        qty NUMERIC(16, 4) NOT NULL DEFAULT 0,
        avg_cost NUMERIC(16, 4) NOT NULL DEFAULT 0,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(item_code, location_code)
      );
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS stock_ledger (
        id SERIAL PRIMARY KEY,
        tx_type VARCHAR(30) NOT NULL, -- PURCHASE, PURCHASE_NC, ASSEMBLY_OUT, ASSEMBLY_IN, ASSEMBLY_NC, SHIPMENT, TRANSFER_OUT, TRANSFER_IN, CR_NOTE_GOOD, CR_NOTE_NC, ADJUSTMENT
        doc_no VARCHAR(50) NOT NULL,
        doc_date DATE NOT NULL,
        item_code VARCHAR(50) NOT NULL,
        location_code VARCHAR(30) NOT NULL,
        qty_change NUMERIC(16, 4) NOT NULL,
        unit_cost NUMERIC(16, 4) DEFAULT 0,
        balance_after NUMERIC(16, 4) NOT NULL,
        batch_no VARCHAR(60),
        supplier_code VARCHAR(30),
        actor_username VARCHAR(80),
        notes TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    // 9. Purchases (PO Receipt Entry + QA Inspection)
    await client.query(`
      CREATE TABLE IF NOT EXISTS purchase_orders (
        doc_no VARCHAR(50) PRIMARY KEY,
        supplier_code VARCHAR(30) REFERENCES suppliers(code),
        bill_no VARCHAR(60),
        bill_date DATE,
        entry_date DATE NOT NULL,
        year_period VARCHAR(20),
        location_code VARCHAR(30) REFERENCES locations(code),
        description TEXT,
        total_amount NUMERIC(16, 2) DEFAULT 0,
        qa_status VARCHAR(30) DEFAULT 'APPROVED', -- PENDING_QA, APPROVED, PARTIAL_NC, REJECTED_NC
        qa_checked_by VARCHAR(80),
        qa_notes TEXT,
        created_by VARCHAR(80),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS purchase_items (
        id SERIAL PRIMARY KEY,
        doc_no VARCHAR(50) REFERENCES purchase_orders(doc_no) ON DELETE CASCADE,
        item_code VARCHAR(50) REFERENCES items(code),
        description VARCHAR(255),
        unit VARCHAR(30),
        bill_qty NUMERIC(14, 4) DEFAULT 0,
        rc_qty NUMERIC(14, 4) DEFAULT 0,
        unit_cost NUMERIC(14, 4) DEFAULT 0,
        total_cost NUMERIC(16, 2) DEFAULT 0,
        batch_no VARCHAR(60),
        qa_result VARCHAR(30) DEFAULT 'PASS' -- PASS, NC
      );
    `);

    // 10. Formulas / Bills of Material (per Master Item & Supplier Raw)
    await client.query(`
      CREATE TABLE IF NOT EXISTS boms (
        bom_no VARCHAR(50) PRIMARY KEY,
        master_item_code VARCHAR(50) REFERENCES items(code),
        supplier_code VARCHAR(30) REFERENCES suppliers(code),
        description VARCHAR(255) NOT NULL,
        build_qty NUMERIC(14, 4) NOT NULL DEFAULT 1000,
        build_unit VARCHAR(30) DEFAULT 'Litre',
        fixed_cost NUMERIC(14, 2) DEFAULT 0,
        variable_cost NUMERIC(14, 2) DEFAULT 0,
        qma_approved BOOLEAN DEFAULT TRUE,
        approved_by VARCHAR(80),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS bom_components (
        id SERIAL PRIMARY KEY,
        bom_no VARCHAR(50) REFERENCES boms(bom_no) ON DELETE CASCADE,
        component_code VARCHAR(50) REFERENCES items(code),
        description VARCHAR(255),
        unit VARCHAR(30),
        qty_required NUMERIC(14, 4) NOT NULL DEFAULT 0,
        wastage_pct NUMERIC(6, 2) DEFAULT 0,
        supplier_raw_note VARCHAR(120)
      );
    `);

    // 11. Production / Blending / Assembly Orders
    await client.query(`
      CREATE TABLE IF NOT EXISTS assemblies (
        entry_no VARCHAR(50) PRIMARY KEY,
        reference VARCHAR(100),
        description TEXT,
        entry_date DATE NOT NULL,
        year_period VARCHAR(20),
        master_item_code VARCHAR(50) REFERENCES items(code),
        bom_no VARCHAR(50) REFERENCES boms(bom_no),
        supplier_code VARCHAR(30),
        location_code VARCHAR(30) REFERENCES locations(code),
        build_qty NUMERIC(14, 4) NOT NULL,
        conversion NUMERIC(12, 4) DEFAULT 1,
        output_qty NUMERIC(14, 4) NOT NULL,
        total_raw_used NUMERIC(14, 4) DEFAULT 0,
        total_wastage NUMERIC(14, 4) DEFAULT 0,
        batch_no VARCHAR(60),
        status VARCHAR(30) DEFAULT 'QA_PASSED', -- COMPLETED, PENDING_QA, QA_PASSED, QA_NC
        qa_checked_by VARCHAR(80),
        qma_verified_by VARCHAR(80),
        created_by VARCHAR(80),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS assembly_items (
        id SERIAL PRIMARY KEY,
        entry_no VARCHAR(50) REFERENCES assemblies(entry_no) ON DELETE CASCADE,
        component_code VARCHAR(50) REFERENCES items(code),
        description VARCHAR(255),
        unit VARCHAR(30),
        qty_used NUMERIC(14, 4) NOT NULL DEFAULT 0,
        wastage NUMERIC(14, 4) DEFAULT 0
      );
    `);

    // 12. Shipments (Delivery Note / Invoice to Customers)
    await client.query(`
      CREATE TABLE IF NOT EXISTS shipments (
        shipment_no VARCHAR(50) PRIMARY KEY,
        customer_code VARCHAR(30) REFERENCES customers(code),
        location_code VARCHAR(30) REFERENCES locations(code),
        reference VARCHAR(100),
        entry_date DATE NOT NULL,
        year_period VARCHAR(20),
        expire_date DATE,
        invoice_qty NUMERIC(14, 2) DEFAULT 0,
        total_amount NUMERIC(16, 2) DEFAULT 0,
        status VARCHAR(30) DEFAULT 'DISPATCHED',
        created_by VARCHAR(80),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS shipment_items (
        id SERIAL PRIMARY KEY,
        shipment_no VARCHAR(50) REFERENCES shipments(shipment_no) ON DELETE CASCADE,
        item_code VARCHAR(50) REFERENCES items(code),
        description VARCHAR(255),
        unit VARCHAR(30),
        qty NUMERIC(14, 4) NOT NULL,
        price NUMERIC(14, 4) DEFAULT 0,
        amount NUMERIC(16, 2) DEFAULT 0,
        batch_no VARCHAR(60)
      );
    `);

    // 13. Transfers & Delivery to Tela Stations
    await client.query(`
      CREATE TABLE IF NOT EXISTS transfers (
        doc_no VARCHAR(50) PRIMARY KEY,
        reference VARCHAR(100),
        doc_date DATE NOT NULL,
        year_period VARCHAR(20),
        invoice_qty NUMERIC(14, 2) DEFAULT 0,
        from_location VARCHAR(30) REFERENCES locations(code),
        to_location VARCHAR(30) REFERENCES locations(code),
        description TEXT,
        delivery_mode VARCHAR(30) DEFAULT 'STATION_DELIVERY', -- STATION_DELIVERY, INTERNAL_TRANSFER
        status VARCHAR(30) DEFAULT 'DELIVERED',
        created_by VARCHAR(80),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS transfer_items (
        id SERIAL PRIMARY KEY,
        doc_no VARCHAR(50) REFERENCES transfers(doc_no) ON DELETE CASCADE,
        item_code VARCHAR(50) REFERENCES items(code),
        description VARCHAR(255),
        unit VARCHAR(30),
        qty NUMERIC(14, 4) NOT NULL,
        price NUMERIC(14, 4) DEFAULT 0,
        amount NUMERIC(16, 2) DEFAULT 0
      );
    `);

    // 14. Credit Notes / Sale Returns
    await client.query(`
      CREATE TABLE IF NOT EXISTS credit_notes (
        doc_no VARCHAR(50) PRIMARY KEY,
        customer_code VARCHAR(30) REFERENCES customers(code),
        location_code VARCHAR(30) REFERENCES locations(code),
        credit_date DATE NOT NULL,
        year_period VARCHAR(20),
        reference VARCHAR(100),
        doc_type VARCHAR(30) DEFAULT 'Return',
        condition_status VARCHAR(30) DEFAULT 'GOOD', -- GOOD, NC_DAMAGED
        total_amount NUMERIC(16, 2) DEFAULT 0,
        qa_inspected_by VARCHAR(80),
        created_by VARCHAR(80),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS credit_note_items (
        id SERIAL PRIMARY KEY,
        doc_no VARCHAR(50) REFERENCES credit_notes(doc_no) ON DELETE CASCADE,
        item_code VARCHAR(50) REFERENCES items(code),
        description VARCHAR(255),
        unit VARCHAR(30),
        qty NUMERIC(14, 4) NOT NULL,
        price NUMERIC(14, 4) DEFAULT 0,
        amount NUMERIC(16, 2) DEFAULT 0
      );
    `);

    // 15. Inventory Adjustments
    await client.query(`
      CREATE TABLE IF NOT EXISTS adjustments (
        adj_no VARCHAR(50) PRIMARY KEY,
        adj_date DATE NOT NULL,
        year_period VARCHAR(20),
        description TEXT,
        reference VARCHAR(100),
        approved_by VARCHAR(80),
        created_by VARCHAR(80),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS adjustment_items (
        id SERIAL PRIMARY KEY,
        adj_no VARCHAR(50) REFERENCES adjustments(adj_no) ON DELETE CASCADE,
        item_code VARCHAR(50) REFERENCES items(code),
        description VARCHAR(255),
        adj_type VARCHAR(40) NOT NULL,
        location_code VARCHAR(30) REFERENCES locations(code),
        qty NUMERIC(14, 4) DEFAULT 0,
        cost_adj NUMERIC(14, 4) DEFAULT 0,
        unit VARCHAR(30)
      );
    `);

    // 16. QMS Audits & NC Reports
    await client.query(`
      CREATE TABLE IF NOT EXISTS qms_audits (
        id SERIAL PRIMARY KEY,
        audit_code VARCHAR(50) NOT NULL,
        run_by VARCHAR(80),
        score_pct NUMERIC(5, 2) NOT NULL,
        passed_checks INTEGER NOT NULL,
        total_checks INTEGER NOT NULL,
        details JSONB NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    // Migrate any legacy rows from products -> items
    await client.query(`
      INSERT INTO items (code, category, description, stock_unit)
      SELECT p.code,
        CASE
          WHEN UPPER(p.code) LIKE 'RAW%' THEN 'RAW'
          WHEN UPPER(p.code) LIKE 'LUBE%' OR UPPER(p.code) LIKE 'FG%' THEN 'LUBE'
          WHEN UPPER(p.code) LIKE 'PAC%' THEN 'PAC'
          WHEN UPPER(p.code) LIKE 'CTN%' OR UPPER(p.code) LIKE 'CARTON%' THEN 'CTN'
          WHEN UPPER(p.code) LIKE 'NC%' THEN 'NC'
          WHEN UPPER(p.code) LIKE 'WIP%' THEN 'WIP'
          ELSE 'OTHER'
        END,
        p.description,
        'Litre'
      FROM products p
      ON CONFLICT (code) DO NOTHING;
    `);

    await client.query("COMMIT");

    // Seed initial Telalube Factory data if empty
    await seedInitialData();
    schemaVerified = true;
    console.log("Telalube Factory DB schema & seed ready.");
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("Error initializing Telalube DB:", err);
    throw err;
  } finally {
    client.release();
  }
}

async function seedInitialData() {
  const client = await pool.connect();
  try {
    // Seed Users covering the entire Org Structure
    const userCount = await client.query("SELECT COUNT(*) FROM users");
    if (parseInt(userCount.rows[0].count, 10) === 0) {
      const defaultUsers = [
        ["ceo", "1234", "Oknha CEO (Executive)", "CEO", "Executive"],
        ["factory_mgr", "1234", "Factory Manager", "FACTORY_MANAGER", "Factory Management"],
        ["prod_mgr", "1234", "Production Manager", "PRODUCTION_MANAGER", "Production & Blending"],
        ["qma_lead", "1234", "QMA Manager", "QMA", "Quality Management"],
        ["qa_lab", "1234", "QA Inspector", "QA", "Quality Assurance Lab"],
        ["wh_mgr", "1234", "Warehouse Manager", "WAREHOUSE_MANAGER", "Warehouse & Logistics"],
        ["dev_eng", "1234", "Software Engineer", "SOFTWARE_ENG", "IT & Software Engineering"],
        ["qms_check", "1234", "QMS Code Auditor", "QMS_AUDITOR", "QMS Verification"],
        ["admin", "1234", "System Admin", "SOFTWARE_ENG", "IT & Software Engineering"]
      ];
      for (const u of defaultUsers) {
        await client.query(
          "INSERT INTO users (username, password, full_name, role, department) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (username) DO NOTHING",
          u
        );
      }
    }

    // Seed Locations & Tela Stations
    const locCount = await client.query("SELECT COUNT(*) FROM locations");
    if (parseInt(locCount.rows[0].count, 10) === 0) {
      const locations = [
        ["WH1", "Factory Main Warehouse - Prek Phnov", "WAREHOUSE", "Phnom Penh"],
        ["WH-RAW", "Raw Oil Tank Farm & Additives Store", "WAREHOUSE", "Phnom Penh"],
        ["WH-PAC", "Packaging & Carton Warehouse", "WAREHOUSE", "Phnom Penh"],
        ["WH-NC", "NC Quarantine Warehouse (Hold)", "QUARANTINE", "Phnom Penh"],
        ["STN-PP01", "Tela Station - Phnom Penh Central", "STATION", "Phnom Penh"],
        ["STN-SR01", "Tela Station - Siem Reap", "STATION", "Siem Reap"],
        ["STN-BB01", "Tela Station - Battambang", "STATION", "Battambang"],
        ["STN-SHV01", "Tela Station - Sihanoukville", "STATION", "Preah Sihanouk"],
        ["STN-KC01", "Tela Station - Kampong Cham", "STATION", "Kampong Cham"]
      ];
      for (const l of locations) {
        await client.query(
          "INSERT INTO locations (code, name, type, province) VALUES ($1, $2, $3, $4) ON CONFLICT (code) DO NOTHING",
          l
        );
      }
    }

    // Seed Suppliers
    const supCount = await client.query("SELECT COUNT(*) FROM suppliers");
    if (parseInt(supCount.rows[0].count, 10) === 0) {
      const suppliers = [
        ["V001", "Tela Petroleum Base Oil Supply", "TELA-BASE", "Local", "K001-90011223", "Phnom Penh Port Terminal", "023-880-111", "APPROVED"],
        ["V002", "PTT Lubricant Additives Thailand", "PTT-ADD", "Foreign", "TH-88441200", "Rayong Industrial Estate, Thailand", "+66-2-537-2000", "APPROVED"],
        ["V003", "Afton / Infineum Singapore Pte Ltd", "INF-SG", "Foreign", "SG-77123400", "Jurong Island, Singapore", "+65-6899-1000", "APPROVED"],
        ["V004", "Cambodia Plastic & Carton Packaging Co.", "CAM-PAC", "Local", "K002-55119988", "Chbar Ampov, Phnom Penh", "012-554-889", "APPROVED"]
      ];
      for (const s of suppliers) {
        await client.query(
          "INSERT INTO suppliers (code, name, short_name, group_code, vat_tin, address, phone, qa_status) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (code) DO NOTHING",
          s
        );
      }
    }

    // Seed Customers
    const custCount = await client.query("SELECT COUNT(*) FROM customers");
    if (parseInt(custCount.rows[0].count, 10) === 0) {
      const customers = [
        ["C001", "TELA PETROLEUM INVESTMENT GROUP", "VIP", "K001-10002233", "Phnom Penh HQ", "023-990-100"],
        ["C002", "CAMBODIA LOGISTICS FLEET CO.", "CORP", "K002-33445566", "Veng Sreng Blvd, Phnom Penh", "012-778-900"],
        ["C003", "MEKONG CONSTRUCTION & MINING", "CORP", "K003-99887766", "Sihanoukville SEZ", "015-443-221"],
        ["C004", "ANGKOR TRANSPORT DEALER", "DEALER", "K004-11223344", "Siem Reap City", "092-332-110"]
      ];
      for (const c of customers) {
        await client.query(
          "INSERT INTO customers (code, name, group_code, vat_tin, address, phone) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (code) DO NOTHING",
          c
        );
      }
    }

    // Seed Master Codes across all required categories: RAW, LUBE, PAC, CTN, NC, WIP, CHEM
    const itemCount = await client.query("SELECT COUNT(*) FROM items");
    if (parseInt(itemCount.rows[0].count, 10) === 0) {
      const items = [
        // RAW codes
        ["RAW-001", "RAW", "001", "Base Oil SN 150 (Group I)", "Litre", 0.8750, 2000, 1.35, 0, "V001"],
        ["RAW-002", "RAW", "002", "Base Oil SN 500 (Group I)", "Litre", 0.8920, 2000, 1.48, 0, "V001"],
        ["RAW-003", "RAW", "003", "Base Oil 150N (PTT Hydrotreated)", "Litre", 0.8650, 1500, 1.42, 0, "V002"],
        ["RAW-063", "RAW", "063", "TL 712 = TPG 0704 Pour Point Depressant", "Kg", 0.9500, 50, 5.80, 0, "V002"],
        ["RAW-068", "RAW", "068", "TL 917 = TPG 1142 Anti-Foam Additive", "Litre", 0.9100, 50, 6.40, 0, "V003"],
        ["RAW-092", "RAW", "092", "TL 922 Hitec 523F Hydraulic Additive", "Litre", 0.9600, 200, 4.95, 0, "V003"],
        ["RAW-095", "RAW", "095", "Hitec 11100 Diesel Engine Additive", "Litre", 0.9800, 200, 5.60, 0, "V003"],
        // WIP codes
        ["WIP-119", "WIP", "119", "Teldraulic ISO VG 220 Bulk Blend", "Litre", 0.8857, 500, 1.95, 0, null],
        ["WIP-032", "WIP", "032", "Teldraulic ISO VG 32 Bulk Blend", "Litre", 0.8780, 500, 1.85, 0, null],
        ["WIP-1540", "WIP", "1540", "Tela Diesel SAE 15W-40 CI-4 Bulk Blend", "Litre", 0.8890, 500, 2.35, 0, null],
        // PAC codes
        ["PAC-001", "PAC", "001", "HDPE Bottle 1L + Cap + Tela Label", "Pcs", 1.0000, 1000, 0.28, 0, "V004"],
        ["PAC-004", "PAC", "004", "HDPE Jerrycan 4L + Cap + Tela Label", "Pcs", 1.0000, 500, 0.72, 0, "V004"],
        ["PAC-018", "PAC", "018", "18L Steel/Plastic Pail + Lid", "Pcs", 1.0000, 300, 2.40, 0, "V004"],
        ["PAC-200", "PAC", "200", "200L Steel Drum + Bung Caps", "Pcs", 1.0000, 100, 18.50, 0, "V004"],
        // CTN codes
        ["CTN-001", "CTN", "001", "Carton Box 1L x 12 Bottles (Telalube)", "Carton", 1.0000, 200, 0.55, 0, "V004"],
        ["CTN-004", "CTN", "004", "Carton Box 4L x 4 Bottles (Telalube)", "Carton", 1.0000, 200, 0.65, 0, "V004"],
        // LUBE finished product codes
        ["LUBE-032-18L", "LUBE", "032-18L", "Telalube Teldraulic ISO VG 32 (18L Pail)", "Pail", 18.0000, 100, 38.00, 54.00, null],
        ["LUBE-220-200L", "LUBE", "220-200L", "Telalube Teldraulic ISO VG 220 (200L Drum)", "Drum", 200.0000, 20, 415.00, 560.00, null],
        ["LUBE-1540-4L", "LUBE", "1540-4L", "Telalube Super Diesel 15W-40 CI-4 (4Lx4 Carton)", "Carton", 16.0000, 100, 42.00, 62.00, null],
        ["LUBE-1540-18L", "LUBE", "1540-18L", "Telalube Super Diesel 15W-40 CI-4 (18L Pail)", "Pail", 18.0000, 100, 45.00, 66.00, null],
        // NC codes
        ["NC-RAW-001", "NC", "RAW-001", "Non-Conformance Off-Spec Base Oil (Hold)", "Litre", 0.8800, 0, 0.00, 0, null],
        ["NC-LUBE-001", "NC", "LUBE-001", "Non-Conformance Damaged/Off-Spec Lube", "Litre", 0.8850, 0, 0.00, 0, null],
        // CHEM code
        ["CHEM-001", "CHEM", "001", "Viscosity Calibration Fluid & Solvent", "Litre", 0.8500, 20, 12.00, 0, "V003"]
      ];

      for (const it of items) {
        await client.query(
          `INSERT INTO items (code, category, sub_code, description, stock_unit, volume_density, min_stock, default_cost, default_price, primary_supplier_code)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT (code) DO NOTHING`,
          it
        );
        await client.query(
          `INSERT INTO item_uoms (item_code, uom_name, conversion_factor, is_stocking_unit)
           VALUES ($1, $2, 1, TRUE) ON CONFLICT (item_code, uom_name) DO NOTHING`,
          [it[0], it[4]]
        );
      }

      // Link Supplier Raw Items
      const supRaws = [
        ["V001", "RAW-001", "TELA-SN150-G1", "Litre", 1.35],
        ["V001", "RAW-002", "TELA-SN500-G1", "Litre", 1.48],
        ["V002", "RAW-003", "PTT-150N-G2", "Litre", 1.42],
        ["V002", "RAW-063", "TPG-0704-PPD", "Kg", 5.80],
        ["V003", "RAW-068", "TPG-1142-AF", "Litre", 6.40],
        ["V003", "RAW-092", "HITEC-523F", "Litre", 4.95],
        ["V003", "RAW-095", "HITEC-11100", "Litre", 5.60],
        ["V004", "PAC-001", "HDPE-1L-TELA", "Pcs", 0.28],
        ["V004", "PAC-004", "HDPE-4L-TELA", "Pcs", 0.72],
        ["V004", "PAC-018", "PAIL-18L-TELA", "Pcs", 2.40],
        ["V004", "PAC-200", "DRUM-200L-TELA", "Pcs", 18.50],
        ["V004", "CTN-001", "CTN-1LX12", "Carton", 0.55],
        ["V004", "CTN-004", "CTN-4LX4", "Carton", 0.65]
      ];
      for (const sr of supRaws) {
        await client.query(
          `INSERT INTO supplier_raw_items (supplier_code, item_code, supplier_raw_grade, unit, unit_cost)
           VALUES ($1,$2,$3,$4,$5) ON CONFLICT (supplier_code, item_code) DO NOTHING`,
          sr
        );
      }

      // Seed Initial Opening Stock Balances & Ledger entries so the factory can operate immediately
      const openingStock = [
        ["RAW-001", "WH-RAW", 25000, 1.35],
        ["RAW-002", "WH-RAW", 18000, 1.48],
        ["RAW-003", "WH-RAW", 12000, 1.42],
        ["RAW-063", "WH-RAW", 250, 5.80],
        ["RAW-068", "WH-RAW", 300, 6.40],
        ["RAW-092", "WH-RAW", 1200, 4.95],
        ["RAW-095", "WH-RAW", 1500, 5.60],
        ["PAC-001", "WH-PAC", 8000, 0.28],
        ["PAC-004", "WH-PAC", 4000, 0.72],
        ["PAC-018", "WH-PAC", 1500, 2.40],
        ["PAC-200", "WH-PAC", 300, 18.50],
        ["CTN-001", "WH-PAC", 800, 0.55],
        ["CTN-004", "WH-PAC", 1000, 0.65],
        ["WIP-032", "WH1", 3000, 1.85],
        ["WIP-119", "WH1", 2500, 1.95],
        ["WIP-1540", "WH1", 4000, 2.35],
        ["LUBE-032-18L", "WH1", 450, 38.00],
        ["LUBE-220-200L", "WH1", 60, 415.00],
        ["LUBE-1540-4L", "WH1", 520, 42.00],
        ["LUBE-1540-18L", "WH1", 380, 45.00]
      ];
      for (const st of openingStock) {
        await client.query(
          `INSERT INTO stock_balances (item_code, location_code, qty, avg_cost)
           VALUES ($1,$2,$3,$4) ON CONFLICT (item_code, location_code) DO NOTHING`,
          st
        );
        await client.query(
          `INSERT INTO stock_ledger (tx_type, doc_no, doc_date, item_code, location_code, qty_change, unit_cost, balance_after, batch_no, actor_username, notes)
           VALUES ('OPENING', 'OPEN-2026-001', CURRENT_DATE, $1, $2, $3, $4, $3, 'INIT-2026', 'system', 'Initial Telalube Factory Opening Balance')`,
          st
        );
      }

      // Seed Formulas (BOMs) per Supplier Raw
      const boms = [
        ["BOM-WIP032-V001", "WIP-032", "V001", "Teldraulic ISO VG 32 Bulk (Tela SN150+SN500 Formula)", 1000, "Litre", 35.00, 18.00],
        ["BOM-WIP032-V002", "WIP-032", "V002", "Teldraulic ISO VG 32 Bulk (PTT 150N Alternative Formula)", 1000, "Litre", 35.00, 20.00],
        ["BOM-WIP1540-V001", "WIP-1540", "V001", "Super Diesel 15W-40 CI-4 Bulk (Tela Base + Hitec 11100)", 1000, "Litre", 45.00, 25.00],
        ["BOM-LUBE032-18L", "LUBE-032-18L", "V004", "Fill & Pack Teldraulic ISO VG 32 (18L Pail)", 100, "Pail", 20.00, 12.00],
        ["BOM-LUBE1540-4L", "LUBE-1540-4L", "V004", "Fill & Pack Super Diesel 15W-40 (4L x 4 Carton)", 100, "Carton", 25.00, 15.00]
      ];
      for (const b of boms) {
        await client.query(
          `INSERT INTO boms (bom_no, master_item_code, supplier_code, description, build_qty, build_unit, fixed_cost, variable_cost, qma_approved, approved_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,TRUE,'qma_lead') ON CONFLICT (bom_no) DO NOTHING`,
          b
        );
      }

      const bomComps = [
        // BOM-WIP032-V001 (per 1000L bulk)
        ["BOM-WIP032-V001", "RAW-001", "Base Oil SN 150 (Group I)", "Litre", 840.00, 0.50, "V001 Tela SN150"],
        ["BOM-WIP032-V001", "RAW-002", "Base Oil SN 500 (Group I)", "Litre", 145.00, 0.50, "V001 Tela SN500"],
        ["BOM-WIP032-V001", "RAW-063", "TL 712 = TPG 0704 Pour Point Depressant", "Kg", 0.50, 0.00, "V002 Additive"],
        ["BOM-WIP032-V001", "RAW-068", "TL 917 = TPG 1142 Anti-Foam Additive", "Litre", 2.00, 0.00, "V003 Additive"],
        ["BOM-WIP032-V001", "RAW-092", "TL 922 Hitec 523F Hydraulic Additive", "Litre", 12.50, 0.00, "V003 Hitec 523F"],
        // BOM-WIP032-V002 (per 1000L bulk using PTT 150N)
        ["BOM-WIP032-V002", "RAW-003", "Base Oil 150N (PTT Hydrotreated)", "Litre", 860.00, 0.50, "V002 PTT 150N"],
        ["BOM-WIP032-V002", "RAW-002", "Base Oil SN 500 (Group I)", "Litre", 125.00, 0.50, "V001 SN500"],
        ["BOM-WIP032-V002", "RAW-092", "TL 922 Hitec 523F Hydraulic Additive", "Litre", 15.00, 0.00, "V003 Hitec 523F"],
        // BOM-WIP1540-V001 (per 1000L bulk)
        ["BOM-WIP1540-V001", "RAW-001", "Base Oil SN 150 (Group I)", "Litre", 520.00, 0.50, "V001 SN150"],
        ["BOM-WIP1540-V001", "RAW-002", "Base Oil SN 500 (Group I)", "Litre", 380.00, 0.50, "V001 SN500"],
        ["BOM-WIP1540-V001", "RAW-095", "Hitec 11100 Diesel Engine Additive", "Litre", 100.00, 0.00, "V003 Hitec 11100"],
        // BOM-LUBE032-18L (per 100 Pails = 1800L WIP + 100 Pails)
        ["BOM-LUBE032-18L", "WIP-032", "Teldraulic ISO VG 32 Bulk Blend", "Litre", 1800.00, 0.50, "Bulk from Blending"],
        ["BOM-LUBE032-18L", "PAC-018", "18L Steel/Plastic Pail + Lid", "Pcs", 100.00, 1.00, "V004 Packaging"],
        // BOM-LUBE1540-4L (per 100 Cartons = 1600L WIP + 400 Bottles + 100 Cartons)
        ["BOM-LUBE1540-4L", "WIP-1540", "Tela Diesel SAE 15W-40 CI-4 Bulk Blend", "Litre", 1600.00, 0.50, "Bulk from Blending"],
        ["BOM-LUBE1540-4L", "PAC-004", "HDPE Jerrycan 4L + Cap + Tela Label", "Pcs", 400.00, 1.00, "V004 Packaging"],
        ["BOM-LUBE1540-4L", "CTN-004", "Carton Box 4L x 4 Bottles (Telalube)", "Carton", 100.00, 0.50, "V004 Carton"]
      ];
      for (const bc of bomComps) {
        await client.query(
          `INSERT INTO bom_components (bom_no, component_code, description, unit, qty_required, wastage_pct, supplier_raw_note)
           VALUES ($1,$2,$3,$4,$5,$6,$7)`,
          bc
        );
      }
    }
  } finally {
    client.release();
  }
}

module.exports = {
  pool,
  initDB,
  ROLE_DEFINITIONS,
};
