/**
 * Typed entities and directed relations with indexed queries, traversal,
 * explicit transitive inference, and structured-clone-based snapshots.
 * Relations are identified by `(from, type, to)`: an ordered entity pair can
 * hold several relations of different types, but only one of each type.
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

/** A relation together with its endpoints, as returned by the relation getters. */
type RelationWithEnds = Relation & { from: NodeId; to: NodeId };

function normalizeNodeId(id: NodeId): NodeId {
  if ((typeof id !== "string" && typeof id !== "number") || Number.isNaN(id)) {
    throw new TypeError("NodeId must be a string or non-NaN number");
  }
  return id === 0 ? 0 : id;
}

function lookupNodeId(id: NodeId): NodeId | undefined {
  if ((typeof id !== "string" && typeof id !== "number") || Number.isNaN(id)) {
    return undefined;
  }
  return id === 0 ? 0 : id;
}

function assertRecord(value: unknown, label: string): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError(`${label} must be a plain object`);
  }
  return value as Record<string, unknown>;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function clonePropertyValue(value: unknown, seen = new WeakMap<object, unknown>(), strict = false): unknown {
  if (value === null || typeof value !== "object") {
    if (strict && (typeof value === "function" || typeof value === "symbol")) {
      return structuredClone(value);
    }
    return value;
  }
  const existing = seen.get(value);
  if (existing !== undefined) return existing;

  if (Array.isArray(value)) {
    const arr = new Array<unknown>(value.length);
    seen.set(value, arr);
    for (let i = 0; i < value.length; i++) {
      arr[i] = clonePropertyValue(value[i], seen, strict);
    }
    return arr;
  }

  if (isPlainObject(value)) {
    const out: Record<string, unknown> = {};
    seen.set(value, out);
    for (const key of Object.keys(value)) {
      if (key === "__proto__") continue;
      Object.defineProperty(out, key, {
        value: clonePropertyValue(value[key], seen, strict),
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
    return out;
  }

  try {
    return structuredClone(value);
  } catch (error) {
    if (!strict) return value;
    throw error;
  }
}

function copyProperties(source: Record<string, unknown> = {}): Record<string, unknown> {
  const rec = assertRecord(source, "properties");
  const seen = new WeakMap<object, unknown>();
  const out: Record<string, unknown> = {};
  seen.set(rec, out);
  for (const key of Object.keys(rec)) {
    if (key === "__proto__") continue;
    Object.defineProperty(out, key, {
      value: clonePropertyValue(rec[key], seen, false),
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return out;
}

function mergeProperties(
  target: Record<string, unknown>,
  patch: Record<string, unknown>
): void {
  const rec = assertRecord(patch, "properties");
  const seen = new WeakMap<object, unknown>();
  for (const key of Object.keys(rec)) {
    if (key === "__proto__") continue;
    Object.defineProperty(target, key, {
      value: clonePropertyValue(rec[key], seen, false),
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
}

function clonePropertiesDeep(source: Record<string, unknown> = {}): Record<string, unknown> {
  const rec = assertRecord(source, "properties");
  const seen = new WeakMap<object, unknown>();
  const out: Record<string, unknown> = {};
  seen.set(rec, out);
  for (const key of Object.keys(rec)) {
    if (key === "__proto__") continue;
    Object.defineProperty(out, key, {
      value: clonePropertyValue(rec[key], seen, true),
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return out;
}

function toRelationWithEnds(edge: Edge<Relation>): RelationWithEnds {
  return {
    from: edge.from,
    to: edge.to,
    type: edge.data.type,
    properties: copyProperties(edge.data.properties),
  };
}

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
  #graph: Graph<Entity, Relation>;

  /** Index: entity type → set of node ids. */
  #typeIndex = new Map<string, Set<NodeId>>();

  /** Index: label → set of node ids. */
  #labelIndex = new Map<string, Set<NodeId>>();

  /** Index: relation type to actual edges, preserving endpoint identity. */
  #relTypeIndex = new Map<string, Set<Edge<Relation>>>();

  /** Relation types declared as transitive for inference. */
  #transitiveTypes = new Set<string>();

  constructor() {
    this.#graph = new Graph<Entity, Relation>({ directed: true });
  }

  // ── Entity CRUD ──────────────────────────────────────────────

  /** Add or replace an entity, preserving its relations. Returns `this` for chaining. */
  addEntity(
    id: NodeId,
    type: string,
    properties: Record<string, unknown> = {},
    labels: string[] = [],
  ): this {
    const normId = normalizeNodeId(id);
    if (typeof type !== "string") {
      throw new TypeError("Entity type must be a string");
    }
    if (!Array.isArray(labels) || !labels.every((l) => typeof l === "string")) {
      throw new TypeError("Entity labels must be an array of strings");
    }
    const entity: Entity = {
      type,
      properties: copyProperties(properties),
      labels: [...new Set(labels)],
    };
    const previous = this.#graph.getNode(normId);
    if (previous) this.#deindexEntity(normId, previous.data);
    this.#graph.addNode(normId, entity);
    this.#indexEntity(normId, entity);
    return this;
  }

  /** Get an entity by id, or undefined. */
  getEntity(id: NodeId): (Entity & { id: NodeId }) | undefined {
    const normId = lookupNodeId(id);
    if (normId === undefined) return undefined;
    const node = this.#graph.getNode(normId);
    if (!node) return undefined;
    return {
      id: node.id,
      type: node.data.type,
      properties: copyProperties(node.data.properties),
      labels: [...node.data.labels],
    };
  }

  /** Check if an entity exists. */
  hasEntity(id: NodeId): boolean {
    const normId = lookupNodeId(id);
    return normId !== undefined && this.#graph.hasNode(normId);
  }

  /** Remove an entity and all its relations. */
  removeEntity(id: NodeId): boolean {
    const normId = lookupNodeId(id);
    if (normId === undefined) return false;
    const node = this.#graph.getNode(normId);
    if (!node) return false;
    this.#deindexEntity(normId, node.data);
    for (const edge of this.#graph.outEdges(normId)) {
      this.#deindexRelation(edge);
    }
    for (const edge of this.#graph.inEdges(normId)) {
      this.#deindexRelation(edge);
    }
    return this.#graph.removeNode(normId);
  }

  /** Merge properties into an existing entity. */
  updateEntity(id: NodeId, properties: Record<string, unknown>): this {
    const normId = normalizeNodeId(id);
    const node = this.#graph.getNode(normId);
    if (!node) throw new Error(`Entity "${normId}" not found`);
    mergeProperties(node.data.properties, properties);
    return this;
  }

  /** Add labels to an existing entity. */
  addLabels(id: NodeId, ...labels: string[]): this {
    const normId = normalizeNodeId(id);
    const node = this.#graph.getNode(normId);
    if (!node) throw new Error(`Entity "${normId}" not found`);
    for (const label of labels) {
      if (typeof label !== "string") throw new TypeError("Label must be a string");
      if (!node.data.labels.includes(label)) {
        node.data.labels.push(label);
        this.#indexLabel(normId, label);
      }
    }
    return this;
  }

  /** Remove labels from an existing entity. */
  removeLabels(id: NodeId, ...labels: string[]): this {
    const normId = normalizeNodeId(id);
    const node = this.#graph.getNode(normId);
    if (!node) throw new Error(`Entity "${normId}" not found`);
    for (const label of labels) {
      const idx = node.data.labels.indexOf(label);
      if (idx >= 0) {
        node.data.labels.splice(idx, 1);
        this.#deindexLabel(normId, label);
      }
    }
    return this;
  }

  // ── Relation CRUD ────────────────────────────────────────

  /**
   * Add a typed relation between two entities. Both entities must already exist.
   * Relations are keyed by `(from, type, to)`: adding one that already exists
   * replaces its properties, while a different type between the same pair is
   * stored alongside it.
   */
  addRelation(
    from: NodeId,
    type: string,
    to: NodeId,
    properties: Record<string, unknown> = {},
  ): this {
    const normFrom = normalizeNodeId(from);
    const normTo = normalizeNodeId(to);
    if (typeof type !== "string") {
      throw new TypeError("Relation type must be a string");
    }
    if (!this.#graph.hasNode(normFrom)) throw new Error(`Entity "${normFrom}" not found`);
    if (!this.#graph.hasNode(normTo)) throw new Error(`Entity "${normTo}" not found`);
    const copied = copyProperties(properties);
    const existing = this.#findEdge(normFrom, type, normTo);
    if (existing) {
      existing.data.properties = copied;
      return this;
    }
    this.#graph.addEdge(normFrom, normTo, 1, { type, properties: copied });
    const out = this.#graph.outEdges(normFrom);
    this.#indexRelation(out[out.length - 1]!);
    return this;
  }

  /**
   * Get one relation, or undefined.
   * - `getRelation(from, type, to)` returns the relation of that type.
   * - `getRelation(from, to)` returns the first relation added between the pair,
   *   whatever its type; use `getRelations` when a pair may hold several.
   */
  getRelation(from: NodeId, type: string, to: NodeId): RelationWithEnds | undefined;
  getRelation(from: NodeId, to: NodeId): RelationWithEnds | undefined;
  getRelation(from: NodeId, ...rest: [NodeId] | [string, NodeId]): RelationWithEnds | undefined {
    const normFrom = lookupNodeId(from);
    if (normFrom === undefined) return undefined;
    if (rest.length === 2) {
      const normTo = lookupNodeId(rest[1]);
      if (normTo === undefined) return undefined;
      const edge = this.#findEdge(normFrom, rest[0], normTo);
      return edge ? toRelationWithEnds(edge) : undefined;
    }
    const normTo = lookupNodeId(rest[0]);
    if (normTo === undefined) return undefined;
    const edge = this.#graph.getEdges(normFrom, normTo)[0];
    return edge ? toRelationWithEnds(edge) : undefined;
  }

  /** All relations from `from` to `to`, of any type, in the order they were added. */
  getRelations(from: NodeId, to: NodeId): RelationWithEnds[] {
    const normFrom = lookupNodeId(from);
    const normTo = lookupNodeId(to);
    if (normFrom === undefined || normTo === undefined) return [];
    return this.#graph.getEdges(normFrom, normTo).map(toRelationWithEnds);
  }

  /**
   * Check whether a relation exists.
   * - `hasRelation(from, type, to)` checks for a relation of that type.
   * - `hasRelation(from, to)` checks for a relation of any type.
   */
  hasRelation(from: NodeId, type: string, to: NodeId): boolean;
  hasRelation(from: NodeId, to: NodeId): boolean;
  hasRelation(from: NodeId, ...rest: [NodeId] | [string, NodeId]): boolean {
    const normFrom = lookupNodeId(from);
    if (normFrom === undefined) return false;
    if (rest.length === 2) {
      const normTo = lookupNodeId(rest[1]);
      return normTo !== undefined && this.#findEdge(normFrom, rest[0], normTo) !== undefined;
    }
    const normTo = lookupNodeId(rest[0]);
    return normTo !== undefined && this.#graph.hasEdge(normFrom, normTo);
  }

  /**
   * Remove relations; returns true if any were removed.
   * - `removeRelation(from, type, to)` removes the relation of that type.
   * - `removeRelation(from, to)` removes every relation between the pair.
   */
  removeRelation(from: NodeId, type: string, to: NodeId): boolean;
  removeRelation(from: NodeId, to: NodeId): boolean;
  removeRelation(from: NodeId, ...rest: [NodeId] | [string, NodeId]): boolean {
    const normFrom = lookupNodeId(from);
    if (normFrom === undefined) return false;
    let edges: Edge<Relation>[];
    if (rest.length === 2) {
      const normTo = lookupNodeId(rest[1]);
      if (normTo === undefined) return false;
      const found = this.#findEdge(normFrom, rest[0], normTo);
      edges = found ? [found] : [];
    } else {
      const normTo = lookupNodeId(rest[0]);
      if (normTo === undefined) return false;
      edges = this.#graph.getEdges(normFrom, normTo);
    }
    for (const edge of edges) {
      this.#deindexRelation(edge);
      this.#graph.removeEdge(edge);
    }
    return edges.length > 0;
  }

  /**
   * Merge properties into an existing relation. Throws if it does not exist.
   * - `updateRelation(from, type, to, properties)` updates the relation of that type.
   * - `updateRelation(from, to, properties)` updates the only relation between
   *   the pair, and throws if the pair holds more than one.
   */
  updateRelation(from: NodeId, type: string, to: NodeId, properties: Record<string, unknown>): this;
  updateRelation(from: NodeId, to: NodeId, properties: Record<string, unknown>): this;
  updateRelation(
    from: NodeId,
    typeOrTo: NodeId,
    toOrProperties: NodeId | Record<string, unknown>,
    properties?: Record<string, unknown>,
  ): this {
    const normFrom = normalizeNodeId(from);
    let edge: Edge<Relation> | undefined;
    let patch: Record<string, unknown>;
    if (arguments.length === 3) {
      const normTo = normalizeNodeId(typeOrTo);
      patch = assertRecord(toOrProperties, "properties");
      const edges = this.#graph.getEdges(normFrom, normTo);
      if (edges.length > 1) {
        throw new Error(
          `Several relations from "${normFrom}" to "${normTo}"; pass the relation type to choose one`,
        );
      }
      edge = edges[0];
      if (!edge) throw new Error(`Relation from "${normFrom}" to "${normTo}" not found`);
    } else {
      const normTo = normalizeNodeId(toOrProperties as NodeId);
      patch = assertRecord(properties, "properties");
      edge = this.#findEdge(normFrom, String(typeOrTo), normTo);
      if (!edge) {
        throw new Error(`Relation "${typeOrTo}" from "${normFrom}" to "${normTo}" not found`);
      }
    }
    mergeProperties(edge.data.properties, patch);
    return this;
  }

  // ── Querying ─────────────────────────────────────────────────

  /** Find all entities matching a query. */
  findEntities(query: EntityQuery = {}): Array<Entity & { id: NodeId }> {
    let ids: Iterable<NodeId>;

    if (query.type !== undefined) {
      ids = this.#typeIndex.get(query.type) ?? [];
    } else {
      ids = this.#graph.nodeIds();
    }

    const results: Array<Entity & { id: NodeId }> = [];

    for (const id of ids) {
      const node = this.#graph.getNode(id);
      if (!node) continue;
      const entity = node.data;

      if (query.labels && !query.labels.every((l) => entity.labels.includes(l))) continue;

      if (query.properties) {
        let match = true;
        for (const key of Object.keys(query.properties)) {
          if (!Object.hasOwn(entity.properties, key) || !Object.is(entity.properties[key], query.properties[key])) {
            match = false;
            break;
          }
        }
        if (!match) continue;
      }

      if (
        query.where &&
        !query.where(
          {
            type: entity.type,
            properties: copyProperties(entity.properties),
            labels: [...entity.labels],
          },
          id,
        )
      ) {
        continue;
      }

      results.push({
        id,
        type: entity.type,
        properties: copyProperties(entity.properties),
        labels: [...entity.labels],
      });
    }
    return results;
  }

  /** Find all relations matching a query. */
  findRelations(query: RelationQuery = {}): Array<Triple> {
    let edges: Edge<Relation>[];

    if (query.from !== undefined && query.to !== undefined) {
      const normFrom = lookupNodeId(query.from);
      const normTo = lookupNodeId(query.to);
      edges = normFrom === undefined || normTo === undefined ? [] : this.#graph.getEdges(normFrom, normTo);
    } else if (query.from !== undefined) {
      const normFrom = lookupNodeId(query.from);
      edges = normFrom === undefined ? [] : this.#graph.outEdges(normFrom);
    } else if (query.to !== undefined) {
      const normTo = lookupNodeId(query.to);
      edges = normTo === undefined ? [] : this.#graph.inEdges(normTo);
    } else if (query.type !== undefined) {
      edges = [...(this.#relTypeIndex.get(query.type) ?? [])];
    } else {
      edges = this.#graph.edges();
    }

    const results: Triple[] = [];
    for (const edge of edges) {
      if (query.type !== undefined && edge.data.type !== query.type) continue;
      if (
        query.where &&
        !query.where({
          type: edge.data.type,
          properties: copyProperties(edge.data.properties),
        })
      ) {
        continue;
      }
      results.push({
        subject: edge.from,
        predicate: edge.data.type,
        object: edge.to,
        properties: copyProperties(edge.data.properties),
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
    return [...this.#typeIndex.keys()];
  }

  /** Get all distinct relation types. */
  relationTypes(): string[] {
    return [...this.#relTypeIndex.keys()];
  }

  /** Get all entity ids of a given type. */
  entitiesOfType(type: string): NodeId[] {
    return [...(this.#typeIndex.get(type) ?? [])];
  }

  /** Get all entity ids that have a given label. */
  entitiesWithLabel(label: string): NodeId[] {
    return [...(this.#labelIndex.get(label) ?? [])];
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
    if (typeof depth !== "number" || Number.isNaN(depth) || depth < 0) {
      throw new RangeError("depth must be a non-negative number");
    }
    if (direction !== "out" && direction !== "in" && direction !== "both") {
      throw new TypeError(`Invalid traversal direction "${String(direction)}"`);
    }
    const normId = lookupNodeId(id);
    if (normId === undefined) return [];

    const visited = new Set<NodeId>([normId]);
    const queue: Array<{ id: NodeId; d: number }> = [{ id: normId, d: 0 }];
    let head = 0;

    const results: Array<Entity & { id: NodeId }> = [];

    while (head < queue.length) {
      const cur = queue[head++]!;
      if (cur.d >= depth) continue;

      const neighborEdges: Edge<Relation>[] = [];
      if (direction === "out" || direction === "both") {
        neighborEdges.push(...this.#graph.outEdges(cur.id));
      }
      if (direction === "in" || direction === "both") {
        neighborEdges.push(...this.#graph.inEdges(cur.id));
      }

      for (const edge of neighborEdges) {
        if (relationType !== undefined && edge.data.type !== relationType) continue;
        const neighborId = Object.is(edge.from, cur.id) ? edge.to : edge.from;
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
    const normFrom = lookupNodeId(from);
    const normTo = lookupNodeId(to);
    if (normFrom === undefined || normTo === undefined) return undefined;
    if (!this.hasEntity(normFrom) || !this.hasEntity(normTo)) return undefined;
    if (relationType === undefined) {
      const result = this.#graph.dijkstra(normFrom, normTo);
      return result?.path;
    }

    const visited = new Set<NodeId>([normFrom]);
    const parent = new Map<NodeId, NodeId>();
    const queue: NodeId[] = [normFrom];
    let head = 0;

    while (head < queue.length) {
      const cur = queue[head++]!;
      if (Object.is(cur, normTo)) {
        const path: NodeId[] = [];
        let node: NodeId | undefined = normTo;
        while (node !== undefined) {
          path.push(node);
          node = parent.get(node);
        }
        path.reverse();
        return path;
      }

      for (const edge of this.#graph.outEdges(cur)) {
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
    if (typeof relationType !== "string") {
      throw new TypeError("Relation type must be a string");
    }
    this.#transitiveTypes.add(relationType);
    return this;
  }

  /**
   * Materialize transitive closure for a relation type.
   * If A→B and B→C via `type`, infers A→C.
   * Skips self-loops and relations of this type that already exist.
   * Added relations have `{ inferred: true }` properties; no declared rule is required.
   * Returns the number of new relations added.
   */
  inferTransitiveClosure(relationType: string): number {
    if (typeof relationType !== "string") {
      throw new TypeError("Relation type must be a string");
    }
    let added = 0;
    let changed = true;

    while (changed) {
      changed = false;
      const triples = this.findRelations({ type: relationType });

      const adj = new Map<NodeId, Set<NodeId>>();
      for (const t of triples) {
        let set = adj.get(t.subject);
        if (!set) {
          set = new Set();
          adj.set(t.subject, set);
        }
        set.add(t.object);
      }

      for (const [a, bs] of adj) {
        for (const b of bs) {
          const cs = adj.get(b);
          if (!cs) continue;
          for (const c of cs) {
            if (Object.is(a, c)) continue;
            if (!this.hasRelation(a, relationType, c)) {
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
    const idSet = new Set<NodeId>();

    for (const rawId of ids) {
      const normId = lookupNodeId(rawId);
      if (normId === undefined) continue;
      idSet.add(normId);
      const entity = this.getEntity(normId);
      if (entity) {
        kg.addEntity(normId, entity.type, clonePropertiesDeep(entity.properties), entity.labels);
      }
    }

    for (const edge of this.#graph.edges()) {
      if (idSet.has(edge.from) && idSet.has(edge.to)) {
        kg.addRelation(
          edge.from,
          edge.data.type,
          edge.to,
          clonePropertiesDeep(edge.data.properties),
        );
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
    return this.#graph.edges().map((edge) => ({
      subject: edge.from,
      predicate: edge.data.type,
      object: edge.to,
      properties: clonePropertiesDeep(edge.data.properties),
    }));
  }

  /** Export an independent snapshot. Properties must be structured-cloneable. */
  toJSON(): KnowledgeGraphData {
    const entities = this.#graph.nodeEntries().map((node) => ({
      id: node.id,
      type: node.data.type,
      properties: clonePropertiesDeep(node.data.properties),
      labels: [...node.data.labels],
    }));
    const relations = this.toTriples();
    return { entities, relations };
  }

  /** Import a deeply copied snapshot into a new graph. */
  static fromJSON(data: KnowledgeGraphData): KnowledgeGraph {
    const rec = assertRecord(data, "KnowledgeGraph snapshot");
    if (!Array.isArray(rec.entities)) {
      throw new TypeError("KnowledgeGraph snapshot entities must be an array");
    }
    if (!Array.isArray(rec.relations)) {
      throw new TypeError("KnowledgeGraph snapshot relations must be an array");
    }
    const kg = new KnowledgeGraph();
    for (const rawEntity of rec.entities) {
      const e = assertRecord(rawEntity, "snapshot entity");
      const id = normalizeNodeId(e.id as NodeId);
      if (typeof e.type !== "string") {
        throw new TypeError("Snapshot entity type must be a string");
      }
      const props = e.properties === undefined ? {} : clonePropertiesDeep(assertRecord(e.properties, "entity properties"));
      const labels = e.labels === undefined ? [] : e.labels;
      if (!Array.isArray(labels) || !labels.every((l) => typeof l === "string")) {
        throw new TypeError("Snapshot entity labels must be an array of strings");
      }
      kg.addEntity(id, e.type, props, labels);
    }
    for (const rawRel of rec.relations) {
      const r = assertRecord(rawRel, "snapshot relation");
      const subject = normalizeNodeId(r.subject as NodeId);
      const object = normalizeNodeId(r.object as NodeId);
      if (typeof r.predicate !== "string") {
        throw new TypeError("Snapshot relation predicate must be a string");
      }
      const props = r.properties === undefined ? {} : clonePropertiesDeep(assertRecord(r.properties, "relation properties"));
      kg.addRelation(subject, r.predicate, object, props);
    }
    return kg;
  }

  /**
   * Copy another graph into this one. Entities from `other` replace existing
   * ones; a relation is added only if the same `(from, type, to)` is not
   * already present, so existing relation properties are kept.
   */
  merge(other: KnowledgeGraph): this {
    if (!(other instanceof KnowledgeGraph)) {
      throw new TypeError("merge expects a KnowledgeGraph instance");
    }
    const data = other.toJSON();
    for (const e of data.entities) {
      this.addEntity(e.id, e.type, e.properties, e.labels);
    }
    for (const r of data.relations) {
      if (!this.hasRelation(r.subject, r.predicate, r.object)) {
        this.addRelation(r.subject, r.predicate, r.object, r.properties);
      }
    }
    return this;
  }

  // ── Stats ────────────────────────────────────────────────────

  /** Get summary statistics. */
  stats(): GraphStats {
    const entityTypes: Record<string, number> = {};
    for (const [type, ids] of this.#typeIndex) {
      Object.defineProperty(entityTypes, type, {
        value: ids.size,
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
    const relationTypes: Record<string, number> = {};
    for (const [type, keys] of this.#relTypeIndex) {
      Object.defineProperty(relationTypes, type, {
        value: keys.size,
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
    return {
      entityCount: this.#graph.nodeCount,
      relationCount: this.#graph.edgeCount,
      entityTypes,
      relationTypes,
    };
  }

  /** Get the entity count. */
  get entityCount(): number {
    return this.#graph.nodeCount;
  }

  /** Get the relation count. */
  get relationCount(): number {
    return this.#graph.edgeCount;
  }

  // ── Indexing helpers ─────────────────────────────────────────

  #indexEntity(id: NodeId, entity: Entity): void {
    let typeSet = this.#typeIndex.get(entity.type);
    if (!typeSet) {
      typeSet = new Set();
      this.#typeIndex.set(entity.type, typeSet);
    }
    typeSet.add(id);

    for (const label of entity.labels) {
      this.#indexLabel(id, label);
    }
  }

  #deindexEntity(id: NodeId, entity: Entity): void {
    this.#typeIndex.get(entity.type)?.delete(id);
    if (this.#typeIndex.get(entity.type)?.size === 0) {
      this.#typeIndex.delete(entity.type);
    }
    for (const label of entity.labels) {
      this.#deindexLabel(id, label);
    }
  }

  #indexLabel(id: NodeId, label: string): void {
    let set = this.#labelIndex.get(label);
    if (!set) {
      set = new Set();
      this.#labelIndex.set(label, set);
    }
    set.add(id);
  }

  #deindexLabel(id: NodeId, label: string): void {
    this.#labelIndex.get(label)?.delete(id);
    if (this.#labelIndex.get(label)?.size === 0) {
      this.#labelIndex.delete(label);
    }
  }

  #findEdge(from: NodeId, type: string, to: NodeId): Edge<Relation> | undefined {
    return this.#graph.getEdges(from, to).find((e) => e.data.type === type);
  }

  #indexRelation(edge: Edge<Relation>): void {
    let set = this.#relTypeIndex.get(edge.data.type);
    if (!set) {
      set = new Set();
      this.#relTypeIndex.set(edge.data.type, set);
    }
    set.add(edge);
  }

  #deindexRelation(edge: Edge<Relation>): void {
    this.#relTypeIndex.get(edge.data.type)?.delete(edge);
    if (this.#relTypeIndex.get(edge.data.type)?.size === 0) {
      this.#relTypeIndex.delete(edge.data.type);
    }
  }
}
