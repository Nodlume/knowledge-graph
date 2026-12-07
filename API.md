# @quokkaquery/knowledge-graph — API Reference

Typed knowledge graph built on `@quokkaquery/graph`. Entities are typed nodes with properties and labels. Relations are typed directed edges with properties. Supports triple-pattern queries, type/label indexes, BFS traversal, transitive inference, subgraph extraction, and JSON serialization.

## Types

```ts
type NodeId = string | number;

interface Entity {
  type: string;
  properties: Record<string, unknown>;
  labels: string[];
}

interface Relation {
  type: string;
  properties: Record<string, unknown>;
}

interface Triple {
  subject: NodeId;
  predicate: string;
  object: NodeId;
  properties: Record<string, unknown>;
}

interface TriplePattern {
  subject?: NodeId;
  predicate?: string;
  object?: NodeId;
}

interface EntityQuery {
  type?: string;
  labels?: string[];
  properties?: Record<string, unknown>;
  where?: (entity: Entity, id: NodeId) => boolean;
}

interface RelationQuery {
  type?: string;
  from?: NodeId;
  to?: NodeId;
  where?: (relation: Relation) => boolean;
}

interface GraphStats {
  entityCount: number;
  relationCount: number;
  entityTypes: Record<string, number>;
  relationTypes: Record<string, number>;
}

interface KnowledgeGraphData {
  entities: Array<{ id: NodeId; type: string; properties: Record<string, unknown>; labels: string[] }>;
  relations: Array<Triple>;
}
```

## KnowledgeGraph

`NodeId` preserves numeric/string identity and supports zero, empty strings, and
strings containing `|`. Optional query and traversal filters are omitted only
when `undefined`; an empty type string is a valid filter.

`addEntity` replaces an existing entity and updates its type/label indexes while
preserving its relations. Relations are identified by `(from, type, to)`: an
ordered pair can hold several relations of different types, and `addRelation`
with an existing `(from, type, to)` replaces that relation's properties. Labels
are deduplicated.

Getters and query results return shallow copies of top-level property objects
and copied label arrays. Use `updateEntity`/`updateRelation` to modify
properties and `addLabels`/`removeLabels` to modify labels. Add operations copy
the top-level property object and retain nested references.

Snapshot export/import, merging, and subgraph extraction deeply copy properties
using `structuredClone` and require structured-cloneable values and a runtime
that supports it. Functions are unsupported by these copy operations. JSON
stringification additionally requires JSON-compatible values.

### Entity CRUD

```ts
addEntity(id: NodeId, type: string, properties?: Record<string, unknown>, labels?: string[]): this
getEntity(id: NodeId): (Entity & { id: NodeId }) | undefined
hasEntity(id: NodeId): boolean
removeEntity(id: NodeId): boolean          // also removes all connected relations
updateEntity(id: NodeId, properties: Record<string, unknown>): this   // merges properties
addLabels(id: NodeId, ...labels: string[]): this
removeLabels(id: NodeId, ...labels: string[]): this
```

### Relation CRUD

```ts
addRelation(from: NodeId, type: string, to: NodeId, properties?: Record<string, unknown>): this
getRelation(from: NodeId, type: string, to: NodeId): (Relation & { from: NodeId; to: NodeId }) | undefined
getRelation(from: NodeId, to: NodeId): (Relation & { from: NodeId; to: NodeId }) | undefined  // first added, any type
getRelations(from: NodeId, to: NodeId): Array<Relation & { from: NodeId; to: NodeId }>       // all types, insertion order
hasRelation(from: NodeId, type: string, to: NodeId): boolean
hasRelation(from: NodeId, to: NodeId): boolean                // any type
removeRelation(from: NodeId, type: string, to: NodeId): boolean
removeRelation(from: NodeId, to: NodeId): boolean             // removes every relation between the pair
updateRelation(from: NodeId, type: string, to: NodeId, properties: Record<string, unknown>): this
updateRelation(from: NodeId, to: NodeId, properties: Record<string, unknown>): this  // throws if the pair holds several
```

The three-argument forms address one relation by `(from, type, to)`. The pair
forms keep working for graphs with one relation per pair; when a pair holds
several, `getRelation(from, to)` returns the first one added and
`updateRelation(from, to, …)` throws rather than pick one.

### Querying

```ts
findEntities(query?: EntityQuery): Array<Entity & { id: NodeId }>
findRelations(query?: RelationQuery): Array<Triple>
matchTriples(pattern?: TriplePattern): Triple[]       // SPO pattern matching
relationsFrom(id: NodeId): Triple[]
relationsTo(id: NodeId): Triple[]
```

### Type & Label Indexes

```ts
entityTypes(): string[]
relationTypes(): string[]
entitiesOfType(type: string): NodeId[]
entitiesWithLabel(label: string): NodeId[]
```

### Traversal

```ts
relatedTo(id: NodeId, options?: {
  relationType?: string;
  depth?: number;             // default 1
  direction?: "out" | "in" | "both";  // default "out"
}): Array<Entity & { id: NodeId }>

shortestPath(from: NodeId, to: NodeId, relationType?: string): NodeId[] | undefined
```

### Inference

```ts
addTransitiveRule(relationType: string): this
inferTransitiveClosure(relationType: string): number   // returns count of new relations added
```

### Subgraph Extraction

```ts
subgraph(ids: NodeId[]): KnowledgeGraph          // entities + their mutual relations
neighborhood(id: NodeId, depth?: number): KnowledgeGraph  // default depth 1
```

### Serialization

```ts
toTriples(): Triple[]
toJSON(): KnowledgeGraphData
static fromJSON(data: KnowledgeGraphData): KnowledgeGraph
merge(other: KnowledgeGraph): this               // overwrites existing entities
```

`merge` preserves existing relations, including those incident to replaced
entities. Incoming relations are added only for `(from, type, to)` triples not
already present, so existing properties are kept. `fromJSON` creates an
independent new graph. Transitive inference skips triples that already exist and
adds alongside relations of other types.

### Properties

```ts
get entityCount(): number
get relationCount(): number
stats(): GraphStats
```
