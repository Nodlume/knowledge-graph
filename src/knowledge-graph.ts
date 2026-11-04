/**
 * Typed entities and directed relations with indexed queries, traversal,
 * explicit transitive inference, and structured-clone-based snapshots.
 * Each ordered entity pair can hold only one relation, regardless of type.
 */
import { Graph, type NodeId, type Edge } from "@quokkaquery/graph";
import type {
  Entity,
  Relation,
  Triple,
  TriplePattern,
  EntityQuery,
  RelationQuery,
  GraphStats,
  KnowledgeGraphData,
} from "./types.js";

/**
 * A typed knowledge graph built on @quokkaquery/graph.
 *
 * Entities are typed nodes with properties and labels.
 * Relations are typed directed edges with properties.
 * Supports triple-pattern queries, type indexes, traversal,
 * transitive inference, and JSON serialization.
 */
export class KnowledgeGraph {
  /** Underlying directed graph. */
  private graph: Graph<Entity, Relation>;

  /** Index: entity type → set of node ids. */
  private typeIndex = new Map<string, Set<NodeId>>();

  /** Index: label → set of node ids. */
  private labelIndex = new Map<string, Set<NodeId>>();

  /** Index: relation type to actual edges, preserving endpoint identity. */
  private relTypeIndex = new Map<string, Set<Edge<Relation>>>();

  /** Relation types declared as transitive for inference. */
  private transitiveTypes = new Set<string>();

  constructor() {
    this.graph = new Graph<Entity, Relation>({ directed: true });
  }

  // ── Entity CRUD ──────────────────────────────────────────────

  /** Add or replace an entity, preserving its relations. Returns `this` for chaining. */
  addEntity(
    id: NodeId,
    type: string,
    properties: Record<string, unknown> = {},
    labels: string[] = [],
  ): this {
    const entity: Entity = { type, properties: { ...properties }, labels: [...new Set(labels)] };
    const previous = this.graph.getNode(id);
    if (previous) this.deindexEntity(id, previous.data);
    this.graph.addNode(id, entity);
    this.indexEntity(id, entity);
    return this;
  }

  /** Get an entity by id, or undefined. */
  getEntity(id: NodeId): (Entity & { id: NodeId }) | undefined {
    const node = this.graph.getNode(id);
    if (!node) return undefined;
    return { id: node.id, ...node.data, labels: [...node.data.labels] };
  }

  /** Check if an entity exists. */
  hasEntity(id: NodeId): boolean {
    return this.graph.hasNode(id);
  }

  /** Remove an entity and all its relations. */
  removeEntity(id: NodeId): boolean {
    const node = this.graph.getNode(id);
    if (!node) return false;
    this.deindexEntity(id, node.data);
    // Deindex relations before removing
    for (const edge of this.graph.outEdges(id)) {
      this.deindexRelation(edge);
    }
    for (const edge of this.graph.inEdges(id)) {
      this.deindexRelation(edge);
    }
    return this.graph.removeNode(id);
  }

  /** Merge properties into an existing entity. */
  updateEntity(id: NodeId, properties: Record<string, unknown>): this {
    const node = this.graph.getNode(id);
    if (!node) throw new Error(`Entity "${id}" not found`);
    Object.assign(node.data.properties, properties);
    return this;
  }

  /** Add labels to an existing entity. */
  addLabels(id: NodeId, ...labels: string[]): this {
    const node = this.graph.getNode(id);
    if (!node) throw new Error(`Entity "${id}" not found`);
    for (const label of labels) {
      if (!node.data.labels.includes(label)) {
        node.data.labels.push(label);
        this.indexLabel(id, label);
      }
    }
    return this;
  }

  /** Remove labels from an existing entity. */
  removeLabels(id: NodeId, ...labels: string[]): this {
    const node = this.graph.getNode(id);
    if (!node) throw new Error(`Entity "${id}" not found`);
    for (const label of labels) {
      const idx = node.data.labels.indexOf(label);
      if (idx >= 0) {
        node.data.labels.splice(idx, 1);
        this.deindexLabel(id, label);
      }
    }
    return this;
  }

  // ── Relation CRUD ────────────────────────────────────────────

  /**
   * Add a typed relation between two entities.
   * Both entities must already exist.
   * Replaces any existing relation for this ordered pair.
   */
  addRelation(
    from: NodeId,
    type: string,
    to: NodeId,
    properties: Record<string, unknown> = {},
  ): this {
    if (!this.graph.hasNode(from)) throw new Error(`Entity "${from}" not found`);
    if (!this.graph.hasNode(to)) throw new Error(`Entity "${to}" not found`);
    const relation: Relation = { type, properties: { ...properties } };
    this.removeRelation(from, to);
    this.graph.addEdge(from, to, 1, relation);
    this.indexRelation(from, to, type);
    return this;
  }

  /** Get a relation between two entities, or undefined. */
  getRelation(from: NodeId, to: NodeId): (Relation & { from: NodeId; to: NodeId }) | undefined {
    const edge = this.graph.getEdge(from, to);
    if (!edge) return undefined;
    return { from: edge.from, to: edge.to, ...edge.data };
  }

  /** Check if a relation exists between two entities. */
  hasRelation(from: NodeId, to: NodeId): boolean {
    return this.graph.hasEdge(from, to);
  }

  /** Remove a relation. */
  removeRelation(from: NodeId, to: NodeId): boolean {
    const edge = this.graph.getEdge(from, to);
    if (edge) this.deindexRelation(edge);
    return this.graph.removeEdge(from, to);
  }

  /** Update properties on an existing relation. */
  updateRelation(from: NodeId, to: NodeId, properties: Record<string, unknown>): this {
    const edge = this.graph.getEdge(from, to);
    if (!edge) throw new Error(`Relation from "${from}" to "${to}" not found`);
    Object.assign(edge.data.properties, properties);
    return this;
  }

  // ── Querying ─────────────────────────────────────────────────

  /** Find all entities matching a query. */
  findEntities(query: EntityQuery = {}): Array<Entity & { id: NodeId }> {
    let ids: Iterable<NodeId>;

    // Narrow by type index first if possible
    if (query.type !== undefined) {
      ids = this.typeIndex.get(query.type) ?? [];
    } else {
      ids = this.graph.nodeIds();
    }

    const results: Array<Entity & { id: NodeId }> = [];

    for (const id of ids) {
      const node = this.graph.getNode(id);
      if (!node) continue;
      const entity = node.data;

      // Label filter
      if (query.labels && !query.labels.every((l) => entity.labels.includes(l))) continue;

      // Property filter
      if (query.properties) {
        let match = true;
        for (const [k, v] of Object.entries(query.properties)) {
          if (entity.properties[k] !== v) {
            match = false;
            break;
          }
        }
        if (!match) continue;
      }

      // Custom predicate
      if (query.where && !query.where({ ...entity, labels: [...entity.labels] }, id)) continue;

      results.push({ id, ...entity, labels: [...entity.labels] });
    }
    return results;
  }

  /** Find all relations matching a query. */
  findRelations(query: RelationQuery = {}): Array<Triple> {
    let edges: Edge<Relation>[];

    if (query.from !== undefined && query.to !== undefined) {
      const edge = this.graph.getEdge(query.from, query.to);
      edges = edge ? [edge] : [];
    } else if (query.from !== undefined) {
      edges = this.graph.outEdges(query.from);
    } else if (query.to !== undefined) {
      edges = this.graph.inEdges(query.to);
    } else if (query.type !== undefined) {
      // Use relation type index
      edges = [...(this.relTypeIndex.get(query.type) ?? [])];
    } else {
      edges = this.graph.edges();
    }

    const results: Triple[] = [];
    for (const edge of edges) {
      if (query.type !== undefined && edge.data.type !== query.type) continue;
      if (query.where && !query.where({ ...edge.data })) continue;
      results.push({
        subject: edge.from,
        predicate: edge.data.type,
        object: edge.to,
        properties: edge.data.properties,
      });
    }
    return results;
  }

  /** Match triples by a partial pattern (subject, predicate, object — all optional). */
  matchTriples(pattern: TriplePattern = {}): Triple[] {
    return this.findRelations({
      from: pattern.subject,
      type: pattern.predicate,
      to: pattern.object,
    });
  }

  /** Return outgoing relation triples, including their properties and endpoints. */
  relationsFrom(id: NodeId): Triple[] {
    return this.findRelations({ from: id });
  }

  /** Return incoming relation triples, including their properties and endpoints. */
  relationsTo(id: NodeId): Triple[] {
    return this.findRelations({ to: id });
  }

  // ── Type queries ─────────────────────────────────────────────

  /** Get all distinct entity types. */
  entityTypes(): string[] {
    return [...this.typeIndex.keys()];
  }

  /** Get all distinct relation types. */
  relationTypes(): string[] {
    return [...this.relTypeIndex.keys()];
  }

  /** Get all entity ids of a given type. */
  entitiesOfType(type: string): NodeId[] {
    return [...(this.typeIndex.get(type) ?? [])];
  }

  /** Get all entity ids that have a given label. */
  entitiesWithLabel(label: string): NodeId[] {
    return [...(this.labelIndex.get(label) ?? [])];
  }

  // ── Traversal ────────────────────────────────────────────────

  /**
   * Find entities related to `id` within `depth` hops,
   * optionally filtered by relation type.
   */
  relatedTo(
    id: NodeId,
    options: { relationType?: string; depth?: number; direction?: "out" | "in" | "both" } = {},
  ): Array<Entity & { id: NodeId }> {
    const { relationType, depth = 1, direction = "out" } = options;
    const visited = new Set<NodeId>();
    const queue: Array<{ id: NodeId; d: number }> = [{ id, d: 0 }];
    visited.add(id);

    const results: Array<Entity & { id: NodeId }> = [];

    while (queue.length > 0) {
      const cur = queue.shift()!;
      if (cur.d >= depth) continue;

      const neighborEdges: Edge<Relation>[] = [];
      if (direction === "out" || direction === "both") {
        neighborEdges.push(...this.graph.outEdges(cur.id));
      }
      if (direction === "in" || direction === "both") {
        neighborEdges.push(...this.graph.inEdges(cur.id));
      }

      for (const edge of neighborEdges) {
        if (relationType !== undefined && edge.data.type !== relationType) continue;
        const neighborId = edge.from === cur.id ? edge.to : edge.from;
        if (visited.has(neighborId)) continue;
        visited.add(neighborId);
        const entity = this.getEntity(neighborId);
        if (entity) {
          results.push(entity);
          queue.push({ id: neighborId, d: cur.d + 1 });
        }
      }
    }
    return results;
  }

  /**
   * Find the shortest path between two entities.
   * Optionally filter by relation type.
   */
  shortestPath(
    from: NodeId,
    to: NodeId,
    relationType?: string,
  ): NodeId[] | undefined {
    if (!this.hasEntity(from) || !this.hasEntity(to)) return undefined;
    if (relationType === undefined) {
      const result = this.graph.dijkstra(from, to);
      return result?.path;
    }

    // BFS with relation type filter
    const visited = new Set<NodeId>();
    const parent = new Map<NodeId, NodeId>();
    const queue: NodeId[] = [from];
    visited.add(from);

    while (queue.length > 0) {
      const cur = queue.shift()!;
      if (cur === to) {
        // Reconstruct path
        const path: NodeId[] = [];
        let node: NodeId | undefined = to;
        while (node !== undefined) {
          path.unshift(node);
          node = parent.get(node);
        }
        return path;
      }

      for (const edge of this.graph.outEdges(cur)) {
        if (edge.data.type !== relationType) continue;
        if (visited.has(edge.to)) continue;
        visited.add(edge.to);
        parent.set(edge.to, cur);
        queue.push(edge.to);
      }
    }
    return undefined;
  }

  // ── Inference ────────────────────────────────────────────────

  /** Record a transitive type; closure inference must still be invoked explicitly. */
  addTransitiveRule(relationType: string): this {
    this.transitiveTypes.add(relationType);
    return this;
  }

  /**
   * Materialize transitive closure for a relation type.
   * If A→B and B→C via `type`, infers A→C.
   * Skips self-loops and pairs with an existing relation of any type.
   * Added relations have `{ inferred: true }` properties; no declared rule is required.
   * Returns the number of new relations added.
   */
  inferTransitiveClosure(relationType: string): number {
    let added = 0;
    let changed = true;

    while (changed) {
      changed = false;
      const triples = this.findRelations({ type: relationType });

      // Build adjacency for this relation type
      const adj = new Map<NodeId, Set<NodeId>>();
      for (const t of triples) {
        let set = adj.get(t.subject);
        if (!set) {
          set = new Set();
          adj.set(t.subject, set);
        }
        set.add(t.object);
      }

      // For each A→B, check B's targets
      for (const [a, bs] of adj) {
        for (const b of bs) {
          const cs = adj.get(b);
          if (!cs) continue;
          for (const c of cs) {
            if (a === c) continue; // skip self-loops
            if (!this.hasRelation(a, c)) {
              this.addRelation(a, relationType, c, { inferred: true });
              added++;
              changed = true;
            }
          }
        }
      }
    }
    return added;
  }

  // ── Subgraph extraction ──────────────────────────────────────

  /** Extract a subgraph containing only the specified entities and their mutual relations. */
  subgraph(ids: NodeId[]): KnowledgeGraph {
    const kg = new KnowledgeGraph();
    const idSet = new Set(ids);

    for (const id of ids) {
      const entity = this.getEntity(id);
      if (entity) {
        kg.addEntity(id, entity.type, structuredClone(entity.properties), entity.labels);
      }
    }

    for (const edge of this.graph.edges()) {
      if (idSet.has(edge.from) && idSet.has(edge.to)) {
        kg.addRelation(edge.from, edge.data.type, edge.to, structuredClone(edge.data.properties));
      }
    }
    return kg;
  }

  /** Extract a neighborhood subgraph around an entity. */
  neighborhood(id: NodeId, depth = 1): KnowledgeGraph {
    const related = this.relatedTo(id, { depth, direction: "both" });
    const ids = [id, ...related.map((e) => e.id)];
    return this.subgraph(ids);
  }

  // ── Serialization ────────────────────────────────────────────

  /** Export all triples with deeply copied, structured-cloneable properties. */
  toTriples(): Triple[] {
    return this.graph.edges().map((edge) => ({
      subject: edge.from,
      predicate: edge.data.type,
      object: edge.to,
      properties: structuredClone(edge.data.properties),
    }));
  }

  /** Export an independent snapshot. Properties must be structured-cloneable. */
  toJSON(): KnowledgeGraphData {
    const entities = this.graph.nodeEntries().map((node) => ({
      id: node.id,
      type: node.data.type,
      properties: structuredClone(node.data.properties),
      labels: [...node.data.labels],
    }));
    const relations = this.toTriples();
    return { entities, relations };
  }

  /** Import a deeply copied snapshot into a new graph. */
  static fromJSON(data: KnowledgeGraphData): KnowledgeGraph {
    const kg = new KnowledgeGraph();
    for (const e of data.entities) {
      kg.addEntity(e.id, e.type, structuredClone(e.properties), e.labels);
    }
    for (const r of data.relations) {
      kg.addRelation(r.subject, r.predicate, r.object, structuredClone(r.properties));
    }
    return kg;
  }

  /** Copy another graph into this one. Replace entities; retain existing relations. */
  merge(other: KnowledgeGraph): this {
    const data = other.toJSON();
    for (const e of data.entities) {
      this.addEntity(e.id, e.type, e.properties, e.labels);
    }
    for (const r of data.relations) {
      if (!this.hasRelation(r.subject, r.object)) {
        this.addRelation(r.subject, r.predicate, r.object, r.properties);
      }
    }
    return this;
  }

  // ── Stats ────────────────────────────────────────────────────

  /** Get summary statistics. */
  stats(): GraphStats {
    const entityTypes: Record<string, number> = {};
    for (const [type, ids] of this.typeIndex) {
      entityTypes[type] = ids.size;
    }
    const relationTypes: Record<string, number> = {};
    for (const [type, keys] of this.relTypeIndex) {
      relationTypes[type] = keys.size;
    }
    return {
      entityCount: this.graph.nodeCount,
      relationCount: this.graph.edgeCount,
      entityTypes,
      relationTypes,
    };
  }

  /** Get the entity count. */
  get entityCount(): number {
    return this.graph.nodeCount;
  }

  /** Get the relation count. */
  get relationCount(): number {
    return this.graph.edgeCount;
  }

  // ── Indexing helpers ─────────────────────────────────────────

  private indexEntity(id: NodeId, entity: Entity): void {
    let typeSet = this.typeIndex.get(entity.type);
    if (!typeSet) {
      typeSet = new Set();
      this.typeIndex.set(entity.type, typeSet);
    }
    typeSet.add(id);

    for (const label of entity.labels) {
      this.indexLabel(id, label);
    }
  }

  private deindexEntity(id: NodeId, entity: Entity): void {
    this.typeIndex.get(entity.type)?.delete(id);
    if (this.typeIndex.get(entity.type)?.size === 0) {
      this.typeIndex.delete(entity.type);
    }
    for (const label of entity.labels) {
      this.deindexLabel(id, label);
    }
  }

  private indexLabel(id: NodeId, label: string): void {
    let set = this.labelIndex.get(label);
    if (!set) {
      set = new Set();
      this.labelIndex.set(label, set);
    }
    set.add(id);
  }

  private deindexLabel(id: NodeId, label: string): void {
    this.labelIndex.get(label)?.delete(id);
    if (this.labelIndex.get(label)?.size === 0) {
      this.labelIndex.delete(label);
    }
  }

  private indexRelation(from: NodeId, to: NodeId, type: string): void {
    let set = this.relTypeIndex.get(type);
    if (!set) {
      set = new Set();
      this.relTypeIndex.set(type, set);
    }
    set.add(this.graph.getEdge(from, to)!);
  }

  private deindexRelation(edge: Edge<Relation>): void {
    this.relTypeIndex.get(edge.data.type)?.delete(edge);
    if (this.relTypeIndex.get(edge.data.type)?.size === 0) {
      this.relTypeIndex.delete(edge.data.type);
    }
  }
}
