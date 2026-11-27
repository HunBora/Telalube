/**
 * Telalube Factory System - Shared Frontend API Client, RBAC, Navigation & Modals
 */
(function (global) {
  const API_BASE =
    window.location.protocol === "file:"
      ? "http://localhost:3000/api"
      : `${window.location.origin}/api`;

  const ROLE_META = {
    CEO: { label: "CEO", color: "#7c3aed", bg: "#f3e8ff", km: "អគ្គនាយកប្រតិបត្តិ" },
    FACTORY_MANAGER: { label: "Factory Manager", color: "#2563eb", bg: "#dbeafe", km: "ប្រធានរោងចក្រ" },
    PRODUCTION_MANAGER: { label: "Production Manager", color: "#ea580c", bg: "#ffedd5", km: "ប្រធានផលិតកម្ម" },
    QMA: { label: "QMA", color: "#0d9488", bg: "#ccfbf1", km: "គ្រប់គ្រងប្រព័ន្ធគុណភាព" },
    QA: { label: "QA Lab", color: "#059669", bg: "#d1fae5", km: "ត្រួតពិនិត្យគុណភាព" },
    WAREHOUSE_MANAGER: { label: "Warehouse Manager", color: "#4f46e5", bg: "#e0e7ff", km: "ប្រធានឃ្លាំង" },
    SOFTWARE_ENG: { label: "Software Eng", color: "#0f172a", bg: "#e2e8f0", km: "វិស្វករសូហ្វវែរ" },
    QMS_AUDITOR: { label: "QMS Check", color: "#b45309", bg: "#fef3c7", km: "ត្រួតពិនិត្យ QMS" },
  };

  const CATEGORY_META = {
    RAW: { label: "RAW - Raw Material", prefix: "RAW-", color: "#f97316", bg: "#ffedd5" },
    LUBE: { label: "LUBE - Finished Lube", prefix: "LUBE-", color: "#10b981", bg: "#d1fae5" },
    PAC: { label: "PAC - Packaging", prefix: "PAC-", color: "#3b82f6", bg: "#dbeafe" },
    CTN: { label: "CTN - Carton Box", prefix: "CTN-", color: "#6366f1", bg: "#e0e7ff" },
    WIP: { label: "WIP - Work In Progress", prefix: "WIP-", color: "#eab308", bg: "#fef9c3" },
    NC: { label: "NC - Non-Conformance", prefix: "NC-", color: "#ef4444", bg: "#fee2e2" },
    CHEM: { label: "CHEM - Lab Chemical", prefix: "CHEM-", color: "#14b8a6", bg: "#ccfbf1" },
    SEMI: { label: "SEMI - Semi Product", prefix: "SEMI-", color: "#8b5cf6", bg: "#ede9fe" },
    OTHER: { label: "OTHER - Other Code", prefix: "OTH-", color: "#64748b", bg: "#f1f5f9" },
  };

  async function api(path, options = {}) {
    const url = `${API_BASE}${path}`;
    const opts = {
      headers: { "Content-Type": "application/json", ...(options.headers || {}) },
      ...options,
    };
    const res = await fetch(url, opts);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Request failed (${res.status})`);
    }
    return data;
  }

  function showToast(title, message, icon = "check-circle", color = "#10b981", duration = 4000) {
    if (!document.getElementById("tl-toast-keyframes")) {
      const style = document.createElement("style");
      style.id = "tl-toast-keyframes";
      style.textContent = `
        @keyframes tlSlideIn { from { transform: translateX(120%); opacity: 0; } to { transform: translateX(0); opacity: 1; } }
        @keyframes tlSlideOut { from { transform: translateX(0); opacity: 1; } to { transform: translateX(120%); opacity: 0; } }
      `;
      document.head.appendChild(style);
    }
    const toast = document.createElement("div");
    toast.style.cssText = `
      position: fixed; bottom: 24px; right: 24px; background: ${color}; color: white;
      padding: 14px 20px; border-radius: 12px; z-index: 99999; display: flex;
      align-items: center; gap: 14px; max-width: 420px;
      box-shadow: 0 10px 25px rgba(0,0,0,0.18);
      animation: tlSlideIn 0.3s ease forwards;
      font-family: 'Inter', 'Kantumruy Pro', sans-serif;
    `;
    toast.innerHTML = `
      <div style="background: rgba(255,255,255,0.2); padding: 8px; border-radius: 50%; display: flex;">
        <i data-lucide="${icon}" style="width: 20px; height: 20px;"></i>
      </div>
      <div>
        <div style="font-weight: 700; font-size: 0.98rem;">${title}</div>
        <div style="font-size: 0.85rem; opacity: 0.95; margin-top: 2px;">${message}</div>
      </div>
    `;
    document.body.appendChild(toast);
    if (global.lucide) global.lucide.createIcons({ root: toast });
    setTimeout(() => {
      toast.style.animation = "tlSlideOut 0.25s ease forwards";
      setTimeout(() => toast.remove(), 250);
    }, duration);
  }

  function getCurrentUser() {
    try {
      return JSON.parse(localStorage.getItem("currentUser"));
    } catch {
      return null;
    }
  }

  function requireAuth() {
    const user = getCurrentUser();
    if (!user) {
      window.location.href = "login.html";
      return null;
    }
    return user;
  }

  function canAccess(permission) {
    const user = getCurrentUser();
    if (!user) return false;
    const perms = user.permissions || [];
    if (perms.includes("*")) return true;
    if (user.role === "CEO" || user.role === "SOFTWARE_ENG" || user.role === "admin") return true;
    return perms.includes(permission);
  }

  function initUserHeader() {
    const user = getCurrentUser();
    if (!user) return;
    const meta = ROLE_META[user.role] || { label: user.role, color: "#3b82f6", bg: "#dbeafe" };
    const uEl = document.getElementById("displayUsername");
    const rEl = document.getElementById("displayRole");
    const aEl = document.getElementById("avatarImg");
    if (uEl) uEl.textContent = user.full_name || user.username;
    if (rEl) {
      rEl.textContent = `${meta.label}${meta.km ? " (" + meta.km + ")" : ""}`;
      rEl.style.color = meta.color;
      rEl.style.fontWeight = "600";
    }
    if (aEl) aEl.src = `https://ui-avatars.com/api/?name=${encodeURIComponent(user.full_name || user.username)}&background=0f172a&color=fff`;

    const manageUsersBtn = document.getElementById("manageUsersBtn");
    if (manageUsersBtn) {
      manageUsersBtn.style.display =
        ["CEO", "FACTORY_MANAGER", "SOFTWARE_ENG", "admin"].includes(user.role) ? "flex" : "none";
    }
  }

  function wireSidebarNavigation(activePage) {
    const navItems = document.querySelector(".top-nav .nav-items");
    if (!navItems) return;

    const isEmbedded = window.self !== window.top || window.location.search.includes("popup=1");
    const navMap = [
      { id: "index.html", icon: "layout-dashboard", bg: "bg-blue", key: "dropdown_dashboard", label: "Dashboard" },
      { id: "purchase.html", icon: "shopping-cart", bg: "bg-green", key: "menu_purchase", label: "Purchase" },
      { id: "assembly.html", icon: "wrench", bg: "bg-red", key: "menu_assembly", label: "Production" },
      { id: "shipment.html", icon: "truck", bg: "bg-orange", key: "menu_shipment", label: "Shipment" },
      { id: "transfer.html", icon: "arrow-left-right", bg: "bg-indigo", key: "menu_transfer", label: "Station Dlv" },
      { id: "cr_note.html", icon: "file-text", bg: "bg-purple", key: "menu_cr_note", label: "Cr Note" },
      { id: "adjustment.html", icon: "sliders-horizontal", bg: "bg-teal", key: "menu_adjustment", label: "Adjustment" },
      { id: "qms.html", icon: "shield-check", bg: "bg-orange", key: "menu_qms", label: "QMS & Org" },
      { id: "#report", icon: "bar-chart-3", bg: "bg-teal", key: "menu_report", label: "Report" },
      { id: "#setup", icon: "settings", bg: "bg-gray", key: "menu_setup", label: "Code Setup" },
    ];

    navItems.innerHTML = navMap
      .map(
        (n) => `
      <button class="nav-btn ${activePage === n.id ? "active" : ""}" data-nav-target="${n.id}">
        <div class="icon-wrapper ${n.bg}"><i data-lucide="${n.icon}"></i></div>
        <span data-i18n="${n.key}">${n.label}</span>
      </button>`
      )
      .join("");

    navItems.querySelectorAll(".nav-btn").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.preventDefault();
        const target = btn.getAttribute("data-nav-target");
        if (target === "#report") {
          openReportModal();
        } else if (target === "#setup") {
          openSetupModal();
        } else if (target) {
          if (target === "index.html" && isEmbedded && window.parent) {
            window.location.href = target;
          } else {
            window.location.href = target;
          }
        }
      });
    });

    if (global.lucide) global.lucide.createIcons({ root: navItems });
  }

  // ==================== MASTER CODE SETUP MODAL (RAW, LUBE, PAC, CTN, NC, WIP, OTHER) ====================
  function ensureSetupModal() {
    if (document.getElementById("tlSetupModal")) return;
    const html = `
    <div id="tlSetupModal" class="modal-overlay" style="display:none; z-index:10050; align-items:center; justify-content:center;">
      <div class="modal-content glass-panel" style="width: 920px; max-width: 96vw; max-height: 92vh; padding: 0; overflow: hidden; display: flex; flex-direction: column; background: white;">
        <div class="modal-header" style="background: linear-gradient(135deg, #0f172a, #1e293b); padding: 14px 24px; margin: 0; display: flex; align-items: center; justify-content: space-between;">
          <div style="display:flex; align-items:center; gap:10px; color:white;">
            <i data-lucide="database" style="width:20px; height:20px; color:#facc15;"></i>
            <h2 style="margin:0; font-size:1.15rem; color:white;">Telalube Master Code Setup (RAW / LUBE / PAC / CTN / NC / WIP)</h2>
          </div>
          <button onclick="document.getElementById('tlSetupModal').style.display='none'" style="background:#ef4444; color:white; border:none; border-radius:6px; padding:4px 8px; cursor:pointer;"><i data-lucide="x" style="width:18px; height:18px;"></i></button>
        </div>

        <div style="padding: 18px 24px; overflow-y: auto; display: flex; flex-direction: column; gap: 16px;">
          <!-- Form -->
          <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 12px; background:#f8fafc; padding:16px; border-radius:12px; border:1px solid #e2e8f0;">
            <div>
              <label style="font-size:0.78rem; font-weight:700; color:#475569; display:block; margin-bottom:4px;">Code Type / Category</label>
              <select id="tl_item_category" class="form-control" style="width:100%; padding:8px; border:1px solid #cbd5e1; border-radius:6px;" onchange="Telalube.suggestItemPrefix()">
                <option value="RAW">RAW - Raw Material</option>
                <option value="LUBE">LUBE - Finished Lube</option>
                <option value="PAC">PAC - Packaging (Bottle/Pail/Drum)</option>
                <option value="CTN">CTN - Carton Box</option>
                <option value="WIP">WIP - Work In Progress (Bulk)</option>
                <option value="NC">NC - Non-Conformance</option>
                <option value="CHEM">CHEM - Chemical / Lab</option>
                <option value="SEMI">SEMI - Semi Product</option>
                <option value="OTHER">OTHER - Other Code</option>
              </select>
            </div>
            <div>
              <label style="font-size:0.78rem; font-weight:700; color:#475569; display:block; margin-bottom:4px;">Item Code *</label>
              <input id="tl_item_code" type="text" placeholder="e.g. RAW-010 / LUBE-010" style="width:100%; padding:8px; border:1px solid #cbd5e1; border-radius:6px; font-weight:700;">
            </div>
            <div style="grid-column: span 2;">
              <label style="font-size:0.78rem; font-weight:700; color:#475569; display:block; margin-bottom:4px;">Description *</label>
              <input id="tl_item_desc" type="text" placeholder="Product or material description" style="width:100%; padding:8px; border:1px solid #cbd5e1; border-radius:6px;">
            </div>
            <div>
              <label style="font-size:0.78rem; font-weight:700; color:#475569; display:block; margin-bottom:4px;">Stock Unit</label>
              <select id="tl_item_unit" style="width:100%; padding:8px; border:1px solid #cbd5e1; border-radius:6px;">
                <option>Litre</option><option>Kg</option><option>Pcs</option><option>Bottle</option><option>Pail</option><option>Drum</option><option>Carton</option>
              </select>
            </div>
            <div>
              <label style="font-size:0.78rem; font-weight:700; color:#475569; display:block; margin-bottom:4px;">Density / Vol Factor</label>
              <input id="tl_item_density" type="number" step="0.0001" value="1.0000" style="width:100%; padding:8px; border:1px solid #cbd5e1; border-radius:6px;">
            </div>
            <div>
              <label style="font-size:0.78rem; font-weight:700; color:#475569; display:block; margin-bottom:4px;">Default Cost ($)</label>
              <input id="tl_item_cost" type="number" step="0.01" value="0" style="width:100%; padding:8px; border:1px solid #cbd5e1; border-radius:6px;">
            </div>
            <div>
              <label style="font-size:0.78rem; font-weight:700; color:#475569; display:block; margin-bottom:4px;">Sale Price ($)</label>
              <input id="tl_item_price" type="number" step="0.01" value="0" style="width:100%; padding:8px; border:1px solid #cbd5e1; border-radius:6px;">
            </div>
            <div>
              <label style="font-size:0.78rem; font-weight:700; color:#475569; display:block; margin-bottom:4px;">Min Stock Alert</label>
              <input id="tl_item_min" type="number" step="1" value="0" style="width:100%; padding:8px; border:1px solid #cbd5e1; border-radius:6px;">
            </div>
            <div style="display:flex; align-items:flex-end; gap:8px;">
              <button type="button" onclick="Telalube.saveSetupItem()" style="flex:1; background:#2563eb; color:white; border:none; border-radius:8px; padding:9px 14px; font-weight:600; cursor:pointer;">Save Code</button>
              <button type="button" onclick="Telalube.clearSetupForm()" style="background:#e2e8f0; color:#334155; border:none; border-radius:8px; padding:9px 12px; font-weight:600; cursor:pointer;">New</button>
            </div>
          </div>

          <!-- Filter & List -->
          <div style="display:flex; gap:10px; flex-wrap:wrap; align-items:center;">
            <select id="tl_setup_filter_cat" onchange="Telalube.loadSetupItems()" style="padding:7px 12px; border:1px solid #cbd5e1; border-radius:8px; font-weight:600;">
              <option value="ALL">All Categories</option>
              <option value="RAW">RAW</option><option value="LUBE">LUBE</option><option value="PAC">PAC</option>
              <option value="CTN">CTN</option><option value="WIP">WIP</option><option value="NC">NC</option>
              <option value="CHEM">CHEM</option><option value="SEMI">SEMI</option><option value="OTHER">OTHER</option>
            </select>
            <input id="tl_setup_search" type="text" placeholder="Search code or description..." onkeyup="Telalube.loadSetupItems()" style="flex:1; min-width:200px; padding:7px 12px; border:1px solid #cbd5e1; border-radius:8px;">
          </div>

          <div style="border:1px solid #e2e8f0; border-radius:10px; overflow:auto; max-height:300px;">
            <table style="width:100%; border-collapse:collapse; font-size:0.86rem;">
              <thead style="background:#f1f5f9; position:sticky; top:0;">
                <tr>
                  <th style="padding:10px; text-align:left;">Code</th>
                  <th style="padding:10px; text-align:left;">Category</th>
                  <th style="padding:10px; text-align:left;">Description</th>
                  <th style="padding:10px; text-align:center;">Unit</th>
                  <th style="padding:10px; text-align:right;">Total Stock</th>
                  <th style="padding:10px; text-align:right;">Cost ($)</th>
                  <th style="padding:10px; text-align:center;">Action</th>
                </tr>
              </thead>
              <tbody id="tl_setup_tbody"></tbody>
            </table>
          </div>
        </div>
      </div>
    </div>`;
    document.body.insertAdjacentHTML("beforeend", html);
    if (global.lucide) global.lucide.createIcons({ root: document.getElementById("tlSetupModal") });
  }

  function suggestItemPrefix() {
    const cat = document.getElementById("tl_item_category")?.value || "RAW";
    const codeInput = document.getElementById("tl_item_code");
    if (codeInput && (!codeInput.value || Object.values(CATEGORY_META).some((m) => codeInput.value === m.prefix))) {
      codeInput.value = (CATEGORY_META[cat] || CATEGORY_META.OTHER).prefix;
    }
  }

  function clearSetupForm() {
    document.getElementById("tl_item_code").value = "";
    document.getElementById("tl_item_desc").value = "";
    document.getElementById("tl_item_density").value = "1.0000";
    document.getElementById("tl_item_cost").value = "0";
    document.getElementById("tl_item_price").value = "0";
    document.getElementById("tl_item_min").value = "0";
    suggestItemPrefix();
  }

  async function loadSetupItems() {
    const cat = document.getElementById("tl_setup_filter_cat")?.value || "ALL";
    const q = document.getElementById("tl_setup_search")?.value || "";
    const tbody = document.getElementById("tl_setup_tbody");
    if (!tbody) return;
    try {
      const items = await api(`/items?category=${encodeURIComponent(cat)}&q=${encodeURIComponent(q)}`);
      tbody.innerHTML = items.map((it) => {
        const meta = CATEGORY_META[it.category] || CATEGORY_META.OTHER;
        return `
          <tr style="border-bottom:1px solid #f1f5f9; cursor:pointer;" onclick='Telalube.fillSetupForm(${JSON.stringify(it).replace(/'/g, "&#39;")})'>
            <td style="padding:8px 10px; font-weight:700; color:#0f172a;">${it.code}</td>
            <td style="padding:8px 10px;"><span style="background:${meta.bg}; color:${meta.color}; padding:2px 8px; border-radius:12px; font-size:0.75rem; font-weight:700;">${it.category}</span></td>
            <td style="padding:8px 10px;">${it.description}</td>
            <td style="padding:8px 10px; text-align:center;">${it.stock_unit}</td>
            <td style="padding:8px 10px; text-align:right; font-weight:600;">${Number(it.total_stock || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
            <td style="padding:8px 10px; text-align:right;">$${Number(it.default_cost || 0).toFixed(2)}</td>
            <td style="padding:8px 10px; text-align:center;">
              <button type="button" onclick="event.stopPropagation(); Telalube.deleteSetupItem('${it.code}')" style="background:none; border:none; color:#ef4444; cursor:pointer;" title="Delete"><i data-lucide="trash-2" style="width:15px; height:15px;"></i></button>
            </td>
          </tr>`;
      }).join("");
      if (global.lucide) global.lucide.createIcons({ root: tbody });
    } catch (err) {
      tbody.innerHTML = `<tr><td colspan="7" style="padding:16px; color:#ef4444; text-align:center;">${err.message}</td></tr>`;
    }
  }

  function fillSetupForm(it) {
    document.getElementById("tl_item_category").value = it.category || "OTHER";
    document.getElementById("tl_item_code").value = it.code || "";
    document.getElementById("tl_item_desc").value = it.description || "";
    document.getElementById("tl_item_unit").value = it.stock_unit || "Litre";
    document.getElementById("tl_item_density").value = it.volume_density || "1.0000";
    document.getElementById("tl_item_cost").value = it.default_cost || "0";
    document.getElementById("tl_item_price").value = it.default_price || "0";
    document.getElementById("tl_item_min").value = it.min_stock || "0";
  }

  async function saveSetupItem() {
    const payload = {
      category: document.getElementById("tl_item_category").value,
      code: document.getElementById("tl_item_code").value.trim().toUpperCase(),
      description: document.getElementById("tl_item_desc").value.trim(),
      stock_unit: document.getElementById("tl_item_unit").value,
      volume_density: parseFloat(document.getElementById("tl_item_density").value) || 1,
      default_cost: parseFloat(document.getElementById("tl_item_cost").value) || 0,
      default_price: parseFloat(document.getElementById("tl_item_price").value) || 0,
      min_stock: parseFloat(document.getElementById("tl_item_min").value) || 0,
    };
    if (!payload.code || !payload.description) {
      return showToast("Validation", "Item Code and Description are required", "alert-triangle", "#f59e0b");
    }
    try {
      await api("/items", { method: "POST", body: JSON.stringify(payload) });
      showToast("Code Saved!", `${payload.code} (${payload.category}) saved to PostgreSQL.`);
      await loadSetupItems();
      document.dispatchEvent(new CustomEvent("telalube:items-updated"));
    } catch (err) {
      showToast("Error", err.message, "x-circle", "#ef4444");
    }
  }

  async function deleteSetupItem(code) {
    if (!confirm(`Delete code ${code}?`)) return;
    try {
      await api(`/items/${encodeURIComponent(code)}`, { method: "DELETE" });
      showToast("Deleted", `Code ${code} removed.`);
      await loadSetupItems();
    } catch (err) {
      showToast("Cannot Delete", err.message, "alert-circle", "#ef4444");
    }
  }

  function openSetupModal() {
    ensureSetupModal();
    document.getElementById("tlSetupModal").style.display = "flex";
    loadSetupItems();
  }

  // ==================== ITEM SEARCH PICKER MODAL ====================
  let itemPickerCallback = null;
  function ensureItemPickerModal() {
    if (document.getElementById("tlItemPickerModal")) return;
    const html = `
    <div id="tlItemPickerModal" class="modal-overlay" style="display:none; z-index:10060; align-items:center; justify-content:center;">
      <div class="modal-content glass-panel" style="width:760px; max-width:95vw; padding:0; background:white; overflow:hidden;">
        <div class="modal-header" style="background:#2563eb; padding:12px 20px; margin:0; display:flex; justify-content:space-between; align-items:center;">
          <h2 style="margin:0; color:white; font-size:1.1rem;">Select Master Item / Code</h2>
          <button onclick="document.getElementById('tlItemPickerModal').style.display='none'" style="background:#ef4444; color:white; border:none; border-radius:6px; padding:4px 8px; cursor:pointer;"><i data-lucide="x" style="width:16px; height:16px;"></i></button>
        </div>
        <div style="padding:18px;">
          <div style="display:flex; gap:10px; margin-bottom:12px;">
            <select id="tl_picker_cat" onchange="Telalube.refreshItemPicker()" style="padding:8px; border:1px solid #cbd5e1; border-radius:8px; font-weight:600;">
              <option value="ALL">All Codes</option>
              <option value="RAW">RAW</option><option value="LUBE">LUBE</option><option value="PAC">PAC</option>
              <option value="CTN">CTN</option><option value="WIP">WIP</option><option value="NC">NC</option>
              <option value="CHEM">CHEM</option>
            </select>
            <input id="tl_picker_search" type="text" placeholder="Search code or description..." onkeyup="Telalube.refreshItemPicker()" style="flex:1; padding:8px 12px; border:1px solid #cbd5e1; border-radius:8px;">
          </div>
          <div style="max-height:340px; overflow:auto; border:1px solid #e2e8f0; border-radius:8px;">
            <table style="width:100%; border-collapse:collapse; font-size:0.86rem;">
              <thead style="background:#f8fafc; position:sticky; top:0;">
                <tr>
                  <th style="padding:8px; text-align:left;">Code</th>
                  <th style="padding:8px; text-align:left;">Cat</th>
                  <th style="padding:8px; text-align:left;">Description</th>
                  <th style="padding:8px; text-align:center;">Unit</th>
                  <th style="padding:8px; text-align:right;">Stock</th>
                  <th style="padding:8px; text-align:center;">Select</th>
                </tr>
              </thead>
              <tbody id="tl_picker_tbody"></tbody>
            </table>
          </div>
        </div>
      </div>
    </div>`;
    document.body.insertAdjacentHTML("beforeend", html);
    if (global.lucide) global.lucide.createIcons({ root: document.getElementById("tlItemPickerModal") });
  }

  async function refreshItemPicker() {
    const cat = document.getElementById("tl_picker_cat").value;
    const q = document.getElementById("tl_picker_search").value;
    const tbody = document.getElementById("tl_picker_tbody");
    const items = await api(`/items?category=${encodeURIComponent(cat)}&q=${encodeURIComponent(q)}`);
    tbody.innerHTML = items.map((it) => `
      <tr style="border-bottom:1px solid #f1f5f9;">
        <td style="padding:8px; font-weight:700;">${it.code}</td>
        <td style="padding:8px;">${it.category}</td>
        <td style="padding:8px;">${it.description}</td>
        <td style="padding:8px; text-align:center;">${it.stock_unit}</td>
        <td style="padding:8px; text-align:right;">${Number(it.total_stock || 0).toFixed(2)}</td>
        <td style="padding:8px; text-align:center;">
          <button type="button" class="btn-primary" style="padding:4px 10px; font-size:0.8rem;" onclick='Telalube.choosePickedItem(${JSON.stringify(it).replace(/'/g, "&#39;")})'>Select</button>
        </td>
      </tr>
    `).join("");
  }

  function openItemPicker(callback, defaultCat = "ALL") {
    ensureItemPickerModal();
    itemPickerCallback = callback;
    document.getElementById("tl_picker_cat").value = defaultCat;
    document.getElementById("tl_picker_search").value = "";
    document.getElementById("tlItemPickerModal").style.display = "flex";
    refreshItemPicker();
  }

  function choosePickedItem(item) {
    document.getElementById("tlItemPickerModal").style.display = "none";
    if (typeof itemPickerCallback === "function") itemPickerCallback(item);
  }

  // ==================== LIVE REPORT MODAL ====================
  function ensureReportModal() {
    if (document.getElementById("tlReportModal")) return;
    const html = `
    <div id="tlReportModal" class="modal-overlay" style="display:none; z-index:10055; align-items:center; justify-content:center;">
      <div class="modal-content glass-panel" style="width:940px; max-width:96vw; max-height:92vh; padding:0; background:white; display:flex; flex-direction:column; overflow:hidden;">
        <div class="modal-header" style="background:#f97316; padding:12px 24px; margin:0; display:flex; justify-content:space-between; align-items:center;">
          <h2 style="margin:0; color:white; font-size:1.2rem;">Kampuchea Tela - Telalube Reports</h2>
          <button onclick="document.getElementById('tlReportModal').style.display='none'" style="background:rgba(0,0,0,0.2); color:white; border:none; border-radius:6px; padding:4px 8px; cursor:pointer;"><i data-lucide="x" style="width:18px; height:18px;"></i></button>
        </div>
        <div style="padding:18px 24px; display:flex; flex-direction:column; gap:14px; overflow-y:auto;">
          <div style="display:flex; gap:10px; flex-wrap:wrap; align-items:flex-end;">
            <div>
              <label style="font-size:0.78rem; font-weight:700; display:block;">Report Type</label>
              <select id="tl_rep_type" onchange="Telalube.loadReportPreview()" style="padding:8px 12px; border:1px solid #cbd5e1; border-radius:8px; font-weight:600;">
                <option value="stock-balance">Stock Balance by Code & Location</option>
                <option value="ledger">Stock Card / Immutable Ledger</option>
                <option value="purchase-supplier">Purchase by Supplier Raw</option>
                <option value="production">Production & Formula Wastage</option>
                <option value="station-delivery">Delivery to Tela Stations</option>
                <option value="shipment-summary">Shipment to Customers</option>
              </select>
            </div>
            <div>
              <label style="font-size:0.78rem; font-weight:700; display:block;">Code Category</label>
              <select id="tl_rep_cat" onchange="Telalube.loadReportPreview()" style="padding:8px 12px; border:1px solid #cbd5e1; border-radius:8px;">
                <option value="ALL">All Categories</option>
                <option value="RAW">RAW</option><option value="LUBE">LUBE</option><option value="PAC">PAC</option>
                <option value="CTN">CTN</option><option value="WIP">WIP</option><option value="NC">NC</option>
              </select>
            </div>
            <button type="button" onclick="Telalube.loadReportPreview()" style="background:#f97316; color:white; border:none; padding:9px 16px; border-radius:8px; font-weight:600; cursor:pointer;">Refresh</button>
            <button type="button" onclick="Telalube.exportReportCSV()" style="background:#0f172a; color:white; border:none; padding:9px 16px; border-radius:8px; font-weight:600; cursor:pointer;">Export CSV</button>
            <button type="button" onclick="window.print()" style="background:#2563eb; color:white; border:none; padding:9px 16px; border-radius:8px; font-weight:600; cursor:pointer;">Print</button>
          </div>
          <div id="tl_rep_table_wrap" style="border:1px solid #e2e8f0; border-radius:10px; overflow:auto; max-height:420px;"></div>
        </div>
      </div>
    </div>`;
    document.body.insertAdjacentHTML("beforeend", html);
    if (global.lucide) global.lucide.createIcons({ root: document.getElementById("tlReportModal") });
  }

  let lastReportRows = [];
  async function loadReportPreview() {
    const type = document.getElementById("tl_rep_type").value;
    const cat = document.getElementById("tl_rep_cat").value;
    const wrap = document.getElementById("tl_rep_table_wrap");
    wrap.innerHTML = `<div style="padding:20px; text-align:center; color:#64748b;">Loading...</div>`;
    try {
      const rows = await api(`/reports/${type}?category=${encodeURIComponent(cat)}`);
      lastReportRows = rows;
      if (!rows.length) {
        wrap.innerHTML = `<div style="padding:20px; text-align:center; color:#64748b;">No records found.</div>`;
        return;
      }
      const cols = Object.keys(rows[0]);
      wrap.innerHTML = `
        <table style="width:100%; border-collapse:collapse; font-size:0.82rem;">
          <thead style="background:#f1f5f9; position:sticky; top:0;">
            <tr>${cols.map((c) => `<th style="padding:8px 10px; text-align:left; border-bottom:1px solid #cbd5e1;">${c.toUpperCase()}</th>`).join("")}</tr>
          </thead>
          <tbody>
            ${rows.map((r) => `<tr style="border-bottom:1px solid #f1f5f9;">${cols.map((c) => `<td style="padding:7px 10px;">${r[c] ?? ""}</td>`).join("")}</tr>`).join("")}
          </tbody>
        </table>`;
    } catch (err) {
      wrap.innerHTML = `<div style="padding:20px; color:#ef4444;">${err.message}</div>`;
    }
  }

  function exportReportCSV() {
    if (!lastReportRows.length) return showToast("No Data", "Nothing to export", "info", "#64748b");
    const cols = Object.keys(lastReportRows[0]);
    const csv = [cols.join(","), ...lastReportRows.map((r) => cols.map((c) => `"${String(r[c] ?? "").replace(/"/g, '""')}"`).join(","))].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `telalube-${document.getElementById("tl_rep_type").value}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
  }

  function openReportModal() {
    ensureReportModal();
    document.getElementById("tlReportModal").style.display = "flex";
    loadReportPreview();
  }

  global.Telalube = {
    API_BASE,
    ROLE_META,
    CATEGORY_META,
    api,
    showToast,
    getCurrentUser,
    requireAuth,
    canAccess,
    initUserHeader,
    wireSidebarNavigation,
    openSetupModal,
    loadSetupItems,
    saveSetupItem,
    deleteSetupItem,
    fillSetupForm,
    clearSetupForm,
    suggestItemPrefix,
    openItemPicker,
    refreshItemPicker,
    choosePickedItem,
    openReportModal,
    loadReportPreview,
    exportReportCSV,
  };
})(window);
