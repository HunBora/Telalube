// Telalube Dashboard Live Controller
Telalube.wireSidebarNavigation("index.html");
Telalube.initUserHeader();
lucide.createIcons();

Chart.defaults.font.family = "'Inter', 'Kantumruy Pro', sans-serif";
Chart.defaults.color = "#64748b";

let destChart = null;
let catChart = null;

async function loadDashboard() {
  try {
    const data = await Telalube.api("/dashboard");
    const k = data.kpis || {};
    const fmt = (n) => Number(n || 0).toLocaleString("en-US", { maximumFractionDigits: 2 });

    document.getElementById("kpiTotalStock").textContent = fmt(k.total_stock);
    document.getElementById("kpiFinishLube").textContent = fmt(k.finished_lube);
    document.getElementById("kpiRawStock").textContent = fmt(k.raw_material);
    document.getElementById("kpiPacStock").textContent = fmt(k.packaging_carton);
    document.getElementById("kpiWipStock").textContent = fmt(k.wip_stock);
    document.getElementById("kpiNcStock").textContent = fmt(k.nc_stock);

    // Chart 1: Station Deliveries & Shipments
    const destLabels = (data.destinations || []).map((d) => d.destination.replace("Tela Station - ", ""));
    const shipVals = (data.destinations || []).map((d) => Number(d.shipment_qty || 0));
    const trnVals = (data.destinations || []).map((d) => Number(d.transfer_qty || 0));

    if (destChart) destChart.destroy();
    destChart = new Chart(document.getElementById("destinationsChart").getContext("2d"), {
      type: "bar",
      data: {
        labels: destLabels.length ? destLabels : ["Phnom Penh", "Siem Reap", "Battambang", "Sihanoukville", "Kampong Cham"],
        datasets: [
          { label: "Customer Shipment", data: shipVals.length ? shipVals : [0, 0, 0, 0, 0], backgroundColor: "#3b82f6", borderRadius: 4 },
          { label: "Station Delivery", data: trnVals.length ? trnVals : [0, 0, 0, 0, 0], backgroundColor: "#10b981", borderRadius: 4 },
        ],
      },
      options: { responsive: true, maintainAspectRatio: false, scales: { y: { beginAtZero: true } } },
    });

    // Chart 2: Stock Breakdown by Code Category
    if (catChart) catChart.destroy();
    catChart = new Chart(document.getElementById("categoryChart").getContext("2d"), {
      type: "doughnut",
      data: {
        labels: ["RAW Material", "Finished LUBE", "PAC & CTN", "WIP Bulk", "NC Quarantine"],
        datasets: [
          {
            data: [
              Number(k.raw_material || 0),
              Number(k.finished_lube || 0),
              Number(k.packaging_carton || 0),
              Number(k.wip_stock || 0),
              Number(k.nc_stock || 0),
            ],
            backgroundColor: ["#f97316", "#10b981", "#3b82f6", "#eab308", "#ef4444"],
          },
        ],
      },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: "right" } } },
    });

    // Recent Ledger
    const tbody = document.getElementById("recentLedgerBody");
    tbody.innerHTML = (data.recent_ledger || [])
      .map((l) => {
        const chg = Number(l.qty_change || 0);
        const color = chg >= 0 ? "#10b981" : "#ef4444";
        return `
          <tr style="border-bottom:1px solid #f1f5f9;">
            <td style="padding:7px 8px; font-weight:600;">${l.tx_type}</td>
            <td style="padding:7px 8px;">${l.doc_no}</td>
            <td style="padding:7px 8px; font-weight:700;">${l.item_code}</td>
            <td style="padding:7px 8px;">${l.location_code}</td>
            <td style="padding:7px 8px; text-align:right; font-weight:700; color:${color};">${chg >= 0 ? "+" : ""}${chg.toFixed(2)}</td>
          </tr>`;
      })
      .join("");

    // Low Stock Alerts
    const lowEl = document.getElementById("lowStockList");
    if (!data.low_stock || data.low_stock.length === 0) {
      lowEl.innerHTML = `<div style="padding:16px; color:#10b981; font-weight:600;">All RAW, PAC, CTN, and LUBE codes are above minimum stock levels.</div>`;
    } else {
      lowEl.innerHTML = data.low_stock
        .map(
          (it) => `
          <div style="display:flex; justify-content:space-between; padding:8px 10px; border-bottom:1px solid #f1f5f9; font-size:0.85rem;">
            <div><strong>${it.code}</strong> - ${it.description}</div>
            <div style="color:#ef4444; font-weight:700;">${Number(it.current_qty).toFixed(1)} / min ${Number(it.min_stock).toFixed(1)} ${it.stock_unit}</div>
          </div>`
        )
        .join("");
    }
  } catch (err) {
    Telalube.showToast("Dashboard Error", err.message, "alert-circle", "#ef4444");
  }
}

loadDashboard();
loadDashboardQms();
document.addEventListener("telalube:items-updated", loadDashboard);

async function loadDashboardQms() {
  try {
    const audits = await Telalube.api("/qms/audits");
    if (audits && audits.length > 0) renderDashboardQms(audits[0]);
    else await runDashboardQmsCheck();
  } catch (err) {
    console.warn("QMS load warning:", err.message);
  }
}

async function runDashboardQmsCheck() {
  try {
    const user = Telalube.getCurrentUser();
    const audit = await Telalube.api("/qms/audit", {
      method: "POST",
      body: JSON.stringify({ actor: user ? user.username : "qms_check" }),
    });
    renderDashboardQms(audit);
    Telalube.showToast("QMS Check Complete", `Score: ${audit.score_pct}% (${audit.passed_checks}/${audit.total_checks} passed)`);
  } catch (err) {
    Telalube.showToast("QMS Error", err.message, "x-circle", "#ef4444");
  }
}

function renderDashboardQms(audit) {
  const badge = document.getElementById("dashQmsBadge");
  const grid = document.getElementById("dashQmsGrid");
  if (!badge || !grid) return;

  const pct = Number(audit.score_pct || 0);
  badge.textContent = `${pct.toFixed(0)}% (${audit.passed_checks}/${audit.total_checks})`;
  badge.style.background = pct === 100 ? "#d1fae5" : "#fee2e2";
  badge.style.color = pct === 100 ? "#059669" : "#dc2626";

  const details = Array.isArray(audit.details) ? audit.details : [];
  grid.innerHTML = details
    .map(
      (c) => `
      <label class="qms-check-item ${c.passed ? "passed" : "failed"}" title="${String(c.detail || "").replace(/"/g, "&quot;")}">
        <input type="checkbox" ${c.passed ? "checked" : ""} onclick="return false;">
        <div style="min-width:0; flex:1;">
          <div style="font-size:0.82rem; font-weight:700; color:#0f172a; line-height:1.3;">${c.id}: ${c.name}</div>
          <div style="font-size:0.75rem; color:${c.passed ? "#047857" : "#b91c1c"}; font-weight:600; margin-top:2px;">${c.passed ? "PASS ✓" : "FAIL ✕"}</div>
        </div>
      </label>`
    )
    .join("");
}
