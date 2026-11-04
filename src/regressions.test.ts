import { describe, expect, it } from "vitest";
import { KnowledgeGraph } from "./knowledge-graph.js";

describe("mutation and query regressions", () => {
  it("replaces entities and their indexes without removing incident relations", () => {
    const kg = new KnowledgeGraph().addEntity("a", "Old", {}, ["OldLabel"])
      .addEntity("b", "Other").addRelation("a", "R", "b").addRelation("b", "R", "a");
    kg.addEntity("a", "New", { value: 2 }, ["NewLabel", "NewLabel"]);
    expect(kg.findEntities({ type: "Old" })).toEqual([]);
    expect(kg.entitiesWithLabel("OldLabel")).toEqual([]);
    expect(kg.entitiesOfType("New")).toEqual(["a"]);
    expect(kg.getEntity("a")?.labels).toEqual(["NewLabel"]);
    expect(kg.stats().entityTypes).toEqual({ New: 1, Other: 1 });
    expect(kg.relationCount).toBe(2);
    kg.removeLabels("a", "NewLabel");
    expect(kg.findEntities({ labels: ["NewLabel"] })).toEqual([]);
    kg.removeEntity("a");
    expect(kg.entityTypes()).toEqual(["Other"]);
    expect(kg.relationTypes()).toEqual([]);
  });

  it("replaces relations of the same or different type and removes them completely", () => {
    const kg = new KnowledgeGraph().addEntity("a", "X").addEntity("b", "X");
    kg.addRelation("a", "R", "b", { old: true });
    kg.addRelation("a", "R", "b", { current: true });
    expect(kg.relationCount).toBe(1);
    expect(kg.getRelation("a", "b")?.properties).toEqual({ current: true });
    kg.addRelation("a", "S", "b");
    expect(kg.findRelations({ type: "R" })).toEqual([]);
    expect(kg.findRelations({ type: "S" })).toHaveLength(1);
    expect(kg.stats().relationTypes).toEqual({ S: 1 });
    kg.removeEntity("b");
    expect(kg.toTriples()).toEqual([]);
    expect(kg.relationTypes()).toEqual([]);
    expect(kg.relationCount).toBe(0);
  });

  it("handles replacement and removal of self-relations", () => {
    const kg = new KnowledgeGraph().addEntity("a", "X")
      .addRelation("a", "R", "a").addRelation("a", "S", "a");
    expect(kg.relationCount).toBe(1);
    expect(kg.removeRelation("a", "a")).toBe(true);
    expect(kg.removeRelation("a", "a")).toBe(false);
    expect(kg.relationTypes()).toEqual([]);
  });

  it("preserves numeric and delimiter-containing endpoint identities", () => {
    const kg = new KnowledgeGraph();
    for (const id of [1, 2, 3, "1", "2", "a|b", "c", "a", "b|c"]) kg.addEntity(id, "X");
    kg.addRelation(1, "R", 2).addRelation(2, "R", 3)
      .addRelation("1", "R", "2").addRelation("a|b", "R", "c").addRelation("a", "R", "b|c");
    expect(kg.findRelations({ type: "R" })).toEqual(kg.toTriples());
    expect(kg.inferTransitiveClosure("R")).toBe(1);
    expect(kg.getRelation(1, 3)?.properties).toEqual({ inferred: true });
    expect(kg.inferTransitiveClosure("R")).toBe(0);
    kg.removeRelation(1, 2);
    expect(kg.findRelations({ type: "R" })).toHaveLength(5);
    expect(kg.hasRelation("1", "2")).toBe(true);
    kg.removeEntity("a|b");
    expect(kg.findRelations({ type: "R" })).toHaveLength(4);
    expect(kg.hasRelation("a", "b|c")).toBe(true);
  });

  it("honors zero, empty IDs and empty type filters in queries and traversal", () => {
    const kg = new KnowledgeGraph().addEntity(0, "").addEntity("", "X").addEntity("b", "X")
      .addRelation(0, "", "").addRelation("", "", "b").addRelation(0, "Other", "b");
    expect(kg.findEntities({ type: "" }).map(e => e.id)).toEqual([0]);
    expect(kg.relationsFrom(0)).toHaveLength(2);
    expect(kg.relationsFrom("")).toHaveLength(1);
    expect(kg.relationsTo("")).toHaveLength(1);
    expect(kg.relationsTo(0)).toEqual([]);
    expect(kg.matchTriples({ subject: 0, object: "", predicate: "" })).toHaveLength(1);
    expect(kg.matchTriples({ subject: 0, object: "b", predicate: "" })).toEqual([]);
    expect(kg.findRelations({ type: "" })).toHaveLength(2);
    expect(kg.relatedTo(0, { relationType: "" }).map(e => e.id)).toEqual([""]);
    expect(kg.shortestPath(0, "b", "")).toEqual([0, "", "b"]);
    expect(kg.shortestPath("missing", "missing", "")).toBeUndefined();
  });

  it("merges overlapping graphs without deleting or replacing existing relations", () => {
    const kg = new KnowledgeGraph().addEntity("a", "X").addEntity("b", "Old", {}, ["Old"])
      .addRelation("a", "Keep", "b", { value: 1 });
    const other = new KnowledgeGraph().addEntity("b", "New", {}, ["New"])
      .addEntity("a", "X").addEntity("c", "X")
      .addRelation("a", "Discard", "b").addRelation("b", "Add", "c");
    kg.merge(other);
    expect(kg.getRelation("a", "b")?.type).toBe("Keep");
    expect(kg.getRelation("b", "c")?.type).toBe("Add");
    expect(kg.entitiesWithLabel("Old")).toEqual([]);
    expect(kg.entitiesWithLabel("New")).toEqual(["b"]);
    expect(kg.relationCount).toBe(2);
    const before = kg.toJSON();
    kg.merge(kg);
    expect(kg.toJSON()).toEqual(before);
  });

  it("isolates nested snapshot, import, merge and subgraph data", () => {
    const kg = new KnowledgeGraph().addEntity("a", "X", { nested: { value: 1 } }, ["L"])
      .addEntity("b", "X").addRelation("a", "R", "b", { nested: { value: 2 } });
    const snapshot = kg.toJSON();
    const restored = KnowledgeGraph.fromJSON(snapshot);
    const merged = new KnowledgeGraph().merge(kg);
    const sub = kg.subgraph(["a", "b"]);
    for (const copy of [restored, merged, sub]) {
      copy.addLabels("a", "M");
      (copy.getEntity("a")!.properties.nested as { value: number }).value = 10;
      (copy.getRelation("a", "b")!.properties.nested as { value: number }).value = 20;
    }
    expect(kg.getEntity("a")?.labels).toEqual(["L"]);
    expect(kg.entitiesWithLabel("M")).toEqual([]);
    expect(kg.getEntity("a")?.properties).toEqual({ nested: { value: 1 } });
    expect(kg.getRelation("a", "b")?.properties).toEqual({ nested: { value: 2 } });
    expect(snapshot.entities[0].properties).toEqual({ nested: { value: 1 } });
    snapshot.entities[0].labels.push("Snapshot");
    (snapshot.entities[0].properties.nested as { value: number }).value = 30;
    const triples = kg.toTriples();
    (triples[0].properties.nested as { value: number }).value = 40;
    expect(kg.getEntity("a")?.labels).toEqual(["L"]);
    expect(kg.getEntity("a")?.properties).toEqual({ nested: { value: 1 } });
    expect(kg.getRelation("a", "b")?.properties).toEqual({ nested: { value: 2 } });
  });

  it("prevents label aliases and query callbacks from corrupting indexes", () => {
    const labels = ["L"];
    const kg = new KnowledgeGraph().addEntity("a", "X", {}, labels)
      .addEntity("b", "X").addRelation("a", "R", "b");
    labels.push("Input");
    kg.getEntity("a")!.labels.push("Getter");
    kg.findEntities()[0].labels.push("Query");
    kg.findEntities({ where: e => { e.type = "Changed"; e.labels.push("Callback"); return true; } });
    kg.findRelations({ where: r => { r.type = "Changed"; return true; } });
    expect(kg.getEntity("a")?.labels).toEqual(["L"]);
    expect(kg.getEntity("a")?.type).toBe("X");
    expect(kg.findRelations({ type: "R" })).toHaveLength(1);
  });
});
