/**
 * Requirements & Traceability pure engine (browser + Node).
 * physicsVersion: keep in sync with tools-data.js requirements-manager entry.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.ReqEngine = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const LEVELS = ["Stakeholder", "System", "Subsystem", "Component"];
  const LEVEL_PREFIX = {
    Stakeholder: "STK",
    System: "SYS",
    Subsystem: "SUB",
    Component: "CMP"
  };
  const TYPES = ["Functional", "Performance", "Safety", "Interface", "Constraint"];
  const PRIORITIES = ["Must", "Should", "Could", "Won't"];
  const STATUSES = ["Draft", "Review", "Approved", "Verified", "Obsolete"];
  const VERIFICATION_METHODS = ["Test", "Analysis", "Inspection", "Demonstration", "None"];
  const VERIFICATION_STATUSES = ["Untested", "In Progress", "Pass", "Fail"];
  const LINK_TYPES = ["derives", "depends", "conflicts"];

  const VAGUE_TERMS = [
    { term: "user-friendly", pattern: /\buser-friendly\b/i },
    { term: "as possible", pattern: /\bas possible\b/i },
    { term: "and/or", pattern: /\band\/or\b/i },
    { term: "etc.", pattern: /\betc\.?(?=\s|$|[,;])/i },
    { term: "fast", pattern: /\bfast\b/i },
    { term: "quick", pattern: /\bquick\b/i },
    { term: "quickly", pattern: /\bquickly\b/i },
    { term: "adequate", pattern: /\badequate\b/i },
    { term: "adequately", pattern: /\badequately\b/i },
    { term: "sufficient", pattern: /\bsufficient\b/i },
    { term: "sufficiently", pattern: /\bsufficiently\b/i },
    { term: "appropriate", pattern: /\bappropriate\b/i },
    { term: "easy", pattern: /\beasy\b/i },
    { term: "easily", pattern: /\beasily\b/i },
    { term: "reliable", pattern: /\breliable\b/i },
    { term: "robust", pattern: /\brobust\b/i },
    { term: "minimize", pattern: /\bminimize\b/i },
    { term: "maximize", pattern: /\bmaximize\b/i },
    { term: "approximately", pattern: /\bapproximately\b/i },
    { term: "reasonable", pattern: /\breasonable\b/i },
    { term: "reasonably", pattern: /\breasonably\b/i },
    { term: "TBD", pattern: /\btbd\b/i },
    { term: "TBC", pattern: /\btbc\b/i },
    { term: "TBS", pattern: /\btbs\b/i }
  ];

  const ESCAPE_CLAUSES = [
    { phrase: "if possible", pattern: /\bif possible\b/i },
    { phrase: "when practical", pattern: /\bwhen practical\b/i },
    { phrase: "where applicable", pattern: /\bwhere applicable\b/i },
    { phrase: "unless otherwise specified", pattern: /\bunless otherwise specified\b/i },
    { phrase: "as needed", pattern: /\bas needed\b/i }
  ];

  /** Generate the next sequential, unused ID for a requirement level (e.g. SYS-004). */
  function nextRequirementId(requirements, level) {
    const prefix = LEVEL_PREFIX[level] || "REQ";
    const used = new Set((requirements || []).map((r) => String(r && r.id ? r.id : "").toUpperCase()));
    const re = new RegExp(`^${prefix}-(\\d+)$`, "i");
    let maxNum = 0;
    for (const id of used) {
      const m = id.match(re);
      if (m) {
        const n = parseInt(m[1], 10);
        if (n > maxNum) maxNum = n;
      }
    }
    let candidateNum = maxNum + 1;
    let candidate = `${prefix}-${String(candidateNum).padStart(3, "0")}`;
    while (used.has(candidate)) {
      candidateNum += 1;
      candidate = `${prefix}-${String(candidateNum).padStart(3, "0")}`;
    }
    return candidate;
  }

  /**
   * Run INCOSE-style requirement quality checks.
   * Returns { score: 0..100, issues: [{ severity, code, message }] }.
   */
  function lintRequirement(req) {
    const r = req || {};
    const title = String(r.title || "").trim();
    const statement = String(r.statement || "").trim();
    const level = r.level || "System";
    const status = r.status || "Draft";
    const method = r.verificationMethod || "None";

    const issues = [];
    let score = 100;

    if (!title) {
      issues.push({ severity: "error", code: "EMPTY_TITLE", message: "Requirement title is missing." });
      score -= 20;
    }

    if (!statement) {
      issues.push({ severity: "error", code: "EMPTY_STATEMENT", message: "Requirement statement is missing." });
      score -= 20;
    } else {
      if (statement.length < 20) {
        issues.push({
          severity: "warning",
          code: "SHORT_STATEMENT",
          message: "Statement is under 20 characters; specify subject, action, and measurable criterion."
        });
        score -= 12;
      }

      const shallMatches = statement.match(/\bshall\b/gi) || [];
      const shouldMatches = statement.match(/\bshould\b/gi) || [];
      if (level === "Stakeholder") {
        if (shallMatches.length === 0 && shouldMatches.length === 0) {
          issues.push({
            severity: "warning",
            code: "NO_SHALL",
            message: 'Stakeholder requirement should include "shall" or "should".'
          });
          score -= 12;
        }
      } else if (shallMatches.length === 0) {
        issues.push({
          severity: "warning",
          code: "NO_SHALL",
          message: 'Missing imperative keyword "shall".'
        });
        score -= 12;
      }

      if (shallMatches.length > 1) {
        issues.push({
          severity: "warning",
          code: "MULTI_SHALL",
          message: `Contains ${shallMatches.length} "shall" clauses; split into atomic requirements.`
        });
        score -= 12;
      }

      let vagueHits = 0;
      for (const v of VAGUE_TERMS) {
        if (v.pattern.test(statement)) {
          issues.push({
            severity: "warning",
            code: "VAGUE_WORD",
            message: `Ambiguous or unbounded term "${v.term}"; replace with measurable criteria.`
          });
          if (vagueHits < 3) {
            score -= 12;
            vagueHits += 1;
          }
        }
      }

      for (const ec of ESCAPE_CLAUSES) {
        if (ec.pattern.test(statement)) {
          issues.push({
            severity: "warning",
            code: "ESCAPE_CLAUSE",
            message: `Avoid non-binding escape clause "${ec.phrase}".`
          });
          score -= 12;
          break;
        }
      }
    }

    if (status !== "Obsolete" && (!method || method === "None")) {
      issues.push({
        severity: "info",
        code: "NO_VERIFICATION",
        message: "Assign a verification method (Test, Analysis, Inspection, or Demonstration)."
      });
      score -= 5;
    }

    score = Math.max(0, Math.min(100, score));
    return { score, issues };
  }

  /**
   * Build bidirectional traceability maps and collect broken links.
   * Treats req.parentId as a "derives" link from req -> parentId.
   */
  function buildTraceGraph(requirements) {
    const list = Array.isArray(requirements) ? requirements : [];
    const byId = new Map();
    const parents = new Map();
    const children = new Map();
    const dependsOn = new Map();
    const dependedBy = new Map();
    const conflicts = new Map();
    const brokenLinks = [];

    for (const r of list) {
      if (!r || !r.id) continue;
      byId.set(r.id, r);
      parents.set(r.id, []);
      children.set(r.id, []);
      dependsOn.set(r.id, []);
      dependedBy.set(r.id, []);
      conflicts.set(r.id, []);
    }

    const addUnique = (map, key, val) => {
      const arr = map.get(key);
      if (arr && !arr.includes(val)) arr.push(val);
    };

    for (const r of list) {
      if (!r || !r.id) continue;
      if (r.parentId) {
        if (byId.has(r.parentId) && r.parentId !== r.id) {
          addUnique(parents, r.id, r.parentId);
          addUnique(children, r.parentId, r.id);
        } else {
          brokenLinks.push({ fromId: r.id, targetId: r.parentId, type: "derives" });
        }
      }

      const links = Array.isArray(r.links) ? r.links : [];
      for (const ln of links) {
        if (!ln || !ln.targetId) continue;
        const type = LINK_TYPES.includes(ln.type) ? ln.type : "derives";
        if (!byId.has(ln.targetId) || ln.targetId === r.id) {
          brokenLinks.push({ fromId: r.id, targetId: ln.targetId, type });
          continue;
        }
        if (type === "derives") {
          addUnique(parents, r.id, ln.targetId);
          addUnique(children, ln.targetId, r.id);
        } else if (type === "depends") {
          addUnique(dependsOn, r.id, ln.targetId);
          addUnique(dependedBy, ln.targetId, r.id);
        } else if (type === "conflicts") {
          addUnique(conflicts, r.id, ln.targetId);
          addUnique(conflicts, ln.targetId, r.id);
        }
      }
    }

    return { byId, parents, children, dependsOn, dependedBy, conflicts, brokenLinks };
  }

  /** Detect directed dependency/derivation cycles using DFS. */
  function detectCycles(requirements) {
    const graph = buildTraceGraph(requirements);
    // Directed edge u -> v means u drives/impacts v (children + dependedBy)
    const adj = new Map();
    for (const id of graph.byId.keys()) {
      const next = new Set([
        ...(graph.children.get(id) || []),
        ...(graph.dependedBy.get(id) || [])
      ]);
      adj.set(id, Array.from(next));
    }

    const state = new Map(); // 0/undefined = unvisited, 1 = visiting, 2 = done
    const stack = [];
    const cycles = [];
    const seenKeys = new Set();

    function dfs(u) {
      state.set(u, 1);
      stack.push(u);
      for (const v of adj.get(u) || []) {
        const st = state.get(v) || 0;
        if (st === 1) {
          const idx = stack.indexOf(v);
          if (idx !== -1) {
            const cyc = stack.slice(idx);
            const minNode = cyc.slice().sort()[0];
            const minPos = cyc.indexOf(minNode);
            const canonical = [...cyc.slice(minPos), ...cyc.slice(0, minPos)];
            const key = canonical.join("->");
            if (!seenKeys.has(key)) {
              seenKeys.add(key);
              cycles.push(canonical);
            }
          }
        } else if (st === 0) {
          dfs(v);
        }
      }
      stack.pop();
      state.set(u, 2);
    }

    for (const id of graph.byId.keys()) {
      if ((state.get(id) || 0) === 0) dfs(id);
    }
    return cycles;
  }

  /**
   * Perform upstream & downstream BFS impact analysis from rootId.
   * Upstream: parents & requirements this one depends on.
   * Downstream: derived children & requirements that depend on this one.
   */
  function analyzeImpact(requirements, rootId) {
    const graph = buildTraceGraph(requirements);
    if (!graph.byId.has(rootId)) {
      return { rootId, upstream: [], downstream: [], totalImpacted: 0 };
    }

    function bfs(getNeighbors) {
      const visited = new Set([rootId]);
      const queue = [{ id: rootId, depth: 0 }];
      const out = [];
      while (queue.length > 0) {
        const cur = queue.shift();
        for (const nxt of getNeighbors(cur.id)) {
          if (!visited.has(nxt)) {
            visited.add(nxt);
            const item = { id: nxt, depth: cur.depth + 1 };
            out.push(item);
            queue.push(item);
          }
        }
      }
      return out;
    }

    const upstream = bfs((id) => [
      ...(graph.parents.get(id) || []),
      ...(graph.dependsOn.get(id) || [])
    ]);
    const downstream = bfs((id) => [
      ...(graph.children.get(id) || []),
      ...(graph.dependedBy.get(id) || [])
    ]);

    const impactedSet = new Set([
      ...upstream.map((x) => x.id),
      ...downstream.map((x) => x.id)
    ]);

    return {
      rootId,
      upstream,
      downstream,
      totalImpacted: impactedSet.size
    };
  }

  /** Compute V&V coverage, traceability health, and quality KPIs. */
  function computeMetrics(requirements) {
    const list = Array.isArray(requirements) ? requirements : [];
    const graph = buildTraceGraph(list);
    const cycles = detectCycles(list);

    const byLevel = Object.fromEntries(LEVELS.map((k) => [k, 0]));
    const byStatus = Object.fromEntries(STATUSES.map((k) => [k, 0]));
    const byPriority = Object.fromEntries(PRIORITIES.map((k) => [k, 0]));
    const byType = Object.fromEntries(TYPES.map((k) => [k, 0]));
    const byVerificationMethod = Object.fromEntries(VERIFICATION_METHODS.map((k) => [k, 0]));
    const byVerificationStatus = Object.fromEntries(VERIFICATION_STATUSES.map((k) => [k, 0]));

    let active = 0;
    let obsoleteCount = 0;
    let approvedCount = 0;
    let verifiedCount = 0;
    let failedCount = 0;
    let scoreSum = 0;
    let lintIssueCount = 0;
    const orphanIds = [];
    const unallocatedIds = [];
    const unverifiedIds = [];

    for (const r of list) {
      if (!r || !r.id) continue;
      if (byLevel[r.level] != null) byLevel[r.level] += 1;
      if (byStatus[r.status] != null) byStatus[r.status] += 1;
      if (byPriority[r.priority] != null) byPriority[r.priority] += 1;
      if (byType[r.type] != null) byType[r.type] += 1;

      if (r.status === "Obsolete") {
        obsoleteCount += 1;
        continue;
      }

      active += 1;
      const vm = r.verificationMethod || "None";
      const vs = r.verificationStatus || "Untested";
      if (byVerificationMethod[vm] != null) byVerificationMethod[vm] += 1;
      if (byVerificationStatus[vs] != null) byVerificationStatus[vs] += 1;

      if (r.status === "Approved" || r.status === "Verified") approvedCount += 1;
      if (vs === "Pass" || r.status === "Verified") {
        verifiedCount += 1;
      } else {
        unverifiedIds.push(r.id);
      }
      if (vs === "Fail") failedCount += 1;

      const lint = lintRequirement(r);
      scoreSum += lint.score;
      lintIssueCount += lint.issues.length;

      const pList = graph.parents.get(r.id) || [];
      const cList = graph.children.get(r.id) || [];
      const dOn = graph.dependsOn.get(r.id) || [];
      const dBy = graph.dependedBy.get(r.id) || [];

      if (r.level !== "Stakeholder" && pList.length === 0 && dOn.length === 0) {
        orphanIds.push(r.id);
      }
      if (r.level !== "Component" && cList.length === 0 && dBy.length === 0) {
        unallocatedIds.push(r.id);
      }
    }

    const approvedPct = active > 0 ? Math.round((approvedCount / active) * 100) : 0;
    const verifiedPct = active > 0 ? Math.round((verifiedCount / active) * 100) : 0;
    const avgQualityScore = active > 0 ? Math.round(scoreSum / active) : 100;

    return {
      total: list.length,
      active,
      obsoleteCount,
      byLevel,
      byStatus,
      byPriority,
      byType,
      byVerificationMethod,
      byVerificationStatus,
      approvedPct,
      verifiedPct,
      failedCount,
      orphanIds,
      unallocatedIds,
      unverifiedIds,
      avgQualityScore,
      lintIssueCount,
      brokenLinkCount: graph.brokenLinks.length,
      cycleCount: cycles.length
    };
  }

  function csvEscape(val) {
    const s = String(val == null ? "" : val);
    if (/[",\r\n]/.test(s)) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  }

  const CSV_HEADERS = [
    "ID",
    "Level",
    "Parent ID",
    "Title",
    "Statement",
    "Type",
    "Priority",
    "Status",
    "Verification Method",
    "Verification Status",
    "Verification Ref",
    "Owner",
    "Rationale",
    "Links"
  ];

  function toCsv(requirements) {
    const rows = [CSV_HEADERS.map(csvEscape).join(",")];
    for (const r of requirements || []) {
      const linksStr = (Array.isArray(r.links) ? r.links : [])
        .filter((l) => l && l.targetId)
        .map((l) => `${l.type || "derives"}:${l.targetId}`)
        .join("; ");
      const row = [
        r.id || "",
        r.level || "System",
        r.parentId || "",
        r.title || "",
        r.statement || "",
        r.type || "Functional",
        r.priority || "Must",
        r.status || "Draft",
        r.verificationMethod || "Test",
        r.verificationStatus || "Untested",
        r.verificationRef || "",
        r.owner || "",
        r.rationale || "",
        linksStr
      ];
      rows.push(row.map(csvEscape).join(","));
    }
    return rows.join("\n");
  }

  function parseCsvRows(text) {
    const rows = [];
    let row = [];
    let field = "";
    let inQuotes = false;
    const src = String(text || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");

    for (let i = 0; i < src.length; i++) {
      const ch = src[i];
      if (inQuotes) {
        if (ch === '"') {
          if (src[i + 1] === '"') {
            field += '"';
            i += 1;
          } else {
            inQuotes = false;
          }
        } else {
          field += ch;
        }
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === ",") {
        row.push(field);
        field = "";
      } else if (ch === "\n") {
        row.push(field);
        if (row.some((cell) => cell.trim() !== "")) rows.push(row);
        row = [];
        field = "";
      } else {
        field += ch;
      }
    }
    row.push(field);
    if (row.some((cell) => cell.trim() !== "")) rows.push(row);
    return rows;
  }

  function parseCsv(csvText) {
    const rows = parseCsvRows(csvText);
    if (rows.length < 2) return [];
    const headers = rows[0].map((h) => h.trim().toLowerCase());
    const idx = (name) => headers.indexOf(name.toLowerCase());
    const pick = (r, name, fallback = "") => {
      const i = idx(name);
      return i >= 0 && r[i] != null ? String(r[i]).trim() : fallback;
    };

    const out = [];
    for (let i = 1; i < rows.length; i++) {
      const r = rows[i];
      const id = pick(r, "ID");
      if (!id) continue;
      const linksRaw = pick(r, "Links");
      const links = linksRaw
        ? linksRaw
            .split(";")
            .map((part) => part.trim())
            .filter(Boolean)
            .map((part) => {
              const colon = part.indexOf(":");
              if (colon === -1) return { type: "derives", targetId: part.trim() };
              const type = part.slice(0, colon).trim().toLowerCase();
              const targetId = part.slice(colon + 1).trim();
              return { type: LINK_TYPES.includes(type) ? type : "derives", targetId };
            })
            .filter((l) => l.targetId)
        : [];

      const level = pick(r, "Level", "System");
      const type = pick(r, "Type", "Functional");
      const priority = pick(r, "Priority", "Must");
      const status = pick(r, "Status", "Draft");
      const vm = pick(r, "Verification Method", "Test");
      const vs = pick(r, "Verification Status", "Untested");

      out.push({
        id,
        level: LEVELS.includes(level) ? level : "System",
        parentId: pick(r, "Parent ID"),
        title: pick(r, "Title"),
        statement: pick(r, "Statement"),
        type: TYPES.includes(type) ? type : "Functional",
        priority: PRIORITIES.includes(priority) ? priority : "Must",
        status: STATUSES.includes(status) ? status : "Draft",
        verificationMethod: VERIFICATION_METHODS.includes(vm) ? vm : "Test",
        verificationStatus: VERIFICATION_STATUSES.includes(vs) ? vs : "Untested",
        verificationRef: pick(r, "Verification Ref"),
        owner: pick(r, "Owner"),
        rationale: pick(r, "Rationale"),
        links
      });
    }
    return out;
  }

  function toMarkdown(projectMeta, requirements) {
    const meta = projectMeta || {};
    const list = Array.isArray(requirements) ? requirements : [];
    const metrics = computeMetrics(list);
    const lines = [];

    lines.push(`# ${meta.name || "System Requirements Specification"}`);
    lines.push(`Version: ${meta.version || "v1.0"} · Generated ${new Date().toISOString().slice(0, 10)}`);
    lines.push("");
    lines.push("## Summary Metrics");
    lines.push("| Metric | Value |");
    lines.push("|---|---|");
    lines.push(`| Active Requirements | ${metrics.active} (${metrics.obsoleteCount} obsolete) |`);
    lines.push(`| Approved / Verified | ${metrics.approvedPct}% |`);
    lines.push(`| Verification Pass Rate | ${metrics.verifiedPct}% |`);
    lines.push(`| Average Quality Score | ${metrics.avgQualityScore}/100 |`);
    lines.push(`| Orphans / Broken Links / Cycles | ${metrics.orphanIds.length} / ${metrics.brokenLinkCount} / ${metrics.cycleCount} |`);
    lines.push("");

    for (const level of LEVELS) {
      const subset = list.filter((r) => r.level === level);
      if (subset.length === 0) continue;
      lines.push(`## ${level} Requirements`);
      lines.push("| ID | Title | Statement | Priority | Status | V&V | Parent |");
      lines.push("|---|---|---|---|---|---|---|");
      for (const r of subset) {
        const stmt = String(r.statement || "").replace(/\|/g, "\\|").replace(/\n+/g, " ");
        const title = String(r.title || "").replace(/\|/g, "\\|");
        const vv = `${r.verificationMethod || "None"} (${r.verificationStatus || "Untested"})`;
        lines.push(`| ${r.id} | ${title} | ${stmt} | ${r.priority || ""} | ${r.status || ""} | ${vv} | ${r.parentId || "—"} |`);
      }
      lines.push("");
    }

    return lines.join("\n");
  }

  const TEMPLATES = {
    "ev-battery": {
      projectMeta: { name: "EV Battery Pack BMS Spec", version: "v1.2" },
      requirements: [
        {
          id: "STK-001",
          level: "Stakeholder",
          parentId: "",
          title: "Traction Pack Thermal Safety",
          statement: "The battery system shall prevent thermal runaway propagation under single-cell fault conditions for at least 5 minutes.",
          type: "Safety",
          priority: "Must",
          status: "Approved",
          verificationMethod: "Test",
          verificationStatus: "Pass",
          verificationRef: "TR-SAF-001",
          owner: "Safety Lead",
          rationale: "Regulatory compliance (UN ECE R100 / GB 38031) for passenger egress.",
          links: []
        },
        {
          id: "STK-002",
          level: "Stakeholder",
          parentId: "",
          title: "Fast Charge Turnaround",
          statement: "The battery pack should recharge from 10% to 80% state-of-charge within 22 minutes at 25 °C ambient.",
          type: "Performance",
          priority: "Should",
          status: "Approved",
          verificationMethod: "Test",
          verificationStatus: "In Progress",
          verificationRef: "TR-CHG-004",
          owner: "Product",
          rationale: "Competitive highway charging target.",
          links: []
        },
        {
          id: "SYS-001",
          level: "System",
          parentId: "STK-001",
          title: "Cell Over-Temperature Cutoff",
          statement: "The BMS shall open the main HV contactors within 200 ms when any cell temperature exceeds 62 °C.",
          type: "Safety",
          priority: "Must",
          status: "Verified",
          verificationMethod: "Test",
          verificationStatus: "Pass",
          verificationRef: "HIL-OT-012",
          owner: "Controls",
          rationale: "Prevents separator melt and exothermic vent initiation.",
          links: []
        },
        {
          id: "SYS-002",
          level: "System",
          parentId: "STK-002",
          title: "Peak Continuous Charge Current",
          statement: "The battery pack shall accept 450 A continuous DC charge current while keeping busbar temperature rise below 35 K.",
          type: "Performance",
          priority: "Must",
          status: "Approved",
          verificationMethod: "Analysis",
          verificationStatus: "Pass",
          verificationRef: "FEA-THM-09",
          owner: "Thermal",
          rationale: "Supports 800 V DC fast-charging profile without derating.",
          links: [{ type: "depends", targetId: "SYS-001" }]
        },
        {
          id: "SYS-003",
          level: "System",
          parentId: "STK-001",
          title: "HV Isolation Resistance Monitoring",
          statement: "The BMS shall measure pack-to-chassis isolation resistance at <= 1 Hz and assert a fault below 500 Ohm/V.",
          type: "Safety",
          priority: "Must",
          status: "Approved",
          verificationMethod: "Test",
          verificationStatus: "Pass",
          verificationRef: "DVP-ISO-03",
          owner: "HV Systems",
          rationale: "FMVSS 305 / ISO 6469-3 shock protection.",
          links: []
        },
        {
          id: "SUB-001",
          level: "Subsystem",
          parentId: "SYS-001",
          title: "NTC Thermistor Acquisition Rate",
          statement: "The Cell Monitoring Unit shall sample all module NTC channels at >= 10 Hz with +/- 1.0 °C accuracy across -20 °C to 85 °C.",
          type: "Interface",
          priority: "Must",
          status: "Verified",
          verificationMethod: "Test",
          verificationStatus: "Pass",
          verificationRef: "BENCH-CMU-02",
          owner: "HW EE",
          rationale: "Guarantees 200 ms detection budget in SYS-001.",
          links: []
        },
        {
          id: "SUB-002",
          level: "Subsystem",
          parentId: "SYS-002",
          title: "Coolant Plate Pressure Drop",
          statement: "The liquid cold plate shall exhibit a pressure drop <= 35 kPa at 12 L/min 50/50 glycol-water flow at 20 °C.",
          type: "Performance",
          priority: "Must",
          status: "Review",
          verificationMethod: "Test",
          verificationStatus: "Untested",
          verificationRef: "FLOW-RIG-07",
          owner: "Thermal",
          rationale: "Matches vehicle thermal pump sizing envelope.",
          links: []
        },
        {
          id: "SUB-003",
          level: "Subsystem",
          parentId: "SYS-003",
          title: "CAN FD Fault Broadcast",
          statement: "The BMS firmware shall transmit isolation fault status frames over CAN FD within 50 ms of fault confirmation.",
          type: "Interface",
          priority: "Must",
          status: "Draft",
          verificationMethod: "Test",
          verificationStatus: "Untested",
          verificationRef: "",
          owner: "Firmware",
          rationale: "Allows VCU to inhibit propulsion and alert driver.",
          links: []
        },
        {
          id: "CMP-001",
          level: "Component",
          parentId: "SUB-001",
          title: "ADC Reference Drift",
          statement: "The AFE voltage reference shall maintain total drift within +/- 0.15% over a 10-year automotive lifetime.",
          type: "Constraint",
          priority: "Must",
          status: "Approved",
          verificationMethod: "Inspection",
          verificationStatus: "Pass",
          verificationRef: "AEC-Q100-DS",
          owner: "HW EE",
          rationale: "Bounds thermistor and cell voltage measurement error budget.",
          links: []
        },
        {
          id: "CMP-002",
          level: "Component",
          parentId: "SUB-002",
          title: "Quick Diagnostic Boot",
          statement: "The BMS microcontroller needs a fast and user-friendly diagnostic boot sequence when practical.",
          type: "Functional",
          priority: "Could",
          status: "Draft",
          verificationMethod: "None",
          verificationStatus: "Untested",
          verificationRef: "",
          owner: "Firmware",
          rationale: "Intentional example showing INCOSE linter warnings.",
          links: []
        }
      ]
    },
    "embedded-ctrl": {
      projectMeta: { name: "Industrial Motor Drive Controller", version: "v1.0" },
      requirements: [
        {
          id: "STK-001",
          level: "Stakeholder",
          parentId: "",
          title: "Safe Torque Off Compliance",
          statement: "The motor drive shall remove torque-producing power upon STO demand in compliance with SIL 2 / PL d.",
          type: "Safety",
          priority: "Must",
          status: "Approved",
          verificationMethod: "Analysis",
          verificationStatus: "Pass",
          verificationRef: "FMEDA-01",
          owner: "Safety",
          rationale: "IEC 61800-5-2 functional safety compliance.",
          links: []
        },
        {
          id: "SYS-001",
          level: "System",
          parentId: "STK-001",
          title: "STO Reaction Time",
          statement: "The drive shall disable all inverter gate-driver outputs within 10 ms of dual-channel STO input de-energization.",
          type: "Safety",
          priority: "Must",
          status: "Verified",
          verificationMethod: "Test",
          verificationStatus: "Pass",
          verificationRef: "TR-STO-101",
          owner: "Controls",
          rationale: "Limits coasting energy before mechanical brake engagement.",
          links: []
        },
        {
          id: "SYS-002",
          level: "System",
          parentId: "",
          title: "DC Bus Over-Voltage Ride-Through",
          statement: "The inverter stage shall withstand regenerative DC link transients up to 850 V DC without tripping.",
          type: "Performance",
          priority: "Must",
          status: "Approved",
          verificationMethod: "Test",
          verificationStatus: "In Progress",
          verificationRef: "DYN-OV-04",
          owner: "Power EE",
          rationale: "Supports rapid spindle deceleration without brake chopper saturation.",
          links: []
        },
        {
          id: "SUB-001",
          level: "Subsystem",
          parentId: "SYS-001",
          title: "Hardware Gate-Enable Interlock",
          statement: "The gate-driver power supply rail shall be interrupted via redundant hardware optocouplers independent of MCU firmware.",
          type: "Safety",
          priority: "Must",
          status: "Verified",
          verificationMethod: "Inspection",
          verificationStatus: "Pass",
          verificationRef: "SCH-REV-C",
          owner: "Power EE",
          rationale: "Eliminates common-cause software failure mode.",
          links: []
        },
        {
          id: "SUB-002",
          level: "Subsystem",
          parentId: "SYS-002",
          title: "Current Loop Bandwidth",
          statement: "The FOC current controller shall achieve a closed-loop -3 dB bandwidth of >= 1.5 kHz at 16 kHz PWM switching.",
          type: "Performance",
          priority: "Should",
          status: "Approved",
          verificationMethod: "Test",
          verificationStatus: "Pass",
          verificationRef: "BODE-012",
          owner: "Firmware",
          rationale: "Ensures tight torque ripple suppression under step load.",
          links: []
        },
        {
          id: "CMP-001",
          level: "Component",
          parentId: "SUB-001",
          title: "Gate Driver Creepage Distance",
          statement: "The PCB layout shall maintain >= 8.0 mm creepage and clearance across the reinforced isolation barrier.",
          type: "Constraint",
          priority: "Must",
          status: "Verified",
          verificationMethod: "Inspection",
          verificationStatus: "Pass",
          verificationRef: "DRC-HV-01",
          owner: "PCB Layout",
          rationale: "Meets IEC 61800-5-1 reinforced insulation at 480 VAC.",
          links: []
        }
      ]
    },
    "web-saas": {
      projectMeta: { name: "Customer Portal API & UI", version: "v2.0" },
      requirements: [
        {
          id: "STK-001",
          level: "Stakeholder",
          parentId: "",
          title: "Tenant Data Isolation",
          statement: "The platform shall enforce strict tenant isolation so no customer can read or mutate another organization's records.",
          type: "Safety",
          priority: "Must",
          status: "Approved",
          verificationMethod: "Test",
          verificationStatus: "Pass",
          verificationRef: "SEC-PEN-01",
          owner: "Security",
          rationale: "SOC 2 Type II confidentiality requirement.",
          links: []
        },
        {
          id: "SYS-001",
          level: "System",
          parentId: "STK-001",
          title: "Scoped JWT Authorization",
          statement: "The API gateway shall validate signed JWT tenant claims on 100% of protected endpoints and reject mismatches with HTTP 403.",
          type: "Functional",
          priority: "Must",
          status: "Verified",
          verificationMethod: "Test",
          verificationStatus: "Pass",
          verificationRef: "IT-AUTH-14",
          owner: "Backend",
          rationale: "Enforces authorization before database access.",
          links: []
        },
        {
          id: "SYS-002",
          level: "System",
          parentId: "",
          title: "Search P95 Latency",
          statement: "The document search endpoint shall respond within 250 ms at the 95th percentile under 500 concurrent requests/s.",
          type: "Performance",
          priority: "Should",
          status: "Approved",
          verificationMethod: "Test",
          verificationStatus: "In Progress",
          verificationRef: "K6-LOAD-08",
          owner: "Platform",
          rationale: "Keeps interactive typeahead responsive.",
          links: []
        },
        {
          id: "SUB-001",
          level: "Subsystem",
          parentId: "SYS-001",
          title: "Row-Level Security Policy",
          statement: "The PostgreSQL schema shall enforce row-level security policies keyed on app.current_tenant_id for all multi-tenant tables.",
          type: "Constraint",
          priority: "Must",
          status: "Approved",
          verificationMethod: "Test",
          verificationStatus: "Pass",
          verificationRef: "DB-RLS-03",
          owner: "Data",
          rationale: "Defense-in-depth if an application query omits a WHERE filter.",
          links: []
        },
        {
          id: "CMP-001",
          level: "Component",
          parentId: "SUB-001",
          title: "Audit Log Immutability",
          statement: "The audit writer service shall append all authorization failures to an append-only store within 1 s of rejection.",
          type: "Interface",
          priority: "Must",
          status: "Draft",
          verificationMethod: "Demonstration",
          verificationStatus: "Untested",
          verificationRef: "",
          owner: "Backend",
          rationale: "Supports incident forensics.",
          links: []
        }
      ]
    },
    blank: {
      projectMeta: { name: "Untitled Specification", version: "v0.1" },
      requirements: []
    }
  };

  return {
    LEVELS,
    LEVEL_PREFIX,
    TYPES,
    PRIORITIES,
    STATUSES,
    VERIFICATION_METHODS,
    VERIFICATION_STATUSES,
    LINK_TYPES,
    nextRequirementId,
    lintRequirement,
    buildTraceGraph,
    detectCycles,
    analyzeImpact,
    computeMetrics,
    toCsv,
    parseCsv,
    toMarkdown,
    TEMPLATES
  };
});
