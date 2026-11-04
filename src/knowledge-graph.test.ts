import { describe, it, expect, beforeEach } from "vitest";
import { KnowledgeGraph } from "./knowledge-graph.js";

describe("KnowledgeGraph", () => {
  let kg: KnowledgeGraph;

  beforeEach(() => {
    kg = new KnowledgeGraph();
  });

  // ── Entity CRUD ────────────────────────────────────────────

  describe("entity CRUD", () => {
    it("adds and retrieves an entity", () => {
      kg.addEntity("alice", "Person", { age: 30 }, ["Engineer"]);
      const e = kg.getEntity("alice");
      expect(e).toEqual({
        id: "alice",
        type: "Person",
        properties: { age: 30 },
        labels: ["Engineer"],
      });
    });

    it("returns undefined for missing entity", () => {
      expect(kg.getEntity("nobody")).toBeUndefined();
    });

    it("hasEntity checks existence", () => {
      kg.addEntity("a", "X");
      expect(kg.hasEntity("a")).toBe(true);
      expect(kg.hasEntity("b")).toBe(false);
    });

    it("removes an entity and its relations", () => {
      kg.addEntity("a", "X").addEntity("b", "X");
      kg.addRelation("a", "LINKS", "b");
      kg.removeEntity("a");
      expect(kg.hasEntity("a")).toBe(false);
      expect(kg.hasRelation("a", "b")).toBe(false);
      expect(kg.entityCount).toBe(1);
    });

    it("updates entity properties", () => {
      kg.addEntity("a", "X", { x: 1 });
      kg.updateEntity("a", { y: 2 });
      expect(kg.getEntity("a")!.properties).toEqual({ x: 1, y: 2 });
    });

    it("throws on updating missing entity", () => {
      expect(() => kg.updateEntity("nope", {})).toThrow();
    });

    it("supports fluent chaining", () => {
      const result = kg.addEntity("a", "X").addEntity("b", "Y");
      expect(result).toBe(kg);
      expect(kg.entityCount).toBe(2);
    });
  });

  // ── Labels ─────────────────────────────────────────────────

  describe("labels", () => {
    it("adds labels to an entity", () => {
      kg.addEntity("a", "X");
      kg.addLabels("a", "L1", "L2");
      expect(kg.getEntity("a")!.labels).toEqual(["L1", "L2"]);
    });

    it("does not duplicate labels", () => {
      kg.addEntity("a", "X", {}, ["L1"]);
      kg.addLabels("a", "L1", "L2");
      expect(kg.getEntity("a")!.labels).toEqual(["L1", "L2"]);
    });

    it("removes labels", () => {
      kg.addEntity("a", "X", {}, ["L1", "L2", "L3"]);
      kg.removeLabels("a", "L2");
      expect(kg.getEntity("a")!.labels).toEqual(["L1", "L3"]);
    });

    it("queries by label", () => {
      kg.addEntity("a", "X", {}, ["Important"]);
      kg.addEntity("b", "X", {}, ["Important", "Urgent"]);
      kg.addEntity("c", "X");
      expect(kg.entitiesWithLabel("Important").sort()).toEqual(["a", "b"]);
    });
  });

  // ── Relation CRUD ──────────────────────────────────────────

  describe("relation CRUD", () => {
    beforeEach(() => {
      kg.addEntity("a", "Person").addEntity("b", "Company").addEntity("c", "Person");
    });

    it("adds and retrieves a relation", () => {
      kg.addRelation("a", "WORKS_AT", "b", { since: 2020 });
      const r = kg.getRelation("a", "b");
      expect(r).toEqual({
        from: "a",
        to: "b",
        type: "WORKS_AT",
        properties: { since: 2020 },
      });
    });

    it("returns undefined for missing relation", () => {
      expect(kg.getRelation("a", "b")).toBeUndefined();
    });

    it("throws when adding relation with missing entity", () => {
      expect(() => kg.addRelation("a", "X", "nobody")).toThrow();
    });

    it("removes a relation", () => {
      kg.addRelation("a", "KNOWS", "c");
      expect(kg.removeRelation("a", "c")).toBe(true);
      expect(kg.hasRelation("a", "c")).toBe(false);
    });

    it("updates relation properties", () => {
      kg.addRelation("a", "WORKS_AT", "b", { since: 2020 });
      kg.updateRelation("a", "b", { role: "Lead" });
      expect(kg.getRelation("a", "b")!.properties).toEqual({ since: 2020, role: "Lead" });
    });

    it("throws on updating missing relation", () => {
      expect(() => kg.updateRelation("a", "b", {})).toThrow();
    });
  });

  // ── Entity queries ─────────────────────────────────────────

  describe("findEntities", () => {
    beforeEach(() => {
      kg.addEntity("alice", "Person", { age: 30, city: "NYC" }, ["Engineer"]);
      kg.addEntity("bob", "Person", { age: 25, city: "LA" }, ["Designer"]);
      kg.addEntity("acme", "Company", { industry: "Tech" });
    });

    it("finds all entities", () => {
      expect(kg.findEntities()).toHaveLength(3);
    });

    it("filters by type", () => {
      const people = kg.findEntities({ type: "Person" });
      expect(people).toHaveLength(2);
      expect(people.every((e) => e.type === "Person")).toBe(true);
    });

    it("filters by labels", () => {
      const engineers = kg.findEntities({ labels: ["Engineer"] });
      expect(engineers).toHaveLength(1);
      expect(engineers[0].id).toBe("alice");
    });

    it("filters by properties", () => {
      const result = kg.findEntities({ properties: { city: "LA" } });
      expect(result).toHaveLength(1);
      expect(result[0].id).toBe("bob");
    });

    it("filters by custom predicate", () => {
      const result = kg.findEntities({
        type: "Person",
        where: (e) => (e.properties.age as number) >= 28,
      });
      expect(result).toHaveLength(1);
      expect(result[0].id).toBe("alice");
    });
  });

  // ── Relation queries ───────────────────────────────────────

  describe("findRelations", () => {
    beforeEach(() => {
      kg.addEntity("a", "Person")
        .addEntity("b", "Company")
        .addEntity("c", "Person");
      kg.addRelation("a", "WORKS_AT", "b");
      kg.addRelation("a", "KNOWS", "c");
      kg.addRelation("c", "WORKS_AT", "b");
    });

    it("finds all relations", () => {
      expect(kg.findRelations()).toHaveLength(3);
    });

    it("filters by type", () => {
      const works = kg.findRelations({ type: "WORKS_AT" });
      expect(works).toHaveLength(2);
    });

    it("filters by from", () => {
      const from_a = kg.findRelations({ from: "a" });
      expect(from_a).toHaveLength(2);
    });

    it("filters by to", () => {
      const to_b = kg.findRelations({ to: "b" });
      expect(to_b).toHaveLength(2);
    });

    it("filters by from and to", () => {
      const result = kg.findRelations({ from: "a", to: "b" });
      expect(result).toHaveLength(1);
      expect(result[0].predicate).toBe("WORKS_AT");
    });
  });

  // ── Triple pattern matching ────────────────────────────────

  describe("matchTriples", () => {
    beforeEach(() => {
      kg.addEntity("a", "X").addEntity("b", "X").addEntity("c", "X");
      kg.addRelation("a", "R1", "b");
      kg.addRelation("b", "R2", "c");
    });

    it("matches all triples with empty pattern", () => {
      expect(kg.matchTriples()).toHaveLength(2);
    });

    it("matches by subject", () => {
      expect(kg.matchTriples({ subject: "a" })).toHaveLength(1);
    });

    it("matches by predicate", () => {
      expect(kg.matchTriples({ predicate: "R2" })).toHaveLength(1);
    });

    it("matches by object", () => {
      expect(kg.matchTriples({ object: "c" })).toHaveLength(1);
    });

    it("matches by subject + predicate", () => {
      expect(kg.matchTriples({ subject: "a", predicate: "R1" })).toHaveLength(1);
      expect(kg.matchTriples({ subject: "a", predicate: "R2" })).toHaveLength(0);
    });
  });

  // ── Type queries ───────────────────────────────────────────

  describe("type queries", () => {
    it("lists entity types", () => {
      kg.addEntity("a", "Person").addEntity("b", "Company");
      expect(kg.entityTypes().sort()).toEqual(["Company", "Person"]);
    });

    it("lists relation types", () => {
      kg.addEntity("a", "X").addEntity("b", "X");
      kg.addRelation("a", "KNOWS", "b");
      expect(kg.relationTypes()).toEqual(["KNOWS"]);
    });

    it("finds entities of a type", () => {
      kg.addEntity("a", "Person").addEntity("b", "Person").addEntity("c", "Company");
      expect(kg.entitiesOfType("Person").sort()).toEqual(["a", "b"]);
    });

    it("cleans up type index on removal", () => {
      kg.addEntity("a", "Person");
      kg.removeEntity("a");
      expect(kg.entityTypes()).toEqual([]);
    });
  });

  // ── Traversal ──────────────────────────────────────────────

  describe("relatedTo", () => {
    beforeEach(() => {
      kg.addEntity("a", "X")
        .addEntity("b", "X")
        .addEntity("c", "X")
        .addEntity("d", "X");
      kg.addRelation("a", "R", "b");
      kg.addRelation("b", "R", "c");
      kg.addRelation("c", "R", "d");
    });

    it("finds depth-1 neighbors", () => {
      const related = kg.relatedTo("a");
      expect(related.map((e) => e.id)).toEqual(["b"]);
    });

    it("finds depth-2 neighbors", () => {
      const related = kg.relatedTo("a", { depth: 2 });
      expect(related.map((e) => e.id).sort()).toEqual(["b", "c"]);
    });

    it("finds all reachable with large depth", () => {
      const related = kg.relatedTo("a", { depth: 10 });
      expect(related.map((e) => e.id).sort()).toEqual(["b", "c", "d"]);
    });

    it("filters by relation type", () => {
      kg.addEntity("e", "X");
      kg.addRelation("a", "OTHER", "e");
      const related = kg.relatedTo("a", { relationType: "R" });
      expect(related.map((e) => e.id)).toEqual(["b"]);
    });

    it("traverses in reverse with direction=in", () => {
      const related = kg.relatedTo("d", { depth: 2, direction: "in" });
      expect(related.map((e) => e.id).sort()).toEqual(["b", "c"]);
    });

    it("traverses both directions", () => {
      const related = kg.relatedTo("b", { depth: 1, direction: "both" });
      expect(related.map((e) => e.id).sort()).toEqual(["a", "c"]);
    });
  });

  describe("shortestPath", () => {
    beforeEach(() => {
      kg.addEntity("a", "X")
        .addEntity("b", "X")
        .addEntity("c", "X")
        .addEntity("d", "X");
      kg.addRelation("a", "R", "b");
      kg.addRelation("b", "R", "c");
      kg.addRelation("a", "R", "d");
      kg.addRelation("d", "R", "c");
    });

    it("finds shortest path", () => {
      const path = kg.shortestPath("a", "c");
      expect(path).toEqual(["a", "b", "c"]);
    });

    it("finds path filtered by relation type", () => {
      kg.addRelation("a", "FAST", "c");
      const path = kg.shortestPath("a", "c", "FAST");
      expect(path).toEqual(["a", "c"]);
    });

    it("returns undefined for unreachable", () => {
      kg.addEntity("z", "X");
      expect(kg.shortestPath("a", "z")).toBeUndefined();
    });
  });

  // ── Inference ──────────────────────────────────────────────

  describe("transitive inference", () => {
    it("infers transitive closure", () => {
      kg.addEntity("mammal", "Category")
        .addEntity("dog", "Category")
        .addEntity("poodle", "Category");
      kg.addRelation("poodle", "IS_A", "dog");
      kg.addRelation("dog", "IS_A", "mammal");

      const added = kg.inferTransitiveClosure("IS_A");
      expect(added).toBe(1);
      expect(kg.hasRelation("poodle", "mammal")).toBe(true);
      expect(kg.getRelation("poodle", "mammal")!.properties.inferred).toBe(true);
    });

    it("handles chains of length 4+", () => {
      kg.addEntity("a", "X")
        .addEntity("b", "X")
        .addEntity("c", "X")
        .addEntity("d", "X");
      kg.addRelation("a", "R", "b");
      kg.addRelation("b", "R", "c");
      kg.addRelation("c", "R", "d");

      const added = kg.inferTransitiveClosure("R");
      // a→c, a→d, b→d = 3 new
      expect(added).toBe(3);
    });

    it("does not add self-loops", () => {
      kg.addEntity("a", "X").addEntity("b", "X");
      kg.addRelation("a", "R", "b");
      kg.addRelation("b", "R", "a");
      kg.inferTransitiveClosure("R");
      // Should not create a→a or b→b
      expect(kg.hasRelation("a", "a")).toBe(false);
      expect(kg.hasRelation("b", "b")).toBe(false);
    });
  });

  // ── Subgraph extraction ────────────────────────────────────

  describe("subgraph", () => {
    it("extracts a subgraph with mutual relations", () => {
      kg.addEntity("a", "X").addEntity("b", "X").addEntity("c", "X");
      kg.addRelation("a", "R", "b");
      kg.addRelation("b", "R", "c");

      const sub = kg.subgraph(["a", "b"]);
      expect(sub.entityCount).toBe(2);
      expect(sub.relationCount).toBe(1);
      expect(sub.hasRelation("a", "b")).toBe(true);
      expect(sub.hasRelation("b", "c")).toBe(false);
    });
  });

  describe("neighborhood", () => {
    it("extracts neighborhood subgraph", () => {
      kg.addEntity("a", "X")
        .addEntity("b", "X")
        .addEntity("c", "X")
        .addEntity("d", "X");
      kg.addRelation("a", "R", "b");
      kg.addRelation("b", "R", "c");
      kg.addRelation("c", "R", "d");

      const sub = kg.neighborhood("b", 1);
      expect(sub.entityCount).toBe(3); // a, b, c
      expect(sub.hasEntity("d")).toBe(false);
    });
  });

  // ── Serialization ──────────────────────────────────────────

  describe("serialization", () => {
    it("round-trips through JSON", () => {
      kg.addEntity("a", "Person", { name: "Alice" }, ["Engineer"]);
      kg.addEntity("b", "Company", { name: "Acme" });
      kg.addRelation("a", "WORKS_AT", "b", { since: 2020 });

      const json = kg.toJSON();
      const restored = KnowledgeGraph.fromJSON(json);

      expect(restored.entityCount).toBe(2);
      expect(restored.relationCount).toBe(1);
      expect(restored.getEntity("a")).toEqual(kg.getEntity("a"));
      expect(restored.getRelation("a", "b")).toEqual(kg.getRelation("a", "b"));
    });

    it("exports triples", () => {
      kg.addEntity("a", "X").addEntity("b", "X");
      kg.addRelation("a", "R", "b", { weight: 5 });

      const triples = kg.toTriples();
      expect(triples).toEqual([
        { subject: "a", predicate: "R", object: "b", properties: { weight: 5 } },
      ]);
    });
  });

  // ── Merge ──────────────────────────────────────────────────

  describe("merge", () => {
    it("merges another graph", () => {
      kg.addEntity("a", "X", { x: 1 }).addEntity("b", "X");
      kg.addRelation("a", "R", "b");

      const other = new KnowledgeGraph();
      other.addEntity("b", "Y", { y: 2 }).addEntity("c", "Y");
      other.addRelation("b", "S", "c");

      kg.merge(other);
      expect(kg.entityCount).toBe(3);
      // b was overwritten
      expect(kg.getEntity("b")!.type).toBe("Y");
      expect(kg.hasRelation("b", "c")).toBe(true);
    });
  });

  // ── Stats ──────────────────────────────────────────────────

  describe("stats", () => {
    it("returns summary statistics", () => {
      kg.addEntity("a", "Person")
        .addEntity("b", "Person")
        .addEntity("c", "Company");
      kg.addRelation("a", "KNOWS", "b");
      kg.addRelation("a", "WORKS_AT", "c");

      const s = kg.stats();
      expect(s.entityCount).toBe(3);
      expect(s.relationCount).toBe(2);
      expect(s.entityTypes).toEqual({ Person: 2, Company: 1 });
      expect(s.relationTypes).toEqual({ KNOWS: 1, WORKS_AT: 1 });
    });
  });
});
