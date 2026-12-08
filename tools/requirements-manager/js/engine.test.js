/**
 * Golden tests for Requirements & Traceability pure engine.
 * Run: node --test tools/requirements-manager/js/engine.test.js
 */
const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const E = require("./engine.js");

describe("nextRequirementId", () => {
  it("generates first padded ID for empty list", () => {
    assert.equal(E.nextRequirementId([], "System"), "SYS-001");
    assert.equal(E.nextRequirementId([], "Stakeholder"), "STK-001");
  });

  it("increments past highest existing level ID", () => {
    const reqs = [{ id: "SYS-001" }, { id: "SYS-004" }, { id: "SUB-002" }];
    assert.equal(E.nextRequirementId(reqs, "System"), "SYS-005");
    assert.equal(E.nextRequirementId(reqs, "Subsystem"), "SUB-003");
  });
});

describe("lintRequirement (INCOSE quality checks)", () => {
  it("scores 100 for a clean atomic requirement with verification", () => {
    const res = E.lintRequirement({
      id: "SYS-001",
      level: "System",
      title: "Cutoff Latency",
      statement: "The BMS shall open the main HV contactors within 200 ms of over-temperature detection.",
      status: "Approved",
      verificationMethod: "Test"
    });
    assert.equal(res.score, 100);
    assert.equal(res.issues.length, 0);
  });

  it("flags missing shall and short statement", () => {
    const res = E.lintRequirement({
      level: "System",
      title: "Short",
      statement: "Needs cutoff",
      verificationMethod: "Test"
    });
    const codes = res.issues.map((i) => i.code);
    assert.ok(codes.includes("SHORT_STATEMENT"));
    assert.ok(codes.includes("NO_SHALL"));
    assert.ok(res.score < 80);
  });

  it("flags multiple shall clauses (non-atomic)", () => {
    const res = E.lintRequirement({
      level: "System",
      title: "Combined Req",
      statement: "The unit shall log faults to flash and shall transmit an alert over CAN within 10 ms.",
      verificationMethod: "Test"
    });
    assert.ok(res.issues.some((i) => i.code === "MULTI_SHALL"));
  });

  it("flags vague terms and escape clauses", () => {
    const res = E.lintRequirement({
      level: "Subsystem",
      title: "Fast UI",
      statement: "The display shall be fast and user-friendly when practical.",
      verificationMethod: "Test"
    });
    const codes = res.issues.map((i) => i.code);
    assert.ok(codes.includes("VAGUE_WORD"));
    assert.ok(codes.includes("ESCAPE_CLAUSE"));
  });

  it("skips NO_VERIFICATION when status is Obsolete", () => {
    const res = E.lintRequirement({
      level: "System",
      title: "Legacy Req",
      statement: "The controller shall expose an RS-232 port for factory calibration.",
      status: "Obsolete",
      verificationMethod: "None"
    });
    assert.ok(!res.issues.some((i) => i.code === "NO_VERIFICATION"));
  });
});

describe("buildTraceGraph, detectCycles & analyzeImpact", () => {
  const sample = [
    { id: "STK-001", level: "Stakeholder", parentId: "", links: [] },
    { id: "SYS-001", level: "System", parentId: "STK-001", links: [] },
    { id: "SUB-001", level: "Subsystem", parentId: "SYS-001", links: [] },
    { id: "SUB-002", level: "Subsystem", parentId: "", links: [{ type: "depends", targetId: "SYS-001" }] },
    { id: "CMP-001", level: "Component", parentId: "SUB-001", links: [{ type: "derives", targetId: "MISSING-999" }] }
  ];

  it("tracks broken links and multi-hop upstream/downstream impact", () => {
    const g = E.buildTraceGraph(sample);
    assert.equal(g.brokenLinks.length, 1);
    assert.equal(g.brokenLinks[0].targetId, "MISSING-999");

    const impSys = E.analyzeImpact(sample, "SYS-001");
    assert.deepEqual(impSys.upstream.map((x) => x.id), ["STK-001"]);
    assert.deepEqual(impSys.downstream.map((x) => x.id).sort(), ["CMP-001", "SUB-001", "SUB-002"]);
    assert.equal(impSys.totalImpacted, 4);
  });

  it("detects acyclic graph cleanly and catches directed cycles", () => {
    assert.equal(E.detectCycles(sample).length, 0);
    const cyclic = [
      { id: "SYS-001", level: "System", parentId: "SYS-002", links: [] },
      { id: "SYS-002", level: "System", parentId: "SYS-001", links: [] }
    ];
    const cycles = E.detectCycles(cyclic);
    assert.equal(cycles.length, 1);
    assert.deepEqual(cycles[0].sort(), ["SYS-001", "SYS-002"]);
  });
});

describe("computeMetrics", () => {
  it("computes active counts, verified %, orphans, and excludes Obsolete", () => {
    const reqs = [
      {
        id: "STK-001",
        level: "Stakeholder",
        parentId: "",
        title: "Safety",
        statement: "The system shall maintain safe isolation at all times.",
        priority: "Must",
        status: "Verified",
        verificationMethod: "Test",
        verificationStatus: "Pass",
        links: []
      },
      {
        id: "SYS-001",
        level: "System",
        parentId: "STK-001",
        title: "Isolation",
        statement: "The controller shall verify > 500 Ohm/V isolation every 1000 ms.",
        priority: "Must",
        status: "Approved",
        verificationMethod: "Test",
        verificationStatus: "Untested",
        links: []
      },
      {
        id: "SUB-001",
        level: "Subsystem",
        parentId: "",
        title: "Orphan Sub",
        statement: "The subsystem shall operate at 24 VDC nominal supply.",
        priority: "Should",
        status: "Draft",
        verificationMethod: "Inspection",
        verificationStatus: "Fail",
        links: []
      },
      {
        id: "CMP-001",
        level: "Component",
        parentId: "",
        title: "Old",
        statement: "Obsolete requirement.",
        priority: "Could",
        status: "Obsolete",
        verificationMethod: "None",
        verificationStatus: "Untested",
        links: []
      }
    ];
    const m = E.computeMetrics(reqs);
    assert.equal(m.total, 4);
    assert.equal(m.active, 3);
    assert.equal(m.obsoleteCount, 1);
    assert.equal(m.verifiedPct, 33);
    assert.equal(m.approvedPct, 67);
    assert.equal(m.failedCount, 1);
    assert.deepEqual(m.orphanIds, ["SUB-001"]);
  });
});

describe("CSV & Markdown serialization", () => {
  it("round-trips commas, quotes, and trace links through CSV", () => {
    const original = [
      {
        id: "SYS-001",
        level: "System",
        parentId: "STK-001",
        title: 'Thermal, "Peak" Limit',
        statement: 'The unit shall remain below 60 °C, under "worst-case" load.',
        type: "Performance",
        priority: "Must",
        status: "Approved",
        verificationMethod: "Test",
        verificationStatus: "Pass",
        verificationRef: "TR-01",
        owner: "Thermal Lead",
        rationale: "Safety margin",
        links: [{ type: "depends", targetId: "SYS-002" }, { type: "conflicts", targetId: "SYS-003" }]
      }
    ];
    const csv = E.toCsv(original);
    const parsed = E.parseCsv(csv);
    assert.equal(parsed.length, 1);
    assert.equal(parsed[0].title, original[0].title);
    assert.equal(parsed[0].statement, original[0].statement);
    assert.deepEqual(parsed[0].links, original[0].links);
  });

  it("generates Markdown spec containing project name and requirement rows", () => {
    const md = E.toMarkdown(
      { name: "Demo Spec", version: "v1.0" },
      E.TEMPLATES["embedded-ctrl"].requirements
    );
    assert.ok(md.includes("# Demo Spec"));
    assert.ok(md.includes("SYS-001"));
    assert.ok(md.includes("## Summary Metrics"));
  });
});
