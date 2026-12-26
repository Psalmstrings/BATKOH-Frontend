/**
 * PBAT-KOH TEMA — Frontend Admin Analytics & Reporting Controller
 * Integrates seamlessly with dashboard.html without altering existing dashboard logic.
 */

(function () {
    let arInitialized = false;
    let arFilterOptionsLoaded = false;
    let arData = null;
    let arCharts = {};
    let arInstSort = { key: 'totalMembers', dir: 'desc' };
    let arCapSort = { key: 'totalAttributed', dir: 'desc' };
    let arTrendTab = 'daily';
    let arActiveSubtab = 'all';

    function getToken() {
        return localStorage.getItem('adminToken');
    }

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

    function fmtGrowthBadge(count, pct) {
        if (count === null || count === undefined) {
            return '<span class="ar-pill-neutral">N/A</span>';
        }
        const sign = count >= 0 ? '+' : '';
        const cls = count > 0 ? 'ar-pill-pos' : count < 0 ? 'ar-pill-neg' : 'ar-pill-neutral';
        if (pct === null || pct === undefined) {
            return `<span class="${cls}">${sign}${fmtNum(count)} (0 base)</span>`;
        }
        return `<span class="${cls}">${sign}${fmtNum(count)} (${pct >= 0 ? '+' : ''}${Number(pct).toFixed(1)}%)</span>`;
    }

    function getFilterValues() {
        const period = document.getElementById('arPeriod')?.value || 'last30days';
        const startDate = document.getElementById('arStartDate')?.value || '';
        const endDate = document.getElementById('arEndDate')?.value || '';
        const institution = document.getElementById('arInstitution')?.value || 'ALL';
        const membershipType = document.getElementById('arMembership')?.value || 'combined';
        const leaderId = document.getElementById('arLeader')?.value || 'ALL';
        const reportType = document.getElementById('arReportType')?.value || 'comprehensive';
        return { period, startDate, endDate, institution, membershipType, leaderId, reportType };
    }

    function buildQueryString(f) {
        const params = new URLSearchParams();
        params.set('period', f.period);
        if (f.period === 'custom') {
            if (f.startDate) params.set('startDate', f.startDate);
            if (f.endDate) params.set('endDate', f.endDate);
        }
        params.set('institution', f.institution);
        params.set('membershipType', f.membershipType);
        params.set('leaderId', f.leaderId);
        params.set('reportType', f.reportType);
        return params.toString();
    }

    function setProgress(active, pct = 0, label = '') {
        const banner = document.getElementById('arProgressBanner');
        const bar = document.getElementById('arProgressBar');
        const textEl = document.getElementById('arProgressLabel');
        const pctEl = document.getElementById('arProgressPct');
        if (!banner) return;
        if (!active) {
            banner.classList.remove('active');
            return;
        }
        banner.classList.add('active');
        if (bar) bar.style.width = `${Math.min(100, Math.max(5, pct))}%`;
        if (textEl) textEl.textContent = label;
        if (pctEl) pctEl.textContent = `${Math.round(pct)}%`;
    }

    function setButtonsBusy(busy) {
        ['arBtnGenerate', 'arBtnExcel', 'arBtnPdf'].forEach((id) => {
            const el = document.getElementById(id);
            if (el) el.disabled = busy;
        });
    }

    async function loadFilterOptions() {
        if (arFilterOptionsLoaded) return;
        const token = getToken();
        if (!token) return;
        try {
            const res = await BATKOH_API.fetch(`${API_BASE}/admin/analytics/filters`, {
                headers: { Authorization: `Bearer ${token}` },
            });
            const json = await res.json();
            if (!res.ok || !json.success) return;

            const instSel = document.getElementById('arInstitution');
            const leaderSel = document.getElementById('arLeader');
            if (instSel) {
                const cur = instSel.value;
                instSel.innerHTML = '<option value="ALL">All Institutions</option>';
                (json.data.institutions || []).forEach((inst) => {
                    const opt = document.createElement('option');
                    opt.value = inst;
                    opt.textContent = inst;
                    instSel.appendChild(opt);
                });
                if (cur) instSel.value = cur;
            }
            if (leaderSel) {
                window.__arAllLeaders = json.data.leaders || [];
                populateLeaderSelect('ALL');
            }
            arFilterOptionsLoaded = true;
        } catch (err) {
            console.error('Failed to load analytics filters:', err);
        }
    }

    function populateLeaderSelect(instFilter) {
        const leaderSel = document.getElementById('arLeader');
        if (!leaderSel) return;
        const leaders = window.__arAllLeaders || [];
        const prev = leaderSel.value;
        leaderSel.innerHTML = '<option value="ALL">All Captains &amp; Coordinators</option>';
        leaders
            .filter((l) => instFilter === 'ALL' || l.institution === instFilter)
            .forEach((l) => {
                const opt = document.createElement('option');
                opt.value = l._id;
                opt.textContent = `${l.fullName} (${l.role} — ${l.institution}${l.couponCode ? ' | ' + l.couponCode : ''})`;
                leaderSel.appendChild(opt);
            });
        if ([...leaderSel.options].some((o) => o.value === prev)) {
            leaderSel.value = prev;
        }
    }

    function toggleCustomDatesVisibility() {
        const period = document.getElementById('arPeriod')?.value;
        const customWrapStart = document.getElementById('arCustomStartWrap');
        const customWrapEnd = document.getElementById('arCustomEndWrap');
        const show = period === 'custom';
        if (customWrapStart) customWrapStart.style.display = show ? 'block' : 'none';
        if (customWrapEnd) customWrapEnd.style.display = show ? 'block' : 'none';
    }

    async function generateAnalyticsReport() {
        const f = getFilterValues();
        if (f.period === 'custom') {
            if (!f.startDate || !f.endDate) {
                showToast('Please select both Start Date and End Date for a custom range.', 'error');
                return;
            }
            if (f.startDate > f.endDate) {
                showToast('Start Date cannot be later than End Date.', 'error');
                return;
            }
        }

        const token = getToken();
        if (!token) {
            window.location.href = 'login.html';
            return;
        }

        setButtonsBusy(true);
        setProgress(true, 30, 'Running MongoDB analytics aggregation...');

        try {
            const qs = buildQueryString(f);
            const res = await BATKOH_API.fetch(`${API_BASE}/admin/analytics/overview?${qs}`, {
                headers: { Authorization: `Bearer ${token}` },
            });
            setProgress(true, 75, 'Rendering charts and performance tables...');
            const json = await res.json();

            if (!res.ok || !json.success) {
                throw new Error(json.message || 'Failed to generate analytics report.');
            }

            arData = json.data;
            renderAnalyticsReport(arData);

            // Auto-align view focus with selected reportType
            const typeMap = {
                comprehensive: 'all',
                executive: 'executive',
                institution: 'institutions',
                captain: 'captains',
                trends: 'trends',
                validation: 'validation',
            };
            switchSubtab(typeMap[f.reportType] || 'all');

            setProgress(true, 100, 'Analytics report generated successfully.');
            setTimeout(() => setProgress(false), 700);
            showToast('Analytics report generated from live database records.', 'success');
        } catch (err) {
            console.error('Analytics report error:', err);
            setProgress(false);
            showToast(err.message || 'Error generating analytics report.', 'error');
        } finally {
            setButtonsBusy(false);
        }
    }

    async function downloadReportFile(format) {
        const f = getFilterValues();
        if (f.period === 'custom' && (!f.startDate || !f.endDate || f.startDate > f.endDate)) {
            showToast('Please enter a valid custom date range before downloading.', 'error');
            return;
        }

        const token = getToken();
        if (!token) {
            window.location.href = 'login.html';
            return;
        }

        setButtonsBusy(true);
        setProgress(true, 12, `Starting ${format.toUpperCase()} report generation job...`);

        try {
            const startRes = await BATKOH_API.fetch(`${API_BASE}/admin/analytics/jobs/export`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${token}`,
                },
                body: JSON.stringify({ ...f, format }),
            });
            const startJson = await startRes.json();
            if (!startRes.ok || !startJson.success) {
                throw new Error(startJson.message || `Failed to start ${format.toUpperCase()} export.`);
            }

            const jobId = startJson.jobId;
            let jobStatus = startJson;

            while (jobStatus.status === 'processing') {
                await new Promise((r) => setTimeout(r, 450));
                const pollRes = await BATKOH_API.fetch(`${API_BASE}/admin/analytics/jobs/${jobId}`, {
                    headers: { Authorization: `Bearer ${token}` },
                });
                const pollJson = await pollRes.json();
                if (!pollRes.ok || !pollJson.success) {
                    throw new Error(pollJson.message || 'Export job status check failed.');
                }
                jobStatus = pollJson;
                setProgress(true, jobStatus.progress || 50, jobStatus.stage || 'Processing...');
            }

            if (jobStatus.status === 'failed') {
                throw new Error(jobStatus.error || `Failed to build ${format.toUpperCase()} report.`);
            }

            setProgress(true, 96, 'Downloading file...');
            const dlRes = await BATKOH_API.fetch(`${API_BASE}/admin/analytics/jobs/${jobId}/download`, {
                headers: { Authorization: `Bearer ${token}` },
            });
            if (!dlRes.ok) {
                throw new Error('Failed to download generated file.');
            }

            const blob = await dlRes.blob();
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download =
                jobStatus.filename ||
                `PBAT_KOH_TEMA_Report_${new Date().toISOString().slice(0, 10)}.${format === 'excel' ? 'xlsx' : 'pdf'}`;
            document.body.appendChild(a);
            a.click();
            a.remove();
            URL.revokeObjectURL(url);

            setProgress(true, 100, `${format.toUpperCase()} report downloaded.`);
            setTimeout(() => setProgress(false), 900);
            showToast(`${format.toUpperCase()} report downloaded successfully!`, 'success');
        } catch (err) {
            console.error('Export download error:', err);
            setProgress(false);
            showToast(err.message || `Failed to download ${format.toUpperCase()} report.`, 'error');
        } finally {
            setButtonsBusy(false);
        }
    }

    function switchSubtab(tab) {
        arActiveSubtab = tab;
        document.querySelectorAll('.ar-subtab-btn').forEach((b) => {
            b.classList.toggle('active', b.getAttribute('data-ar-tab') === tab);
        });
        const panels = document.querySelectorAll('.ar-section-panel');
        panels.forEach((p) => {
            if (tab === 'all') {
                p.classList.add('active');
            } else {
                p.classList.toggle('active', p.getAttribute('data-ar-panel') === tab);
            }
        });
    }

    function destroyChart(key) {
        if (arCharts[key]) {
            arCharts[key].destroy();
            delete arCharts[key];
        }
    }

    function renderAnalyticsReport(data) {
        const container = document.getElementById('arReportContent');
        if (container) container.style.display = 'block';

        const { meta, executive, institutions, workRate, captains, captainInsights, trends, validation } = data;

        // Meta Strip
        const metaStrip = document.getElementById('arMetaStrip');
        if (metaStrip) {
            metaStrip.innerHTML = `
                <span><i class="fas fa-calendar-alt"></i> <strong>Period:</strong> ${esc(meta.filters.periodTitle)}</span>
                <span><i class="fas fa-exchange-alt"></i> <strong>Comparison:</strong> ${esc(meta.filters.comparisonLabel)}</span>
                <span><i class="fas fa-university"></i> <strong>Institution:</strong> ${esc(meta.filters.institution)}</span>
                <span><i class="fas fa-users"></i> <strong>Membership:</strong> ${esc(meta.filters.membershipType)}</span>
                <span><i class="fas fa-user-tie"></i> <strong>Leader:</strong> ${esc(meta.filters.leaderName)}</span>
                <span><i class="fas fa-clock"></i> <strong>Generated:</strong> ${esc(meta.generatedAtDisplay)}</span>
            `;
        }

        // 1. Executive KPI Cards
        const kpiGrid = document.getElementById('arExecKpiGrid');
        if (kpiGrid) {
            const growthCls =
                executive.registrationGrowthCount > 0
                    ? 'pos'
                    : executive.registrationGrowthCount < 0
                    ? 'neg'
                    : '';
            const growthSub =
                executive.previousPeriodRegistrations === null
                    ? 'All-time cumulative scope'
                    : executive.registrationGrowthPct !== null
                    ? `${executive.registrationGrowthCount >= 0 ? '+' : ''}${fmtNum(executive.registrationGrowthCount)} (${executive.registrationGrowthPct >= 0 ? '+' : ''}${executive.registrationGrowthPct}%) vs ${fmtNum(executive.previousPeriodRegistrations)} prev`
                    : `${executive.registrationGrowthCount >= 0 ? '+' : ''}${fmtNum(executive.registrationGrowthCount)} vs ${fmtNum(executive.previousPeriodRegistrations)} prev (0 baseline)`;

            kpiGrid.innerHTML = `
                <div class="ar-kpi-card"><div class="ar-kpi-label">Total Registered Members</div><div class="ar-kpi-val">${fmtNum(executive.totalRegistered)}</div><div class="ar-kpi-sub">All roles in selected scope</div></div>
                <div class="ar-kpi-card"><div class="ar-kpi-label">Student Registrations</div><div class="ar-kpi-val" style="color:#089546;">${fmtNum(executive.totalStudents)}</div><div class="ar-kpi-sub">${fmtPct(executive.totalRegistered ? (executive.totalStudents / executive.totalRegistered) * 100 : 0)} of scope</div></div>
                <div class="ar-kpi-card"><div class="ar-kpi-label">Staff Registrations</div><div class="ar-kpi-val" style="color:#0284c7;">${fmtNum(executive.totalStaff)}</div><div class="ar-kpi-sub">${fmtPct(executive.totalRegistered ? (executive.totalStaff / executive.totalRegistered) * 100 : 0)} of scope</div></div>
                <div class="ar-kpi-card"><div class="ar-kpi-label">Campus Coordinators</div><div class="ar-kpi-val">${fmtNum(executive.totalCampusCoordinators)}</div><div class="ar-kpi-sub">All coordinators: ${fmtNum(executive.totalAllCoordinators)}</div></div>
                <div class="ar-kpi-card"><div class="ar-kpi-label">Campus Captains</div><div class="ar-kpi-val">${fmtNum(executive.totalCampusCaptains)}</div><div class="ar-kpi-sub">Student mobilization captains</div></div>
                <div class="ar-kpi-card"><div class="ar-kpi-label">Staff Captains</div><div class="ar-kpi-val">${fmtNum(executive.totalStaffCaptains)}</div><div class="ar-kpi-sub">Staff mobilization captains</div></div>
                <div class="ar-kpi-card"><div class="ar-kpi-label">Validated VIN Records</div><div class="ar-kpi-val" style="color:#059669;">${fmtNum(executive.validatedVin)}</div><div class="ar-kpi-sub">${fmtPct(executive.vinValidationPct)} validated (${fmtNum(executive.unvalidatedVin)} unvalidated)</div></div>
                <div class="ar-kpi-card"><div class="ar-kpi-label">Validated PVC Records</div><div class="ar-kpi-val" style="color:#059669;">${fmtNum(executive.validatedPvc)}</div><div class="ar-kpi-sub">${fmtPct(executive.pvcValidationPct)} validated (${fmtNum(executive.unvalidatedPvc)} unvalidated)</div></div>
                <div class="ar-kpi-card"><div class="ar-kpi-label">New in Selected Period</div><div class="ar-kpi-val" style="color:#7c3aed;">${fmtNum(executive.newInPeriod)}</div><div class="ar-kpi-sub ${growthCls}">${esc(growthSub)}</div></div>
            `;
        }

        // Statistical Summary & Disclosures
        const summaryUl = document.getElementById('arExecSummaryList');
        if (summaryUl) {
            summaryUl.innerHTML = (executive.statisticalSummary || [])
                .map((s) => `<li>${esc(s)}</li>`)
                .join('');
        }

        const disclosureEl = document.getElementById('arDataDisclosure');
        if (disclosureEl) {
            const dq = meta.dataQuality;
            disclosureEl.innerHTML = `
                <strong><i class="fas fa-info-circle"></i> Data Integrity &amp; Scope Disclosure:</strong>
                ${fmtNum(dq.recordsWithTimestamp)} of ${fmtNum(dq.totalRecordsInScope)} records carry verified <code>createdAt</code> timestamps
                ${dq.recordsMissingTimestamp > 0 ? `(${fmtNum(dq.recordsMissingTimestamp)} missing timestamps excluded from daily/weekly time-series).` : '(100% timestamped).'}
                Target configuration: <strong>${dq.institutionTargetsConfigured ? 'Configured' : 'Not Configured in Database'}</strong> (target achievement is never fabricated).
                Unattributed registrations (no captain/coordinator code): <strong>${fmtNum(dq.unattributedRecordsCount)}</strong>.
            `;
        }

        // 2. Work-Rate Insights & Institution Table
        const workRateNotice = document.getElementById('arWorkRateNotice');
        if (workRateNotice) {
            workRateNotice.innerHTML = `<strong><i class="fas fa-tachometer-alt"></i> Work-Rate Methodology:</strong> ${esc(workRate.note)}`;
        }
        renderInstitutionTable();

        // Low Activity & Improving Institutions Lists
        const lowList = document.getElementById('arLowActivityInstList');
        if (lowList) {
            lowList.innerHTML = (workRate.lowActivityInstitutions || []).length
                ? workRate.lowActivityInstitutions
                      .map(
                          (i) =>
                              `<li><span><strong>${esc(i.institution)}</strong> (${fmtNum(i.totalMembers)} total)</span><span class="ar-pill-neutral">${fmtNum(i.newInPeriod)} in period</span></li>`
                      )
                      .join('')
                : '<li><span>No institutions in scope</span></li>';
        }
        const impList = document.getElementById('arImprovingInstList');
        if (impList) {
            impList.innerHTML =
                meta.filters.period === 'allTime'
                    ? '<li><span>Select a bounded period to measure period-over-period improvement</span></li>'
                    : (workRate.improvingInstitutions || []).length
                    ? workRate.improvingInstitutions
                          .slice(0, 5)
                          .map(
                              (i) =>
                                  `<li><span><strong>${esc(i.institution)}</strong></span>${fmtGrowthBadge(i.growthCount, i.growthPct)}</li>`
                          )
                          .join('')
                    : '<li><span>No institutions recorded positive growth over the previous period</span></li>';
        }

        // 3. Captain Highlights & Table
        const highTotalEl = document.getElementById('arHighTotalCapsList');
        if (highTotalEl) {
            highTotalEl.innerHTML = (captainInsights.highestTotalOutput || []).length
                ? captainInsights.highestTotalOutput
                      .map(
                          (c) =>
                              `<li><span><strong>${esc(c.name)}</strong> <small>(${esc(c.institution)})</small></span><span class="ar-pill-pos">${fmtNum(c.totalAttributed)} total</span></li>`
                      )
                      .join('')
                : '<li><span>No attributed registrations found</span></li>';
        }
        const highRecentEl = document.getElementById('arHighRecentCapsList');
        if (highRecentEl) {
            highRecentEl.innerHTML = (captainInsights.highestRecentActivity || []).length
                ? captainInsights.highestRecentActivity
                      .map(
                          (c) =>
                              `<li><span><strong>${esc(c.name)}</strong> <small>(${esc(c.institution)})</small></span><span class="ar-pill-pos">${fmtNum(c.periodAttributed)} in period</span></li>`
                      )
                      .join('')
                : '<li><span>No attributed registrations in selected period</span></li>';
        }
        const zeroCapsNote = document.getElementById('arZeroCapsSummary');
        if (zeroCapsNote) {
            zeroCapsNote.innerHTML = `
                <strong>Zero Attributed in Period:</strong> ${fmtNum(captainInsights.leadersWithZeroPeriodOutput)} of ${fmtNum(captainInsights.totalLeaders)} leaders.
                <br><small>${esc(captainInsights.zeroPeriodNote)}</small>
            `;
        }
        renderCaptainTable();

        // 4. Trends Summary & Table
        const trendSummaryEl = document.getElementById('arTrendKpis');
        if (trendSummaryEl) {
            trendSummaryEl.innerHTML = `
                <div class="ar-kpi-card"><div class="ar-kpi-label">Period Registrations</div><div class="ar-kpi-val">${fmtNum(trends.periodTotal)}</div><div class="ar-kpi-sub">${fmtNum(trends.daysInRange)} days in range</div></div>
                <div class="ar-kpi-card"><div class="ar-kpi-label">Active Registration Days</div><div class="ar-kpi-val">${fmtNum(trends.activeDaysCount)}</div><div class="ar-kpi-sub">Avg ${trends.avgDailyRegistrations} / day</div></div>
                <div class="ar-kpi-card"><div class="ar-kpi-label">Peak Single Day</div><div class="ar-kpi-val">${trends.peakDay ? fmtNum(trends.peakDay.count) : '0'}</div><div class="ar-kpi-sub">${trends.peakDay ? esc(trends.peakDay.date) : 'No registrations'}</div></div>
                <div class="ar-kpi-card"><div class="ar-kpi-label">Baseline Before Period</div><div class="ar-kpi-val">${fmtNum(trends.baselineBeforeStart)}</div><div class="ar-kpi-sub">Cumulative start offset</div></div>
            `;
        }
        renderTrendTable();

        // 5. Validation Summary & Tables
        const valKpiEl = document.getElementById('arValidationKpis');
        if (valKpiEl) {
            const ov = validation.overall;
            valKpiEl.innerHTML = `
                <div class="ar-kpi-card"><div class="ar-kpi-label">VIN Validated</div><div class="ar-kpi-val" style="color:#0284c7;">${fmtNum(ov.vinValidated)} (${fmtPct(ov.vinValidationPct)})</div><div class="ar-kpi-sub">Unvalidated: ${fmtNum(ov.vinNotValidated)}</div></div>
                <div class="ar-kpi-card"><div class="ar-kpi-label">PVC Validated</div><div class="ar-kpi-val" style="color:#059669;">${fmtNum(ov.pvcValidated)} (${fmtPct(ov.pvcValidationPct)})</div><div class="ar-kpi-sub">Unvalidated: ${fmtNum(ov.pvcNotValidated)}</div></div>
                <div class="ar-kpi-card"><div class="ar-kpi-label">Both VIN &amp; PVC Valid</div><div class="ar-kpi-val">${fmtNum(ov.bothValidated)}</div><div class="ar-kpi-sub">VIN only: ${fmtNum(ov.vinOnly)} | PVC only: ${fmtNum(ov.pvcOnly)}</div></div>
                <div class="ar-kpi-card"><div class="ar-kpi-label">Neither Validated</div><div class="ar-kpi-val" style="color:#dc2626;">${fmtNum(ov.neitherValidated)}</div><div class="ar-kpi-sub">Of ${fmtNum(ov.totalMembers)} total records</div></div>
            `;
        }
        renderValidationTables();

        // 6. Render All 8 Chart.js Visualizations
        renderCharts(data);
    }

    function renderInstitutionTable() {
        if (!arData) return;
        const tbody = document.getElementById('arInstTableBody');
        if (!tbody) return;

        const q = (document.getElementById('arInstSearch')?.value || '').toLowerCase().trim();
        let rows = (arData.institutions || []).filter((i) =>
            !q || i.institution.toLowerCase().includes(q)
        );

        const { key, dir } = arInstSort;
        rows.sort((a, b) => {
            const va = a[key] ?? -Infinity;
            const vb = b[key] ?? -Infinity;
            if (typeof va === 'string' && typeof vb === 'string') {
                return dir === 'asc' ? va.localeCompare(vb) : vb.localeCompare(va);
            }
            return dir === 'asc' ? va - vb : vb - va;
        });

        if (!rows.length) {
            tbody.innerHTML = '<tr><td colspan="19" style="text-align:center; padding:1.5rem;">No institutions match filter.</td></tr>';
            return;
        }

        tbody.innerHTML = rows
            .map(
                (i) => `
            <tr>
                <td style="text-align:center;"><strong>#${i.rankByTotal}</strong></td>
                <td style="text-align:center;">#${i.rankByPeriodNew}</td>
                <td style="text-align:center;">${i.rankByGrowth ? '#' + i.rankByGrowth : 'N/A'}</td>
                <td style="text-align:center;">${i.rankByTargetAchievement ? '#' + i.rankByTargetAchievement : 'N/A'}</td>
                <td><strong>${esc(i.institution)}</strong></td>
                <td><strong>${fmtNum(i.totalMembers)}</strong></td>
                <td>${fmtPct(i.contributionPct)}</td>
                <td>${fmtNum(i.studentCount)}</td>
                <td>${fmtNum(i.staffCount)}</td>
                <td><strong>${fmtNum(i.newInPeriod)}</strong></td>
                <td>${i.previousPeriodCount !== null ? fmtNum(i.previousPeriodCount) : 'N/A'}</td>
                <td>${fmtGrowthBadge(i.growthCount, i.growthPct)}</td>
                <td>${fmtNum(i.assignedCampusCaptains)}</td>
                <td>${fmtNum(i.activeCampusCaptains)}</td>
                <td>${fmtNum(i.staffCaptains)}</td>
                <td>${i.registrationsPerActiveCaptain !== null ? i.registrationsPerActiveCaptain.toFixed(2) : 'N/A'}</td>
                <td>${fmtNum(i.vinValidated)} (${fmtPct(i.vinValidationPct)})</td>
                <td>${fmtNum(i.pvcValidated)} (${fmtPct(i.pvcValidationPct)})</td>
                <td>${i.targetAchievementPct !== null ? fmtPct(i.targetAchievementPct) : '<span class="ar-pill-neutral">Not Configured</span>'}</td>
            </tr>
        `
            )
            .join('');
    }

    function renderCaptainTable() {
        if (!arData) return;
        const tbody = document.getElementById('arCapTableBody');
        if (!tbody) return;

        const q = (document.getElementById('arCapSearch')?.value || '').toLowerCase().trim();
        const roleFilter = document.getElementById('arCapRoleFilter')?.value || '';

        let rows = (arData.captains || []).filter((c) => {
            const matchQ =
                !q ||
                c.name.toLowerCase().includes(q) ||
                c.institution.toLowerCase().includes(q) ||
                (c.couponCode && c.couponCode.toLowerCase().includes(q));
            const matchRole = !roleFilter || c.role === roleFilter;
            return matchQ && matchRole;
        });

        const { key, dir } = arCapSort;
        rows.sort((a, b) => {
            const va = a[key] ?? -Infinity;
            const vb = b[key] ?? -Infinity;
            if (typeof va === 'string' && typeof vb === 'string') {
                return dir === 'asc' ? va.localeCompare(vb) : vb.localeCompare(va);
            }
            return dir === 'asc' ? va - vb : vb - va;
        });

        if (!rows.length) {
            tbody.innerHTML = '<tr><td colspan="15" style="text-align:center; padding:1.5rem;">No captains or coordinators match filter.</td></tr>';
            return;
        }

        tbody.innerHTML = rows
            .map(
                (c) => `
            <tr>
                <td style="text-align:center;"><strong>#${c.rank}</strong></td>
                <td style="text-align:center;">#${c.periodRank}</td>
                <td><strong>${esc(c.name)}</strong></td>
                <td><span class="badge badge-pos">${esc(c.role)}</span></td>
                <td>${esc(c.institution)}</td>
                <td>${c.couponCode ? `<span class="badge badge-code">${esc(c.couponCode)}</span>` : '—'}</td>
                <td>${c.assignedTarget !== null ? fmtNum(c.assignedTarget) : '<span class="ar-pill-neutral">Unset</span>'}</td>
                <td><strong>${fmtNum(c.totalAttributed)}</strong></td>
                <td><strong>${fmtNum(c.periodAttributed)}</strong></td>
                <td>${c.previousPeriodAttributed !== null ? fmtNum(c.previousPeriodAttributed) : 'N/A'}</td>
                <td>${fmtGrowthBadge(c.growthCount, c.growthPct)}</td>
                <td>${fmtNum(c.vinValidatedCount)} (${fmtPct(c.vinValidationPct)})</td>
                <td>${fmtNum(c.pvcValidatedCount)} (${fmtPct(c.pvcValidationPct)})</td>
                <td>${c.targetAchievementPct !== null ? fmtPct(c.targetAchievementPct) : '<span class="ar-pill-neutral">N/A</span>'}</td>
                <td style="font-size:0.76rem;">${c.periodAttributed > 0 ? '<span class="ar-pill-pos">Active in Period</span>' : '<span class="ar-pill-neutral">0 in Period</span>'}</td>
            </tr>
        `
            )
            .join('');
    }

    function renderTrendTable() {
        if (!arData) return;
        const tbody = document.getElementById('arTrendTableBody');
        const labelHdr = document.getElementById('arTrendColLabel');
        if (!tbody) return;

        const rows = arData.trends[arTrendTab] || [];
        if (labelHdr) {
            labelHdr.textContent =
                arTrendTab === 'daily' ? 'Date (WAT)' : arTrendTab === 'weekly' ? 'ISO Week' : 'Month';
        }

        if (!rows.length) {
            tbody.innerHTML = '<tr><td colspan="5" style="text-align:center; padding:1.5rem;">No timestamped records in selected period.</td></tr>';
            return;
        }

        tbody.innerHTML = rows
            .slice()
            .reverse()
            .slice(0, 120)
            .map(
                (r) => `
            <tr>
                <td><strong>${esc(r.date || r.week || r.month)}</strong></td>
                <td><strong>${fmtNum(r.count)}</strong></td>
                <td>${fmtNum(r.studentCount)}</td>
                <td>${fmtNum(r.staffCount)}</td>
                <td>${fmtNum(r.cumulativeTotal)}</td>
            </tr>
        `
            )
            .join('');
    }

    function renderValidationTables() {
        if (!arData) return;
        const instBody = document.getElementById('arValInstTableBody');
        if (instBody) {
            instBody.innerHTML = (arData.validation.byInstitution || [])
                .map(
                    (v) => `
                <tr>
                    <td><strong>${esc(v.institution)}</strong></td>
                    <td>${fmtNum(v.totalMembers)}</td>
                    <td>${fmtNum(v.vinValidated)}</td>
                    <td>${fmtNum(v.vinNotValidated)}</td>
                    <td><strong>${fmtPct(v.vinValidationPct)}</strong></td>
                    <td>${fmtNum(v.pvcValidated)}</td>
                    <td>${fmtNum(v.pvcNotValidated)}</td>
                    <td><strong>${fmtPct(v.pvcValidationPct)}</strong></td>
                </tr>
            `
                )
                .join('');
        }
    }

    function renderCharts(data) {
        if (typeof Chart === 'undefined') return;
        const { executive, institutions, trends, captains, validation } = data;
        const palette = [
            '#089546', '#0284c7', '#9CC833', '#d97706', '#7c3aed',
            '#0f766e', '#db2777', '#4f46e5', '#ea580c', '#059669',
            '#64748b', '#0369a1',
        ];

        // 1. Institution Comparison
        destroyChart('instComp');
        const c1 = document.getElementById('arChartInstComparison');
        if (c1) {
            arCharts.instComp = new Chart(c1, {
                type: 'bar',
                data: {
                    labels: institutions.map((i) => i.institution),
                    datasets: [
                        { label: 'Total Members', data: institutions.map((i) => i.totalMembers), backgroundColor: '#089546', borderRadius: 4 },
                        { label: 'Selected Period New', data: institutions.map((i) => i.newInPeriod), backgroundColor: '#0284c7', borderRadius: 4 },
                    ],
                },
                options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'top' } } },
            });
        }

        // 2. Institution Contribution %
        destroyChart('instShare');
        const c2 = document.getElementById('arChartInstContribution');
        if (c2) {
            arCharts.instShare = new Chart(c2, {
                type: 'doughnut',
                data: {
                    labels: institutions.map((i) => `${i.institution} (${i.contributionPct}%)`),
                    datasets: [{
                        data: institutions.map((i) => i.totalMembers),
                        backgroundColor: institutions.map((_, idx) => palette[idx % palette.length]),
                    }],
                },
                options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'right' } } },
            });
        }

        // 3. Student vs Staff Distribution
        destroyChart('studStaff');
        const c3 = document.getElementById('arChartStudentStaff');
        if (c3) {
            arCharts.studStaff = new Chart(c3, {
                type: 'doughnut',
                data: {
                    labels: ['Students & Members', 'Staff', 'Captains / Coordinators / Exec'],
                    datasets: [{
                        data: [executive.totalStudents, executive.totalStaff, executive.totalLeadershipAndOther],
                        backgroundColor: ['#089546', '#0284c7', '#d97706'],
                    }],
                },
                options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom' } } },
            });
        }

        // 4. Daily Registration Trend
        destroyChart('daily');
        const c4 = document.getElementById('arChartDailyTrend');
        if (c4) {
            arCharts.daily = new Chart(c4, {
                type: 'line',
                data: {
                    labels: trends.daily.map((d) => d.date),
                    datasets: [{
                        label: 'Daily Registrations',
                        data: trends.daily.map((d) => d.count),
                        borderColor: '#089546',
                        backgroundColor: 'rgba(8, 149, 70, 0.14)',
                        fill: true,
                        tension: 0.25,
                    }],
                },
                options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } },
            });
        }

        // 5. Weekly Registration Trend
        destroyChart('weekly');
        const c5 = document.getElementById('arChartWeeklyTrend');
        if (c5) {
            const wk = trends.weekly.slice(-20);
            arCharts.weekly = new Chart(c5, {
                type: 'bar',
                data: {
                    labels: wk.map((w) => w.week),
                    datasets: [{ label: 'Weekly Registrations', data: wk.map((w) => w.count), backgroundColor: '#0f766e', borderRadius: 4 }],
                },
                options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } },
            });
        }

        // 6. Captain Performance Comparison (Top 12)
        destroyChart('capComp');
        const c6 = document.getElementById('arChartCaptainComp');
        if (c6) {
            const topCaps = captains.slice(0, 12);
            arCharts.capComp = new Chart(c6, {
                type: 'bar',
                data: {
                    labels: topCaps.map((c) => `${c.name} (${c.institution})`),
                    datasets: [
                        { label: 'Total Attributed', data: topCaps.map((c) => c.totalAttributed), backgroundColor: '#089546', borderRadius: 4 },
                        { label: 'Selected Period', data: topCaps.map((c) => c.periodAttributed), backgroundColor: '#0284c7', borderRadius: 4 },
                    ],
                },
                options: { indexAxis: 'y', responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'top' } } },
            });
        }

        // 7. PVC Validation Distribution
        destroyChart('pvcDist');
        const c7 = document.getElementById('arChartPvcDist');
        if (c7) {
            arCharts.pvcDist = new Chart(c7, {
                type: 'doughnut',
                data: {
                    labels: ['PVC Validated', 'PVC Not Validated'],
                    datasets: [{ data: [validation.overall.pvcValidated, validation.overall.pvcNotValidated], backgroundColor: ['#059669', '#dc2626'] }],
                },
                options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom' } } },
            });
        }

        // 8. VIN Validation Distribution
        destroyChart('vinDist');
        const c8 = document.getElementById('arChartVinDist');
        if (c8) {
            arCharts.vinDist = new Chart(c8, {
                type: 'doughnut',
                data: {
                    labels: ['VIN Validated', 'VIN Not Validated'],
                    datasets: [{ data: [validation.overall.vinValidated, validation.overall.vinNotValidated], backgroundColor: ['#0284c7', '#ea580c'] }],
                },
                options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom' } } },
            });
        }
    }

    function bindEvents() {
        if (arInitialized) return;
        arInitialized = true;

        document.getElementById('arPeriod')?.addEventListener('change', toggleCustomDatesVisibility);
        document.getElementById('arInstitution')?.addEventListener('change', function () {
            populateLeaderSelect(this.value);
        });
        document.getElementById('arBtnGenerate')?.addEventListener('click', generateAnalyticsReport);
        document.getElementById('arBtnExcel')?.addEventListener('click', () => downloadReportFile('excel'));
        document.getElementById('arBtnPdf')?.addEventListener('click', () => downloadReportFile('pdf'));

        document.querySelectorAll('.ar-subtab-btn').forEach((btn) => {
            btn.addEventListener('click', () => switchSubtab(btn.getAttribute('data-ar-tab')));
        });

        document.getElementById('arInstSearch')?.addEventListener('input', renderInstitutionTable);
        document.getElementById('arInstSortSelect')?.addEventListener('change', function () {
            const [key, dir] = this.value.split(':');
            arInstSort = { key, dir };
            renderInstitutionTable();
        });

        document.getElementById('arCapSearch')?.addEventListener('input', renderCaptainTable);
        document.getElementById('arCapRoleFilter')?.addEventListener('change', renderCaptainTable);
        document.getElementById('arCapSortSelect')?.addEventListener('change', function () {
            const [key, dir] = this.value.split(':');
            arCapSort = { key, dir };
            renderCaptainTable();
        });

        document.querySelectorAll('[data-ar-trend]').forEach((btn) => {
            btn.addEventListener('click', function () {
                arTrendTab = this.getAttribute('data-ar-trend');
                document.querySelectorAll('[data-ar-trend]').forEach((b) => {
                    b.style.opacity = b === this ? '1' : '0.65';
                });
                renderTrendTable();
            });
        });

        toggleCustomDatesVisibility();
    }

    window.initAnalyticsReportsView = async function () {
        bindEvents();
        await loadFilterOptions();
        if (!arData) {
            await generateAnalyticsReport();
        }
    };
})();
