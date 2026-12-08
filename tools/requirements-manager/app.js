/**
 * Requirements & Traceability Workbench — UI Orchestration
 */
(function () {
  "use strict";

  const TOOL_ID = "requirements-manager";
  const STORAGE_KEY = "et_requirements_manager_v1";

  let state = cloneTemplate("ev-battery");
  let activeView = "spec";
  let editingId = null; // null = creating new, string = editing existing original ID
  let modalLinks = [];
  let loadedFromShare = false;

  function cloneTemplate(key) {
    const tpl = (ReqEngine.TEMPLATES && ReqEngine.TEMPLATES[key]) || ReqEngine.TEMPLATES.blank;
    return JSON.parse(JSON.stringify(tpl));
  }

  function normalizeState(raw) {
    const data = raw && typeof raw === "object" ? raw : {};
    const meta = data.projectMeta && typeof data.projectMeta === "object" ? data.projectMeta : {};
    const reqs = Array.isArray(data.requirements) ? data.requirements : [];
    return {
      projectMeta: {
        name: String(meta.name || "Untitled Specification"),
        version: String(meta.version || "v1.0")
      },
      requirements: reqs.map((r) => ({
        id: String(r.id || "").trim(),
        level: ReqEngine.LEVELS.includes(r.level) ? r.level : "System",
        parentId: String(r.parentId || "").trim(),
        title: String(r.title || ""),
        statement: String(r.statement || ""),
        type: ReqEngine.TYPES.includes(r.type) ? r.type : "Functional",
        priority: ReqEngine.PRIORITIES.includes(r.priority) ? r.priority : "Must",
        status: ReqEngine.STATUSES.includes(r.status) ? r.status : "Draft",
        verificationMethod: ReqEngine.VERIFICATION_METHODS.includes(r.verificationMethod)
          ? r.verificationMethod
          : "Test",
        verificationStatus: ReqEngine.VERIFICATION_STATUSES.includes(r.verificationStatus)
          ? r.verificationStatus
          : "Untested",
        verificationRef: String(r.verificationRef || ""),
        owner: String(r.owner || ""),
        rationale: String(r.rationale || ""),
        links: Array.isArray(r.links)
          ? r.links
              .filter((l) => l && l.targetId)
              .map((l) => ({
                type: ReqEngine.LINK_TYPES.includes(l.type) ? l.type : "derives",
                targetId: String(l.targetId).trim()
              }))
          : []
      }))
    };
  }

  // Register with global Project Manager at top level
  window.projectManagerConfig = {
    toolId: "requirements-manager",
    getInputs: () => JSON.parse(JSON.stringify(state)),
    setInputs: (data) => {
      state = normalizeState(data);
      persistLocal();
      syncMetaInputs();
      renderAll();
    }
  };

  function persistLocal() {
    if (loadedFromShare) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (_) {
      /* ignore quota errors */
    }
  }

  function restoreLocal() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (!saved) return false;
      const parsed = JSON.parse(saved);
      if (parsed && Array.isArray(parsed.requirements)) {
        state = normalizeState(parsed);
        return true;
      }
    } catch (_) {
      /* ignore corrupt storage */
    }
    return false;
  }

  function escapeHtml(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  function toast(msg, ok = true) {
    if (window.showToast) window.showToast(msg, ok);
  }

  function refreshIcons() {
    if (typeof lucide !== "undefined" && lucide.createIcons) {
      lucide.createIcons();
    }
  }

  function onStateMutated() {
    persistLocal();
    document.dispatchEvent(new Event("change", { bubbles: true }));
    renderAll();
  }

  // ── Share Link ──────────────────────────────────────────────
  window.shareLink = function () {
    try {
      const encoded = window.encodeToolShare
        ? window.encodeToolShare(TOOL_ID, state)
        : window.encodeShareState(state);
      const url = new URL(window.location.href);
      url.searchParams.set("design", encoded);
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(url.toString()).then(
          () => toast("Sharing link copied to clipboard!"),
          () => prompt("Copy this link:", url.toString())
        );
      } else {
        prompt("Copy this link:", url.toString());
      }
    } catch (err) {
      console.error(err);
      toast("Failed to generate share link.", false);
    }
  };

  // ── Deliverables (CSV, Markdown, Print Report) ──────────────
  function exportCSV() {
    const csv = ReqEngine.toCsv(state.requirements);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const slug = (state.projectMeta.name || "requirements")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    a.href = url;
    a.download = `${slug || "requirements"}-${Date.now()}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toast("CSV exported");
  }

  function handleCsvImport(e) {
    const file = e.target && e.target.files && e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const imported = ReqEngine.parseCsv(reader.result);
        if (!imported.length) {
          toast("No valid requirement rows found in CSV.", false);
          return;
        }
        state.requirements = imported;
        onStateMutated();
        toast(`Imported ${imported.length} requirements from CSV`);
      } catch (err) {
        toast("CSV import failed: " + err.message, false);
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  }

  function openReport() {
    if (!window.ToolExports || !window.ToolExports.openPrintReport) return;
    const m = ReqEngine.computeMetrics(state.requirements);
    const graph = ReqEngine.buildTraceGraph(state.requirements);
    const rowsHtml = state.requirements
      .map((r) => {
        const lint = ReqEngine.lintRequirement(r);
        const parents = graph.parents.get(r.id) || [];
        return `<tr>
          <td><code>${escapeHtml(r.id)}</code><br><small>${escapeHtml(r.level)}</small></td>
          <td><strong>${escapeHtml(r.title)}</strong><br>${escapeHtml(r.statement)}</td>
          <td>${escapeHtml(r.priority)}</td>
          <td>${escapeHtml(r.status)}</td>
          <td>${escapeHtml(r.verificationMethod)} (${escapeHtml(r.verificationStatus)})${r.verificationRef ? `<br><small>${escapeHtml(r.verificationRef)}</small>` : ""}</td>
          <td>${parents.length ? escapeHtml(parents.join(", ")) : "—"}</td>
          <td>${lint.score}/100</td>
        </tr>`;
      })
      .join("");

    window.ToolExports.openPrintReport({
      title: `${state.projectMeta.name || "Requirements Specification"} (${state.projectMeta.version || "v1.0"})`,
      metaLines: [
        `Active: ${m.active}`,
        `Verified: ${m.verifiedPct}%`,
        `Avg Quality: ${m.avgQualityScore}/100`,
        `Orphans: ${m.orphanIds.length}`
      ],
      sections: [
        {
          heading: "Requirements & Verification Register",
          html: `<table>
            <thead><tr><th>ID</th><th>Requirement</th><th>Priority</th><th>Status</th><th>Verification</th><th>Parent</th><th>Score</th></tr></thead>
            <tbody>${rowsHtml}</tbody>
          </table>`
        }
      ]
    });
  }

  // ── DOM References ──────────────────────────────────────────
  const $ = (id) => document.getElementById(id);

  function syncMetaInputs() {
    $("project-name-input").value = state.projectMeta.name || "";
    $("project-version-input").value = state.projectMeta.version || "";
  }

  // ── Render: KPI Strip ───────────────────────────────────────
  function renderKpis() {
    const m = ReqEngine.computeMetrics(state.requirements);
    $("kpi-active").textContent = String(m.active);
    $("kpi-active-sub").textContent = `${m.approvedPct}% approved/verified · ${m.obsoleteCount} obsolete`;

    const verEl = $("kpi-verified");
    verEl.textContent = `${m.verifiedPct}%`;
    verEl.className = "kpi-value " + (m.failedCount > 0 ? "kpi-err" : m.verifiedPct >= 80 ? "kpi-ok" : "kpi-warn");
    $("kpi-verified-sub").textContent = `${m.byVerificationStatus.Pass} passed · ${m.failedCount} failed`;

    const qEl = $("kpi-quality");
    qEl.textContent = `${m.avgQualityScore}/100`;
    qEl.className = "kpi-value " + (m.avgQualityScore >= 85 ? "kpi-ok" : m.avgQualityScore >= 65 ? "kpi-warn" : "kpi-err");
    $("kpi-quality-sub").textContent = `${m.lintIssueCount} INCOSE lint finding${m.lintIssueCount === 1 ? "" : "s"}`;

    const issues = m.orphanIds.length + m.brokenLinkCount + m.cycleCount;
    const hEl = $("kpi-health");
    hEl.textContent = issues === 0 ? "Clean" : `${issues} Issue${issues === 1 ? "" : "s"}`;
    hEl.className = "kpi-value " + (m.cycleCount > 0 || m.brokenLinkCount > 0 ? "kpi-err" : issues > 0 ? "kpi-warn" : "kpi-ok");
    $("kpi-health-sub").textContent = `${m.orphanIds.length} orphans · ${m.brokenLinkCount} broken · ${m.cycleCount} cycles`;
  }

  // ── Render: Spec Table ──────────────────────────────────────
  function statusPillClass(status) {
    if (status === "Verified") return "pill-success";
    if (status === "Approved") return "pill-info";
    if (status === "Review") return "pill-warn";
    return "pill-muted";
  }

  function vsPillClass(vs) {
    if (vs === "Pass") return "pill-success";
    if (vs === "Fail") return "pill-err";
    if (vs === "In Progress") return "pill-warn";
    return "pill-muted";
  }

  function priorityPillClass(p) {
    if (p === "Must") return "pill-err";
    if (p === "Should") return "pill-warn";
    if (p === "Could") return "pill-info";
    return "pill-muted";
  }

  function renderSpecTable() {
    const q = ($("filter-search").value || "").trim().toLowerCase();
    const fLevel = $("filter-level").value;
    const fStatus = $("filter-status").value;
    const fPriority = $("filter-priority").value;
    const fGap = $("filter-gap").value;

    const metrics = ReqEngine.computeMetrics(state.requirements);
    const graph = ReqEngine.buildTraceGraph(state.requirements);
    const orphanSet = new Set(metrics.orphanIds);
    const unverifiedSet = new Set(metrics.unverifiedIds);

    const levelOrder = Object.fromEntries(ReqEngine.LEVELS.map((l, i) => [l, i]));
    const sorted = state.requirements.slice().sort((a, b) => {
      const dl = (levelOrder[a.level] ?? 9) - (levelOrder[b.level] ?? 9);
      return dl !== 0 ? dl : a.id.localeCompare(b.id);
    });

    const filtered = sorted.filter((r) => {
      if (fLevel && r.level !== fLevel) return false;
      if (fStatus && r.status !== fStatus) return false;
      if (fPriority && r.priority !== fPriority) return false;
      if (q) {
        const hay = `${r.id} ${r.title} ${r.statement} ${r.owner} ${r.verificationRef} ${r.parentId}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (fGap === "lint" && ReqEngine.lintRequirement(r).issues.length === 0) return false;
      if (fGap === "orphan" && !orphanSet.has(r.id)) return false;
      if (fGap === "unverified" && !unverifiedSet.has(r.id)) return false;
      if (fGap === "failed" && r.verificationStatus !== "Fail") return false;
      return true;
    });

    $("spec-count-pill").textContent = `${filtered.length} of ${state.requirements.length} shown`;
    const tbody = $("req-tbody");

    if (filtered.length === 0) {
      tbody.innerHTML = `<tr><td colspan="8" class="empty-state">No requirements match the current filters. Click <strong>New Requirement</strong> to add one.</td></tr>`;
      return;
    }

    tbody.innerHTML = filtered
      .map((r) => {
        const lint = ReqEngine.lintRequirement(r);
        const qClass = lint.score >= 85 ? "pill-success" : lint.score >= 65 ? "pill-warn" : "pill-err";
        const parents = graph.parents.get(r.id) || [];
        const children = graph.children.get(r.id) || [];
        const isOrphan = orphanSet.has(r.id);

        const traceHtml = [];
        if (parents.length) {
          traceHtml.push(`<button type="button" class="trace-chip-btn" data-jump-impact="${escapeHtml(r.id)}">↑ ${escapeHtml(parents.join(", "))}</button>`);
        } else if (isOrphan) {
          traceHtml.push(`<span class="pill pill-warn">Orphan</span>`);
        }
        if (children.length) {
          traceHtml.push(`<button type="button" class="trace-chip-btn" data-jump-impact="${escapeHtml(r.id)}">↓ ${children.length} derived</button>`);
        }
        if (!traceHtml.length) {
          traceHtml.push(`<span class="vv-sub">Top-level</span>`);
        }

        const lintTitle = lint.issues.length
          ? lint.issues.map((i) => i.message).join(" | ")
          : "No INCOSE quality issues";

        return `<tr class="${r.status === "Obsolete" ? "row-obsolete" : ""}">
          <td>
            <span class="req-id-badge lvl-${escapeHtml(r.level)}">${escapeHtml(r.id)}</span>
            <span class="req-level-tag">${escapeHtml(r.level)} · ${escapeHtml(r.type)}</span>
          </td>
          <td>
            <div class="req-title">${escapeHtml(r.title)}</div>
            <div class="req-statement">${escapeHtml(r.statement)}</div>
            <div class="req-meta-line">
              ${r.owner ? `<span>Owner: <strong>${escapeHtml(r.owner)}</strong></span>` : ""}
              ${r.rationale ? `<span>Rationale: ${escapeHtml(r.rationale)}</span>` : ""}
            </div>
          </td>
          <td><span class="pill ${priorityPillClass(r.priority)}">${escapeHtml(r.priority)}</span></td>
          <td><span class="pill ${statusPillClass(r.status)}">${escapeHtml(r.status)}</span></td>
          <td>
            <span class="pill ${vsPillClass(r.verificationStatus)}">${escapeHtml(r.verificationStatus)}</span>
            <span class="vv-sub">${escapeHtml(r.verificationMethod)}${r.verificationRef ? ` · ${escapeHtml(r.verificationRef)}` : ""}</span>
          </td>
          <td>
            <span class="pill ${qClass}" title="${escapeHtml(lintTitle)}">${lint.score}/100${lint.issues.length ? ` (${lint.issues.length})` : ""}</span>
          </td>
          <td><div class="trace-chips">${traceHtml.join("")}</div></td>
          <td>
            <div class="row-actions">
              <button type="button" class="icon-btn" data-edit-id="${escapeHtml(r.id)}" title="Edit requirement"><i data-lucide="pencil"></i></button>
              <button type="button" class="icon-btn" data-jump-impact="${escapeHtml(r.id)}" title="Impact analysis"><i data-lucide="git-branch"></i></button>
              <button type="button" class="icon-btn icon-btn-danger" data-delete-id="${escapeHtml(r.id)}" title="Delete requirement"><i data-lucide="trash-2"></i></button>
            </div>
          </td>
        </tr>`;
      })
      .join("");
  }

  // ── Render: Traceability Matrix (RTM) ───────────────────────
  function getCellRelation(rowReq, colId) {
    if (rowReq.parentId === colId) return "derives";
    const match = (rowReq.links || []).find((l) => l.targetId === colId);
    return match ? match.type : "";
  }

  function cycleCellRelation(rowId, colId) {
    if (rowId === colId) return;
    const req = state.requirements.find((r) => r.id === rowId);
    if (!req) return;
    const current = getCellRelation(req, colId);
    const order = ["", "derives", "depends", "conflicts"];
    const next = order[(order.indexOf(current) + 1) % order.length];

    // Remove previous direct relation to colId
    if (req.parentId === colId) req.parentId = "";
    req.links = (req.links || []).filter((l) => l.targetId !== colId);

    if (next === "derives") {
      if (!req.parentId) req.parentId = colId;
      else req.links.push({ type: "derives", targetId: colId });
    } else if (next) {
      req.links.push({ type: next, targetId: colId });
    }

    onStateMutated();
  }

  function renderRtm() {
    const rowLevel = $("rtm-row-level").value;
    const colLevel = $("rtm-col-level").value;
    const rows = state.requirements.filter((r) => r.level === rowLevel && r.status !== "Obsolete");
    const cols = state.requirements.filter((r) => r.level === colLevel && r.status !== "Obsolete");

    const wrap = $("rtm-container");
    const summary = $("rtm-summary");

    if (rows.length === 0 || cols.length === 0) {
      summary.textContent = `Need active requirements at both ${rowLevel} and ${colLevel} levels to build this matrix.`;
      wrap.innerHTML = `<div class="empty-state">No requirements found for ${escapeHtml(rowLevel)} × ${escapeHtml(colLevel)}.</div>`;
      return;
    }

    let linkedRows = 0;
    const colHit = new Set();

    const headerCells = cols
      .map(
        (c) =>
          `<th class="rtm-col-head" title="${escapeHtml(c.title)}">
            <span class="req-id-badge lvl-${escapeHtml(c.level)}">${escapeHtml(c.id)}</span>
            <div style="margin-top:4px;font-weight:500;color:var(--text-secondary);">${escapeHtml(c.title)}</div>
          </th>`
      )
      .join("");

    const bodyRows = rows
      .map((r) => {
        let rowHasLink = false;
        const cells = cols
          .map((c) => {
            if (r.id === c.id) {
              return `<td>—</td>`;
            }
            const rel = getCellRelation(r, c.id);
            if (rel) {
              rowHasLink = true;
              colHit.add(c.id);
            }
            const symbol = rel === "derives" ? "D" : rel === "depends" ? "P" : rel === "conflicts" ? "!" : "·";
            const cls = rel ? `rtm-cell-${rel}` : "";
            return `<td>
              <button type="button" class="rtm-cell-btn ${cls}" data-rtm-row="${escapeHtml(r.id)}" data-rtm-col="${escapeHtml(c.id)}" title="${escapeHtml(r.id)} → ${escapeHtml(c.id)}${rel ? ` (${rel})` : " (unlinked)"}">${symbol}</button>
            </td>`;
          })
          .join("");

        if (rowHasLink) linkedRows += 1;
        return `<tr class="${rowHasLink ? "" : "rtm-uncovered"}">
          <td class="rtm-row-label">
            <span class="req-id-badge lvl-${escapeHtml(r.level)}">${escapeHtml(r.id)}</span>
            <span style="margin-left:6px;font-weight:600;">${escapeHtml(r.title)}</span>
          </td>
          ${cells}
        </tr>`;
      })
      .join("");

    summary.innerHTML = `<strong>${linkedRows}/${rows.length}</strong> ${escapeHtml(rowLevel)} rows traced to <strong>${colHit.size}/${cols.length}</strong> ${escapeHtml(colLevel)} columns.`;
    wrap.innerHTML = `<table class="rtm-table">
      <thead>
        <tr>
          <th class="rtm-row-head">${escapeHtml(rowLevel)} \\ ${escapeHtml(colLevel)}</th>
          ${headerCells}
        </tr>
      </thead>
      <tbody>${bodyRows}</tbody>
    </table>`;
  }

  // ── Render: Impact Analysis ─────────────────────────────────
  function renderImpact() {
    const sel = $("impact-req-select");
    const prev = sel.value;
    sel.innerHTML = state.requirements
      .map((r) => `<option value="${escapeHtml(r.id)}">${escapeHtml(r.id)} — ${escapeHtml(r.title)} (${escapeHtml(r.level)})</option>`)
      .join("");

    if (!state.requirements.length) {
      $("impact-root-card").innerHTML = `<div class="empty-state">Add requirements to run impact analysis.</div>`;
      $("impact-upstream").innerHTML = "";
      $("impact-downstream").innerHTML = "";
      $("impact-total-pill").textContent = "0 impacted";
      $("impact-health-panel").innerHTML = "";
      return;
    }

    if (prev && state.requirements.some((r) => r.id === prev)) {
      sel.value = prev;
    }

    const rootId = sel.value || state.requirements[0].id;
    const byId = new Map(state.requirements.map((r) => [r.id, r]));
    const root = byId.get(rootId);
    const analysis = ReqEngine.analyzeImpact(state.requirements, rootId);
    const graph = ReqEngine.buildTraceGraph(state.requirements);
    const cycles = ReqEngine.detectCycles(state.requirements);

    $("impact-total-pill").textContent = `${analysis.totalImpacted} impacted`;

    $("impact-root-card").innerHTML = root
      ? `<div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;">
          <div>
            <span class="req-id-badge lvl-${escapeHtml(root.level)}">${escapeHtml(root.id)}</span>
            <strong style="margin-left:8px;">${escapeHtml(root.title)}</strong>
            <div class="req-statement" style="margin-top:6px;">${escapeHtml(root.statement)}</div>
          </div>
          <button type="button" class="btn-secondary btn-sm" data-edit-id="${escapeHtml(root.id)}">Edit Item</button>
        </div>`
      : "";

    const renderHopList = (items, emptyMsg) => {
      if (!items.length) return `<div class="empty-state">${escapeHtml(emptyMsg)}</div>`;
      return items
        .map((it) => {
          const r = byId.get(it.id);
          if (!r) return "";
          return `<div class="impact-item">
            <div>
              <span class="req-id-badge lvl-${escapeHtml(r.level)}">${escapeHtml(r.id)}</span>
              <strong style="margin-left:6px;font-size:13px;">${escapeHtml(r.title)}</strong>
              <div class="vv-sub">${escapeHtml(r.status)} · ${escapeHtml(r.verificationMethod)} (${escapeHtml(r.verificationStatus)})</div>
            </div>
            <div style="display:flex;align-items:center;gap:6px;">
              <span class="impact-depth">hop ${it.depth}</span>
              <button type="button" class="icon-btn" data-jump-impact="${escapeHtml(r.id)}" title="Inspect this item"><i data-lucide="arrow-right"></i></button>
            </div>
          </div>`;
        })
        .join("");
    };

    $("impact-upstream").innerHTML = renderHopList(analysis.upstream, "No upstream parents or dependencies.");
    $("impact-downstream").innerHTML = renderHopList(analysis.downstream, "No downstream derived requirements.");

    const healthParts = [];
    if (cycles.length) {
      healthParts.push(
        `<div class="pill pill-err" style="margin-bottom:6px;">Circular dependency detected: ${escapeHtml(
          cycles.map((c) => c.join(" → ")).join(" | ")
        )}</div>`
      );
    }
    if (graph.brokenLinks.length) {
      healthParts.push(
        `<div class="pill pill-warn">Broken links: ${escapeHtml(
          graph.brokenLinks.map((b) => `${b.fromId} → ${b.targetId}`).join(", ")
        )}</div>`
      );
    }
    if (!healthParts.length) {
      healthParts.push(`<span class="pill pill-success">Traceability graph is acyclic with zero broken references.</span>`);
    }
    $("impact-health-panel").innerHTML = healthParts.join("");
  }

  // ── Render: V&V Dashboard ───────────────────────────────────
  function renderBarRows(entries, total, secondary = false) {
    return entries
      .map(([label, count]) => {
        const pct = total > 0 ? Math.round((count / total) * 100) : 0;
        return `<div class="bar-row">
          <span>${escapeHtml(label)}</span>
          <div class="bar-track"><div class="bar-fill ${secondary ? "bar-fill-secondary" : ""}" style="width:${pct}%"></div></div>
          <span class="bar-num">${count} (${pct}%)</span>
        </div>`;
      })
      .join("");
  }

  function renderDashboard() {
    const m = ReqEngine.computeMetrics(state.requirements);

    // Level verification breakdown
    $("dash-level-bars").innerHTML = ReqEngine.LEVELS.map((lvl) => {
      const subset = state.requirements.filter((r) => r.level === lvl && r.status !== "Obsolete");
      const passed = subset.filter((r) => r.verificationStatus === "Pass" || r.status === "Verified").length;
      const pct = subset.length > 0 ? Math.round((passed / subset.length) * 100) : 0;
      return `<div class="bar-row">
        <span>${escapeHtml(lvl)}</span>
        <div class="bar-track"><div class="bar-fill" style="width:${pct}%"></div></div>
        <span class="bar-num">${passed}/${subset.length} (${pct}%)</span>
      </div>`;
    }).join("");

    $("dash-status-bars").innerHTML = renderBarRows(
      ReqEngine.STATUSES.map((s) => [s, m.byStatus[s] || 0]),
      m.total,
      true
    );

    $("dash-method-bars").innerHTML = renderBarRows(
      ReqEngine.VERIFICATION_METHODS.map((vm) => [vm, m.byVerificationMethod[vm] || 0]),
      m.active,
      false
    );

    $("dash-vstatus-grid").innerHTML = ReqEngine.VERIFICATION_STATUSES.map((vs) => {
      const count = m.byVerificationStatus[vs] || 0;
      return `<div class="outcome-box">
        <div class="outcome-num">${count}</div>
        <div class="outcome-lbl">${escapeHtml(vs)}</div>
      </div>`;
    }).join("");

    // Lint findings list
    const lintItems = state.requirements
      .filter((r) => r.status !== "Obsolete")
      .map((r) => ({ req: r, lint: ReqEngine.lintRequirement(r) }))
      .filter((x) => x.lint.issues.length > 0)
      .sort((a, b) => a.lint.score - b.lint.score);

    $("dash-linter-list").innerHTML = lintItems.length
      ? lintItems
          .map(
            (x) => `<div class="gap-item">
              <div>
                <span class="req-id-badge lvl-${escapeHtml(x.req.level)}">${escapeHtml(x.req.id)}</span>
                <strong style="margin-left:6px;">${escapeHtml(x.req.title)}</strong>
                <div class="vv-sub">${escapeHtml(x.lint.issues.map((i) => i.message).join(" · "))}</div>
              </div>
              <button type="button" class="btn-secondary btn-sm" data-edit-id="${escapeHtml(x.req.id)}">Fix (${x.lint.score})</button>
            </div>`
          )
          .join("")
      : `<div class="empty-state">All active requirements score 100/100 on INCOSE quality rules.</div>`;

    // Actionable gaps
    const gaps = [];
    for (const id of m.orphanIds) {
      gaps.push({ id, tag: "Orphan", cls: "pill-warn", desc: "Lower-level requirement has no parent or dependency." });
    }
    for (const r of state.requirements) {
      if (r.status !== "Obsolete" && r.verificationStatus === "Fail") {
        gaps.push({ id: r.id, tag: "Failed V&V", cls: "pill-err", desc: `${r.title} failed verification.` });
      } else if (r.status !== "Obsolete" && r.priority === "Must" && r.verificationStatus !== "Pass") {
        gaps.push({ id: r.id, tag: "Unverified Must", cls: "pill-info", desc: `${r.title} (${r.verificationStatus}).` });
      }
    }

    $("dash-gaps-list").innerHTML = gaps.length
      ? gaps
          .map(
            (g) => `<div class="gap-item">
              <div>
                <span class="pill ${g.cls}">${escapeHtml(g.tag)}</span>
                <strong style="margin-left:6px;">${escapeHtml(g.id)}</strong>
                <span style="margin-left:6px;color:var(--text-secondary);">${escapeHtml(g.desc)}</span>
              </div>
              <button type="button" class="btn-secondary btn-sm" data-edit-id="${escapeHtml(g.id)}">Open</button>
            </div>`
          )
          .join("")
      : `<div class="empty-state">Zero coverage gaps detected.</div>`;
  }

  function renderAll() {
    renderKpis();
    renderSpecTable();
    renderRtm();
    renderImpact();
    renderDashboard();
    refreshIcons();
  }

  // ── Modal Editor ────────────────────────────────────────────
  function populateParentAndLinkSelects(excludeId, selectedParent) {
    const others = state.requirements.filter((r) => r.id !== excludeId);
    const parentSel = $("f-parent");
    parentSel.innerHTML =
      `<option value="">None (Top-level)</option>` +
      others
        .map((r) => `<option value="${escapeHtml(r.id)}">${escapeHtml(r.id)} — ${escapeHtml(r.title)} (${escapeHtml(r.level)})</option>`)
        .join("");
    parentSel.value = selectedParent || "";

    const linkTargetSel = $("f-link-target");
    linkTargetSel.innerHTML = others
      .map((r) => `<option value="${escapeHtml(r.id)}">${escapeHtml(r.id)} — ${escapeHtml(r.title)}</option>`)
      .join("");
  }

  function renderModalLinks() {
    const box = $("f-links-list");
    if (!modalLinks.length) {
      box.innerHTML = `<span class="vv-sub">No additional links.</span>`;
      return;
    }
    box.innerHTML = modalLinks
      .map(
        (ln, i) => `<span class="link-chip">${escapeHtml(ln.type)} → ${escapeHtml(ln.targetId)}
          <button type="button" data-rm-link="${i}" aria-label="Remove link">&times;</button>
        </span>`
      )
      .join("");
  }

  function updateLiveLintPreview() {
    const draft = {
      level: $("f-level").value,
      title: $("f-title").value,
      statement: $("f-statement").value,
      status: $("f-status").value,
      verificationMethod: $("f-vm").value
    };
    const res = ReqEngine.lintRequirement(draft);
    const box = $("live-lint-box");
    const badgeCls = res.score >= 85 ? "pill-success" : res.score >= 65 ? "pill-warn" : "pill-err";
    const issuesHtml = res.issues.length
      ? `<ul>${res.issues.map((i) => `<li><strong>${escapeHtml(i.code)}:</strong> ${escapeHtml(i.message)}</li>`).join("")}</ul>`
      : ` <span style="color:var(--color-success);font-weight:600;">Clean INCOSE phrasing.</span>`;
    box.innerHTML = `<span class="pill ${badgeCls}">INCOSE Score: ${res.score}/100</span>${issuesHtml}`;
  }

  function openModal(reqId) {
    editingId = reqId || null;
    const existing = reqId ? state.requirements.find((r) => r.id === reqId) : null;

    $("modal-title").textContent = existing ? `Edit ${existing.id}` : "New Requirement";
    const level = existing ? existing.level : "System";
    $("f-level").value = level;
    $("f-id").value = existing ? existing.id : ReqEngine.nextRequirementId(state.requirements, level);
    $("f-title").value = existing ? existing.title : "";
    $("f-statement").value = existing ? existing.statement : "";
    $("f-type").value = existing ? existing.type : "Functional";
    $("f-priority").value = existing ? existing.priority : "Must";
    $("f-status").value = existing ? existing.status : "Draft";
    $("f-vm").value = existing ? existing.verificationMethod : "Test";
    $("f-vs").value = existing ? existing.verificationStatus : "Untested";
    $("f-vref").value = existing ? existing.verificationRef : "";
    $("f-owner").value = existing ? existing.owner : "";
    $("f-rationale").value = existing ? existing.rationale : "";

    modalLinks = existing && Array.isArray(existing.links)
      ? existing.links.map((l) => ({ type: l.type, targetId: l.targetId }))
      : [];

    populateParentAndLinkSelects(existing ? existing.id : null, existing ? existing.parentId : "");
    renderModalLinks();
    updateLiveLintPreview();

    $("req-modal").classList.add("open");
    $("f-title").focus();
  }

  function closeModal() {
    $("req-modal").classList.remove("open");
    editingId = null;
  }

  function saveModal(e) {
    e.preventDefault();
    const id = ($("f-id").value || "").trim().toUpperCase();
    if (!id) {
      toast("Requirement ID is required.", false);
      return;
    }
    const conflict = state.requirements.find((r) => r.id === id && r.id !== editingId);
    if (conflict) {
      toast(`Requirement ID "${id}" already exists.`, false);
      return;
    }

    const nextObj = {
      id,
      level: $("f-level").value,
      parentId: $("f-parent").value,
      title: $("f-title").value.trim(),
      statement: $("f-statement").value.trim(),
      type: $("f-type").value,
      priority: $("f-priority").value,
      status: $("f-status").value,
      verificationMethod: $("f-vm").value,
      verificationStatus: $("f-vs").value,
      verificationRef: $("f-vref").value.trim(),
      owner: $("f-owner").value.trim(),
      rationale: $("f-rationale").value.trim(),
      links: modalLinks.slice()
    };

    if (editingId) {
      const idx = state.requirements.findIndex((r) => r.id === editingId);
      if (idx !== -1) state.requirements[idx] = nextObj;
      // Update any references if the ID itself was renamed
      if (editingId !== id) {
        for (const r of state.requirements) {
          if (r.parentId === editingId) r.parentId = id;
          if (Array.isArray(r.links)) {
            r.links.forEach((l) => {
              if (l.targetId === editingId) l.targetId = id;
            });
          }
        }
      }
      toast(`Updated ${id}`);
    } else {
      state.requirements.push(nextObj);
      toast(`Added ${id}`);
    }

    closeModal();
    onStateMutated();
  }

  function deleteRequirement(reqId) {
    if (!confirm(`Delete requirement ${reqId}? Any links pointing to it will be cleaned up.`)) return;
    state.requirements = state.requirements.filter((r) => r.id !== reqId);
    for (const r of state.requirements) {
      if (r.parentId === reqId) r.parentId = "";
      if (Array.isArray(r.links)) {
        r.links = r.links.filter((l) => l.targetId !== reqId);
      }
    }
    onStateMutated();
    toast(`Deleted ${reqId}`);
  }

  function switchView(view) {
    activeView = view;
    document.querySelectorAll(".view-toggle-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.view === view);
    });
    ["spec", "rtm", "impact", "dashboard"].forEach((v) => {
      $(`view-${v}`).classList.toggle("hidden", v !== view);
    });
  }

  // ── Boot ────────────────────────────────────────────────────
  document.addEventListener("DOMContentLoaded", () => {
    const params = new URLSearchParams(window.location.search);
    const designParam = params.get("design");
    if (designParam) {
      try {
        let decoded = null;
        if (window.decodeToolShare) {
          const res = window.decodeToolShare(designParam, TOOL_ID);
          if (res.ok && res.payload) {
            if (res.warning && window.ToolExports) window.ToolExports.showPhysicsWarning(res.warning);
            decoded = res.payload;
          } else if (!res.ok) {
            toast(res.error || "Invalid share link", false);
          }
        } else if (window.decodeShareState) {
          decoded = window.decodeShareState(designParam);
        }
        if (decoded) {
          state = normalizeState(decoded);
          loadedFromShare = true;
        }
      } catch (err) {
        console.error("Failed to decode share link:", err);
      }
    } else {
      restoreLocal();
    }

    syncMetaInputs();

    // Project meta inputs
    $("project-name-input").addEventListener("input", (e) => {
      state.projectMeta.name = e.target.value;
      persistLocal();
    });
    $("project-version-input").addEventListener("input", (e) => {
      state.projectMeta.version = e.target.value;
      persistLocal();
    });

    // Template loader
    $("load-template-btn").addEventListener("click", () => {
      const key = $("template-select").value;
      if (state.requirements.length > 0 && !confirm("Replace current specification with selected template?")) return;
      state = cloneTemplate(key);
      loadedFromShare = false;
      syncMetaInputs();
      onStateMutated();
      toast("Template loaded");
    });

    // View toggle
    document.querySelectorAll(".view-toggle-btn").forEach((btn) => {
      btn.addEventListener("click", () => switchView(btn.dataset.view));
    });

    // Spec filters
    ["filter-search", "filter-level", "filter-status", "filter-priority", "filter-gap"].forEach((id) => {
      $(id).addEventListener("input", renderSpecTable);
      $(id).addEventListener("change", renderSpecTable);
    });

    // RTM axis changes
    $("rtm-row-level").addEventListener("change", renderRtm);
    $("rtm-col-level").addEventListener("change", renderRtm);
    $("rtm-container").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-rtm-row]");
      if (!btn) return;
      cycleCellRelation(btn.dataset.rtmRow, btn.dataset.rtmCol);
    });

    // Impact select
    $("impact-req-select").addEventListener("change", renderImpact);

    // Delegated Edit / Impact / Delete actions across Spec, Impact, Dashboard
    document.addEventListener("click", (e) => {
      const editBtn = e.target.closest("[data-edit-id]");
      if (editBtn) {
        openModal(editBtn.dataset.editId);
        return;
      }
      const delBtn = e.target.closest("[data-delete-id]");
      if (delBtn) {
        deleteRequirement(delBtn.dataset.deleteId);
        return;
      }
      const impBtn = e.target.closest("[data-jump-impact]");
      if (impBtn) {
        switchView("impact");
        $("impact-req-select").value = impBtn.dataset.jumpImpact;
        renderImpact();
        refreshIcons();
      }
    });

    // Modal controls
    $("new-req-btn").addEventListener("click", () => openModal(null));
    $("modal-close-btn").addEventListener("click", closeModal);
    $("modal-cancel-btn").addEventListener("click", closeModal);
    $("req-modal").addEventListener("click", (e) => {
      if (e.target === $("req-modal")) closeModal();
    });
    $("req-form").addEventListener("submit", saveModal);

    $("f-id-auto").addEventListener("click", () => {
      $("f-id").value = ReqEngine.nextRequirementId(state.requirements, $("f-level").value);
    });
    $("f-level").addEventListener("change", () => {
      if (!editingId) {
        $("f-id").value = ReqEngine.nextRequirementId(state.requirements, $("f-level").value);
      }
      updateLiveLintPreview();
    });
    ["f-title", "f-statement", "f-status", "f-vm"].forEach((id) => {
      $(id).addEventListener("input", updateLiveLintPreview);
      $(id).addEventListener("change", updateLiveLintPreview);
    });

    $("f-link-add").addEventListener("click", () => {
      const targetId = $("f-link-target").value;
      const type = $("f-link-type").value;
      if (!targetId) return;
      if (!modalLinks.some((l) => l.targetId === targetId && l.type === type)) {
        modalLinks.push({ type, targetId });
        renderModalLinks();
      }
    });
    $("f-links-list").addEventListener("click", (e) => {
      const rm = e.target.closest("[data-rm-link]");
      if (!rm) return;
      modalLinks.splice(Number(rm.dataset.rmLink), 1);
      renderModalLinks();
    });

    $("csv-import-input").addEventListener("change", handleCsvImport);

    // Export menu (no JSON save/load; CSV, Markdown, Print/PDF, and CSV Import)
    if (window.ToolExports) {
      window.ToolExports.register({
        csv: () => exportCSV(),
        markdown: () => ReqEngine.toMarkdown(state.projectMeta, state.requirements),
        report: () => openReport(),
        extra: [
          {
            id: "import-csv",
            label: "Import CSV…",
            run: () => $("csv-import-input")?.click()
          }
        ]
      });
      window.ToolExports.mount();
    }

    renderAll();
  });
})();
