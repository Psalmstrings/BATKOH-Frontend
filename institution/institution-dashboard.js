/**
 * PBAT-KOH TEMA — Institutional Head / VC Dashboard Client Controller
 * Supports:
 *  - Authenticated `institution_head` users (/api/institution/*)
 *  - Super Admin monitoring mode (?monitorInstitutionId=... with adminToken -> /api/admin/institutional-heads/monitor/:id/*)
 */

(function () {
    const API_BASE =
        window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
            ? 'http://localhost:3000/api'
            : 'https://batkoh-backend.onrender.com/apii';

    const params = new URLSearchParams(window.location.search);
    const monitorInstParam = params.get('monitorInstitutionId');
    const adminToken = localStorage.getItem('adminToken');
    const instToken = localStorage.getItem('institutionToken');

    const isMonitorMode = Boolean(monitorInstParam && adminToken);
    let activeMonitorInstId = monitorInstParam || null;
    let authToken = isMonitorMode ? adminToken : instToken;

    let portalData = null;
    let repProfile = null;
    let instCharts = {};
    let memPage = 1;
    let memTotalPages = 1;

    // Captain detail modal state
    let currentCapId = null;
    let capMemPage = 1;
    let capMemTotalPages = 1;
    let capDetailData = null;
    let capTrendMode = 'daily';

    function esc(v) {
        if (v === null || v === undefined || v === '') return '—';
        return String(v).replace(/[&<>'"]/g, (m) => ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            "'": '&#39;',
            '"': '&quot;',
        }[m]));
    }

    function fmtNum(n) {
        if (n === null || n === undefined || Number.isNaN(n)) return 'N/A';
        return Number(n).toLocaleString();
    }

    function fmtPct(p) {
        if (p === null || p === undefined || Number.isNaN(p)) return 'N/A';
        return `${Number(p).toFixed(1)}%`;
    }

    function fmtGrowth(count, pct) {
        if (count === null || count === undefined) return '<span class="badge badge-neutral">N/A</span>';
        const sign = count >= 0 ? '+' : '';
        const cls = count > 0 ? 'badge-pos' : count < 0 ? 'badge-neg' : 'badge-neutral';
        if (pct === null || pct === undefined) {
            return `<span class="badge ${cls}">${sign}${fmtNum(count)} (0 base)</span>`;
        }
        return `<span class="badge ${cls}">${sign}${fmtNum(count)} (${pct >= 0 ? '+' : ''}${Number(pct).toFixed(1)}%)</span>`;
    }

    function showToast(message, type = 'info') {
        let container = document.getElementById('toastContainer');
        if (!container) {
            container = document.createElement('div');
            container.id = 'toastContainer';
            container.style.cssText = 'position:fixed;bottom:24px;right:24px;z-index:99999;display:flex;flex-direction:column;gap:10px;';
            document.body.appendChild(container);
        }
        const colors = { success: '#059669', error: '#dc2626', info: '#0284c7' };
        const toast = document.createElement('div');
        toast.style.cssText = `background:${colors[type] || colors.info};color:#fff;padding:12px 18px;border-radius:10px;font-size:13.5px;font-weight:600;max-width:340px;box-shadow:0 6px 20px rgba(0,0,0,0.22);`;
        toast.textContent = message;
        container.appendChild(toast);
        setTimeout(() => { toast.style.opacity = '0'; toast.style.transition = 'opacity 0.3s'; setTimeout(() => toast.remove(), 350); }, 3200);
    }

    function getApiPrefix() {
        if (isMonitorMode && activeMonitorInstId) {
            return `${API_BASE}/admin/institutional-heads/monitor/${encodeURIComponent(activeMonitorInstId)}`;
        }
        return `${API_BASE}/institution`;
    }

    function getPeriodParams() {
        const period = document.getElementById('globalPeriod')?.value || 'last30days';
        const p = new URLSearchParams();
        p.set('period', period);
        if (period === 'custom') {
            const s = document.getElementById('globalStartDate')?.value || '';
            const e = document.getElementById('globalEndDate')?.value || '';
            if (s) p.set('startDate', s);
            if (e) p.set('endDate', e);
        }
        return p;
    }

    async function apiFetch(url, options = {}) {
        const res = await fetch(url, {
            ...options,
            headers: {
                ...(options.headers || {}),
                Authorization: `Bearer ${authToken}`,
            },
        });
        if (res.status === 401 || (!isMonitorMode && res.status === 403 && url.endsWith('/me'))) {
            if (!isMonitorMode) {
                localStorage.removeItem('institutionToken');
                localStorage.removeItem('institutionRep');
                window.location.href = 'login.html';
            } else {
                window.location.href = '../admin/login.html';
            }
            throw new Error('Authentication required');
        }
        return res;
    }

    async function initAuthAndHeader() {
        if (!authToken) {
            window.location.href = isMonitorMode ? '../admin/login.html' : 'login.html';
            return false;
        }

        if (isMonitorMode) {
            document.getElementById('adminMonitorBar').classList.add('active');
            document.getElementById('navSettingsItem').style.display = 'none';
            document.getElementById('logoutBtnText').textContent = 'Exit Monitor';
            document.getElementById('repName').textContent = 'Super Admin';
            document.getElementById('repRoleLabel').textContent = 'Monitoring Mode';
            document.getElementById('repAvatar').textContent = 'S';

            // Load institutions list for Super Admin switcher
            const res = await apiFetch(`${API_BASE}/admin/institutions`);
            const json = await res.json();
            if (res.ok && json.success) {
                const sel = document.getElementById('adminMonitorInstSelect');
                sel.innerHTML = '';
                (json.institutions || []).forEach((inst) => {
                    const opt = document.createElement('option');
                    opt.value = inst.id;
                    opt.textContent = `${inst.code} — ${inst.name} (${inst.memberCount})`;
                    if (inst.id === activeMonitorInstId || inst.code === activeMonitorInstId) {
                        opt.selected = true;
                        activeMonitorInstId = inst.id;
                    }
                    sel.appendChild(opt);
                });
                sel.addEventListener('change', () => {
                    activeMonitorInstId = sel.value;
                    memPage = 1;
                    loadDashboardAnalytics();
                    loadMembers();
                });
            }
            return true;
        }

        // Standard Institutional Head flow
        const res = await apiFetch(`${API_BASE}/institution/me`);
        const json = await res.json();
        if (!res.ok || !json.success) {
            showToast(json.message || 'Unable to verify institutional session.', 'error');
            setTimeout(() => { window.location.href = 'login.html'; }, 1200);
            return false;
        }
        repProfile = json.representative;
        localStorage.setItem('institutionRep', JSON.stringify(repProfile));

        document.getElementById('repName').textContent = repProfile.fullName;
        document.getElementById('repRoleLabel').textContent = repProfile.title || 'Institutional Representative';
        document.getElementById('repAvatar').textContent = (repProfile.fullName || 'R').charAt(0).toUpperCase();

        // Populate Account Settings form
        document.getElementById('setInstitution').value = `${repProfile.institution.code} — ${repProfile.institution.name}`;
        document.getElementById('setEmail').value = repProfile.email;
        document.getElementById('setFullName').value = repProfile.fullName;
        document.getElementById('setPhone').value = repProfile.phone || '';
        document.getElementById('setTitle').value = repProfile.title || '';

        return true;
    }

    async function loadDashboardAnalytics() {
        const periodParams = getPeriodParams();
        if (periodParams.get('period') === 'custom') {
            const s = periodParams.get('startDate');
            const e = periodParams.get('endDate');
            if (!s || !e || s > e) {
                showToast('Please select a valid Start Date and End Date.', 'error');
                return;
            }
        }

        try {
            const res = await apiFetch(`${getApiPrefix()}/overview?${periodParams.toString()}`);
            const json = await res.json();
            if (!res.ok || !json.success) {
                showToast(json.message || 'Failed to load institutional analytics.', 'error');
                return;
            }
            portalData = json.data;
            const inst = json.institution;

            document.getElementById('sideInstCode').textContent = inst.code;
            document.getElementById('sideInstName').textContent = inst.name || inst.code;
            document.getElementById('heroInstitutionTitle').textContent = `${inst.code} Mobilization Dashboard`;
            document.getElementById('heroWelcomeMessage').textContent = isMonitorMode
                ? `Super Admin Monitoring — ${inst.name || inst.code}`
                : `Welcome, ${repProfile?.fullName || 'Institutional Representative'}`;
            document.getElementById('heroUpdatedAt').textContent = `Updated: ${portalData.meta.generatedAtDisplay}`;
            document.getElementById('periodRangeLabel').textContent =
                `Period: ${portalData.meta.filters.periodTitle} | Baseline: ${portalData.meta.filters.comparisonLabel}`;

            document.getElementById('badgeCampusCap').textContent = portalData.campusCaptains.length;
            document.getElementById('badgeStaffCap').textContent = portalData.staffCaptains.length;
            document.getElementById('badgeMembers').textContent = portalData.executive.totalRegistered;

            populateCaptainFilterDropdowns();
            renderOverview();
            renderCampusCaptainsTable();
            renderStaffCaptainsTable();
            renderRegistrationAnalysis();
            renderValidationSection();
        } catch (err) {
            console.error(err);
            showToast('Failed to load analytics data.', 'error');
        }
    }

    function populateCaptainFilterDropdowns() {
        if (!portalData) return;
        const ccSel = document.getElementById('memCampusCap');
        const scSel = document.getElementById('memStaffCap');
        const repSel = document.getElementById('repCaptain');

        if (ccSel) {
            const prev = ccSel.value;
            ccSel.innerHTML = '<option value="ALL">All Campus Captains</option>';
            portalData.campusCaptains.forEach((c) => {
                const o = document.createElement('option');
                o.value = c._id;
                o.textContent = `${c.name} (${c.totalAttributed})`;
                ccSel.appendChild(o);
            });
            if ([...ccSel.options].some((o) => o.value === prev)) ccSel.value = prev;
        }
        if (scSel) {
            const prev = scSel.value;
            scSel.innerHTML = '<option value="ALL">All Staff Captains</option>';
            portalData.staffCaptains.forEach((c) => {
                const o = document.createElement('option');
                o.value = c._id;
                o.textContent = `${c.name} (${c.totalAttributed})`;
                scSel.appendChild(o);
            });
            if ([...scSel.options].some((o) => o.value === prev)) scSel.value = prev;
        }
        if (repSel) {
            const prev = repSel.value;
            repSel.innerHTML = '<option value="ALL">All Campus & Staff Captains</option>';
            [...portalData.campusCaptains, ...portalData.staffCaptains].forEach((c) => {
                const o = document.createElement('option');
                o.value = c._id;
                o.textContent = `${c.name} — ${c.role}`;
                repSel.appendChild(o);
            });
            if ([...repSel.options].some((o) => o.value === prev)) repSel.value = prev;
        }
    }

    function destroyChart(key) {
        if (instCharts[key]) {
            instCharts[key].destroy();
            delete instCharts[key];
        }
    }

    function renderOverview() {
        const { executive, insights, trends } = portalData;
        const total = executive.totalRegistered;
        const pctOf = (n) => (total > 0 ? ((n / total) * 100).toFixed(1) + '%' : '0.0%');

        const growthSub =
            executive.previousPeriodRegistrations === null
                ? 'All-time cumulative scope'
                : executive.registrationGrowthPct !== null
                ? `${executive.registrationGrowthCount >= 0 ? '+' : ''}${fmtNum(executive.registrationGrowthCount)} (${executive.registrationGrowthPct >= 0 ? '+' : ''}${executive.registrationGrowthPct}%) vs ${fmtNum(executive.previousPeriodRegistrations)} prev`
                : `${executive.registrationGrowthCount >= 0 ? '+' : ''}${fmtNum(executive.registrationGrowthCount)} vs ${fmtNum(executive.previousPeriodRegistrations)} prev (0 base)`;
        const growthCls = executive.registrationGrowthCount > 0 ? 'pos' : executive.registrationGrowthCount < 0 ? 'neg' : '';

        document.getElementById('overviewKpiGrid').innerHTML = `
            <div class="kpi-card"><div class="kpi-label">Total Registered Members</div><div class="kpi-val">${fmtNum(total)}</div><div class="kpi-sub">100.0% of institution scope</div></div>
            <div class="kpi-card"><div class="kpi-label">Student Registrations</div><div class="kpi-val" style="color:#089546;">${fmtNum(executive.totalStudents)}</div><div class="kpi-sub">${pctOf(executive.totalStudents)} of total</div></div>
            <div class="kpi-card"><div class="kpi-label">Staff Registrations</div><div class="kpi-val" style="color:#0284c7;">${fmtNum(executive.totalStaff)}</div><div class="kpi-sub">${pctOf(executive.totalStaff)} of total</div></div>
            <div class="kpi-card"><div class="kpi-label">Campus Captains</div><div class="kpi-val">${fmtNum(executive.totalCampusCaptains)}</div><div class="kpi-sub">Assigned campus captains</div></div>
            <div class="kpi-card"><div class="kpi-label">Staff Captains</div><div class="kpi-val">${fmtNum(executive.totalStaffCaptains)}</div><div class="kpi-sub">Assigned staff captains</div></div>
            <div class="kpi-card"><div class="kpi-label">Campus Coordinators</div><div class="kpi-val">${fmtNum(executive.totalCampusCoordinators)}</div><div class="kpi-sub">Institution coordinators</div></div>
            <div class="kpi-card"><div class="kpi-label">Validated VIN Records</div><div class="kpi-val" style="color:#0284c7;">${fmtNum(executive.validatedVin)}</div><div class="kpi-sub">${fmtPct(executive.vinValidationPct)} validated</div></div>
            <div class="kpi-card"><div class="kpi-label">Unvalidated VIN Records</div><div class="kpi-val" style="color:#ea580c;">${fmtNum(executive.unvalidatedVin)}</div><div class="kpi-sub">${pctOf(executive.unvalidatedVin)} unvalidated</div></div>
            <div class="kpi-card"><div class="kpi-label">Validated PVC Records</div><div class="kpi-val" style="color:#059669;">${fmtNum(executive.validatedPvc)}</div><div class="kpi-sub">${fmtPct(executive.pvcValidationPct)} validated</div></div>
            <div class="kpi-card"><div class="kpi-label">Unvalidated PVC Records</div><div class="kpi-val" style="color:#dc2626;">${fmtNum(executive.unvalidatedPvc)}</div><div class="kpi-sub">${pctOf(executive.unvalidatedPvc)} unvalidated</div></div>
            <div class="kpi-card"><div class="kpi-label">New in Selected Period</div><div class="kpi-val" style="color:#7c3aed;">${fmtNum(executive.newInPeriod)}</div><div class="kpi-sub ${growthCls}">${esc(growthSub)}</div></div>
            <div class="kpi-card"><div class="kpi-label">Active Captains (Period)</div><div class="kpi-val" style="color:#089546;">${fmtNum(executive.activeCaptainsInPeriod)}</div><div class="kpi-sub">Of ${fmtNum(executive.totalAssignedCaptains)} assigned captains</div></div>
        `;

        // Insights Cards
        const topEl = document.getElementById('insightTopPerformers');
        const itemsTop = [];
        if (insights.highestCampusCaptain) {
            itemsTop.push(`<li><span><strong>Campus:</strong> ${esc(insights.highestCampusCaptain.name)}</span><span class="badge badge-pos">${fmtNum(insights.highestCampusCaptain.totalAttributed)}</span></li>`);
        } else {
            itemsTop.push('<li><span>Insufficient campus captain data</span></li>');
        }
        if (insights.highestStaffCaptain) {
            itemsTop.push(`<li><span><strong>Staff:</strong> ${esc(insights.highestStaffCaptain.name)}</span><span class="badge badge-pos">${fmtNum(insights.highestStaffCaptain.totalAttributed)}</span></li>`);
        } else {
            itemsTop.push('<li><span>Insufficient staff captain data</span></li>');
        }
        topEl.innerHTML = itemsTop.join('');

        const recEl = document.getElementById('insightRecentCaptains');
        recEl.innerHTML = (insights.highestRecentActivity || []).length
            ? insights.highestRecentActivity
                  .map((c) => `<li><span><strong>${esc(c.name)}</strong> (${esc(c.role)})</span><span class="badge badge-pos">${fmtNum(c.periodAttributed)}</span></li>`)
                  .join('')
            : '<li><span>No registrations recorded in the selected period</span></li>';

        const alertEl = document.getElementById('insightAlerts');
        alertEl.innerHTML = `
            <li><span>Zero registrations in period</span><span class="badge badge-neutral">${fmtNum((insights.zeroInPeriod || []).length)} captains</span></li>
            <li><span>Low PVC validation (&lt;70%)</span><span class="badge ${(insights.lowPvcCaptains || []).length ? 'badge-neg' : 'badge-pos'}">${fmtNum((insights.lowPvcCaptains || []).length)} captains</span></li>
            <li><span>Low VIN validation (&lt;70%)</span><span class="badge ${(insights.lowVinCaptains || []).length ? 'badge-neg' : 'badge-pos'}">${fmtNum((insights.lowVinCaptains || []).length)} captains</span></li>
        `;

        if (typeof Chart !== 'undefined') {
            destroyChart('ovDaily');
            instCharts.ovDaily = new Chart(document.getElementById('ovChartDaily'), {
                type: 'line',
                data: {
                    labels: trends.daily.map((d) => d.date),
                    datasets: [{ label: 'Daily Registrations', data: trends.daily.map((d) => d.count), borderColor: '#089546', backgroundColor: 'rgba(8,149,70,0.14)', fill: true, tension: 0.25 }],
                },
                options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } },
            });

            destroyChart('ovStudStaff');
            instCharts.ovStudStaff = new Chart(document.getElementById('ovChartStudentStaff'), {
                type: 'doughnut',
                data: {
                    labels: ['Students', 'Staff', 'Leadership / Captains'],
                    datasets: [{ data: [executive.totalStudents, executive.totalStaff, executive.totalLeadershipAndOther], backgroundColor: ['#089546', '#0284c7', '#d97706'] }],
                },
                options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom' } } },
            });
        }
    }

    function renderCaptainRows(list, tbodyId, searchId, sortId) {
        const tbody = document.getElementById(tbodyId);
        if (!tbody) return;
        const q = (document.getElementById(searchId)?.value || '').toLowerCase().trim();
        const [sortKey, sortDir] = (document.getElementById(sortId)?.value || 'totalAttributed:desc').split(':');

        const filtered = (list || [])
            .filter((c) => !q || c.name.toLowerCase().includes(q) || (c.couponCode && c.couponCode.toLowerCase().includes(q)))
            .sort((a, b) => {
                const va = a[sortKey] ?? -Infinity;
                const vb = b[sortKey] ?? -Infinity;
                return sortDir === 'asc' ? va - vb : vb - va;
            });

        if (!filtered.length) {
            tbody.innerHTML = '<tr><td colspan="12" style="text-align:center; padding:1.6rem; color:var(--text-muted);">No captains found for this institution.</td></tr>';
            return;
        }

        const rankFieldMap = {
            totalAttributed: 'rankByTotal',
            periodAttributed: 'rankByPeriod',
            pvcValidationPct: 'rankByPvcRate',
            vinValidationPct: 'rankByVinRate',
            growthCount: 'rankByGrowth',
        };
        const rField = rankFieldMap[sortKey] || 'rankByTotal';

        tbody.innerHTML = filtered
            .map(
                (c) => `
            <tr>
                <td><strong>#${c[rField] || c.rankByTotal || 1}</strong></td>
                <td><a href="#" onclick="window.openCaptainDetail('${c._id}'); return false;" style="color:var(--primary-deep); font-weight:700; text-decoration:none;">${esc(c.name)}</a></td>
                <td>${c.couponCode ? `<span class="badge badge-code">${esc(c.couponCode)}</span>` : '—'}</td>
                <td>${esc(c.phone)}</td>
                <td><strong>${fmtNum(c.totalAttributed)}</strong></td>
                <td><strong>${fmtNum(c.periodAttributed)}</strong></td>
                <td>${fmtGrowth(c.growthCount, c.growthPct)}</td>
                <td>${fmtNum(c.pvcValidatedCount)} / ${fmtNum(c.pvcNotValidatedCount)}</td>
                <td><strong>${fmtPct(c.pvcValidationPct)}</strong></td>
                <td>${fmtNum(c.vinValidatedCount)} / ${fmtNum(c.vinNotValidatedCount)}</td>
                <td><strong>${fmtPct(c.vinValidationPct)}</strong></td>
                <td><button type="button" class="btn-primary" style="padding:5px 11px; font-size:0.76rem;" onclick="window.openCaptainDetail('${c._id}')"><i class="fas fa-chart-bar"></i> View</button></td>
            </tr>
        `
            )
            .join('');
    }

    function renderCampusCaptainsTable() {
        if (!portalData) return;
        renderCaptainRows(portalData.campusCaptains, 'campusCapTableBody', 'campusCapSearch', 'campusCapSort');
    }

    function renderStaffCaptainsTable() {
        if (!portalData) return;
        renderCaptainRows(portalData.staffCaptains, 'staffCapTableBody', 'staffCapSearch', 'staffCapSort');
    }

    function renderRegistrationAnalysis() {
        if (!portalData) return;
        const { executive, trends, campusCaptains, staffCaptains } = portalData;
        document.getElementById('regAnalysisKpis').innerHTML = `
            <div class="kpi-card"><div class="kpi-label">Period Registrations</div><div class="kpi-val">${fmtNum(trends.periodTotal)}</div><div class="kpi-sub">${fmtNum(trends.daysInRange)} days</div></div>
            <div class="kpi-card"><div class="kpi-label">Daily Average</div><div class="kpi-val">${trends.avgDailyRegistrations}</div><div class="kpi-sub">${fmtNum(trends.activeDaysCount)} active days</div></div>
            <div class="kpi-card"><div class="kpi-label">Peak Day</div><div class="kpi-val">${trends.peakDay ? fmtNum(trends.peakDay.count) : '0'}</div><div class="kpi-sub">${trends.peakDay ? esc(trends.peakDay.date) : 'None'}</div></div>
            <div class="kpi-card"><div class="kpi-label">Cumulative Baseline</div><div class="kpi-val">${fmtNum(trends.baselineBeforeStart)}</div><div class="kpi-sub">Before selected range</div></div>
        `;

        if (typeof Chart === 'undefined') return;

        destroyChart('anDaily');
        instCharts.anDaily = new Chart(document.getElementById('anChartDaily'), {
            type: 'line',
            data: { labels: trends.daily.map((d) => d.date), datasets: [{ label: 'Daily', data: trends.daily.map((d) => d.count), borderColor: '#089546', backgroundColor: 'rgba(8,149,70,0.14)', fill: true }] },
            options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } },
        });

        destroyChart('anWeekly');
        instCharts.anWeekly = new Chart(document.getElementById('anChartWeekly'), {
            type: 'bar',
            data: { labels: trends.weekly.slice(-20).map((w) => w.week), datasets: [{ label: 'Weekly', data: trends.weekly.slice(-20).map((w) => w.count), backgroundColor: '#0f766e', borderRadius: 4 }] },
            options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } },
        });

        destroyChart('anMonthly');
        instCharts.anMonthly = new Chart(document.getElementById('anChartMonthly'), {
            type: 'bar',
            data: { labels: trends.monthly.map((m) => m.month), datasets: [{ label: 'Monthly', data: trends.monthly.map((m) => m.count), backgroundColor: '#7c3aed', borderRadius: 4 }] },
            options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } },
        });

        destroyChart('anStudStaff');
        instCharts.anStudStaff = new Chart(document.getElementById('anChartStudentStaff'), {
            type: 'doughnut',
            data: { labels: ['Students', 'Staff', 'Leadership / Captains'], datasets: [{ data: [executive.totalStudents, executive.totalStaff, executive.totalLeadershipAndOther], backgroundColor: ['#089546', '#0284c7', '#d97706'] }] },
            options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom' } } },
        });

        destroyChart('anCampus');
        const topCC = (campusCaptains || []).slice(0, 12);
        instCharts.anCampus = new Chart(document.getElementById('anChartCampusCaps'), {
            type: 'bar',
            data: {
                labels: topCC.map((c) => c.name),
                datasets: [
                    { label: 'Total', data: topCC.map((c) => c.totalAttributed), backgroundColor: '#089546' },
                    { label: 'Period', data: topCC.map((c) => c.periodAttributed), backgroundColor: '#0284c7' },
                ],
            },
            options: { indexAxis: 'y', responsive: true, maintainAspectRatio: false },
        });

        destroyChart('anStaff');
        const topSC = (staffCaptains || []).slice(0, 12);
        instCharts.anStaff = new Chart(document.getElementById('anChartStaffCaps'), {
            type: 'bar',
            data: {
                labels: topSC.map((c) => c.name),
                datasets: [
                    { label: 'Total', data: topSC.map((c) => c.totalAttributed), backgroundColor: '#0f766e' },
                    { label: 'Period', data: topSC.map((c) => c.periodAttributed), backgroundColor: '#7c3aed' },
                ],
            },
            options: { indexAxis: 'y', responsive: true, maintainAspectRatio: false },
        });
    }

    function renderValidationSection() {
        if (!portalData) return;
        const ov = portalData.validation.overall;
        document.getElementById('valKpiGrid').innerHTML = `
            <div class="kpi-card"><div class="kpi-label">Total Institution Members</div><div class="kpi-val">${fmtNum(ov.totalMembers)}</div><div class="kpi-sub">Validation audit scope</div></div>
            <div class="kpi-card"><div class="kpi-label">PVC Validated</div><div class="kpi-val" style="color:#059669;">${fmtNum(ov.pvcValidated)} (${fmtPct(ov.pvcValidationPct)})</div><div class="kpi-sub">Not validated: ${fmtNum(ov.pvcNotValidated)}</div></div>
            <div class="kpi-card"><div class="kpi-label">VIN Validated</div><div class="kpi-val" style="color:#0284c7;">${fmtNum(ov.vinValidated)} (${fmtPct(ov.vinValidationPct)})</div><div class="kpi-sub">Not validated: ${fmtNum(ov.vinNotValidated)}</div></div>
            <div class="kpi-card"><div class="kpi-label">Both Validated</div><div class="kpi-val">${fmtNum(ov.bothValidated)}</div><div class="kpi-sub">Neither: ${fmtNum(ov.neitherValidated)}</div></div>
        `;

        // Low validation table (< 70%)
        const lowBody = document.getElementById('lowValTableBody');
        const lowCombined = [
            ...(portalData.campusCaptains || []),
            ...(portalData.staffCaptains || []),
        ].filter((c) => c.totalAttributed > 0 && (c.pvcValidationPct < 70 || c.vinValidationPct < 70));

        lowBody.innerHTML = lowCombined.length
            ? lowCombined
                  .map(
                      (c) => `
                <tr>
                    <td><strong>${esc(c.name)}</strong></td>
                    <td>${esc(c.role)}</td>
                    <td>${fmtNum(c.totalAttributed)}</td>
                    <td>${fmtNum(c.pvcValidatedCount)} (<span style="color:${c.pvcValidationPct < 70 ? '#dc2626' : '#059669'}; font-weight:700;">${fmtPct(c.pvcValidationPct)}</span>)</td>
                    <td>${fmtNum(c.vinValidatedCount)} (<span style="color:${c.vinValidationPct < 70 ? '#dc2626' : '#059669'}; font-weight:700;">${fmtPct(c.vinValidationPct)}</span>)</td>
                    <td><button type="button" class="btn-primary" style="padding:4px 10px; font-size:0.75rem;" onclick="window.openCaptainDetail('${c._id}')">Inspect</button></td>
                </tr>
            `
                  )
                  .join('')
            : '<tr><td colspan="6" style="text-align:center; padding:1.4rem; color:#059669; font-weight:600;">No captains with attributed members fall below 70% PVC or VIN validation rate.</td></tr>';

        if (typeof Chart === 'undefined') return;

        destroyChart('valPvc');
        instCharts.valPvc = new Chart(document.getElementById('valChartPvc'), {
            type: 'doughnut',
            data: { labels: ['PVC Validated', 'PVC Not Validated'], datasets: [{ data: [ov.pvcValidated, ov.pvcNotValidated], backgroundColor: ['#059669', '#dc2626'] }] },
            options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom' } } },
        });

        destroyChart('valVin');
        instCharts.valVin = new Chart(document.getElementById('valChartVin'), {
            type: 'doughnut',
            data: { labels: ['VIN Validated', 'VIN Not Validated'], datasets: [{ data: [ov.vinValidated, ov.vinNotValidated], backgroundColor: ['#0284c7', '#ea580c'] }] },
            options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom' } } },
        });

        destroyChart('valCapRates');
        const cc = (portalData.campusCaptains || []).filter((c) => c.totalAttributed > 0).slice(0, 12);
        instCharts.valCapRates = new Chart(document.getElementById('valChartCampusRates'), {
            type: 'bar',
            data: {
                labels: cc.map((c) => c.name),
                datasets: [
                    { label: 'PVC %', data: cc.map((c) => c.pvcValidationPct), backgroundColor: '#059669' },
                    { label: 'VIN %', data: cc.map((c) => c.vinValidationPct), backgroundColor: '#0284c7' },
                ],
            },
            options: { responsive: true, maintainAspectRatio: false, scales: { y: { max: 100 } } },
        });

        destroyChart('valStaffRates');
        const sc = (portalData.staffCaptains || []).filter((c) => c.totalAttributed > 0).slice(0, 12);
        instCharts.valStaffRates = new Chart(document.getElementById('valChartStaffRates'), {
            type: 'bar',
            data: {
                labels: sc.map((c) => c.name),
                datasets: [
                    { label: 'PVC %', data: sc.map((c) => c.pvcValidationPct), backgroundColor: '#0f766e' },
                    { label: 'VIN %', data: sc.map((c) => c.vinValidationPct), backgroundColor: '#7c3aed' },
                ],
            },
            options: { responsive: true, maintainAspectRatio: false, scales: { y: { max: 100 } } },
        });
    }

    // ── PAGINATED MEMBERS ──
    async function loadMembers() {
        const tbody = document.getElementById('membersTableBody');
        tbody.innerHTML = '<tr><td colspan="10" style="text-align:center; padding:1.5rem;">Loading members...</td></tr>';

        const p = getPeriodParams();
        p.set('page', String(memPage));
        p.set('limit', '25');

        const search = (document.getElementById('memSearch')?.value || '').trim();
        const category = document.getElementById('memCategory')?.value || 'all';
        const ccId = document.getElementById('memCampusCap')?.value || 'ALL';
        const scId = document.getElementById('memStaffCap')?.value || 'ALL';
        const pvcStatus = document.getElementById('memPvcStatus')?.value || 'all';
        const vinStatus = document.getElementById('memVinStatus')?.value || 'all';
        const [sortBy, sortDir] = (document.getElementById('memSort')?.value || 'createdAt:desc').split(':');

        if (search) p.set('search', search);
        if (category !== 'all') p.set('category', category);
        if (ccId !== 'ALL') p.set('campusCaptainId', ccId);
        else if (scId !== 'ALL') p.set('staffCaptainId', scId);
        if (pvcStatus !== 'all') p.set('pvcStatus', pvcStatus);
        if (vinStatus !== 'all') p.set('vinStatus', vinStatus);
        p.set('sortBy', sortBy);
        p.set('sortDir', sortDir);

        try {
            const res = await apiFetch(`${getApiPrefix()}/members?${p.toString()}`);
            const json = await res.json();
            if (!res.ok || !json.success) {
                tbody.innerHTML = `<tr><td colspan="10" style="text-align:center; color:#dc2626;">${esc(json.message)}</td></tr>`;
                return;
            }
            const d = json.data;
            memTotalPages = d.totalPages;
            document.getElementById('memPageInfo').textContent = `Page ${d.page} of ${d.totalPages} (${fmtNum(d.total)} matching records)`;
            document.getElementById('memPrevBtn').disabled = d.page <= 1;
            document.getElementById('memNextBtn').disabled = d.page >= d.totalPages;

            if (!d.items.length) {
                tbody.innerHTML = '<tr><td colspan="10" style="text-align:center; padding:1.5rem;">No members match selected filters.</td></tr>';
                return;
            }

            tbody.innerHTML = d.items
                .map(
                    (m) => `
                <tr>
                    <td><strong>${esc(m.fullName)}</strong></td>
                    <td><span class="badge badge-neutral">${esc(m.volunteerPost)}</span></td>
                    <td>${esc(m.phone)}</td>
                    <td style="font-size:0.8rem;">${esc(m.email)}</td>
                    <td>${esc(m.lgaOfRegistration)}</td>
                    <td>${esc(m.attributedCaptainName)}</td>
                    <td>${m.pvcValidated ? '<span class="badge badge-pos">Validated</span>' : '<span class="badge badge-neg">Unvalidated</span>'}</td>
                    <td>${m.vinValidated ? '<span class="badge badge-pos">Valid</span>' : '<span class="badge badge-neg">Invalid</span>'}</td>
                    <td><code style="font-size:0.78rem;">${esc(m.maskedVin)}</code></td>
                    <td style="font-size:0.8rem;">${esc(m.createdAtDisplay)}</td>
                </tr>
            `
                )
                .join('');
        } catch (err) {
            tbody.innerHTML = '<tr><td colspan="10" style="text-align:center; color:#dc2626;">Error loading member records.</td></tr>';
        }
    }

    // ── CAPTAIN DETAIL MODAL ──
    window.openCaptainDetail = async function (captainId) {
        currentCapId = captainId;
        capMemPage = 1;
        document.getElementById('captainDetailModal').classList.add('active');
        await fetchCaptainDetail();
    };

    async function fetchCaptainDetail() {
        if (!currentCapId) return;
        const p = getPeriodParams();
        p.set('page', String(capMemPage));
        p.set('limit', '15');

        document.getElementById('capDetailMembersBody').innerHTML =
            '<tr><td colspan="7" style="text-align:center; padding:1.2rem;">Loading captain activity...</td></tr>';

        try {
            const res = await apiFetch(`${getApiPrefix()}/captains/${encodeURIComponent(currentCapId)}?${p.toString()}`);
            const json = await res.json();
            if (!res.ok || !json.success) {
                showToast(json.message || 'Failed to load captain details.', 'error');
                return;
            }
            capDetailData = json.data;
            const c = capDetailData.captain;
            document.getElementById('capModalTitle').textContent = `${c.role === 'Staff Captains' ? 'Staff Captain' : 'Campus Captain'}: ${c.fullName}`;
            document.getElementById('capModalSub').textContent = `Institution: ${c.institution} | Code: ${c.couponCode || '—'} | Phone: ${c.phone} | Email: ${c.email}`;

            document.getElementById('capDetailKpis').innerHTML = `
                <div class="kpi-card"><div class="kpi-label">Total Registrations</div><div class="kpi-val">${fmtNum(c.totalAttributed)}</div><div class="kpi-sub">Selected period: ${fmtNum(c.periodAttributed)}</div></div>
                <div class="kpi-card"><div class="kpi-label">PVC Validated</div><div class="kpi-val" style="color:#059669;">${fmtNum(c.pvcValidated)} (${fmtPct(c.pvcValidationPct)})</div><div class="kpi-sub">Not validated: ${fmtNum(c.pvcNotValidated)}</div></div>
                <div class="kpi-card"><div class="kpi-label">VIN Validated</div><div class="kpi-val" style="color:#0284c7;">${fmtNum(c.vinValidated)} (${fmtPct(c.vinValidationPct)})</div><div class="kpi-sub">Not validated: ${fmtNum(c.vinNotValidated)}</div></div>
                <div class="kpi-card"><div class="kpi-label">Period Growth</div><div class="kpi-val">${c.growthCount !== null ? (c.growthCount >= 0 ? '+' : '') + fmtNum(c.growthCount) : 'N/A'}</div><div class="kpi-sub">${c.growthPct !== null ? `${c.growthPct >= 0 ? '+' : ''}${c.growthPct}% vs prev` : 'Baseline comparison'}</div></div>
            `;

            renderCapTrendChart();

            const mem = capDetailData.members;
            capMemTotalPages = mem.totalPages;
            document.getElementById('capMemPageInfo').textContent = `Page ${mem.page} of ${mem.totalPages} (${fmtNum(mem.total)} attributed members)`;
            document.getElementById('capMemPrevBtn').disabled = mem.page <= 1;
            document.getElementById('capMemNextBtn').disabled = mem.page >= mem.totalPages;

            document.getElementById('capDetailMembersBody').innerHTML = mem.items.length
                ? mem.items
                      .map(
                          (m) => `
                    <tr>
                        <td><strong>${esc(m.fullName)}</strong></td>
                        <td>${esc(m.category)}</td>
                        <td>${esc(m.phone)}</td>
                        <td>${m.pvcValidated ? '<span class="badge badge-pos">Yes</span>' : '<span class="badge badge-neg">No</span>'}</td>
                        <td>${m.vinValidated ? '<span class="badge badge-pos">Valid</span>' : '<span class="badge badge-neg">Invalid</span>'}</td>
                        <td><code>${esc(m.maskedVin)}</code></td>
                        <td>${esc(m.createdAtDisplay)}</td>
                    </tr>
                `
                      )
                      .join('')
                : '<tr><td colspan="7" style="text-align:center; padding:1.2rem;">No attributed members in this period.</td></tr>';
        } catch (err) {
            showToast('Failed to load captain profile.', 'error');
        }
    }

    function renderCapTrendChart() {
        if (!capDetailData || typeof Chart === 'undefined') return;
        destroyChart('capDetail');
        const series = capDetailData.trends[capTrendMode] || [];
        instCharts.capDetail = new Chart(document.getElementById('capDetailChart'), {
            type: capTrendMode === 'daily' ? 'line' : 'bar',
            data: {
                labels: series.map((x) => x.date || x.week || x.month),
                datasets: [{
                    label: 'Attributed Registrations',
                    data: series.map((x) => x.count),
                    borderColor: '#089546',
                    backgroundColor: capTrendMode === 'daily' ? 'rgba(8,149,70,0.16)' : '#089546',
                    fill: capTrendMode === 'daily',
                }],
            },
            options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } },
        });
    }

    // ── EXPORT DOWNLOADS ──
    async function downloadInstitutionReport(format) {
        const p = getPeriodParams();
        const capId = document.getElementById('repCaptain')?.value || 'ALL';
        const memType = document.getElementById('repMembership')?.value || 'combined';
        const valStatus = document.getElementById('repValStatus')?.value || 'all';

        if (capId !== 'ALL') p.set('captainId', capId);
        p.set('membershipType', memType);
        if (valStatus !== 'all') p.set('validationStatus', valStatus);

        const statusEl = document.getElementById('exportStatusText');
        const btnEx = document.getElementById('btnExportInstExcel');
        const btnPdf = document.getElementById('btnExportInstPdf');
        btnEx.disabled = true;
        btnPdf.disabled = true;
        statusEl.innerHTML = `<i class="fas fa-spinner fa-spin"></i> Generating institution ${format.toUpperCase()} report...`;

        try {
            const endpoint = format === 'excel' ? 'export/excel' : 'export/pdf';
            const res = await apiFetch(`${getApiPrefix()}/${endpoint}?${p.toString()}`);
            if (!res.ok) {
                const errJson = await res.json().catch(() => ({}));
                throw new Error(errJson.message || 'Export failed.');
            }
            const blob = await res.blob();
            const disp = res.headers.get('Content-Disposition') || '';
            const match = disp.match(/filename="([^"]+)"/i);
            const filename = match ? match[1] : `Institution_Report.${format === 'excel' ? 'xlsx' : 'pdf'}`;

            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = filename;
            document.body.appendChild(a);
            a.click();
            a.remove();
            URL.revokeObjectURL(url);

            statusEl.textContent = `${format.toUpperCase()} report downloaded (${filename}).`;
            showToast(`${format.toUpperCase()} report downloaded!`, 'success');
        } catch (err) {
            statusEl.textContent = err.message || 'Failed to generate report.';
            showToast(err.message || 'Export failed.', 'error');
        } finally {
            btnEx.disabled = false;
            btnPdf.disabled = false;
        }
    }

    // ── NAVIGATION & EVENT LISTENERS ──
    function switchView(viewName) {
        document.querySelectorAll('.inst-view').forEach((v) => v.classList.remove('active'));
        document.querySelectorAll('.sidebar-menu .nav-link').forEach((l) => l.classList.remove('active'));
        document.getElementById(`view-${viewName}`)?.classList.add('active');
        document.querySelector(`.sidebar-menu .nav-link[data-view="${viewName}"]`)?.classList.add('active');

        const titles = {
            overview: 'Overview',
            campusCaptains: 'Campus Captains',
            staffCaptains: 'Staff Captains',
            registrationAnalysis: 'Registration Analysis',
            validation: 'PVC & VIN Validation',
            members: 'Members',
            reports: 'Reports',
            accountSettings: 'Account Settings',
        };
        document.getElementById('currentViewTitle').textContent = titles[viewName] || 'Institutional Dashboard';
        document.getElementById('sidebar').classList.remove('open');
        document.getElementById('sidebarBackdrop').classList.remove('active');
    }

    function bindEvents() {
        document.querySelectorAll('.sidebar-menu .nav-link').forEach((link) => {
            link.addEventListener('click', () => switchView(link.getAttribute('data-view')));
        });

        document.getElementById('mobileMenuToggle').addEventListener('click', () => {
            document.getElementById('sidebar').classList.add('open');
            document.getElementById('sidebarBackdrop').classList.add('active');
        });
        document.getElementById('sidebarCloseBtn').addEventListener('click', () => {
            document.getElementById('sidebar').classList.remove('open');
            document.getElementById('sidebarBackdrop').classList.remove('active');
        });
        document.getElementById('sidebarBackdrop').addEventListener('click', () => {
            document.getElementById('sidebar').classList.remove('open');
            document.getElementById('sidebarBackdrop').classList.remove('active');
        });

        document.getElementById('globalPeriod').addEventListener('change', function () {
            const show = this.value === 'custom';
            document.getElementById('customStartWrap').style.display = show ? 'block' : 'none';
            document.getElementById('customEndWrap').style.display = show ? 'block' : 'none';
        });

        document.getElementById('applyPeriodBtn').addEventListener('click', () => {
            memPage = 1;
            loadDashboardAnalytics();
            loadMembers();
        });
        document.getElementById('refreshBtn').addEventListener('click', () => {
            loadDashboardAnalytics();
            loadMembers();
        });

        document.getElementById('campusCapSearch').addEventListener('input', renderCampusCaptainsTable);
        document.getElementById('campusCapSort').addEventListener('change', renderCampusCaptainsTable);
        document.getElementById('staffCapSearch').addEventListener('input', renderStaffCaptainsTable);
        document.getElementById('staffCapSort').addEventListener('change', renderStaffCaptainsTable);

        document.getElementById('memCampusCap').addEventListener('change', function () {
            if (this.value !== 'ALL') document.getElementById('memStaffCap').value = 'ALL';
        });
        document.getElementById('memStaffCap').addEventListener('change', function () {
            if (this.value !== 'ALL') document.getElementById('memCampusCap').value = 'ALL';
        });
        document.getElementById('memFilterBtn').addEventListener('click', () => { memPage = 1; loadMembers(); });
        document.getElementById('memPrevBtn').addEventListener('click', () => { if (memPage > 1) { memPage--; loadMembers(); } });
        document.getElementById('memNextBtn').addEventListener('click', () => { if (memPage < memTotalPages) { memPage++; loadMembers(); } });

        document.getElementById('closeCapModalBtn').addEventListener('click', () => {
            document.getElementById('captainDetailModal').classList.remove('active');
        });
        document.querySelectorAll('[data-cap-trend]').forEach((btn) => {
            btn.addEventListener('click', function () {
                capTrendMode = this.getAttribute('data-cap-trend');
                document.querySelectorAll('[data-cap-trend]').forEach((b) => { b.style.opacity = b === this ? '1' : '0.65'; });
                renderCapTrendChart();
            });
        });
        document.getElementById('capMemPrevBtn').addEventListener('click', () => { if (capMemPage > 1) { capMemPage--; fetchCaptainDetail(); } });
        document.getElementById('capMemNextBtn').addEventListener('click', () => { if (capMemPage < capMemTotalPages) { capMemPage++; fetchCaptainDetail(); } });

        document.getElementById('btnExportInstExcel').addEventListener('click', () => downloadInstitutionReport('excel'));
        document.getElementById('btnExportInstPdf').addEventListener('click', () => downloadInstitutionReport('pdf'));

        document.getElementById('profileForm')?.addEventListener('submit', async (e) => {
            e.preventDefault();
            const fullName = document.getElementById('setFullName').value.trim();
            const phone = document.getElementById('setPhone').value.trim();
            const title = document.getElementById('setTitle').value.trim();
            const res = await apiFetch(`${API_BASE}/institution/account/profile`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ fullName, phone, title }),
            });
            const json = await res.json();
            if (res.ok && json.success) {
                repProfile = { ...repProfile, ...json.representative };
                document.getElementById('repName').textContent = repProfile.fullName;
                showToast('Profile updated successfully.', 'success');
            } else {
                showToast(json.message || 'Failed to update profile.', 'error');
            }
        });

        document.getElementById('passwordForm')?.addEventListener('submit', async (e) => {
            e.preventDefault();
            const currentPassword = document.getElementById('curPassword').value;
            const newPassword = document.getElementById('newPassword').value;
            const confirm = document.getElementById('confirmNewPassword').value;
            if (newPassword !== confirm) {
                showToast('New passwords do not match.', 'error');
                return;
            }
            const res = await apiFetch(`${API_BASE}/institution/account/change-password`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ currentPassword, newPassword }),
            });
            const json = await res.json();
            if (res.ok && json.success) {
                document.getElementById('passwordForm').reset();
                showToast('Password updated successfully.', 'success');
            } else {
                showToast(json.message || 'Failed to change password.', 'error');
            }
        });

        document.getElementById('logoutBtn').addEventListener('click', () => {
            if (isMonitorMode) {
                window.location.href = '../admin/dashboard.html';
            } else {
                localStorage.removeItem('institutionToken');
                localStorage.removeItem('institutionRep');
                window.location.href = 'login.html';
            }
        });
    }

    (async function start() {
        bindEvents();
        const ok = await initAuthAndHeader();
        if (ok) {
            await Promise.all([loadDashboardAnalytics(), loadMembers()]);
        }
    })();
})();
