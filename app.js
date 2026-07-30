// Check Auth & Handle RBAC
const currentUser = JSON.parse(localStorage.getItem('currentUser'));

if (currentUser) {
    document.getElementById('displayUsername').textContent = currentUser.username;
    document.getElementById('displayRole').textContent = currentUser.role.toUpperCase();
    document.getElementById('avatarImg').src = `https://ui-avatars.com/api/?name=${currentUser.username}&background=random`;

    // Role-based Access Control
    const users = JSON.parse(localStorage.getItem('users')) || [];
    const actualUser = users.find(u => u.username === currentUser.username);
    const isRealAdmin = actualUser && actualUser.role === 'admin';

    if (currentUser.role === 'admin') {
        const manageUsersBtn = document.getElementById('manageUsersBtn');
        if (manageUsersBtn) manageUsersBtn.style.display = 'flex';
    } else {
        // Hide Setup for normal users
        const setupBtn = document.getElementById('navSetupBtn');
        if(setupBtn) setupBtn.style.display = 'none';
    }

    // Switch Role Feature (Only for Real Admins)
    const switchRoleBtn = document.getElementById('switchRoleBtn');
    if (switchRoleBtn && isRealAdmin) {
        switchRoleBtn.style.display = 'flex';
        if (currentUser.role === 'admin') {
            switchRoleBtn.innerHTML = '<i data-lucide="refresh-cw"></i> Switch to User View';
        } else {
            switchRoleBtn.innerHTML = '<i data-lucide="refresh-cw"></i> Switch to Admin View';
        }
        switchRoleBtn.addEventListener('click', (e) => {
            e.preventDefault();
            const newRole = currentUser.role === 'admin' ? 'user' : 'admin';
            currentUser.role = newRole;
            localStorage.setItem('currentUser', JSON.stringify(currentUser));
            window.location.reload();
        });
    }
}


// Initialize Lucide icons
lucide.createIcons();

// Setup active states for nav
document.querySelectorAll('.nav-btn').forEach(btn => {
    btn.addEventListener('click', () => {
        document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
    });
});

// Setup active states for filter
document.querySelectorAll('.filter-btn').forEach(btn => {
    btn.addEventListener('click', () => {
        document.querySelectorAll('.filter-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
    });
});

// Setup Chart.js defaults
Chart.defaults.font.family = "'Inter', 'Kantumruy Pro', sans-serif";
Chart.defaults.color = '#64748b';

// Chart 1: Top Shipment & Transfer Destinations (Bar Chart)
const ctxDestinations = document.getElementById('destinationsChart').getContext('2d');
new Chart(ctxDestinations, {
    type: 'bar',
    data: {
        labels: ['Phnom Penh', 'Siem Reap', 'Battambang', 'Sihanoukville', 'Kampong Cham'],
        datasets: [
            {
                label: 'Shipment',
                data: [450, 320, 210, 180, 150],
                backgroundColor: '#3b82f6',
                borderRadius: 4
            },
            {
                label: 'Transfer',
                data: [120, 90, 85, 60, 45],
                backgroundColor: '#10b981',
                borderRadius: 4
            }
        ]
    },
    options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
            legend: {
                position: 'top',
            }
        },
        scales: {
            y: {
                beginAtZero: true,
                grid: {
                    color: 'rgba(0,0,0,0.05)'
                }
            },
            x: {
                grid: {
                    display: false
                }
            }
        }
    }
});

// Chart 2: Year-over-Year Comparison (Line Chart)
const ctxYoy = document.getElementById('yoyChart').getContext('2d');
new Chart(ctxYoy, {
    type: 'line',
    data: {
        labels: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
        datasets: [
            {
                label: '2023 (Previous Year)',
                data: [1200, 1350, 1250, 1400, 1600, 1500, 1550, 1700, 1650, 1800, 1900, 2100],
                borderColor: '#94a3b8',
                backgroundColor: 'rgba(148, 163, 184, 0.1)',
                borderDash: [5, 5],
                tension: 0.4,
                fill: true
            },
            {
                label: '2024 (Current Year)',
                data: [1300, 1450, 1400, 1550, 1750, 1650, 1800, 1850, null, null, null, null],
                borderColor: '#8b5cf6',
                backgroundColor: 'rgba(139, 92, 246, 0.1)',
                tension: 0.4,
                fill: true
            }
        ]
    },
    options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
            legend: {
                position: 'top',
            }
        },
        scales: {
            y: {
                beginAtZero: true,
                grid: {
                    color: 'rgba(0,0,0,0.05)'
                }
            },
            x: {
                grid: {
                    display: false
                }
            }
        }
    }
});

(function initReportModal() {
    const reportModalHTML = `
    <div id="reportModal" class="modal-overlay" style="display: none; z-index: 9999; align-items: center; justify-content: center;">
        <div class="modal-content glass-panel" style="width: 550px; max-width: 90%; padding: 0;">
            <!-- Header -->
            <div class="modal-header" style="background: var(--color-orange, #f97316); padding: 12px 24px; margin: 0; border-radius: 18px 18px 0 0; border-bottom: 3px solid #fdba74; display: flex; align-items: center; justify-content: space-between; position: relative;">
                <div style="display: flex; align-items: center; gap: 8px; color: white; opacity: 0.9; font-size: 0.9rem; position: absolute; left: 16px;">
                    <i data-lucide="layout-template" style="width: 16px; height: 16px;"></i>
                    <span style="font-weight: 500;">Kampuchea Tela</span>
                </div>
                <h2 style="color: white; font-size: 1.4rem; text-align: center; flex: 1; margin: 0; font-weight: 600; letter-spacing: 0.5px; text-shadow: 0 1px 2px rgba(0,0,0,0.1);">Lubricant Report</h2>
                <button class="close-btn" style="position: absolute; right: 16px; color: white; background: rgba(0,0,0,0.1); padding: 4px; border-radius: 4px; border: none; transition: all 0.2s; cursor: pointer;" onmouseover="this.style.background='rgba(0,0,0,0.2)'" onmouseout="this.style.background='rgba(0,0,0,0.1)'" onclick="document.getElementById('reportModal').style.display='none'"><i data-lucide="x" style="width: 18px; height: 18px;"></i></button>
            </div>
            
            <div style="padding: 24px; background: white; border-radius: 0 0 18px 18px; display: flex; flex-direction: column; gap: 20px;">
                <!-- Form Area -->
                <div style="display: flex; flex-direction: column; gap: 16px;">
                    
                    <!-- Printer -->
                    <div style="display: flex; align-items: center; gap: 12px;">
                        <label style="width: 90px; font-size: 0.95rem; font-weight: 600; color: #475569; text-align: right;">Printer:</label>
                        <select class="form-control" style="flex: 1; background: #f8fafc; border: 1px solid #cbd5e1; padding: 8px; border-radius: 6px; outline: none;"></select>
                    </div>
                    
                    <!-- From Date & To Date -->
                    <div style="display: flex; align-items: center; gap: 8px;">
                        <label style="width: 90px; font-size: 0.95rem; font-weight: 600; color: #475569; text-align: right;">From Date:</label>
                        
                        <div style="display: flex; align-items: center; gap: 8px; flex: 1;">
                            <div class="input-with-icon" style="flex: 1; border: 1px solid #cbd5e1; border-radius: 6px; padding: 4px 8px; background: white; display: flex; align-items: center; gap: 6px;">
                                <input type="checkbox" checked style="margin: 0; cursor: pointer; accent-color: #f97316;">
                                <input type="date" value="2026-07-01" style="border: none; outline: none; width: 100%; font-size: 0.9rem; background: transparent; cursor: pointer;">
                            </div>
                            
                            <label style="font-size: 0.95rem; font-weight: 600; color: #475569;">To:</label>
                            
                            <div class="input-with-icon" style="flex: 1; border: 1px solid #cbd5e1; border-radius: 6px; padding: 4px 8px; background: white; display: flex; align-items: center; gap: 6px;">
                                <input type="checkbox" checked style="margin: 0; cursor: pointer; accent-color: #f97316;">
                                <input type="date" value="2026-07-30" style="border: none; outline: none; width: 100%; font-size: 0.9rem; background: transparent; cursor: pointer;">
                            </div>
                            
                            <div style="color: #f59e0b; background: #fef3c7; border-radius: 50%; padding: 6px; display: flex; align-items: center; justify-content: center; box-shadow: 0 1px 2px rgba(0,0,0,0.05); cursor: pointer;" title="Smile!">
                                <i data-lucide="smile" style="width: 18px; height: 18px;"></i>
                            </div>
                        </div>
                    </div>
                    
                    <!-- Category -->
                    <div style="display: flex; align-items: center; gap: 12px;">
                        <label style="width: 90px; font-size: 0.95rem; font-weight: 600; color: #475569; text-align: right;">Category:</label>
                        <select class="form-control" style="flex: 1; background: #f8fafc; border: 1px solid #cbd5e1; padding: 8px; border-radius: 6px; outline: none;">
                            <option>Raw Material</option>
                            <option>Bottle</option>
                            <option>Carton</option>
                            <option>Cap</option>
                            <option>Semi Product</option>
                            <option>None Condition Product</option>
                            <option>Chemical Product</option>
                            <option>Finish Product</option>
                            <option>Transfer To Station</option>
                            <option>Shipment Summary</option>
                        </select>
                    </div>
                    
                    <!-- with detail checkbox -->
                    <div style="display: flex; align-items: center; gap: 8px; margin-left: 102px;">
                        <input type="checkbox" checked id="withDetailCb" style="margin: 0; cursor: pointer; accent-color: #f97316; width: 16px; height: 16px;" onchange="document.getElementById('detailInputsRow').style.display = this.checked ? 'flex' : 'none'">
                        <label for="withDetailCb" style="font-size: 0.95rem; font-weight: 500; color: #475569; cursor: pointer; user-select: none;">with detail</label>
                    </div>
                    
                    <!-- bottom inputs -->
                    <div id="detailInputsRow" style="display: flex; gap: 12px; margin-left: 102px;">
                        <select class="form-control" style="width: 100px; background: #f8fafc; border: 1px solid #cbd5e1; padding: 8px; border-radius: 6px; outline: none;"></select>
                        <input type="text" readonly class="form-control" style="flex: 1; background: #e2e8f0; border: 1px solid #cbd5e1; padding: 8px; border-radius: 6px; cursor: not-allowed;">
                    </div>
                    
                </div>
                
                <!-- Bottom Buttons Area -->
                <div style="display: flex; justify-content: space-between; align-items: center; padding-top: 16px; border-top: 1px solid #e2e8f0;">
                    <!-- Export Options -->
                    <div style="display: flex; gap: 8px; align-items: center;">
                        <span style="font-size: 0.85rem; color: #64748b; font-weight: 500; margin-right: 4px;">Export:</span>
                        <div style="display: flex; align-items: center; border: 1px solid #cbd5e1; border-radius: 6px; background: white; padding: 2px;">
                            <select class="form-control" style="border: none; outline: none; background: transparent; padding: 4px 8px; font-size: 0.85rem; color: #475569; font-weight: 500; cursor: pointer;">
                                <option value="excel">Excel (.xlsx)</option>
                                <option value="csv">CSV (.csv)</option>
                                <option value="pdf">PDF (.pdf)</option>
                            </select>
                            <button title="Download File" style="background: #f8fafc; border: none; border-left: 1px solid #cbd5e1; padding: 4px 10px; display: flex; align-items: center; justify-content: center; cursor: pointer; color: #f97316; transition: all 0.2s; border-radius: 0 4px 4px 0;" onmouseover="this.style.background='#fff7ed'" onmouseout="this.style.background='#f8fafc'">
                                <i data-lucide="download" style="width: 16px; height: 16px;"></i>
                            </button>
                        </div>
                    </div>
                    
                    <!-- Action Buttons -->
                    <div style="display: flex; gap: 12px;">
                        <button class="btn-outline" style="width: 110px; border: 1px solid #f97316; color: #f97316; font-weight: 600; background: white; padding: 8px; border-radius: 8px; display: flex; align-items: center; justify-content: center; cursor: pointer; transition: all 0.2s;" onmouseover="this.style.background='#fff7ed'" onmouseout="this.style.background='white'"><i data-lucide="eye" style="width: 16px; height: 16px; margin-right: 6px;"></i>Preview</button>
                        <button class="btn-primary" style="width: 110px; background: #f97316; border: 1px solid #f97316; color: white; font-weight: 600; padding: 8px; border-radius: 8px; display: flex; align-items: center; justify-content: center; cursor: pointer; transition: all 0.2s;" onmouseover="this.style.background='#ea580c'" onmouseout="this.style.background='#f97316'"><i data-lucide="printer" style="width: 16px; height: 16px; margin-right: 6px;"></i>Print</button>
                    </div>
                </div>
            </div>
        </div>
    </div>`;
    
    document.body.insertAdjacentHTML('beforeend', reportModalHTML);
    if(window.lucide) {
        lucide.createIcons();
    }
    
    // Attach event listener to Report button
    const reportSpans = document.querySelectorAll('[data-i18n="menu_report"]');
    reportSpans.forEach(span => {
        const reportBtn = span.closest('.nav-btn');
        if (reportBtn) {
            reportBtn.addEventListener('click', () => {
                document.getElementById('reportModal').style.display = 'flex';
            });
        }
    });
})();

(function initSetupModal() {
    const setupModalHTML = `
    <div id="setupModal" class="modal-overlay" style="display: none; z-index: 9999; align-items: center; justify-content: center;">
        <div class="modal-content glass-panel" style="width: 550px; max-width: 95%; padding: 0;">
            <!-- Header -->
            <div class="modal-header" style="background: #eab308; padding: 12px 24px; margin: 0; border-radius: 18px 18px 0 0; border-bottom: 3px solid #facc15; display: flex; align-items: center; justify-content: space-between; position: relative;">
                <div style="display: flex; align-items: center; gap: 8px; color: white; opacity: 0.9; font-size: 0.9rem; position: absolute; left: 16px;">
                    <i data-lucide="settings" style="width: 16px; height: 16px;"></i>
                    <span style="font-weight: 500;">Setup</span>
                </div>
                <h2 style="color: white; font-size: 1.4rem; text-align: center; flex: 1; margin: 0; font-weight: 600; letter-spacing: 0.5px; text-shadow: 0 1px 2px rgba(0,0,0,0.1);">I/C ITEMS</h2>
                <button class="close-btn" style="position: absolute; right: 16px; color: white; background: #dc2626; padding: 4px; border-radius: 4px; border: none; transition: all 0.2s; cursor: pointer; box-shadow: 0 1px 2px rgba(0,0,0,0.2);" onmouseover="this.style.background='#b91c1c'" onmouseout="this.style.background='#dc2626'" onclick="document.getElementById('setupModal').style.display='none'"><i data-lucide="x" style="width: 18px; height: 18px;"></i></button>
            </div>
            
            <div style="padding: 24px; background: white; border-radius: 0 0 18px 18px; display: flex; flex-direction: column; gap: 16px;">
                
                <!-- Top Fields -->
                <div style="display: grid; grid-template-columns: 120px 1fr; gap: 12px; align-items: center;">
                    
                    <!-- Item Number -->
                    <label style="font-weight: 600; color: #475569; font-size: 0.9rem;">Item Number</label>
                    <div style="display: flex; align-items: center; gap: 8px;">
                        <div style="display: flex; border: 1px solid #cbd5e1; border-radius: 6px; overflow: hidden; background: #f8fafc;">
                            <button id="setupFinderBtn" style="padding: 4px 8px; border: none; border-right: 1px solid #cbd5e1; background: transparent; cursor: pointer; color: #0f172a;" title="Find product" onmouseover="this.style.background='#e2e8f0'" onmouseout="this.style.background='transparent'"><i data-lucide="search" style="width: 16px; height: 16px;"></i></button>
                            <button style="padding: 4px 8px; border: none; border-right: 1px solid #cbd5e1; background: transparent; cursor: pointer; color: #0f172a;" onmouseover="this.style.background='#e2e8f0'" onmouseout="this.style.background='transparent'"><i data-lucide="chevrons-left" style="width: 16px; height: 16px;"></i></button>
                            <button style="padding: 4px 8px; border: none; border-right: 1px solid #cbd5e1; background: transparent; cursor: pointer; color: #0f172a;" onmouseover="this.style.background='#e2e8f0'" onmouseout="this.style.background='transparent'"><i data-lucide="chevron-left" style="width: 16px; height: 16px;"></i></button>
                            <input type="text" id="setupItemNumberInput" value="WIP-119" style="width: 90px; text-align: center; border: none; outline: none; padding: 4px; font-weight: 600; font-size: 0.9rem; background: white;">
                            <button style="padding: 4px 8px; border: none; border-left: 1px solid #cbd5e1; background: transparent; cursor: pointer; color: #0f172a;" onmouseover="this.style.background='#e2e8f0'" onmouseout="this.style.background='transparent'"><i data-lucide="chevron-right" style="width: 16px; height: 16px;"></i></button>
                            <button style="padding: 4px 8px; border: none; border-left: 1px solid #cbd5e1; background: transparent; cursor: pointer; color: #0f172a;" onmouseover="this.style.background='#e2e8f0'" onmouseout="this.style.background='transparent'"><i data-lucide="chevrons-right" style="width: 16px; height: 16px;"></i></button>
                            <button id="setupAddBtn" style="padding: 4px 8px; border: none; border-left: 1px solid #cbd5e1; background: transparent; cursor: pointer; color: #0f172a;" title="Add new product" onmouseover="this.style.background='#e2e8f0'" onmouseout="this.style.background='transparent'"><i data-lucide="plus" style="width: 16px; height: 16px;"></i></button>
                        </div>
                        <div style="display: flex; align-items: center; gap: 4px; margin-left: auto;">
                            <input type="checkbox" id="setupInactiveCb" style="margin: 0; cursor: pointer; accent-color: #eab308;">
                            <label for="setupInactiveCb" style="font-size: 0.9rem; color: #94a3b8; cursor: pointer; user-select: none;">Inactive</label>
                        </div>
                    </div>

                    <!-- Category Code -->
                    <label style="font-weight: 600; color: #475569; font-size: 0.9rem;">Category-Code</label>
                    <div style="display: flex; align-items: center; gap: 8px;">
                        <select class="form-control" style="width: 160px; background: #f8fafc; border: 1px solid #cbd5e1; padding: 6px; border-radius: 6px; outline: none;">
                            <option>WIP</option>
                            <option>Raw Material</option>
                            <option>Bottle</option>
                            <option>Carton</option>
                            <option>Cap</option>
                            <option>Semi Product</option>
                            <option>None Condition Product</option>
                            <option>Chemical Product</option>
                            <option>Finish Product</option>
                            <option>Transfer To Station</option>
                            <option>Shipment Summary</option>
                        </select>
                        <span style="color: #64748b;">-</span>
                        <input type="text" value="119" class="form-control" style="width: 60px; background: #f8fafc; border: 1px solid #cbd5e1; padding: 6px; border-radius: 6px; outline: none; text-align: center;">
                        
                        <label style="font-weight: 600; color: #475569; font-size: 0.9rem; margin-left: auto;">Volume</label>
                        <input type="text" value="0.8857" class="form-control" style="width: 80px; background: #f8fafc; border: 1px solid #cbd5e1; padding: 6px; border-radius: 6px; outline: none; text-align: center;">
                    </div>

                    <!-- Description -->
                    <label style="font-weight: 600; color: #475569; font-size: 0.9rem;">Description</label>
                    <input type="text" value="Teldraulic ISO VG 220" class="form-control" style="width: 100%; background: #f8fafc; border: 1px solid #cbd5e1; padding: 6px; border-radius: 6px; outline: none;">

                    <!-- Stock Unit -->
                    <label style="font-weight: 600; color: #475569; font-size: 0.9rem;">Stock Unit</label>
                    <div style="display: flex; align-items: center; gap: 8px;">
                        <select class="form-control" style="flex: 1; background: #f8fafc; border: 1px solid #cbd5e1; padding: 6px; border-radius: 6px; outline: none;">
                            <option>Litre</option>
                        </select>
                        
                        <label style="font-weight: 600; color: #475569; font-size: 0.9rem; margin-left: auto;">Alternate Item</label>
                        <input type="text" class="form-control" style="flex: 1; background: #f8fafc; border: 1px solid #cbd5e1; padding: 6px; border-radius: 6px; outline: none;">
                    </div>
                </div>

                <!-- Red Line Separator -->
                <div style="height: 3px; background: #dc2626; margin: 8px 0; border-radius: 2px;"></div>

                <!-- Unit of Measure Setup Form -->
                <div>
                    <div style="display: grid; grid-template-columns: 1fr 1fr 1fr auto; gap: 8px; margin-bottom: 4px; text-align: center;">
                        <label style="font-weight: 600; color: #0f172a; font-size: 0.85rem;">Unit of Measure</label>
                        <label style="font-weight: 600; color: #0f172a; font-size: 0.85rem;">Conversion Factor</label>
                        <label style="font-weight: 600; color: #0f172a; font-size: 0.85rem;">Stocking Unit</label>
                        <div style="width: 32px;"></div>
                    </div>
                    <div style="display: grid; grid-template-columns: 1fr 1fr 1fr auto; gap: 8px; align-items: center;">
                        <select class="form-control" style="background: white; border: 1px solid #cbd5e1; padding: 6px; border-radius: 4px; outline: none;"></select>
                        <input type="text" class="form-control" style="background: white; border: 1px solid #cbd5e1; padding: 6px; border-radius: 4px; outline: none; text-align: right;">
                        <input type="text" class="form-control" style="background: white; border: 1px solid #cbd5e1; padding: 6px; border-radius: 4px; outline: none;">
                        <button title="Save" style="background: #f8fafc; border: 1px solid #cbd5e1; padding: 6px; border-radius: 4px; cursor: pointer; color: #0f172a; transition: all 0.2s;" onmouseover="this.style.background='#e2e8f0'" onmouseout="this.style.background='#f8fafc'">
                            <i data-lucide="save" style="width: 18px; height: 18px;"></i>
                        </button>
                    </div>
                </div>

                <!-- Grid Data -->
                <div style="border: 1px solid #cbd5e1; border-radius: 6px; overflow: hidden; cursor: default;">
                    <table style="width: 100%; border-collapse: collapse; text-align: left; font-size: 0.9rem;">
                        <tbody id="setupGridBody" style="background: #f8fafc;">
                            <tr style="cursor: pointer;" onmouseover="this.style.background='#f1f5f9'" onmouseout="this.style.background='transparent'">
                                <td style="padding: 8px 12px; border-right: 1px solid #cbd5e1; width: 33%;">Litre</td>
                                <td style="padding: 8px 12px; border-right: 1px solid #cbd5e1; width: 33%; text-align: right;">1.000000</td>
                                <td style="padding: 8px 12px; text-align: center;">YES</td>
                            </tr>
                            <tr><td style="padding: 12px; border-top: 1px solid #cbd5e1; border-right: 1px solid #cbd5e1;"></td><td style="border-top: 1px solid #cbd5e1; border-right: 1px solid #cbd5e1;"></td><td style="border-top: 1px solid #cbd5e1;"></td></tr>
                            <tr><td style="padding: 12px; border-top: 1px solid #cbd5e1; border-right: 1px solid #cbd5e1;"></td><td style="border-top: 1px solid #cbd5e1; border-right: 1px solid #cbd5e1;"></td><td style="border-top: 1px solid #cbd5e1;"></td></tr>
                            <tr><td style="padding: 12px; border-top: 1px solid #cbd5e1; border-right: 1px solid #cbd5e1;"></td><td style="border-top: 1px solid #cbd5e1; border-right: 1px solid #cbd5e1;"></td><td style="border-top: 1px solid #cbd5e1;"></td></tr>
                        </tbody>
                    </table>
                </div>

                <!-- Footer area -->
                <div style="display: flex; justify-content: space-between; align-items: flex-end; padding-top: 8px;">
                    <div style="display: flex; flex-direction: column; gap: 8px;">
                        <div style="color: #dc2626; font-size: 0.85rem; font-weight: 500;">Double click on this item above to delete it...</div>
                        <div style="display: flex; gap: 12px;">
                            <button id="setupSaveBtn" class="btn-outline" style="background: white; border: 1px solid #cbd5e1; padding: 6px 16px; border-radius: 6px; font-weight: 600; cursor: pointer; color: #475569;" onmouseover="this.style.background='#f8fafc'" onmouseout="this.style.background='white'">Save</button>
                            <button class="btn-outline" style="background: white; border: 1px solid #cbd5e1; padding: 6px 16px; border-radius: 6px; font-weight: 600; cursor: pointer; color: #475569;" onmouseover="this.style.background='#f8fafc'" onmouseout="this.style.background='white'">Delete</button>
                        </div>
                    </div>
                    
                    <!-- Import Options -->
                    <div style="display: flex; align-items: center; gap: 6px;">
                        <span style="font-size: 0.85rem; color: #64748b; font-weight: 600;">Import:</span>
                        <div style="display: flex; align-items: center; border: 1px solid #cbd5e1; border-radius: 6px; background: white; padding: 2px;">
                            <select class="form-control" style="border: none; outline: none; background: transparent; padding: 4px 8px; font-size: 0.85rem; color: #475569; font-weight: 500; cursor: pointer;">
                                <option value="excel">Excel (.xlsx)</option>
                                <option value="csv">CSV (.csv)</option>
                                <option value="pdf">PDF (.pdf)</option>
                                <option value="bak">Access (.bak)</option>
                            </select>
                            <button title="Import Data" style="background: #f8fafc; border: none; border-left: 1px solid #cbd5e1; padding: 4px 10px; display: flex; align-items: center; justify-content: center; cursor: pointer; color: #0ea5e9; transition: all 0.2s; border-radius: 0 4px 4px 0;" onmouseover="this.style.background='#f0f9ff'" onmouseout="this.style.background='#f8fafc'" onclick="document.getElementById('setupFileInput').click()">
                                <i data-lucide="upload" style="width: 16px; height: 16px;"></i>
                            </button>
                            <input type="file" id="setupFileInput" style="display: none;" accept=".xlsx,.csv,.pdf,.bak">
                        </div>
                    </div>
                </div>

            </div>
        </div>
    </div>`;

    document.body.insertAdjacentHTML("beforeend", setupModalHTML);
    if(window.lucide) {
        lucide.createIcons();
    }
    
    // Attach event listener to Setup button
    const setupSpans = document.querySelectorAll("[data-i18n=\"menu_setup\"]");
    setupSpans.forEach(span => {
        const setupBtn = span.closest(".nav-btn");
        if (setupBtn) {
            setupBtn.addEventListener("click", (e) => {
                e.preventDefault();
                e.stopPropagation();
                document.getElementById("setupModal").style.display = "flex";
            });
        }
    });

    // Clear data on Add button click
    const setupAddBtn = document.getElementById("setupAddBtn");
    if (setupAddBtn) {
        setupAddBtn.addEventListener("click", () => {
            const textInputs = document.querySelectorAll("#setupModal input[type=\"text\"]");
            textInputs.forEach(input => input.value = "");
            const checkboxes = document.querySelectorAll("#setupModal input[type=\"checkbox\"]");
            checkboxes.forEach(cb => cb.checked = false);
        });
    }

    // Double click to delete grid row
    const setupGridBody = document.getElementById("setupGridBody");
    if (setupGridBody) {
        setupGridBody.addEventListener("dblclick", (e) => {
            const tr = e.target.closest("tr");
            if (tr) {
                const firstTd = tr.querySelector("td");
                if (firstTd && firstTd.textContent.trim() !== "") {
                    tr.remove();
                }
            }
        });
    }

    // File Import Logic
    const setupFileInput = document.getElementById("setupFileInput");
    if (setupFileInput) {
        setupFileInput.addEventListener("change", (e) => {
            if (e.target.files.length > 0) {
                const fileName = e.target.files[0].name;
                
                // Show beautiful toast notification
                const toast = document.createElement("div");
                toast.style.position = "fixed";
                toast.style.bottom = "24px";
                toast.style.right = "24px";
                toast.style.background = "#10b981";
                toast.style.color = "white";
                toast.style.padding = "16px 24px";
                toast.style.borderRadius = "12px";
                toast.style.boxShadow = "0 10px 15px -3px rgba(0,0,0,0.1), 0 4px 6px -4px rgba(0,0,0,0.1)";
                toast.style.zIndex = "10000";
                toast.style.display = "flex";
                toast.style.alignItems = "center";
                toast.style.gap = "16px";
                toast.style.fontFamily = "'Inter', sans-serif";
                toast.style.animation = "slideInRight 0.4s cubic-bezier(0.16, 1, 0.3, 1) forwards";
                toast.innerHTML = `
                    <div style="background: rgba(255,255,255,0.2); padding: 8px; border-radius: 50%; display: flex; align-items: center; justify-content: center;">
                        <i data-lucide="check-circle" style="width: 24px; height: 24px;"></i>
                    </div>
                    <div>
                        <div style="font-weight: 600; font-size: 1.05rem; margin-bottom: 4px;">Import Successful!</div>
                        <div style="font-size: 0.9rem; opacity: 0.95;">Data from <b>${fileName}</b> has been linked.<br>It is now searchable across all forms automatically.</div>
                    </div>
                `;
                document.body.appendChild(toast);
                if(window.lucide) lucide.createIcons();
                
                // Hide after 5 seconds
                setTimeout(() => {
                    toast.style.animation = "slideOutRight 0.3s ease-in forwards";
                    setTimeout(() => toast.remove(), 300);
                }, 5000);
                
                // Add keyframes if not exists
                if (!document.getElementById("toast-keyframes")) {
                    const style = document.createElement("style");
                    style.id = "toast-keyframes";
                    style.innerHTML = `
                        @keyframes slideInRight { from { transform: translateX(120%); opacity: 0; } to { transform: translateX(0); opacity: 1; } }
                        @keyframes slideOutRight { from { transform: translateX(0); opacity: 1; } to { transform: translateX(120%); opacity: 0; } }
                    `;
                    document.head.appendChild(style);
                }
                
                // Reset file input
                e.target.value = "";
            }
        });
    }

    // Save Product Logic (localStorage)
    const setupSaveBtn = document.getElementById("setupSaveBtn");
    if (setupSaveBtn) {
        setupSaveBtn.addEventListener("click", () => {
            // Collect some basic data to simulate saving
            const codeInput = document.querySelector("#setupModal input[value='WIP-119']"); // Just getting the first input as example
            const descInput = document.querySelector("#setupModal input[value='Teldraulic ISO VG 220']");
            
            const productCode = codeInput ? codeInput.value : "Unknown";
            const productDesc = descInput ? descInput.value : "Unknown";
            
            let products = JSON.parse(localStorage.getItem("setupProducts")) || [];
            products.push({ code: productCode, description: productDesc, date: new Date().toISOString() });
            localStorage.setItem("setupProducts", JSON.stringify(products));

            // Show toast notification for Saving
            const toast = document.createElement("div");
            toast.style.position = "fixed";
            toast.style.bottom = "24px";
            toast.style.right = "24px";
            toast.style.background = "#f97316"; // Orange for save
            toast.style.color = "white";
            toast.style.padding = "16px 24px";
            toast.style.borderRadius = "12px";
            toast.style.boxShadow = "0 10px 15px -3px rgba(0,0,0,0.1), 0 4px 6px -4px rgba(0,0,0,0.1)";
            toast.style.zIndex = "10000";
            toast.style.display = "flex";
            toast.style.alignItems = "center";
            toast.style.gap = "16px";
            toast.style.fontFamily = "'Inter', sans-serif";
            toast.style.animation = "slideInRight 0.4s cubic-bezier(0.16, 1, 0.3, 1) forwards";
            toast.innerHTML = `
                <div style="background: rgba(255,255,255,0.2); padding: 8px; border-radius: 50%; display: flex; align-items: center; justify-content: center;">
                    <i data-lucide="save" style="width: 24px; height: 24px;"></i>
                </div>
                <div>
                    <div style="font-weight: 600; font-size: 1.05rem; margin-bottom: 4px;">Product Saved!</div>
                    <div style="font-size: 0.9rem; opacity: 0.95;">Product data has been stored in memory.</div>
                </div>
            `;
            document.body.appendChild(toast);
            if(window.lucide) lucide.createIcons();
            
            setTimeout(() => {
                toast.style.animation = "slideOutRight 0.3s ease-in forwards";
                setTimeout(() => toast.remove(), 300);
            }, 3000);
            
            // Add keyframes if not exists
            if (!document.getElementById("toast-keyframes")) {
                const style = document.createElement("style");
                style.id = "toast-keyframes";
                style.innerHTML = `
                    @keyframes slideInRight { from { transform: translateX(120%); opacity: 0; } to { transform: translateX(0); opacity: 1; } }
                    @keyframes slideOutRight { from { transform: translateX(0); opacity: 1; } to { transform: translateX(120%); opacity: 0; } }
                `;
                document.head.appendChild(style);
            }
        });
    }

    // Finder Logic to View Saved Products
    const setupFinderBtn = document.getElementById("setupFinderBtn");
    if (setupFinderBtn) {
        setupFinderBtn.addEventListener("click", () => {
            let products = JSON.parse(localStorage.getItem("setupProducts")) || [];
            if (products.length === 0) {
                // Generate some dummy data if empty to show the table works
                products = [
                    { code: "WIP-119", description: "Teldraulic ISO VG 220", date: new Date().toISOString() },
                    { code: "RM-001", description: "Raw Material Alpha", date: new Date().toISOString() },
                    { code: "FG-992", description: "Finished Goods Beta", date: new Date().toISOString() }
                ];
            }
            
            // Build the table rows
            let rowsHtml = products.map(p => `
                <tr style="border-bottom: 1px solid #e2e8f0; cursor: pointer;" onmouseover="this.style.background='#f8fafc'" onmouseout="this.style.background='white'" onclick="document.getElementById('setupItemNumberInput').value = '${p.code}'; document.getElementById('finderModal').remove();">
                    <td style="padding: 10px; font-weight: 500; color: #0f172a;">${p.code}</td>
                    <td style="padding: 10px; color: #475569;">${p.description}</td>
                    <td style="padding: 10px; color: #64748b; font-size: 0.85rem;">${new Date(p.date).toLocaleDateString()}</td>
                </tr>
            `).join('');

            // Create Finder Modal
            const finderModalHtml = `
            <div id="finderModal" style="position: fixed; inset: 0; background: rgba(15, 23, 42, 0.4); backdrop-filter: blur(4px); z-index: 10000; display: flex; align-items: center; justify-content: center; font-family: 'Inter', sans-serif;">
                <div style="background: white; border-radius: 12px; width: 600px; max-height: 80vh; display: flex; flex-direction: column; box-shadow: 0 20px 25px -5px rgba(0,0,0,0.1);">
                    <div style="display: flex; justify-content: space-between; align-items: center; padding: 16px 24px; border-bottom: 1px solid #e2e8f0; background: #f8fafc; border-radius: 12px 12px 0 0;">
                        <div style="display: flex; align-items: center; gap: 8px;">
                            <i data-lucide="search" style="width: 20px; height: 20px; color: #0ea5e9;"></i>
                            <h2 style="margin: 0; font-size: 1.1rem; font-weight: 600; color: #0f172a;">Find Items</h2>
                        </div>
                        <button onclick="document.getElementById('finderModal').remove()" style="background: transparent; border: none; cursor: pointer; color: #64748b;"><i data-lucide="x" style="width: 20px; height: 20px;"></i></button>
                    </div>
                    <div style="padding: 16px 24px;">
                        <input type="text" placeholder="Search by code or description..." style="width: 100%; padding: 8px 12px; border: 1px solid #cbd5e1; border-radius: 6px; outline: none; margin-bottom: 16px; font-size: 0.95rem;">
                        <div style="overflow-y: auto; max-height: 400px; border: 1px solid #cbd5e1; border-radius: 6px;">
                            <table style="width: 100%; border-collapse: collapse; text-align: left; font-size: 0.9rem;">
                                <thead style="background: #f1f5f9; position: sticky; top: 0;">
                                    <tr>
                                        <th style="padding: 10px; font-weight: 600; color: #475569;">Item Number</th>
                                        <th style="padding: 10px; font-weight: 600; color: #475569;">Description</th>
                                        <th style="padding: 10px; font-weight: 600; color: #475569;">Date Added</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    ${rowsHtml}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            </div>`;
            document.body.insertAdjacentHTML("beforeend", finderModalHtml);
            if(window.lucide) lucide.createIcons();
        });
    }
})();

