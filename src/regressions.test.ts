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

  it("replaces a relation of the same type, keeps other types, and removes them completely", () => {
    const kg = new KnowledgeGraph().addEntity("a", "X").addEntity("b", "X");
    kg.addRelation("a", "R", "b", { old: true });
    kg.addRelation("a", "R", "b", { current: true });
    expect(kg.relationCount).toBe(1);
    expect(kg.getRelation("a", "b")?.properties).toEqual({ current: true });
    kg.addRelation("a", "S", "b");
    expect(kg.relationCount).toBe(2);
    expect(kg.findRelations({ type: "R" })).toHaveLength(1);
    expect(kg.findRelations({ type: "S" })).toHaveLength(1);
    expect(kg.stats().relationTypes).toEqual({ R: 1, S: 1 });
    kg.removeEntity("b");
    expect(kg.toTriples()).toEqual([]);
    expect(kg.relationTypes()).toEqual([]);
    expect(kg.relationCount).toBe(0);
  });

  it("handles several self-relations and removes them together", () => {
    const kg = new KnowledgeGraph().addEntity("a", "X")
      .addRelation("a", "R", "a").addRelation("a", "S", "a");
    expect(kg.relationCount).toBe(2);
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
    other.addRelation("a", "Keep", "b", { value: 99 });
    kg.merge(other);
    expect(kg.getRelation("a", "b")?.type).toBe("Keep");
    expect(kg.getRelation("a", "Keep", "b")?.properties).toEqual({ value: 1 });
    expect(kg.hasRelation("a", "Discard", "b")).toBe(true);
    expect(kg.getRelation("b", "c")?.type).toBe("Add");
    expect(kg.entitiesWithLabel("Old")).toEqual([]);
    expect(kg.entitiesWithLabel("New")).toEqual(["b"]);
    expect(kg.relationCount).toBe(3);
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

  it("stores several relation types between one pair and addresses each by type", () => {
    const kg = new KnowledgeGraph().addEntity("a", "X").addEntity("b", "X")
      .addRelation("a", "WORKS_WITH", "b", { since: 2020 })
      .addRelation("a", "KNOWS", "b");
    expect(kg.getRelations("a", "b").map((r) => r.type)).toEqual(["WORKS_WITH", "KNOWS"]);
    expect(kg.getRelation("a", "KNOWS", "b")).toEqual({ from: "a", to: "b", type: "KNOWS", properties: {} });
    expect(kg.getRelation("a", "MISSING", "b")).toBeUndefined();
    expect(kg.hasRelation("a", "KNOWS", "b")).toBe(true);
    expect(kg.hasRelation("a", "KNOWS", "a")).toBe(false);
    expect(kg.findRelations({ from: "a", to: "b" })).toHaveLength(2);
    expect(kg.matchTriples({ subject: "a", object: "b", predicate: "KNOWS" })).toHaveLength(1);

    expect(() => kg.updateRelation("a", "b", { x: 1 })).toThrow(/Several relations/);
    kg.updateRelation("a", "WORKS_WITH", "b", { role: "Lead" });
    expect(kg.getRelation("a", "WORKS_WITH", "b")?.properties).toEqual({ since: 2020, role: "Lead" });
    expect(() => kg.updateRelation("a", "MISSING", "b", {})).toThrow(/not found/);

    expect(kg.removeRelation("a", "WORKS_WITH", "b")).toBe(true);
    expect(kg.removeRelation("a", "WORKS_WITH", "b")).toBe(false);
    expect(kg.getRelations("a", "b").map((r) => r.type)).toEqual(["KNOWS"]);
    expect(kg.stats().relationTypes).toEqual({ KNOWS: 1 });
    kg.updateRelation("a", "b", { x: 1 });
    expect(kg.getRelation("a", "b")?.properties).toEqual({ x: 1 });
  });

  it("round-trips parallel relations through JSON, subgraph and entity removal", () => {
    const kg = new KnowledgeGraph().addEntity("a", "X").addEntity("b", "X")
      .addRelation("a", "R", "b", { n: 1 }).addRelation("a", "S", "b", { n: 2 });
    const copy = KnowledgeGraph.fromJSON(kg.toJSON());
    expect(copy.toTriples()).toEqual(kg.toTriples());
    expect(kg.subgraph(["a", "b"]).relationCount).toBe(2);
    kg.removeEntity("a");
    expect(kg.relationCount).toBe(0);
    expect(kg.relationTypes()).toEqual([]);
  });

  it("infers a transitive relation even when another type already links the pair", () => {
    const kg = new KnowledgeGraph().addEntity("a", "X").addEntity("b", "X").addEntity("c", "X")
      .addRelation("a", "PART_OF", "b").addRelation("b", "PART_OF", "c")
      .addRelation("a", "NEAR", "c");
    expect(kg.inferTransitiveClosure("PART_OF")).toBe(1);
    expect(kg.getRelation("a", "PART_OF", "c")?.properties).toEqual({ inferred: true });
    expect(kg.getRelation("a", "NEAR", "c")?.properties).toEqual({});
  });

  it("blocks __proto__ prototype injection in updateEntity, updateRelation, findEntities, and stats", () => {
    const kg = new KnowledgeGraph().addEntity("u1", "__proto__").addEntity("u2", "User");
    kg.addRelation("u1", "__proto__", "u2");

    const malicious = JSON.parse('{"__proto__":{"isAdmin":true}}') as Record<string, unknown>;
    kg.updateEntity("u1", malicious);
    kg.updateRelation("u1", "__proto__", "u2", malicious);

    expect((kg.getEntity("u1")!.properties as Record<string, unknown>).isAdmin).toBeUndefined();
    expect(Object.hasOwn(kg.getEntity("u1")!.properties, "__proto__")).toBe(false);
    expect((Object.assign({}, kg.getEntity("u1")!.properties) as Record<string, unknown>).isAdmin).toBeUndefined();
    expect(kg.findEntities({ properties: { isAdmin: true } })).toEqual([]);
    expect((kg.getRelation("u1", "__proto__", "u2")!.properties as Record<string, unknown>).isAdmin).toBeUndefined();
    expect(Object.hasOwn(kg.getRelation("u1", "__proto__", "u2")!.properties, "__proto__")).toBe(false);

    const s = kg.stats();
    expect(Object.hasOwn(s.entityTypes, "__proto__")).toBe(true);
    expect(s.entityTypes["__proto__"]).toBe(1);
    expect(Object.hasOwn(s.relationTypes, "__proto__")).toBe(true);
    expect(s.relationTypes["__proto__"]).toBe(1);
  });

  it("isolates top-level and nested property objects on inputs, getters, and queries, and validates depth and fromJSON", () => {
    const nestedIn = { roles: ["viewer"] };
    const relNested = { tags: ["edge"] };
    const kg = new KnowledgeGraph().addEntity("a", "X", { k: 1, nested: nestedIn }).addEntity("b", "X")
      .addRelation("a", "R", "b", { r: 2, nested: relNested });
    nestedIn.roles.push("mutated_input");
    relNested.tags.push("mutated_rel_input");
    kg.getEntity("a")!.properties.k = 999;
    (kg.getEntity("a")!.properties.nested as { roles: string[] }).roles.push("mutated_getter");
    kg.findEntities()[0]!.properties.k = 888;
    kg.getRelation("a", "b")!.properties.r = 777;
    (kg.getRelation("a", "b")!.properties.nested as { tags: string[] }).tags.push("mutated_rel_getter");
    kg.findRelations()[0]!.properties.r = 666;
    expect(kg.getEntity("a")?.properties).toEqual({ k: 1, nested: { roles: ["viewer"] } });
    expect(kg.getRelation("a", "b")?.properties).toEqual({ r: 2, nested: { tags: ["edge"] } });

    expect(() => kg.relatedTo("a", { depth: NaN })).toThrow(RangeError);
    expect(() => kg.relatedTo("a", { depth: -1 })).toThrow(RangeError);
    expect(() => kg.addEntity(NaN, "X")).toThrow(TypeError);
    expect(() => kg.inferTransitiveClosure(null as unknown as string)).toThrow(TypeError);
    expect(() => kg.merge(null as unknown as KnowledgeGraph)).toThrow(TypeError);
    expect(() => KnowledgeGraph.fromJSON(null as unknown as never)).toThrow(TypeError);
    expect(() => KnowledgeGraph.fromJSON({ entities: "bad", relations: [] } as unknown as never)).toThrow(TypeError);
  });
});
