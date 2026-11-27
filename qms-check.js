/**
 * Telalube QMS Code & System Verification Suite
 * Exercises all 8 Org Roles, Setup Codes (RAW/LUBE/PAC/CTN/NC/WIP),
 * Supplier Raw, Purchase + QA, Formula/BOM Production, Station Delivery,
 * Customer Shipment + NC Block, Credit Note, Adjustment, Reports, and QMS Audit.
 */
const fs = require("fs");
const path = require("path");
const http = require("http");
const assert = require("assert");
const { app, pool, initDB } = require("./server");

async function req(baseUrl, method, urlPath, body = null) {
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

async function run() {
  console.log("=== TELALUBE QMS CHECK & CODE VERIFICATION ===");
  let passed = 0;
  let failed = 0;
  const check = (name, fn) =>
    Promise.resolve()
      .then(fn)
      .then(() => {
        passed++;
        console.log(`  [PASS] ${name}`);
      })
      .catch((err) => {
        failed++;
        console.error(`  [FAIL] ${name}: ${err.message}`);
      });

  // 1. Static file & reference verification
  await check("Static HTML & JS files present", () => {
    const required = [
      "index.html", "login.html", "users.html", "purchase.html",
      "assembly.html", "shipment.html", "transfer.html", "cr_note.html",
      "adjustment.html", "qms.html", "telalube-client.js", "lang.js", "style.css", "db.js", "server.js"
    ];
    for (const f of required) {
      assert(fs.existsSync(path.join(__dirname, f)), `Missing file: ${f}`);
    }
  });

  await initDB();

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  console.log(`Test server bound to ${baseUrl}`);

  const testSuffix = Date.now().toString().slice(-6);
  const T_RAW = `RAW-QT${testSuffix}`;
  const T_PAC = `PAC-QT${testSuffix}`;
  const T_CTN = `CTN-QT${testSuffix}`;
  const T_WIP = `WIP-QT${testSuffix}`;
  const T_LUBE = `LUBE-QT${testSuffix}`;
  const T_NC = `NC-QT${testSuffix}`;
  const T_SUP = `VQ${testSuffix}`;
  const T_BOM = `BOM-QT${testSuffix}`;
  const T_PO = `PO-QT${testSuffix}`;
  const T_ASM = `ASM-QT${testSuffix}`;
  const T_TRN = `DLV-QT${testSuffix}`;
  const T_SHP = `SHP-QT${testSuffix}`;
  const T_CRN = `CRN-QT${testSuffix}`;
  const T_ADJ = `ADJ-QT${testSuffix}`;

  try {
    // 2. Health check
    await check("API Health & DB connection", async () => {
      const r = await req(baseUrl, "GET", "/api/health");
      assert.strictEqual(r.status, 200);
      assert.strictEqual(r.data.status, "OK");
    });

    // 3. All 8 Org Structure Roles Auth Check
    await check("All 8 Organizational Roles login & RBAC matrix", async () => {
      const orgRoles = ["ceo", "factory_mgr", "prod_mgr", "qma_lead", "qa_lab", "wh_mgr", "dev_eng", "qms_check"];
      for (const u of orgRoles) {
        const r = await req(baseUrl, "POST", "/api/auth/login", { username: u, password: "1234" });
        assert.strictEqual(r.status, 200, `Login failed for ${u}`);
        assert(r.data.role, `Role missing for ${u}`);
      }
      const org = await req(baseUrl, "GET", "/api/org-structure");
      assert.strictEqual(org.status, 200);
      assert.strictEqual(org.data.roles.length, 8);
    });

    // 4. Master Codes Setup (RAW, PAC, CTN, WIP, LUBE, NC)
    await check("Master Code Setup (RAW, PAC, CTN, WIP, LUBE, NC)", async () => {
      const defs = [
        { code: T_RAW, category: "RAW", description: "QMS Test Base Oil", stock_unit: "Litre", default_cost: 1.5 },
        { code: T_PAC, category: "PAC", description: "QMS Test 4L Bottle", stock_unit: "Pcs", default_cost: 0.7 },
        { code: T_CTN, category: "CTN", description: "QMS Test 4Lx4 Carton", stock_unit: "Carton", default_cost: 0.6 },
        { code: T_WIP, category: "WIP", description: "QMS Test Bulk Blend", stock_unit: "Litre", default_cost: 2.0 },
        { code: T_LUBE, category: "LUBE", description: "QMS Test Finished Lube", stock_unit: "Carton", default_cost: 30, default_price: 50 },
        { code: T_NC, category: "NC", description: "QMS Test NC Quarantine", stock_unit: "Litre", default_cost: 0 },
      ];
      for (const d of defs) {
        const r = await req(baseUrl, "POST", "/api/items", d);
        assert.strictEqual(r.status, 201, `Failed creating ${d.code}: ${JSON.stringify(r.data)}`);
      }
    });

    // 5. Record Supplier & Supplier Raw Catalog
    await check("Record Supplier & Supplier Raw Material Catalog", async () => {
      const r = await req(baseUrl, "POST", "/api/suppliers", {
        code: T_SUP,
        name: "QMS Test Base Oil Supplier",
        group_code: "Local",
        qa_status: "APPROVED",
        raw_items: [{ item_code: T_RAW, supplier_raw_grade: "TEST-SN150", unit: "Litre", unit_cost: 1.5 }],
      });
      assert.strictEqual(r.status, 201);
    });

    // 6. Purchase PO Receipt + QA Lab Approval
    await check("Purchase PO Receipt (Hold -> QA Lab Approve -> Stock In)", async () => {
      const po = await req(baseUrl, "POST", "/api/purchases", {
        doc_no: T_PO,
        supplier_code: T_SUP,
        bill_no: `BILL-${testSuffix}`,
        location_code: "WH-RAW",
        qa_status: "PENDING_QA",
        actor: "wh_mgr",
        items: [
          { item_code: T_RAW, description: "Test Base Oil", unit: "Litre", bill_qty: 1000, rc_qty: 1000, unit_cost: 1.5, qa_result: "PASS" },
          { item_code: T_PAC, description: "Test Bottle", unit: "Pcs", bill_qty: 200, rc_qty: 200, unit_cost: 0.7, qa_result: "PASS" },
          { item_code: T_CTN, description: "Test Carton", unit: "Carton", bill_qty: 50, rc_qty: 50, unit_cost: 0.6, qa_result: "PASS" },
        ],
      });
      assert.strictEqual(po.status, 201, JSON.stringify(po.data));

      const qa = await req(baseUrl, "POST", `/api/purchases/${T_PO}/qa`, {
        decision: "APPROVED",
        qa_notes: "COA Passed",
        actor: "qa_lab",
      });
      assert.strictEqual(qa.status, 200, JSON.stringify(qa.data));
      assert.strictEqual(qa.data.qa_status, "APPROVED");
    });

    // 7. Formula (BOM) per Supplier Raw + Production Blending + QMA Verify
    await check("Formula (BOM) per Supplier Raw & Production Blending", async () => {
      const bom = await req(baseUrl, "POST", "/api/boms", {
        bom_no: T_BOM,
        master_item_code: T_LUBE,
        supplier_code: T_SUP,
        description: "Test Formula 15W-40 per Supplier Raw",
        build_qty: 10,
        build_unit: "Carton",
        components: [
          { component_code: T_RAW, description: "Test Base Oil", unit: "Litre", qty_required: 160, wastage_pct: 0 },
          { component_code: T_PAC, description: "Test Bottle", unit: "Pcs", qty_required: 40, wastage_pct: 0 },
          { component_code: T_CTN, description: "Test Carton", unit: "Carton", qty_required: 10, wastage_pct: 0 },
        ],
      });
      assert.strictEqual(bom.status, 201, JSON.stringify(bom.data));

      const asm = await req(baseUrl, "POST", "/api/assemblies", {
        entry_no: T_ASM,
        master_item_code: T_LUBE,
        bom_no: T_BOM,
        supplier_code: T_SUP,
        location_code: "WH1",
        build_qty: 10,
        conversion: 1,
        output_qty: 10,
        status: "QA_PASSED",
        actor: "prod_mgr",
        items: [
          { component_code: T_RAW, description: "Test Base Oil", unit: "Litre", qty_used: 160, wastage: 0 },
          { component_code: T_PAC, description: "Test Bottle", unit: "Pcs", qty_used: 40, wastage: 0 },
          { component_code: T_CTN, description: "Test Carton", unit: "Carton", qty_used: 10, wastage: 0 },
        ],
      });
      assert.strictEqual(asm.status, 201, JSON.stringify(asm.data));

      const qma = await req(baseUrl, "POST", `/api/assemblies/${T_ASM}/qa`, { action: "QMA_VERIFY", actor: "qma_lead" });
      assert.strictEqual(qma.status, 200);
    });

    // 8. Delivery to Tela Station
    await check("Delivery to Tela Station (STN-PP01)", async () => {
      const trn = await req(baseUrl, "POST", "/api/transfers", {
        doc_no: T_TRN,
        from_location: "WH1",
        to_location: "STN-PP01",
        description: "Test Station Delivery",
        actor: "wh_mgr",
        items: [{ item_code: T_LUBE, description: "Test Lube", unit: "Carton", qty: 3, price: 50 }],
      });
      assert.strictEqual(trn.status, 201, JSON.stringify(trn.data));
      assert.strictEqual(trn.data.delivery_mode, "STATION_DELIVERY");
    });

    // 9. Shipment to Customer + QMS NC Block check
    await check("Shipment to Customer & QMS Block on NC items", async () => {
      const shp = await req(baseUrl, "POST", "/api/shipments", {
        shipment_no: T_SHP,
        customer_code: "C001",
        location_code: "WH1",
        actor: "wh_mgr",
        items: [{ item_code: T_LUBE, description: "Test Lube", unit: "Carton", qty: 4, price: 50 }],
      });
      assert.strictEqual(shp.status, 201, JSON.stringify(shp.data));

      // Verify QMS blocks NC item shipment
      const ncBlock = await req(baseUrl, "POST", "/api/shipments", {
        customer_code: "C001",
        location_code: "WH1",
        items: [{ item_code: T_NC, description: "NC Item", unit: "Litre", qty: 1, price: 10 }],
      });
      assert.strictEqual(ncBlock.status, 400);
      assert(ncBlock.data.error.includes("QMS Block"), "Expected QMS Block message");
    });

    // 10. Credit Note (NC Return -> WH-NC Quarantine) & Adjustment
    await check("Credit Note (NC Return -> WH-NC) & Stock Adjustment", async () => {
      const crn = await req(baseUrl, "POST", "/api/credit-notes", {
        doc_no: T_CRN,
        customer_code: "C001",
        location_code: "WH1",
        condition_status: "NC_DAMAGED",
        actor: "qa_lab",
        items: [{ item_code: T_LUBE, description: "Damaged Return", unit: "Carton", qty: 1, price: 50 }],
      });
      assert.strictEqual(crn.status, 201, JSON.stringify(crn.data));

      const adj = await req(baseUrl, "POST", "/api/adjustments", {
        adj_no: T_ADJ,
        description: "QMS Test Adjustment",
        actor: "wh_mgr",
        items: [{ item_code: T_LUBE, description: "Test Lube", adj_type: "Quantity Decrease", location_code: "WH1", qty: 1, cost_adj: 0, unit: "Carton" }],
      });
      assert.strictEqual(adj.status, 201, JSON.stringify(adj.data));
    });

    // 11. Dashboard & All Reports
    await check("Dashboard KPIs & All 6 Reports", async () => {
      const dash = await req(baseUrl, "GET", "/api/dashboard");
      assert.strictEqual(dash.status, 200);
      for (const rep of ["stock-balance", "ledger", "purchase-supplier", "production", "station-delivery", "shipment-summary"]) {
        const r = await req(baseUrl, "GET", `/api/reports/${rep}`);
        assert.strictEqual(r.status, 200, `Report ${rep} failed`);
      }
    });

    // 12. Live QMS Audit (100% Score Verification)
    await check("QMS System Audit achieves 100% pass (8/8 checks)", async () => {
      const r = await req(baseUrl, "POST", "/api/qms/audit", { actor: "qms_check" });
      assert.strictEqual(r.status, 200);
      assert.strictEqual(Number(r.data.score_pct), 100, `QMS score was ${r.data.score_pct}%: ${JSON.stringify(r.data.details)}`);
    });
  } finally {
    // Cleanup synthetic test artifacts so production Neon DB remains clean & reconciled
    await pool.query("DELETE FROM stock_ledger WHERE doc_no IN ($1,$2,$3,$4,$5,$6)", [T_PO, T_ASM, T_TRN, T_SHP, T_CRN, T_ADJ]);
    await pool.query("DELETE FROM stock_balances WHERE item_code IN ($1,$2,$3,$4,$5,$6)", [T_RAW, T_PAC, T_CTN, T_WIP, T_LUBE, T_NC]);
    await pool.query("DELETE FROM adjustments WHERE adj_no = $1", [T_ADJ]);
    await pool.query("DELETE FROM credit_notes WHERE doc_no = $1", [T_CRN]);
    await pool.query("DELETE FROM shipments WHERE shipment_no = $1", [T_SHP]);
    await pool.query("DELETE FROM transfers WHERE doc_no = $1", [T_TRN]);
    await pool.query("DELETE FROM assemblies WHERE entry_no = $1", [T_ASM]);
    await pool.query("DELETE FROM boms WHERE bom_no = $1", [T_BOM]);
    await pool.query("DELETE FROM purchase_orders WHERE doc_no = $1", [T_PO]);
    await pool.query("DELETE FROM supplier_raw_items WHERE supplier_code = $1", [T_SUP]);
    await pool.query("DELETE FROM suppliers WHERE code = $1", [T_SUP]);
    await pool.query("DELETE FROM items WHERE code IN ($1,$2,$3,$4,$5,$6)", [T_RAW, T_PAC, T_CTN, T_WIP, T_LUBE, T_NC]);
    await pool.query("DELETE FROM products WHERE code IN ($1,$2,$3,$4,$5,$6)", [T_RAW, T_PAC, T_CTN, T_WIP, T_LUBE, T_NC]);
    server.close();
    await pool.end();
  }

  console.log(`\n=== SUMMARY: ${passed} PASSED, ${failed} FAILED ===`);
  if (failed > 0) process.exit(1);
}

run().catch((err) => {
  console.error("Fatal QMS Check error:", err);
  process.exit(1);
});
