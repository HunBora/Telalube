const express = require("express");
const cors = require("cors");
const path = require("path");
require("dotenv").config();

const { pool, initDB, ROLE_DEFINITIONS } = require("./db");

const app = express();
const port = process.env.PORT || 3000;

app.use(cors());
app.use(express.json({ limit: "10mb" }));
app.use(express.static(path.join(__dirname)));

// Helper: safe numeric conversion
const num = (v, fallback = 0) => {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : fallback;
};

// Helper: auto-generate sequential document number
async function generateDocNo(client, table, col, prefix) {
  const ym = new Date().toISOString().slice(2, 7).replace("-", "");
  const likePattern = `${prefix}-${ym}-%`;
  const res = await client.query(
    `SELECT ${col} FROM ${table} WHERE ${col} LIKE $1 ORDER BY ${col} DESC LIMIT 1`,
    [likePattern]
  );
  let seq = 1;
  if (res.rows.length > 0) {
    const parts = res.rows[0][col].split("-");
    const lastSeq = parseInt(parts[parts.length - 1], 10);
    if (Number.isFinite(lastSeq)) seq = lastSeq + 1;
  }
  return `${prefix}-${ym}-${String(seq).padStart(3, "0")}`;
}

/**
 * Atomic stock adjustment helper inside a transaction.
 * Updates stock_balances and writes an immutable stock_ledger row.
 */
async function adjustStock(client, {
  txType,
  docNo,
  docDate,
  itemCode,
  locationCode,
  qtyChange,
  unitCost = 0,
  batchNo = null,
  supplierCode = null,
  actor = "system",
  notes = "",
  allowNegative = false,
}) {
  const itemCheck = await client.query("SELECT code, category, default_cost FROM items WHERE code = $1", [itemCode]);
  if (itemCheck.rows.length === 0) {
    throw new Error(`Item code '${itemCode}' does not exist in Master Setup.`);
  }
  const locCheck = await client.query("SELECT code, type FROM locations WHERE code = $1", [locationCode]);
  if (locCheck.rows.length === 0) {
    throw new Error(`Location '${locationCode}' does not exist.`);
  }

  const balRes = await client.query(
    "SELECT id, qty, avg_cost FROM stock_balances WHERE item_code = $1 AND location_code = $2 FOR UPDATE",
    [itemCode, locationCode]
  );

  let currentQty = 0;
  let currentAvgCost = num(itemCheck.rows[0].default_cost, 0);
  if (balRes.rows.length > 0) {
    currentQty = num(balRes.rows[0].qty, 0);
    currentAvgCost = num(balRes.rows[0].avg_cost, currentAvgCost);
  }

  const newQty = Number((currentQty + qtyChange).toFixed(4));
  if (!allowNegative && newQty < -0.0001) {
    throw new Error(`Insufficient stock for ${itemCode} at ${locationCode}. Available: ${currentQty.toFixed(2)}, Required: ${Math.abs(qtyChange).toFixed(2)}`);
  }

  // Weighted average cost on inbound positive stock
  let newAvgCost = currentAvgCost;
  const effectiveUnitCost = num(unitCost, currentAvgCost);
  if (qtyChange > 0 && effectiveUnitCost > 0) {
    const totalVal = Math.max(0, currentQty) * currentAvgCost + qtyChange * effectiveUnitCost;
    const totalQty = Math.max(0, currentQty) + qtyChange;
    newAvgCost = totalQty > 0 ? Number((totalVal / totalQty).toFixed(4)) : effectiveUnitCost;
  }

  if (balRes.rows.length > 0) {
    await client.query(
      "UPDATE stock_balances SET qty = $1, avg_cost = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $3",
      [newQty, newAvgCost, balRes.rows[0].id]
    );
  } else {
    await client.query(
      "INSERT INTO stock_balances (item_code, location_code, qty, avg_cost) VALUES ($1, $2, $3, $4)",
      [itemCode, locationCode, newQty, newAvgCost]
    );
  }

  await client.query(
    `INSERT INTO stock_ledger (tx_type, doc_no, doc_date, item_code, location_code, qty_change, unit_cost, balance_after, batch_no, supplier_code, actor_username, notes)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
    [txType, docNo, docDate, itemCode, locationCode, qtyChange, effectiveUnitCost, newQty, batchNo, supplierCode, actor, notes]
  );

  return newQty;
}

/**
 * Deduct component stock from preferred location, or across factory warehouses (WH1, WH-RAW, WH-PAC)
 * so lubricants blending can pull Base Oil from WH-RAW, Packaging from WH-PAC, and WIP from WH1 seamlessly.
 */
async function deductFactoryComponent(client, {
  txType,
  docNo,
  docDate,
  itemCode,
  preferredLocation,
  qtyNeeded,
  batchNo,
  actor,
  notes,
}) {
  if (qtyNeeded <= 0) return;

  const balRes = await client.query(
    `SELECT sb.location_code, sb.qty, sb.avg_cost, l.type
     FROM stock_balances sb
     JOIN locations l ON l.code = sb.location_code
     WHERE sb.item_code = $1 AND l.type = 'WAREHOUSE' AND sb.qty > 0
     ORDER BY CASE WHEN sb.location_code = $2 THEN 0 ELSE 1 END, sb.qty DESC`,
    [itemCode, preferredLocation]
  );

  const totalAvailable = balRes.rows.reduce((sum, r) => sum + num(r.qty), 0);
  if (totalAvailable + 0.0001 < qtyNeeded) {
    throw new Error(`Insufficient factory stock for component ${itemCode}. Available across warehouses: ${totalAvailable.toFixed(2)}, Required: ${qtyNeeded.toFixed(2)}`);
  }

  let remaining = qtyNeeded;
  for (const row of balRes.rows) {
    if (remaining <= 0.0001) break;
    const take = Math.min(remaining, num(row.qty));
    await adjustStock(client, {
      txType,
      docNo,
      docDate,
      itemCode,
      locationCode: row.location_code,
      qtyChange: -Number(take.toFixed(4)),
      unitCost: num(row.avg_cost),
      batchNo,
      actor,
      notes,
    });
    remaining = Number((remaining - take).toFixed(4));
  }
}

// ==================== HEALTH & INIT ====================
let dbReady = false;
let dbInitPromise = null;

function ensureDbReady() {
  if (dbReady) return Promise.resolve();
  if (!dbInitPromise) {
    dbInitPromise = initDB()
      .then(() => {
        dbReady = true;
      })
      .catch((err) => {
        dbInitPromise = null;
        throw err;
      });
  }
  return dbInitPromise;
}

if (require.main === module) {
  ensureDbReady().catch((err) => console.error("DB Init Failed:", err.message));
}

app.use("/api", async (req, res, next) => {
  try {
    await ensureDbReady();
    next();
  } catch (err) {
    res.status(503).json({ error: err.message });
  }
});

app.get("/api/health", async (req, res) => {
  try {
    const r = await pool.query("SELECT NOW() AS time, current_database() AS db");
    res.json({ status: "OK", db: r.rows[0].db, time: r.rows[0].time, system: "Telalube Factory ERP & QMS" });
  } catch (err) {
    res.status(500).json({ status: "ERROR", error: err.message });
  }
});

// ==================== AUTH & USERS & ORG STRUCTURE ====================
app.post("/api/auth/login", async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) return res.status(400).json({ error: "Username and password required" });
  try {
    const r = await pool.query(
      "SELECT id, username, full_name, role, department, active FROM users WHERE LOWER(username) = LOWER($1) AND password = $2",
      [username.trim(), password]
    );
    if (r.rows.length === 0) return res.status(401).json({ error: "Invalid username or password" });
    const user = r.rows[0];
    if (!user.active) return res.status(403).json({ error: "Account is inactive" });
    const roleDef = ROLE_DEFINITIONS.find((rd) => rd.code === user.role) || ROLE_DEFINITIONS[5];
    res.json({ ...user, permissions: roleDef.permissions, role_title: roleDef.title });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/auth/register", async (req, res) => {
  const { username, password, full_name } = req.body;
  if (!username || !password) return res.status(400).json({ error: "Missing fields" });
  try {
    const r = await pool.query(
      "INSERT INTO users (username, password, full_name, role, department) VALUES ($1, $2, $3, 'WAREHOUSE_MANAGER', 'Warehouse & Logistics') RETURNING id, username, full_name, role, department, active",
      [username.trim(), password, full_name || username.trim()]
    );
    res.status(201).json(r.rows[0]);
  } catch (err) {
    if (err.code === "23505") return res.status(409).json({ error: "Username already exists" });
    res.status(500).json({ error: err.message });
  }
});

app.get("/api/users", async (req, res) => {
  try {
    const r = await pool.query("SELECT id, username, password, full_name, role, department, active, created_at FROM users ORDER BY id ASC");
    res.json(r.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/users", async (req, res) => {
  const { username, password, full_name, role, department } = req.body;
  if (!username || !password || !role) return res.status(400).json({ error: "Missing fields" });
  const roleDef = ROLE_DEFINITIONS.find((rd) => rd.code === role);
  try {
    const r = await pool.query(
      "INSERT INTO users (username, password, full_name, role, department) VALUES ($1, $2, $3, $4, $5) RETURNING id, username, full_name, role, department, active",
      [username.trim(), password, full_name || username.trim(), role, department || (roleDef ? roleDef.department : "Factory")]
    );
    res.status(201).json(r.rows[0]);
  } catch (err) {
    if (err.code === "23505") return res.status(409).json({ error: "Username already exists" });
    res.status(500).json({ error: err.message });
  }
});

app.put("/api/users/:id", async (req, res) => {
  const { id } = req.params;
  const { username, password, full_name, role, department, active } = req.body;
  try {
    const r = await pool.query(
      `UPDATE users SET
        username = COALESCE($1, username),
        password = COALESCE($2, password),
        full_name = COALESCE($3, full_name),
        role = COALESCE($4, role),
        department = COALESCE($5, department),
        active = COALESCE($6, active)
       WHERE id = $7 RETURNING id, username, full_name, role, department, active`,
      [username, password, full_name, role, department, active, id]
    );
    if (r.rows.length === 0) return res.status(404).json({ error: "User not found" });
    res.json(r.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete("/api/users/:id", async (req, res) => {
  try {
    await pool.query("DELETE FROM users WHERE id = $1", [req.params.id]);
    res.json({ deleted: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get("/api/org-structure", async (req, res) => {
  try {
    const usersRes = await pool.query("SELECT id, username, full_name, role, department, active FROM users ORDER BY id ASC");
    const pendingPurchases = await pool.query("SELECT COUNT(*) FROM purchase_orders WHERE qa_status = 'PENDING_QA'");
    const pendingAssemblies = await pool.query("SELECT COUNT(*) FROM assemblies WHERE status IN ('PENDING_QA', 'QA_PASSED') AND qma_verified_by IS NULL");
    const ncStock = await pool.query("SELECT COALESCE(SUM(qty),0) AS qty FROM stock_balances sb JOIN locations l ON l.code = sb.location_code WHERE l.type = 'QUARANTINE' OR sb.item_code LIKE 'NC%'");
    res.json({
      roles: ROLE_DEFINITIONS,
      users: usersRes.rows,
      queues: {
        pending_purchase_qa: parseInt(pendingPurchases.rows[0].count, 10),
        pending_assembly_qa_qma: parseInt(pendingAssemblies.rows[0].count, 10),
        nc_quarantine_qty: num(ncStock.rows[0].qty, 0),
      },
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==================== LOCATIONS & STATIONS ====================
app.get("/api/locations", async (req, res) => {
  try {
    const { type } = req.query;
    const q = type ? "SELECT * FROM locations WHERE type = $1 ORDER BY code ASC" : "SELECT * FROM locations ORDER BY type, code ASC";
    const r = await pool.query(q, type ? [type] : []);
    res.json(r.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/locations", async (req, res) => {
  const { code, name, type = "STATION", province = "", address = "" } = req.body;
  if (!code || !name) return res.status(400).json({ error: "Location code and name are required" });
  try {
    const r = await pool.query(
      `INSERT INTO locations (code, name, type, province, address)
       VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name, type = EXCLUDED.type, province = EXCLUDED.province, address = EXCLUDED.address
       RETURNING *`,
      [code.trim().toUpperCase(), name.trim(), type, province, address]
    );
    res.status(201).json(r.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==================== MASTER ITEMS / CODES SETUP ====================
app.get("/api/items", async (req, res) => {
  try {
    const { category, q } = req.query;
    let sql = `
      SELECT i.*,
        COALESCE((SELECT SUM(sb.qty) FROM stock_balances sb WHERE sb.item_code = i.code), 0) AS total_stock,
        COALESCE((SELECT json_agg(json_build_object('location_code', sb.location_code, 'qty', sb.qty, 'avg_cost', sb.avg_cost))
                  FROM stock_balances sb WHERE sb.item_code = i.code AND sb.qty <> 0), '[]'::json) AS stock_by_location,
        COALESCE((SELECT json_agg(json_build_object('uom_name', u.uom_name, 'conversion_factor', u.conversion_factor, 'is_stocking_unit', u.is_stocking_unit))
                  FROM item_uoms u WHERE u.item_code = i.code), '[]'::json) AS uoms
      FROM items i
      WHERE 1=1
    `;
    const params = [];
    if (category && category !== "ALL") {
      params.push(category);
      sql += ` AND i.category = $${params.length}`;
    }
    if (q) {
      params.push(`%${q}%`);
      sql += ` AND (i.code ILIKE $${params.length} OR i.description ILIKE $${params.length})`;
    }
    sql += " ORDER BY i.category, i.code ASC";
    const r = await pool.query(sql, params);
    res.json(r.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/items", async (req, res) => {
  const {
    code,
    category = "OTHER",
    sub_code = "",
    description,
    stock_unit = "Litre",
    volume_density = 1,
    alternate_item = "",
    min_stock = 0,
    default_cost = 0,
    default_price = 0,
    primary_supplier_code = null,
    inactive = false,
    uoms = [],
  } = req.body;

  if (!code || !description) return res.status(400).json({ error: "Item code and description are required" });

  const cleanCode = code.trim().toUpperCase();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const r = await client.query(
      `INSERT INTO items (code, category, sub_code, description, stock_unit, volume_density, alternate_item, min_stock, default_cost, default_price, primary_supplier_code, inactive)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
       ON CONFLICT (code) DO UPDATE SET
         category = EXCLUDED.category,
         sub_code = EXCLUDED.sub_code,
         description = EXCLUDED.description,
         stock_unit = EXCLUDED.stock_unit,
         volume_density = EXCLUDED.volume_density,
         alternate_item = EXCLUDED.alternate_item,
         min_stock = EXCLUDED.min_stock,
         default_cost = EXCLUDED.default_cost,
         default_price = EXCLUDED.default_price,
         primary_supplier_code = EXCLUDED.primary_supplier_code,
         inactive = EXCLUDED.inactive
       RETURNING *`,
      [cleanCode, category, sub_code, description.trim(), stock_unit, num(volume_density, 1), alternate_item, num(min_stock, 0), num(default_cost, 0), num(default_price, 0), primary_supplier_code || null, !!inactive]
    );

    // Sync legacy products table as well
    await client.query(
      "INSERT INTO products (code, description) VALUES ($1, $2) ON CONFLICT (code) DO UPDATE SET description = EXCLUDED.description",
      [cleanCode, description.trim()]
    );

    // Ensure stocking unit UOM exists
    await client.query(
      `INSERT INTO item_uoms (item_code, uom_name, conversion_factor, is_stocking_unit)
       VALUES ($1, $2, 1, TRUE)
       ON CONFLICT (item_code, uom_name) DO UPDATE SET is_stocking_unit = TRUE`,
      [cleanCode, stock_unit]
    );

    if (Array.isArray(uoms)) {
      for (const u of uoms) {
        if (!u.uom_name) continue;
        await client.query(
          `INSERT INTO item_uoms (item_code, uom_name, conversion_factor, is_stocking_unit)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (item_code, uom_name) DO UPDATE SET conversion_factor = EXCLUDED.conversion_factor, is_stocking_unit = EXCLUDED.is_stocking_unit`,
          [cleanCode, u.uom_name, num(u.conversion_factor, 1), !!u.is_stocking_unit]
        );
      }
    }

    await client.query("COMMIT");
    res.status(201).json(r.rows[0]);
  } catch (err) {
    await client.query("ROLLBACK");
    res.status(500).json({ error: err.message });
  } finally {
    client.release();
  }
});

app.delete("/api/items/:code", async (req, res) => {
  try {
    const bal = await pool.query("SELECT COALESCE(SUM(ABS(qty)), 0) AS qty FROM stock_balances WHERE item_code = $1", [req.params.code]);
    if (num(bal.rows[0].qty) > 0) {
      return res.status(400).json({ error: "Cannot delete item with active stock balance. Mark inactive instead." });
    }
    await pool.query("DELETE FROM items WHERE code = $1", [req.params.code]);
    res.json({ deleted: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Backward compatible /api/products endpoints
app.get("/api/products", async (req, res) => {
  try {
    const r = await pool.query("SELECT id, code, category, description, stock_unit, created_at AS date_added FROM items ORDER BY created_at DESC");
    res.json(r.rows);
  } catch (err) {
    res.status(500).json({ error: "Failed to fetch products" });
  }
});

app.post("/api/products", async (req, res) => {
  const { code, description, category } = req.body;
  if (!code || !description) return res.status(400).json({ error: "Missing fields" });
  const upper = code.trim().toUpperCase();
  const inferredCat = category || (upper.startsWith("RAW") ? "RAW" : upper.startsWith("LUBE") ? "LUBE" : upper.startsWith("PAC") ? "PAC" : upper.startsWith("CTN") ? "CTN" : upper.startsWith("NC") ? "NC" : upper.startsWith("WIP") ? "WIP" : "OTHER");
  try {
    const r = await pool.query(
      "INSERT INTO items (code, category, description) VALUES ($1, $2, $3) ON CONFLICT (code) DO UPDATE SET description = EXCLUDED.description RETURNING *",
      [upper, inferredCat, description.trim()]
    );
    res.status(201).json(r.rows[0]);
  } catch (err) {
    res.status(500).json({ error: "Failed to save product" });
  }
});

// ==================== SUPPLIERS & SUPPLIER RAW MATERIALS ====================
app.get("/api/suppliers", async (req, res) => {
  try {
    const r = await pool.query(`
      SELECT s.*,
        COALESCE((SELECT json_agg(json_build_object(
          'id', sr.id,
          'item_code', sr.item_code,
          'description', i.description,
          'category', i.category,
          'supplier_raw_grade', sr.supplier_raw_grade,
          'unit', sr.unit,
          'unit_cost', sr.unit_cost,
          'lead_time_days', sr.lead_time_days,
          'qa_approved', sr.qa_approved
        ) ORDER BY sr.item_code)
        FROM supplier_raw_items sr
        LEFT JOIN items i ON i.code = sr.item_code
        WHERE sr.supplier_code = s.code), '[]'::json) AS raw_items
      FROM suppliers s
      ORDER BY s.code ASC
    `);
    res.json(r.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/suppliers", async (req, res) => {
  const { code, name, short_name = "", group_code = "Local", vat_tin = "", address = "", phone = "", qa_status = "APPROVED", comments = "", raw_items = [] } = req.body;
  if (!code || !name) return res.status(400).json({ error: "Supplier code and name are required" });
  const cleanCode = code.trim().toUpperCase();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const r = await client.query(
      `INSERT INTO suppliers (code, name, short_name, group_code, vat_tin, address, phone, qa_status, comments)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       ON CONFLICT (code) DO UPDATE SET
         name = EXCLUDED.name, short_name = EXCLUDED.short_name, group_code = EXCLUDED.group_code,
         vat_tin = EXCLUDED.vat_tin, address = EXCLUDED.address, phone = EXCLUDED.phone,
         qa_status = EXCLUDED.qa_status, comments = EXCLUDED.comments
       RETURNING *`,
      [cleanCode, name.trim(), short_name, group_code, vat_tin, address, phone, qa_status, comments]
    );

    if (Array.isArray(raw_items)) {
      await client.query("DELETE FROM supplier_raw_items WHERE supplier_code = $1", [cleanCode]);
      for (const ri of raw_items) {
        if (!ri.item_code) continue;
        await client.query(
          `INSERT INTO supplier_raw_items (supplier_code, item_code, supplier_raw_grade, unit, unit_cost, lead_time_days, qa_approved)
           VALUES ($1,$2,$3,$4,$5,$6,$7)
           ON CONFLICT (supplier_code, item_code) DO UPDATE SET
             supplier_raw_grade = EXCLUDED.supplier_raw_grade, unit = EXCLUDED.unit, unit_cost = EXCLUDED.unit_cost, qa_approved = EXCLUDED.qa_approved`,
          [cleanCode, ri.item_code.trim().toUpperCase(), ri.supplier_raw_grade || "", ri.unit || "Litre", num(ri.unit_cost), parseInt(ri.lead_time_days || 7, 10), ri.qa_approved !== false]
        );
      }
    }

    await client.query("COMMIT");
    res.status(201).json(r.rows[0]);
  } catch (err) {
    await client.query("ROLLBACK");
    res.status(500).json({ error: err.message });
  } finally {
    client.release();
  }
});

// ==================== CUSTOMERS ====================
app.get("/api/customers", async (req, res) => {
  try {
    const r = await pool.query("SELECT * FROM customers ORDER BY code ASC");
    res.json(r.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/customers", async (req, res) => {
  const { code, name, group_code = "CORP", vat_tin = "", address = "", phone = "" } = req.body;
  if (!code || !name) return res.status(400).json({ error: "Customer code and name required" });
  try {
    const r = await pool.query(
      `INSERT INTO customers (code, name, group_code, vat_tin, address, phone)
       VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name, group_code = EXCLUDED.group_code, vat_tin = EXCLUDED.vat_tin, address = EXCLUDED.address, phone = EXCLUDED.phone
       RETURNING *`,
      [code.trim().toUpperCase(), name.trim(), group_code, vat_tin, address, phone]
    );
    res.status(201).json(r.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==================== PURCHASES (PO RECEIPT + SUPPLIER RAW + QA) ====================
app.get("/api/purchases", async (req, res) => {
  try {
    const r = await pool.query(`
      SELECT po.*, s.name AS supplier_name,
        COALESCE((SELECT json_agg(pi.*) FROM purchase_items pi WHERE pi.doc_no = po.doc_no), '[]'::json) AS items
      FROM purchase_orders po
      LEFT JOIN suppliers s ON s.code = po.supplier_code
      ORDER BY po.created_at DESC
    `);
    res.json(r.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/purchases", async (req, res) => {
  const {
    doc_no,
    supplier_code,
    bill_no = "",
    bill_date,
    entry_date,
    year_period = "",
    location_code = "WH-RAW",
    description = "",
    qa_status = "APPROVED",
    actor = "wh_mgr",
    items = [],
  } = req.body;

  if (!supplier_code || !Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: "Supplier and at least one purchase item are required" });
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const finalDocNo = doc_no && doc_no.trim() && !doc_no.includes("NEW")
      ? doc_no.trim().toUpperCase()
      : await generateDocNo(client, "purchase_orders", "doc_no", "PO");

    const exists = await client.query("SELECT doc_no FROM purchase_orders WHERE doc_no = $1", [finalDocNo]);
    if (exists.rows.length > 0) {
      throw new Error(`Purchase document '${finalDocNo}' already exists.`);
    }

    const totalAmount = items.reduce((sum, it) => sum + num(it.rc_qty) * num(it.unit_cost), 0);
    const eDate = entry_date || new Date().toISOString().slice(0, 10);
    const bDate = bill_date || eDate;

    await client.query(
      `INSERT INTO purchase_orders (doc_no, supplier_code, bill_no, bill_date, entry_date, year_period, location_code, description, total_amount, qa_status, qa_checked_by, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
      [finalDocNo, supplier_code, bill_no, bDate, eDate, year_period || eDate.slice(0, 7), location_code, description, totalAmount.toFixed(2), qa_status, qa_status === "APPROVED" ? actor : null, actor]
    );

    for (const it of items) {
      const rcQty = num(it.rc_qty);
      const billQty = num(it.bill_qty, rcQty);
      const unitCost = num(it.unit_cost);
      const tCost = Number((rcQty * unitCost).toFixed(2));
      const qaResult = it.qa_result === "NC" ? "NC" : "PASS";
      const batchNo = it.batch_no || `LOT-${finalDocNo}`;

      await client.query(
        `INSERT INTO purchase_items (doc_no, item_code, description, unit, bill_qty, rc_qty, unit_cost, total_cost, batch_no, qa_result)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [finalDocNo, it.item_code, it.description || it.item_code, it.unit || "Litre", billQty, rcQty, unitCost, tCost, batchNo, qaResult]
      );

      // Update supplier raw catalog cost automatically
      await client.query(
        `INSERT INTO supplier_raw_items (supplier_code, item_code, unit, unit_cost)
         VALUES ($1,$2,$3,$4)
         ON CONFLICT (supplier_code, item_code) DO UPDATE SET unit_cost = EXCLUDED.unit_cost`,
        [supplier_code, it.item_code, it.unit || "Litre", unitCost]
      );

      if (qa_status === "APPROVED" && rcQty > 0) {
        const targetLoc = qaResult === "NC" ? "WH-NC" : location_code;
        await adjustStock(client, {
          txType: qaResult === "NC" ? "PURCHASE_NC" : "PURCHASE",
          docNo: finalDocNo,
          docDate: eDate,
          itemCode: it.item_code,
          locationCode: targetLoc,
          qtyChange: rcQty,
          unitCost,
          batchNo,
          supplierCode: supplier_code,
          actor,
          notes: qaResult === "NC" ? `QA Reject -> Quarantine (${description})` : `PO Receipt from ${supplier_code}`,
        });
      }
    }

    await client.query("COMMIT");
    res.status(201).json({ doc_no: finalDocNo, total_amount: totalAmount, qa_status });
  } catch (err) {
    await client.query("ROLLBACK");
    res.status(400).json({ error: err.message });
  } finally {
    client.release();
  }
});

app.post("/api/purchases/:docNo/qa", async (req, res) => {
  const { docNo } = req.params;
  const { decision = "APPROVED", qa_notes = "", actor = "qa_lab" } = req.body;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const poRes = await client.query("SELECT * FROM purchase_orders WHERE doc_no = $1 FOR UPDATE", [docNo]);
    if (poRes.rows.length === 0) throw new Error("Purchase Order not found");
    const po = poRes.rows[0];
    if (po.qa_status === "APPROVED") throw new Error("Purchase Order already QA approved and stocked");

    const itemsRes = await client.query("SELECT * FROM purchase_items WHERE doc_no = $1", [docNo]);
    for (const it of itemsRes.rows) {
      const targetLoc = decision === "REJECTED_NC" ? "WH-NC" : po.location_code;
      if (num(it.rc_qty) > 0) {
        await adjustStock(client, {
          txType: decision === "REJECTED_NC" ? "PURCHASE_NC" : "PURCHASE",
          docNo,
          docDate: po.entry_date,
          itemCode: it.item_code,
          locationCode: targetLoc,
          qtyChange: num(it.rc_qty),
          unitCost: num(it.unit_cost),
          batchNo: it.batch_no,
          supplierCode: po.supplier_code,
          actor,
          notes: `QA ${decision}: ${qa_notes}`,
        });
      }
    }

    await client.query(
      "UPDATE purchase_orders SET qa_status = $1, qa_checked_by = $2, qa_notes = $3 WHERE doc_no = $4",
      [decision, actor, qa_notes, docNo]
    );
    await client.query("COMMIT");
    res.json({ doc_no: docNo, qa_status: decision });
  } catch (err) {
    await client.query("ROLLBACK");
    res.status(400).json({ error: err.message });
  } finally {
    client.release();
  }
});

// ==================== FORMULAS / BOMS PER SUPPLIER RAW ====================
app.get("/api/boms", async (req, res) => {
  try {
    const r = await pool.query(`
      SELECT b.*, i.description AS master_description, s.name AS supplier_name,
        COALESCE((SELECT json_agg(bc.* ORDER BY bc.id) FROM bom_components bc WHERE bc.bom_no = b.bom_no), '[]'::json) AS components
      FROM boms b
      LEFT JOIN items i ON i.code = b.master_item_code
      LEFT JOIN suppliers s ON s.code = b.supplier_code
      ORDER BY b.master_item_code, b.bom_no
    `);
    res.json(r.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/boms", async (req, res) => {
  const {
    bom_no,
    master_item_code,
    supplier_code = null,
    description,
    build_qty = 1000,
    build_unit = "Litre",
    fixed_cost = 0,
    variable_cost = 0,
    qma_approved = true,
    approved_by = "qma_lead",
    components = [],
  } = req.body;

  if (!bom_no || !master_item_code || !description || !Array.isArray(components) || components.length === 0) {
    return res.status(400).json({ error: "BOM No, Master Item, Description, and Components are required" });
  }

  const cleanBom = bom_no.trim().toUpperCase();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      `INSERT INTO boms (bom_no, master_item_code, supplier_code, description, build_qty, build_unit, fixed_cost, variable_cost, qma_approved, approved_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       ON CONFLICT (bom_no) DO UPDATE SET
         master_item_code = EXCLUDED.master_item_code,
         supplier_code = EXCLUDED.supplier_code,
         description = EXCLUDED.description,
         build_qty = EXCLUDED.build_qty,
         build_unit = EXCLUDED.build_unit,
         fixed_cost = EXCLUDED.fixed_cost,
         variable_cost = EXCLUDED.variable_cost,
         qma_approved = EXCLUDED.qma_approved,
         approved_by = EXCLUDED.approved_by`,
      [cleanBom, master_item_code, supplier_code || null, description, num(build_qty, 1000), build_unit, num(fixed_cost), num(variable_cost), !!qma_approved, approved_by]
    );

    await client.query("DELETE FROM bom_components WHERE bom_no = $1", [cleanBom]);
    for (const c of components) {
      if (!c.component_code) continue;
      await client.query(
        `INSERT INTO bom_components (bom_no, component_code, description, unit, qty_required, wastage_pct, supplier_raw_note)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [cleanBom, c.component_code, c.description || c.component_code, c.unit || "Litre", num(c.qty_required), num(c.wastage_pct), c.supplier_raw_note || ""]
      );
    }

    await client.query("COMMIT");
    res.status(201).json({ bom_no: cleanBom });
  } catch (err) {
    await client.query("ROLLBACK");
    res.status(400).json({ error: err.message });
  } finally {
    client.release();
  }
});

// ==================== PRODUCTION / ASSEMBLY BLENDING ====================
app.get("/api/assemblies", async (req, res) => {
  try {
    const r = await pool.query(`
      SELECT a.*, i.description AS master_description, s.name AS supplier_name,
        COALESCE((SELECT json_agg(ai.* ORDER BY ai.id) FROM assembly_items ai WHERE ai.entry_no = a.entry_no), '[]'::json) AS items
      FROM assemblies a
      LEFT JOIN items i ON i.code = a.master_item_code
      LEFT JOIN suppliers s ON s.code = a.supplier_code
      ORDER BY a.created_at DESC
    `);
    res.json(r.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/assemblies", async (req, res) => {
  const {
    entry_no,
    reference = "",
    description = "",
    entry_date,
    year_period = "",
    master_item_code,
    bom_no = null,
    supplier_code = null,
    location_code = "WH1",
    build_qty,
    conversion = 1,
    output_qty,
    status = "QA_PASSED", // QA_PASSED (immediate stock output), PENDING_QA (hold for QA), QA_NC (send output to WH-NC)
    actor = "prod_mgr",
    items = [],
  } = req.body;

  if (!master_item_code || !Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: "Master item and at least one component are required" });
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const finalEntryNo = entry_no && entry_no.trim() && !entry_no.includes("NEW")
      ? entry_no.trim().toUpperCase()
      : await generateDocNo(client, "assemblies", "entry_no", "ASM");

    const exists = await client.query("SELECT entry_no FROM assemblies WHERE entry_no = $1", [finalEntryNo]);
    if (exists.rows.length > 0) throw new Error(`Assembly entry '${finalEntryNo}' already exists.`);

    const eDate = entry_date || new Date().toISOString().slice(0, 10);
    const bQty = num(build_qty, 1);
    const conv = num(conversion, 1);
    const outQty = num(output_qty, bQty * conv);
    const batchNo = `BATCH-${finalEntryNo}`;

    let totalRawUsed = 0;
    let totalWastage = 0;
    for (const it of items) {
      totalRawUsed += num(it.qty_used);
      totalWastage += num(it.wastage);
    }

    await client.query(
      `INSERT INTO assemblies (entry_no, reference, description, entry_date, year_period, master_item_code, bom_no, supplier_code, location_code, build_qty, conversion, output_qty, total_raw_used, total_wastage, batch_no, status, qa_checked_by, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
      [finalEntryNo, reference, description, eDate, year_period || eDate.slice(0, 7), master_item_code, bom_no || null, supplier_code || null, location_code, bQty, conv, outQty, totalRawUsed, totalWastage, batchNo, status, status === "QA_PASSED" ? actor : null, actor]
    );

    // Deduct each component (RAW, WIP, PAC, CTN) including wastage from factory warehouses
    let totalComponentCost = 0;
    for (const it of items) {
      const qtyUsed = num(it.qty_used);
      const wastage = num(it.wastage);
      const totalDeduct = Number((qtyUsed + wastage).toFixed(4));
      await client.query(
        `INSERT INTO assembly_items (entry_no, component_code, description, unit, qty_used, wastage)
         VALUES ($1,$2,$3,$4,$5,$6)`,
        [finalEntryNo, it.component_code, it.description || it.component_code, it.unit || "Litre", qtyUsed, wastage]
      );

      if (totalDeduct > 0) {
        const compInfo = await client.query("SELECT default_cost FROM items WHERE code = $1", [it.component_code]);
        const unitCost = compInfo.rows.length > 0 ? num(compInfo.rows[0].default_cost) : 0;
        totalComponentCost += totalDeduct * unitCost;
        await deductFactoryComponent(client, {
          txType: "ASSEMBLY_OUT",
          docNo: finalEntryNo,
          docDate: eDate,
          itemCode: it.component_code,
          preferredLocation: location_code,
          qtyNeeded: totalDeduct,
          batchNo,
          actor,
          notes: `Consumed for ${master_item_code} (${bom_no || "Custom Formula"})`,
        });
      }
    }

    // Credit finished LUBE / WIP output if QA_PASSED or QA_NC (quarantine)
    if (status === "QA_PASSED" || status === "QA_NC") {
      const unitOutputCost = outQty > 0 ? Number((totalComponentCost / outQty).toFixed(4)) : 0;
      const targetLoc = status === "QA_NC" ? "WH-NC" : location_code;
      await adjustStock(client, {
        txType: status === "QA_NC" ? "ASSEMBLY_NC" : "ASSEMBLY_IN",
        docNo: finalEntryNo,
        docDate: eDate,
        itemCode: master_item_code,
        locationCode: targetLoc,
        qtyChange: outQty,
        unitCost: unitOutputCost,
        batchNo,
        supplierCode: supplier_code,
        actor,
        notes: status === "QA_NC" ? `QA Failed Batch -> Quarantine (${description})` : `Produced via ${bom_no || "Formula"}`,
      });
    }

    await client.query("COMMIT");
    res.status(201).json({ entry_no: finalEntryNo, batch_no: batchNo, output_qty: outQty, status });
  } catch (err) {
    await client.query("ROLLBACK");
    res.status(400).json({ error: err.message });
  } finally {
    client.release();
  }
});

app.post("/api/assemblies/:entryNo/qa", async (req, res) => {
  const { entryNo } = req.params;
  const { action = "QA_PASSED", actor = "qa_lab" } = req.body; // QA_PASSED, QA_NC, QMA_VERIFY
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const aRes = await client.query("SELECT * FROM assemblies WHERE entry_no = $1 FOR UPDATE", [entryNo]);
    if (aRes.rows.length === 0) throw new Error("Assembly order not found");
    const asm = aRes.rows[0];

    if (action === "QMA_VERIFY") {
      await client.query("UPDATE assemblies SET qma_verified_by = $1 WHERE entry_no = $2", [actor, entryNo]);
      await client.query("COMMIT");
      return res.json({ entry_no: entryNo, qma_verified_by: actor });
    }

    if (asm.status !== "PENDING_QA") {
      throw new Error(`Assembly ${entryNo} is already in status ${asm.status}`);
    }

    const targetLoc = action === "QA_NC" ? "WH-NC" : asm.location_code;
    await adjustStock(client, {
      txType: action === "QA_NC" ? "ASSEMBLY_NC" : "ASSEMBLY_IN",
      docNo: entryNo,
      docDate: asm.entry_date,
      itemCode: asm.master_item_code,
      locationCode: targetLoc,
      qtyChange: num(asm.output_qty),
      batchNo: asm.batch_no,
      supplierCode: asm.supplier_code,
      actor,
      notes: `QA Batch Decision: ${action}`,
    });

    await client.query("UPDATE assemblies SET status = $1, qa_checked_by = $2 WHERE entry_no = $3", [action, actor, entryNo]);
    await client.query("COMMIT");
    res.json({ entry_no: entryNo, status: action });
  } catch (err) {
    await client.query("ROLLBACK");
    res.status(400).json({ error: err.message });
  } finally {
    client.release();
  }
});

// ==================== SHIPMENTS TO CUSTOMERS ====================
app.get("/api/shipments", async (req, res) => {
  try {
    const r = await pool.query(`
      SELECT sh.*, c.name AS customer_name,
        COALESCE((SELECT json_agg(si.*) FROM shipment_items si WHERE si.shipment_no = sh.shipment_no), '[]'::json) AS items
      FROM shipments sh
      LEFT JOIN customers c ON c.code = sh.customer_code
      ORDER BY sh.created_at DESC
    `);
    res.json(r.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/shipments", async (req, res) => {
  const {
    shipment_no,
    customer_code,
    location_code = "WH1",
    reference = "",
    entry_date,
    year_period = "",
    expire_date = null,
    invoice_qty = 0,
    actor = "wh_mgr",
    items = [],
  } = req.body;

  if (!customer_code || !Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: "Customer and at least one shipment item are required" });
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const locRes = await client.query("SELECT type FROM locations WHERE code = $1", [location_code]);
    if (locRes.rows.length > 0 && locRes.rows[0].type === "QUARANTINE") {
      throw new Error("QMS Block: Cannot ship products directly from NC Quarantine Warehouse.");
    }

    const finalNo = shipment_no && shipment_no.trim() && !shipment_no.includes("NEW")
      ? shipment_no.trim().toUpperCase()
      : await generateDocNo(client, "shipments", "shipment_no", "SHP");

    const exists = await client.query("SELECT shipment_no FROM shipments WHERE shipment_no = $1", [finalNo]);
    if (exists.rows.length > 0) throw new Error(`Shipment '${finalNo}' already exists.`);

    const eDate = entry_date || new Date().toISOString().slice(0, 10);
    const totalAmount = items.reduce((s, it) => s + num(it.qty) * num(it.price), 0);

    await client.query(
      `INSERT INTO shipments (shipment_no, customer_code, location_code, reference, entry_date, year_period, expire_date, invoice_qty, total_amount, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [finalNo, customer_code, location_code, reference, eDate, year_period || eDate.slice(0, 7), expire_date || null, num(invoice_qty), totalAmount.toFixed(2), actor]
    );

    for (const it of items) {
      if (it.item_code.toUpperCase().startsWith("NC")) {
        throw new Error(`QMS Block: Item '${it.item_code}' is Non-Conformance (NC) and cannot be shipped to customers.`);
      }
      const qty = num(it.qty);
      const price = num(it.price);
      const amount = Number((qty * price).toFixed(2));
      await client.query(
        `INSERT INTO shipment_items (shipment_no, item_code, description, unit, qty, price, amount, batch_no)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [finalNo, it.item_code, it.description || it.item_code, it.unit || "Pail", qty, price, amount, it.batch_no || null]
      );
      await adjustStock(client, {
        txType: "SHIPMENT",
        docNo: finalNo,
        docDate: eDate,
        itemCode: it.item_code,
        locationCode: location_code,
        qtyChange: -qty,
        unitCost: price,
        batchNo: it.batch_no || null,
        actor,
        notes: `Shipment to customer ${customer_code}`,
      });
    }

    await client.query("COMMIT");
    res.status(201).json({ shipment_no: finalNo, total_amount: totalAmount });
  } catch (err) {
    await client.query("ROLLBACK");
    res.status(400).json({ error: err.message });
  } finally {
    client.release();
  }
});

// ==================== DELIVERY TO STATION / I/C TRANSFERS ====================
app.get("/api/transfers", async (req, res) => {
  try {
    const r = await pool.query(`
      SELECT t.*, lf.name AS from_name, lt.name AS to_name, lt.type AS to_type,
        COALESCE((SELECT json_agg(ti.*) FROM transfer_items ti WHERE ti.doc_no = t.doc_no), '[]'::json) AS items
      FROM transfers t
      LEFT JOIN locations lf ON lf.code = t.from_location
      LEFT JOIN locations lt ON lt.code = t.to_location
      ORDER BY t.created_at DESC
    `);
    res.json(r.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/transfers", async (req, res) => {
  const {
    doc_no,
    reference = "",
    doc_date,
    year_period = "",
    invoice_qty = 0,
    from_location = "WH1",
    to_location,
    description = "",
    actor = "wh_mgr",
    items = [],
  } = req.body;

  if (!from_location || !to_location || from_location === to_location || !Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: "Valid From Location, different To Destination/Station, and items are required" });
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const destRes = await client.query("SELECT type FROM locations WHERE code = $1", [to_location]);
    if (destRes.rows.length === 0) throw new Error(`Destination '${to_location}' not found`);
    const deliveryMode = destRes.rows[0].type === "STATION" ? "STATION_DELIVERY" : "INTERNAL_TRANSFER";

    const finalNo = doc_no && doc_no.trim() && !doc_no.includes("NEW")
      ? doc_no.trim().toUpperCase()
      : await generateDocNo(client, "transfers", "doc_no", deliveryMode === "STATION_DELIVERY" ? "DLV" : "TRN");

    const exists = await client.query("SELECT doc_no FROM transfers WHERE doc_no = $1", [finalNo]);
    if (exists.rows.length > 0) throw new Error(`Transfer/Delivery '${finalNo}' already exists.`);

    const dDate = doc_date || new Date().toISOString().slice(0, 10);

    await client.query(
      `INSERT INTO transfers (doc_no, reference, doc_date, year_period, invoice_qty, from_location, to_location, description, delivery_mode, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [finalNo, reference, dDate, year_period || dDate.slice(0, 7), num(invoice_qty), from_location, to_location, description, deliveryMode, actor]
    );

    for (const it of items) {
      if (it.item_code.toUpperCase().startsWith("NC") && destRes.rows[0].type === "STATION") {
        throw new Error(`QMS Block: Cannot deliver NC item '${it.item_code}' to Tela Station.`);
      }
      const qty = num(it.qty);
      const price = num(it.price);
      const amount = Number((qty * price).toFixed(2));
      await client.query(
        `INSERT INTO transfer_items (doc_no, item_code, description, unit, qty, price, amount)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [finalNo, it.item_code, it.description || it.item_code, it.unit || "Pail", qty, price, amount]
      );

      await adjustStock(client, {
        txType: "TRANSFER_OUT",
        docNo: finalNo,
        docDate: dDate,
        itemCode: it.item_code,
        locationCode: from_location,
        qtyChange: -qty,
        unitCost: price,
        actor,
        notes: `${deliveryMode} to ${to_location}`,
      });

      await adjustStock(client, {
        txType: "TRANSFER_IN",
        docNo: finalNo,
        docDate: dDate,
        itemCode: it.item_code,
        locationCode: to_location,
        qtyChange: qty,
        unitCost: price,
        actor,
        notes: `${deliveryMode} from ${from_location}`,
      });
    }

    await client.query("COMMIT");
    res.status(201).json({ doc_no: finalNo, delivery_mode: deliveryMode });
  } catch (err) {
    await client.query("ROLLBACK");
    res.status(400).json({ error: err.message });
  } finally {
    client.release();
  }
});

// ==================== CREDIT NOTES / SALE RETURNS ====================
app.get("/api/credit-notes", async (req, res) => {
  try {
    const r = await pool.query(`
      SELECT cn.*, c.name AS customer_name,
        COALESCE((SELECT json_agg(ci.*) FROM credit_note_items ci WHERE ci.doc_no = cn.doc_no), '[]'::json) AS items
      FROM credit_notes cn
      LEFT JOIN customers c ON c.code = cn.customer_code
      ORDER BY cn.created_at DESC
    `);
    res.json(r.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/credit-notes", async (req, res) => {
  const {
    doc_no,
    customer_code,
    location_code = "WH1",
    credit_date,
    year_period = "",
    reference = "",
    doc_type = "Return",
    condition_status = "GOOD", // GOOD or NC_DAMAGED
    actor = "wh_mgr",
    items = [],
  } = req.body;

  if (!customer_code || !Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: "Customer and at least one return item are required" });
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const finalNo = doc_no && doc_no.trim() && !doc_no.includes("NEW")
      ? doc_no.trim().toUpperCase()
      : await generateDocNo(client, "credit_notes", "doc_no", "CRN");

    const exists = await client.query("SELECT doc_no FROM credit_notes WHERE doc_no = $1", [finalNo]);
    if (exists.rows.length > 0) throw new Error(`Credit Note '${finalNo}' already exists.`);

    const cDate = credit_date || new Date().toISOString().slice(0, 10);
    const totalAmount = items.reduce((s, it) => s + num(it.qty) * num(it.price), 0);

    await client.query(
      `INSERT INTO credit_notes (doc_no, customer_code, location_code, credit_date, year_period, reference, doc_type, condition_status, total_amount, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [finalNo, customer_code, location_code, cDate, year_period || cDate.slice(0, 7), reference, doc_type, condition_status, totalAmount.toFixed(2), actor]
    );

    const targetLoc = condition_status === "NC_DAMAGED" ? "WH-NC" : location_code;
    for (const it of items) {
      const qty = num(it.qty);
      const price = num(it.price);
      const amount = Number((qty * price).toFixed(2));
      await client.query(
        `INSERT INTO credit_note_items (doc_no, item_code, description, unit, qty, price, amount)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [finalNo, it.item_code, it.description || it.item_code, it.unit || "Pail", qty, price, amount]
      );
      await adjustStock(client, {
        txType: condition_status === "NC_DAMAGED" ? "CR_NOTE_NC" : "CR_NOTE_GOOD",
        docNo: finalNo,
        docDate: cDate,
        itemCode: it.item_code,
        locationCode: targetLoc,
        qtyChange: qty,
        unitCost: price,
        actor,
        notes: `${doc_type} (${condition_status}) from ${customer_code}`,
      });
    }

    await client.query("COMMIT");
    res.status(201).json({ doc_no: finalNo, total_amount: totalAmount, condition_status });
  } catch (err) {
    await client.query("ROLLBACK");
    res.status(400).json({ error: err.message });
  } finally {
    client.release();
  }
});

// ==================== INVENTORY ADJUSTMENTS ====================
app.get("/api/adjustments", async (req, res) => {
  try {
    const r = await pool.query(`
      SELECT a.*,
        COALESCE((SELECT json_agg(ai.*) FROM adjustment_items ai WHERE ai.adj_no = a.adj_no), '[]'::json) AS items
      FROM adjustments a
      ORDER BY a.created_at DESC
    `);
    res.json(r.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/adjustments", async (req, res) => {
  const {
    adj_no,
    adj_date,
    year_period = "",
    description = "",
    reference = "",
    actor = "wh_mgr",
    items = [],
  } = req.body;

  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: "At least one adjustment line is required" });
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const finalNo = adj_no && adj_no.trim() && !adj_no.includes("NEW")
      ? adj_no.trim().toUpperCase()
      : await generateDocNo(client, "adjustments", "adj_no", "ADJ");

    const exists = await client.query("SELECT adj_no FROM adjustments WHERE adj_no = $1", [finalNo]);
    if (exists.rows.length > 0) throw new Error(`Adjustment '${finalNo}' already exists.`);

    const aDate = adj_date || new Date().toISOString().slice(0, 10);

    await client.query(
      `INSERT INTO adjustments (adj_no, adj_date, year_period, description, reference, approved_by, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [finalNo, aDate, year_period || aDate.slice(0, 7), description, reference, actor, actor]
    );

    for (const it of items) {
      const qty = num(it.qty);
      const costAdj = num(it.cost_adj);
      const adjType = it.adj_type || "Quantity Decrease";
      const loc = it.location_code || "WH1";

      await client.query(
        `INSERT INTO adjustment_items (adj_no, item_code, description, adj_type, location_code, qty, cost_adj, unit)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [finalNo, it.item_code, it.description || it.item_code, adjType, loc, qty, costAdj, it.unit || "Litre"]
      );

      let signedQty = 0;
      if (adjType.includes("Quantity Increase") || adjType.includes("Both Increase")) signedQty = Math.abs(qty);
      else if (adjType.includes("Quantity Decrease") || adjType.includes("Both Decrease") || adjType.includes("NC Scrap")) signedQty = -Math.abs(qty);

      await adjustStock(client, {
        txType: "ADJUSTMENT",
        docNo: finalNo,
        docDate: aDate,
        itemCode: it.item_code,
        locationCode: loc,
        qtyChange: signedQty,
        unitCost: costAdj,
        actor,
        notes: `${adjType}: ${description}`,
      });
    }

    await client.query("COMMIT");
    res.status(201).json({ adj_no: finalNo });
  } catch (err) {
    await client.query("ROLLBACK");
    res.status(400).json({ error: err.message });
  } finally {
    client.release();
  }
});

// ==================== DASHBOARD & REPORTS ====================
app.get("/api/dashboard", async (req, res) => {
  try {
    const stockSummary = await pool.query(`
      SELECT
        COALESCE(SUM(sb.qty), 0) AS total_stock,
        COALESCE(SUM(CASE WHEN i.category = 'LUBE' AND l.type <> 'QUARANTINE' THEN sb.qty ELSE 0 END), 0) AS finished_lube,
        COALESCE(SUM(CASE WHEN i.category = 'RAW' AND l.type <> 'QUARANTINE' THEN sb.qty ELSE 0 END), 0) AS raw_material,
        COALESCE(SUM(CASE WHEN i.category IN ('PAC', 'CTN') AND l.type <> 'QUARANTINE' THEN sb.qty ELSE 0 END), 0) AS packaging_carton,
        COALESCE(SUM(CASE WHEN i.category = 'WIP' AND l.type <> 'QUARANTINE' THEN sb.qty ELSE 0 END), 0) AS wip_stock,
        COALESCE(SUM(CASE WHEN i.category = 'NC' OR l.type = 'QUARANTINE' THEN sb.qty ELSE 0 END), 0) AS nc_stock
      FROM stock_balances sb
      JOIN items i ON i.code = sb.item_code
      JOIN locations l ON l.code = sb.location_code
    `);

    const topDestinations = await pool.query(`
      SELECT l.name AS destination,
        COALESCE((
          SELECT SUM(si.qty)
          FROM shipment_items si
          JOIN shipments sh ON sh.shipment_no = si.shipment_no
          JOIN customers c ON c.code = sh.customer_code
          WHERE l.province IS NOT NULL AND l.province <> '' AND c.address ILIKE '%' || l.province || '%'
        ), 0) AS shipment_qty,
        COALESCE((
          SELECT SUM(ti.qty)
          FROM transfer_items ti
          JOIN transfers tr ON tr.doc_no = ti.doc_no
          WHERE tr.to_location = l.code
        ), 0) AS transfer_qty
      FROM locations l
      WHERE l.type = 'STATION'
      ORDER BY transfer_qty DESC, l.code ASC
      LIMIT 6
    `);

    const recentLedger = await pool.query(
      "SELECT * FROM stock_ledger ORDER BY id DESC LIMIT 15"
    );

    const lowStock = await pool.query(`
      SELECT i.code, i.category, i.description, i.stock_unit, i.min_stock,
        COALESCE(SUM(sb.qty), 0) AS current_qty
      FROM items i
      LEFT JOIN stock_balances sb ON sb.item_code = i.code
      WHERE i.inactive = FALSE AND i.min_stock > 0
      GROUP BY i.code, i.category, i.description, i.stock_unit, i.min_stock
      HAVING COALESCE(SUM(sb.qty), 0) <= i.min_stock
      ORDER BY i.category, i.code
    `);

    const activityCounts = await pool.query(`
      SELECT
        (SELECT COUNT(*) FROM purchase_orders) AS purchases,
        (SELECT COUNT(*) FROM assemblies) AS assemblies,
        (SELECT COUNT(*) FROM shipments) AS shipments,
        (SELECT COUNT(*) FROM transfers WHERE delivery_mode = 'STATION_DELIVERY') AS station_deliveries,
        (SELECT COUNT(*) FROM credit_notes) AS credit_notes,
        (SELECT COUNT(*) FROM adjustments) AS adjustments
    `);

    res.json({
      kpis: stockSummary.rows[0],
      destinations: topDestinations.rows,
      recent_ledger: recentLedger.rows,
      low_stock: lowStock.rows,
      counts: activityCounts.rows[0],
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get("/api/reports/:type", async (req, res) => {
  const { type } = req.params;
  const { fromDate, toDate, category } = req.query;
  try {
    if (type === "stock-balance") {
      let sql = `
        SELECT i.code, i.category, i.description, i.stock_unit, l.code AS location_code, l.name AS location_name, l.type AS location_type,
          COALESCE(sb.qty, 0) AS qty, COALESCE(sb.avg_cost, i.default_cost) AS avg_cost,
          ROUND(COALESCE(sb.qty, 0) * COALESCE(sb.avg_cost, i.default_cost), 2) AS stock_value
        FROM stock_balances sb
        JOIN items i ON i.code = sb.item_code
        JOIN locations l ON l.code = sb.location_code
        WHERE 1=1
      `;
      const params = [];
      if (category && category !== "ALL") {
        params.push(category);
        sql += ` AND i.category = $${params.length}`;
      }
      sql += " ORDER BY i.category, i.code, l.code";
      const r = await pool.query(sql, params);
      return res.json(r.rows);
    }

    if (type === "ledger") {
      let sql = "SELECT * FROM stock_ledger WHERE 1=1";
      const params = [];
      if (fromDate) {
        params.push(fromDate);
        sql += ` AND doc_date >= $${params.length}`;
      }
      if (toDate) {
        params.push(toDate);
        sql += ` AND doc_date <= $${params.length}`;
      }
      sql += " ORDER BY id DESC LIMIT 500";
      const r = await pool.query(sql, params);
      return res.json(r.rows);
    }

    if (type === "production") {
      const r = await pool.query(`
        SELECT a.entry_no, a.entry_date, a.master_item_code, i.description, a.bom_no, a.supplier_code,
          a.build_qty, a.output_qty, a.total_raw_used, a.total_wastage, a.batch_no, a.status, a.qa_checked_by, a.qma_verified_by
        FROM assemblies a
        LEFT JOIN items i ON i.code = a.master_item_code
        ORDER BY a.created_at DESC LIMIT 200
      `);
      return res.json(r.rows);
    }

    if (type === "station-delivery") {
      const r = await pool.query(`
        SELECT t.doc_no, t.doc_date, t.from_location, t.to_location, l.name AS station_name, t.delivery_mode,
          ti.item_code, ti.description, ti.unit, ti.qty, ti.amount
        FROM transfers t
        JOIN transfer_items ti ON ti.doc_no = t.doc_no
        LEFT JOIN locations l ON l.code = t.to_location
        ORDER BY t.created_at DESC LIMIT 200
      `);
      return res.json(r.rows);
    }

    if (type === "purchase-supplier") {
      const r = await pool.query(`
        SELECT po.doc_no, po.entry_date, po.supplier_code, s.name AS supplier_name, po.bill_no, po.qa_status,
          pi.item_code, pi.description, pi.unit, pi.bill_qty, pi.rc_qty, pi.unit_cost, pi.total_cost, pi.batch_no
        FROM purchase_orders po
        JOIN purchase_items pi ON pi.doc_no = po.doc_no
        LEFT JOIN suppliers s ON s.code = po.supplier_code
        ORDER BY po.created_at DESC LIMIT 200
      `);
      return res.json(r.rows);
    }

    if (type === "shipment-summary") {
      const r = await pool.query(`
        SELECT sh.shipment_no, sh.entry_date, sh.customer_code, c.name AS customer_name, sh.location_code,
          si.item_code, si.description, si.unit, si.qty, si.price, si.amount
        FROM shipments sh
        JOIN shipment_items si ON si.shipment_no = sh.shipment_no
        LEFT JOIN customers c ON c.code = sh.customer_code
        ORDER BY sh.created_at DESC LIMIT 200
      `);
      return res.json(r.rows);
    }

    res.status(400).json({ error: `Unknown report type: ${type}` });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==================== QMS SYSTEM CHECK & CODE AUDIT ====================
app.get("/api/qms/audits", async (req, res) => {
  try {
    const r = await pool.query("SELECT * FROM qms_audits ORDER BY id DESC LIMIT 20");
    res.json(r.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/qms/audit", async (req, res) => {
  const actor = (req.body && req.body.actor) || "qms_check";
  try {
    const checks = [];

    // Check 1: All required code categories present (RAW, LUBE, PAC, CTN, NC, WIP)
    const catRes = await pool.query("SELECT category, COUNT(*) AS cnt FROM items GROUP BY category");
    const cats = Object.fromEntries(catRes.rows.map((r) => [r.category, parseInt(r.cnt, 10)]));
    const reqCats = ["RAW", "LUBE", "PAC", "CTN", "NC", "WIP"];
    const missingCats = reqCats.filter((c) => !cats[c]);
    checks.push({
      id: "QMS-01",
      name: "Master Code Registry (RAW, LUBE, PAC, CTN, NC, WIP)",
      passed: missingCats.length === 0,
      detail: missingCats.length === 0 ? `All 6 core code groups configured (${JSON.stringify(cats)})` : `Missing categories: ${missingCats.join(", ")}`,
    });

    // Check 2: Stock Balance vs Immutable Ledger Reconciliation (Zero Discrepancy)
    const reconRes = await pool.query(`
      WITH ledger_sum AS (
        SELECT item_code, location_code, SUM(qty_change) AS net_qty
        FROM stock_ledger
        GROUP BY item_code, location_code
      )
      SELECT sb.item_code, sb.location_code, sb.qty AS bal_qty, COALESCE(ls.net_qty, 0) AS ledger_qty
      FROM stock_balances sb
      FULL OUTER JOIN ledger_sum ls ON ls.item_code = sb.item_code AND ls.location_code = sb.location_code
      WHERE ABS(COALESCE(sb.qty, 0) - COALESCE(ls.net_qty, 0)) > 0.01
    `);
    checks.push({
      id: "QMS-02",
      name: "Stock Balance vs Stock Ledger Reconciliation",
      passed: reconRes.rows.length === 0,
      detail: reconRes.rows.length === 0 ? "100% reconciled: zero discrepancy between stock_balances and stock_ledger." : `${reconRes.rows.length} mismatched balance(s) found.`,
    });

    // Check 3: Zero Negative Stock Violation
    const negRes = await pool.query("SELECT item_code, location_code, qty FROM stock_balances WHERE qty < -0.0001");
    checks.push({
      id: "QMS-03",
      name: "Zero Negative Inventory Policy",
      passed: negRes.rows.length === 0,
      detail: negRes.rows.length === 0 ? "No negative balances detected across any warehouse or station." : `${negRes.rows.length} negative balance(s) detected.`,
    });

    // Check 4: Supplier & Supplier Raw Mapping Integrity
    const supRawRes = await pool.query("SELECT COUNT(*) AS cnt FROM supplier_raw_items");
    const supCount = parseInt(supRawRes.rows[0].cnt, 10);
    checks.push({
      id: "QMS-04",
      name: "Supplier & Supplier-Raw Material Mapping",
      passed: supCount > 0,
      detail: `${supCount} supplier-to-raw material link(s) active in registry.`,
    });

    // Check 5: Formula (BOM) Integrity per Supplier Raw (no orphan components)
    const orphanBomRes = await pool.query(`
      SELECT bc.bom_no, bc.component_code
      FROM bom_components bc
      LEFT JOIN items i ON i.code = bc.component_code
      WHERE i.code IS NULL OR bc.qty_required <= 0
    `);
    const bomCountRes = await pool.query("SELECT COUNT(*) AS cnt FROM boms");
    checks.push({
      id: "QMS-05",
      name: "Production Formulas (BOM) & Component Integrity",
      passed: orphanBomRes.rows.length === 0 && parseInt(bomCountRes.rows[0].cnt, 10) > 0,
      detail: orphanBomRes.rows.length === 0 ? `${bomCountRes.rows[0].cnt} valid formulas verified with zero orphan components.` : `${orphanBomRes.rows.length} invalid BOM component(s).`,
    });

    // Check 6: NC Quarantine Isolation (no NC items shipped to Customers or Stations)
    const ncLeakRes = await pool.query(`
      SELECT sh.shipment_no, si.item_code FROM shipment_items si JOIN shipments sh ON sh.shipment_no = si.shipment_no
      WHERE si.item_code LIKE 'NC%' OR sh.location_code = 'WH-NC'
    `);
    checks.push({
      id: "QMS-06",
      name: "NC Quarantine Isolation & Shipment Gate",
      passed: ncLeakRes.rows.length === 0,
      detail: ncLeakRes.rows.length === 0 ? "Zero Non-Conformance (NC) items leaked to customer shipments." : `${ncLeakRes.rows.length} NC shipment violation(s)!`,
    });

    // Check 7: Tela Station & Warehouse Network Setup
    const locRes = await pool.query("SELECT type, COUNT(*) AS cnt FROM locations GROUP BY type");
    const locs = Object.fromEntries(locRes.rows.map((r) => [r.type, parseInt(r.cnt, 10)]));
    checks.push({
      id: "QMS-07",
      name: "Factory Warehouses, Quarantine & Tela Stations",
      passed: (locs.WAREHOUSE || 0) >= 1 && (locs.STATION || 0) >= 1 && (locs.QUARANTINE || 0) >= 1,
      detail: `Warehouses: ${locs.WAREHOUSE || 0}, Tela Stations: ${locs.STATION || 0}, Quarantine: ${locs.QUARANTINE || 0}.`,
    });

    // Check 8: Organizational Structure & RBAC Coverage (All 8 Roles Present)
    const userRoleRes = await pool.query("SELECT DISTINCT role FROM users WHERE active = TRUE");
    const activeRoles = userRoleRes.rows.map((r) => r.role);
    const requiredRoles = ROLE_DEFINITIONS.map((r) => r.code);
    const missingRoles = requiredRoles.filter((r) => !activeRoles.includes(r));
    checks.push({
      id: "QMS-08",
      name: "Factory Organization Structure & RBAC Roles",
      passed: missingRoles.length === 0,
      detail: missingRoles.length === 0 ? `All 8 org roles active: ${requiredRoles.join(", ")}` : `Missing active users for roles: ${missingRoles.join(", ")}`,
    });

    const passedChecks = checks.filter((c) => c.passed).length;
    const totalChecks = checks.length;
    const scorePct = Number(((passedChecks / totalChecks) * 100).toFixed(2));
    const auditCode = `QMS-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-${Math.floor(100 + Math.random() * 900)}`;

    const saved = await pool.query(
      `INSERT INTO qms_audits (audit_code, run_by, score_pct, passed_checks, total_checks, details)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      [auditCode, actor, scorePct, passedChecks, totalChecks, JSON.stringify(checks)]
    );

    res.json(saved.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

if (require.main === module) {
  app.listen(port, () => {
    console.log(`Telalube Factory System running at http://localhost:${port}`);
  });
}

module.exports = { app, pool, initDB };
