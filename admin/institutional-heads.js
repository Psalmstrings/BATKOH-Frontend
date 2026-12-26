/**
 * PBAT-KOH TEMA — Super Admin Institutional Heads Management Controller
 */

(function () {
    let ihInitialized = false;
    let ihInstitutions = [];
    let ihHeads = [];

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

    function fmtDate(d) {
        if (!d) return '—';
        try {
            return new Date(d).toLocaleString();
        } catch {
            return '—';
        }
    }

    function statusBadge(status) {
        if (status === 'active') return '<span class="badge" style="background:#dcfce7;color:#166534;">Active</span>';
        if (status === 'pending_activation') return '<span class="badge" style="background:#fef3c7;color:#92400e;">Pending Activation</span>';
        if (status === 'deactivated') return '<span class="badge" style="background:#fee2e2;color:#991b1b;">Deactivated</span>';
        if (status === 'revoked') return '<span class="badge" style="background:#e2e8f0;color:#334155;">Revoked</span>';
        return `<span class="badge badge-pos">${esc(status)}</span>`;
    }

    async function loadInstitutionalHeadsData() {
        const token = getToken();
        if (!token) return;

        try {
            const [instRes, headRes] = await Promise.all([
                BATKOH_API.fetch(`${API_BASE}/admin/institutions`, { headers: { Authorization: `Bearer ${token}` } }),
                BATKOH_API.fetch(`${API_BASE}/admin/institutional-heads`, { headers: { Authorization: `Bearer ${token}` } }),
            ]);

            const instJson = await instRes.json();
            const headJson = await headRes.json();

            if (instRes.ok && instJson.success) {
                ihInstitutions = instJson.institutions || [];
                populateInstitutionDropdowns();
                renderMonitorInstDropdown();
            }
            if (headRes.ok && headJson.success) {
                ihHeads = headJson.institutionalHeads || [];
                const badge = document.getElementById('badgeIhCount');
                if (badge) badge.textContent = ihHeads.length;
                renderHeadsTable();
            }
        } catch (err) {
            console.error('Error loading institutional heads:', err);
            showToast('Failed to load institutional accounts.', 'error');
        }
    }

    function populateInstitutionDropdowns() {
        ['ihCreateInstId', 'ihEditInstId'].forEach((id) => {
            const sel = document.getElementById(id);
            if (!sel) return;
            const prev = sel.value;
            sel.innerHTML = '<option value="">-- Select Participating Institution --</option>';
            ihInstitutions.forEach((inst) => {
                const opt = document.createElement('option');
                opt.value = inst.id;
                opt.textContent = `${inst.code} — ${inst.name} (${inst.memberCount.toLocaleString()} members)`;
                sel.appendChild(opt);
            });
            if (prev) sel.value = prev;
        });
    }

    function renderMonitorInstDropdown() {
        const sel = document.getElementById('ihQuickMonitorSelect');
        if (!sel) return;
        sel.innerHTML = '<option value="">-- Switch & Monitor Any Institution Dashboard --</option>';
        ihInstitutions.forEach((inst) => {
            const opt = document.createElement('option');
            opt.value = inst.id;
            opt.textContent = `${inst.code} — ${inst.name} (${inst.memberCount.toLocaleString()} records)`;
            sel.appendChild(opt);
        });
    }

    function renderHeadsTable() {
        const tbody = document.getElementById('ihTableBody');
        if (!tbody) return;
        const q = (document.getElementById('ihSearchInput')?.value || '').toLowerCase().trim();
        const statusF = document.getElementById('ihStatusFilter')?.value || '';

        const filtered = ihHeads.filter((h) => {
            const matchQ =
                !q ||
                h.fullName.toLowerCase().includes(q) ||
                h.email.toLowerCase().includes(q) ||
                (h.institution?.code || '').toLowerCase().includes(q) ||
                (h.institution?.name || '').toLowerCase().includes(q);
            const matchS = !statusF || h.status === statusF;
            return matchQ && matchS;
        });

        if (!filtered.length) {
            tbody.innerHTML = '<tr><td colspan="8" style="text-align:center; padding:2rem; color:var(--text-muted);">No institutional representatives found. Click "+ Create Institutional Head" to add one.</td></tr>';
            return;
        }

        tbody.innerHTML = filtered
            .map((h) => {
                const instCode = h.institution?.code || '—';
                const instId = h.institution?.id || '';
                const isDeactivatedOrRevoked = h.status === 'deactivated' || h.status === 'revoked';
                return `
                <tr>
                    <td>
                        <strong>${esc(h.fullName)}</strong>
                        <div style="font-size:0.75rem; color:var(--text-muted);">${esc(h.title || 'Institutional Representative')}</div>
                    </td>
                    <td style="font-size:0.83rem;">${esc(h.email)}</td>
                    <td>${esc(h.phone)}</td>
                    <td>
                        <span class="badge badge-pos">${esc(instCode)}</span>
                        <div style="font-size:0.74rem; color:var(--text-muted); margin-top:2px;">${esc(h.institution?.name || '')}</div>
                    </td>
                    <td>${statusBadge(h.status)}</td>
                    <td style="font-size:0.78rem;">${esc(fmtDate(h.createdAt))}</td>
                    <td style="font-size:0.78rem;">${h.lastLoginAt ? esc(fmtDate(h.lastLoginAt)) : '<span style="color:var(--text-muted);">Never</span>'}</td>
                    <td>
                        <div class="action-btns" style="flex-wrap:wrap;">
                            <button type="button" class="btn-table-action btn-view" title="View Institution Dashboard" onclick="window.openMonitorInstitution('${instId}')">
                                <i class="fas fa-chart-line"></i> Dashboard
                            </button>
                            <button type="button" class="btn-table-action btn-edit" title="Edit Representative" onclick="window.openEditIhModal('${h.id}')">
                                <i class="fas fa-pencil-alt"></i>
                            </button>
                            <button type="button" class="btn-table-action" style="background:#fef3c7; color:#b45309;" title="Reset Password Access" onclick="window.resetIhAccess('${h.id}', '${esc(h.fullName)}')">
                                <i class="fas fa-key"></i>
                            </button>
                            ${
                                isDeactivatedOrRevoked
                                    ? `<button type="button" class="btn-table-action" style="background:#dcfce7; color:#166534;" title="Activate Account" onclick="window.setIhStatus('${h.id}', 'active')"><i class="fas fa-check"></i></button>`
                                    : `<button type="button" class="btn-table-action" style="background:#fee2e2; color:#dc2626;" title="Deactivate Account" onclick="window.setIhStatus('${h.id}', 'deactivated')"><i class="fas fa-ban"></i></button>`
                            }
                            ${
                                h.status !== 'revoked'
                                    ? `<button type="button" class="btn-table-action btn-delete" title="Revoke Institutional Access" onclick="window.setIhStatus('${h.id}', 'revoked')"><i class="fas fa-user-slash"></i></button>`
                                    : ''
                            }
                        </div>
                    </td>
                </tr>
            `;
            })
            .join('');
    }

    function showActivationLinkBox(activation, repName, instCode) {
        const box = document.getElementById('ihActivationResultBox');
        const linkEl = document.getElementById('ihActivationLinkInput');
        const descEl = document.getElementById('ihActivationDesc');
        if (!box || !linkEl) return;

        const fullUrl = new URL(`../institution/setup-password.html?token=${encodeURIComponent(activation.setupToken)}`, window.location.href).href;
        linkEl.value = fullUrl;
        if (descEl) {
            descEl.innerHTML = `One-time secure activation / password setup link for <strong>${esc(repName)}</strong> (${esc(instCode)}). Expires: ${esc(fmtDate(activation.expiresAt))}.`;
        }
        box.style.display = 'block';
        box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }

    window.openCreateIhModal = function () {
        document.getElementById('ihCreateForm').reset();
        document.getElementById('ihCreateError').style.display = 'none';
        document.getElementById('ihCreateModal').classList.add('active');
    };

    window.closeCreateIhModal = function () {
        document.getElementById('ihCreateModal').classList.remove('active');
    };

    window.openEditIhModal = function (id) {
        const h = ihHeads.find((x) => x.id === id);
        if (!h) return;
        document.getElementById('ihEditId').value = h.id;
        document.getElementById('ihEditFullName').value = h.fullName;
        document.getElementById('ihEditEmail').value = h.email;
        document.getElementById('ihEditPhone').value = h.phone;
        document.getElementById('ihEditTitle').value = h.title || 'Institutional Representative';
        document.getElementById('ihEditInstId').value = h.institution?.id || '';
        document.getElementById('ihEditError').style.display = 'none';
        document.getElementById('ihEditModal').classList.add('active');
    };

    window.closeEditIhModal = function () {
        document.getElementById('ihEditModal').classList.remove('active');
    };

    window.setIhStatus = async function (id, status) {
        const label = status === 'revoked' ? 'revoke institutional access for' : status === 'deactivated' ? 'deactivate' : 'activate';
        if (!confirm(`Are you sure you want to ${label} this institutional representative?`)) return;

        try {
            const res = await BATKOH_API.fetch(`${API_BASE}/admin/institutional-heads/${id}/status`, {
                method: 'PATCH',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${getToken()}`,
                },
                body: JSON.stringify({ status }),
            });
            const json = await res.json();
            if (res.ok && json.success) {
                showToast(`Account status updated to ${status}.`, 'success');
                await loadInstitutionalHeadsData();
            } else {
                showToast(json.message || 'Failed to update status.', 'error');
            }
        } catch (err) {
            showToast('Network error updating account status.', 'error');
        }
    };

    window.resetIhAccess = async function (id, name) {
        if (!confirm(`Reset password access for "${name}"? This immediately invalidates any active sessions and generates a new one-time password setup link.`)) {
            return;
        }
        try {
            const res = await BATKOH_API.fetch(`${API_BASE}/admin/institutional-heads/${id}/reset-access`, {
                method: 'POST',
                headers: { Authorization: `Bearer ${getToken()}` },
            });
            const json = await res.json();
            if (res.ok && json.success) {
                showToast('Access reset successfully. Copy the one-time setup link below.', 'success');
                showActivationLinkBox(json.activation, json.representative.fullName, json.representative.institution.code);
                await loadInstitutionalHeadsData();
            } else {
                showToast(json.message || 'Failed to reset access.', 'error');
            }
        } catch (err) {
            showToast('Network error resetting access.', 'error');
        }
    };

    window.openMonitorInstitution = function (institutionId) {
        if (!institutionId) {
            showToast('Select an institution to monitor.', 'error');
            return;
        }
        window.open(`../institution/dashboard.html?monitorInstitutionId=${encodeURIComponent(institutionId)}`, '_blank');
    };

    window.copyIhActivationLink = function () {
        const inp = document.getElementById('ihActivationLinkInput');
        if (!inp || !inp.value) return;
        navigator.clipboard.writeText(inp.value).then(() => {
            showToast('Activation link copied to clipboard!', 'success');
        }).catch(() => {
            inp.select();
            document.execCommand('copy');
            showToast('Activation link copied!', 'success');
        });
    };

    function bindEvents() {
        if (ihInitialized) return;
        ihInitialized = true;

        document.getElementById('ihSearchInput')?.addEventListener('input', renderHeadsTable);
        document.getElementById('ihStatusFilter')?.addEventListener('change', renderHeadsTable);
        document.getElementById('ihBtnMonitorGo')?.addEventListener('click', () => {
            const id = document.getElementById('ihQuickMonitorSelect')?.value;
            window.openMonitorInstitution(id);
        });

        document.getElementById('ihCreateForm')?.addEventListener('submit', async (e) => {
            e.preventDefault();
            const errBox = document.getElementById('ihCreateError');
            errBox.style.display = 'none';
            const btn = document.getElementById('ihCreateSubmitBtn');
            btn.disabled = true;

            const payload = {
                fullName: document.getElementById('ihCreateFullName').value.trim(),
                email: document.getElementById('ihCreateEmail').value.trim(),
                phone: document.getElementById('ihCreatePhone').value.trim(),
                title: document.getElementById('ihCreateTitle').value.trim(),
                institutionId: document.getElementById('ihCreateInstId').value,
            };

            try {
                const res = await BATKOH_API.fetch(`${API_BASE}/admin/institutional-heads`, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        Authorization: `Bearer ${getToken()}`,
                    },
                    body: JSON.stringify(payload),
                });
                const json = await res.json();
                if (res.ok && json.success) {
                    closeCreateIhModal();
                    showToast('Institutional representative account created!', 'success');
                    showActivationLinkBox(json.activation, json.representative.fullName, json.representative.institution.code);
                    await loadInstitutionalHeadsData();
                } else {
                    errBox.className = 'modal-msg error';
                    errBox.style.display = 'block';
                    errBox.textContent = json.message || 'Failed to create account.';
                }
            } catch (err) {
                errBox.className = 'modal-msg error';
                errBox.style.display = 'block';
                errBox.textContent = 'Network error.';
            } finally {
                btn.disabled = false;
            }
        });

        document.getElementById('ihEditForm')?.addEventListener('submit', async (e) => {
            e.preventDefault();
            const errBox = document.getElementById('ihEditError');
            errBox.style.display = 'none';
            const id = document.getElementById('ihEditId').value;
            const payload = {
                fullName: document.getElementById('ihEditFullName').value.trim(),
                email: document.getElementById('ihEditEmail').value.trim(),
                phone: document.getElementById('ihEditPhone').value.trim(),
                title: document.getElementById('ihEditTitle').value.trim(),
                institutionId: document.getElementById('ihEditInstId').value,
            };

            try {
                const res = await BATKOH_API.fetch(`${API_BASE}/admin/institutional-heads/${id}`, {
                    method: 'PUT',
                    headers: {
                        'Content-Type': 'application/json',
                        Authorization: `Bearer ${getToken()}`,
                    },
                    body: JSON.stringify(payload),
                });
                const json = await res.json();
                if (res.ok && json.success) {
                    closeEditIhModal();
                    showToast('Representative updated successfully!', 'success');
                    await loadInstitutionalHeadsData();
                } else {
                    errBox.className = 'modal-msg error';
                    errBox.style.display = 'block';
                    errBox.textContent = json.message || 'Failed to update representative.';
                }
            } catch (err) {
                errBox.className = 'modal-msg error';
                errBox.style.display = 'block';
                errBox.textContent = 'Network error.';
            }
        });
    }

    window.initInstitutionalHeadsView = async function () {
        bindEvents();
        await loadInstitutionalHeadsData();
    };
})();
