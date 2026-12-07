# @quokkaquery/knowledge-graph

> Built and maintained by [QuokkaQuery](https://quokkaquery.com). Source on [GitHub](https://github.com/Nodlume/knowledge-graph).

A typed knowledge graph library built on [`@quokkaquery/graph`](https://www.npmjs.com/package/@quokkaquery/graph). Provides entity–relation modeling with triple-pattern queries, type/label indexes, BFS traversal, transitive inference, subgraph extraction, and JSON serialization.

## Install

```bash
npm install @quokkaquery/knowledge-graph
```

Pure TypeScript, in-memory, and browser-safe. The only runtime dependency is `@quokkaquery/graph`, which npm installs automatically. No database or external service is required.

## Quick Start

```ts
import { KnowledgeGraph } from "@quokkaquery/knowledge-graph";

const kg = new KnowledgeGraph();

// Add entities (fluent API)
kg.addEntity("alice", "Person", { age: 30 }, ["Engineer"])
  .addEntity("bob", "Person", { age: 25 }, ["Designer"])
  .addEntity("acme", "Company", { industry: "Tech" });

// Add relations
kg.addRelation("alice", "WORKS_AT", "acme", { since: 2020 });
kg.addRelation("alice", "KNOWS", "bob");
kg.addRelation("bob", "WORKS_AT", "acme");

// Query entities
kg.findEntities({ type: "Person", properties: { age: 30 } });
// → [{ id: "alice", type: "Person", ... }]

// Triple pattern matching (SPO)
kg.matchTriples({ predicate: "WORKS_AT", object: "acme" });
// → [{ subject: "alice", ... }, { subject: "bob", ... }]

// Traversal
kg.relatedTo("alice", { depth: 2, direction: "out" });
kg.shortestPath("alice", "bob");
```

## Features

### Entity Labels

Entities have a primary `type` plus optional `labels` for cross-cutting classification:

```ts
kg.addEntity("alice", "Person", {}, ["Engineer", "Manager"]);
kg.addLabels("alice", "Mentor");
kg.entitiesWithLabel("Engineer"); // → ["alice"]
```

### Transitive Inference

Declare relation types as transitive and materialize the closure:

```ts
kg.addEntity("poodle", "Category")
  .addEntity("dog", "Category")
  .addEntity("mammal", "Category");

kg.addRelation("poodle", "IS_A", "dog");
kg.addRelation("dog", "IS_A", "mammal");

kg.inferTransitiveClosure("IS_A");
// Now poodle → mammal exists with { inferred: true }
```

### Subgraph Extraction

Extract focused subgraphs for analysis or visualization:

```ts
// Only specified entities and their mutual relations
const sub = kg.subgraph(["alice", "bob"]);

// Neighborhood around a node
const hood = kg.neighborhood("alice", 2);
```

### Serialization

```ts
// Export/import JSON
const data = kg.toJSON();
const restored = KnowledgeGraph.fromJSON(data);

// Merge graphs
kg.merge(otherKg);

// Export as triples
kg.toTriples();
// → [{ subject, predicate, object, properties }, ...]
```

### Statistics

```ts
kg.stats();
// → { entityCount: 3, relationCount: 2, entityTypes: { Person: 2, Company: 1 }, ... }
```

## API

See [API.md](./API.md) for the full type signatures.

## Development

```bash
npm run build        # tsc → dist/
npm test             # vitest
npm run test:watch   # vitest watch
```

## Gotchas

- **One relation per `(from, type, to)`**: a pair can hold several relations of different types. Adding the same `(from, type, to)` again replaces its properties. Reverse relations are independent. Pass the type to `getRelation`, `hasRelation`, `removeRelation` and `updateRelation` to address one relation; the two-endpoint forms mean "first", "any", "all" and "the only one" respectively.
- **Entity replacement**: `addEntity` replaces an existing entity's type, properties, and labels, updates its indexes, and preserves all incident relations.
- **Entities must exist before relations**: `addRelation` throws if either endpoint is missing.
- **`updateEntity`/`updateRelation` throw on missing**: They don't upsert -- add first.
- **`merge()` is asymmetric**: Entities from `other` overwrite `this`, but an existing `(from, type, to)` relation in `this` keeps its properties.
- **Transitive closure is materialized**: `inferTransitiveClosure` adds real edges (with `{inferred: true}`). They persist and won't auto-update if source relations change. Re-run after mutations.
- **`shortestPath` is outgoing-only**: Only follows out-edges. Use `relatedTo` with `direction: "both"` for bidirectional traversal.
- **IDs and filters**: Numeric and string IDs are distinct (`1` is different from `"1"`). IDs containing `|`, ID `0`, empty string IDs, and empty type strings are supported. Only `undefined` omits a filter.
- **Copy semantics**: `toJSON`, `toTriples`, `fromJSON`, `merge`, `subgraph`, and `neighborhood` deeply copy properties using `structuredClone`. These operations require structured-cloneable values (functions are unsupported). Persisting with `JSON.stringify` additionally requires JSON-compatible values. Use a runtime with `structuredClone` support.
- **Live properties**: Entity/relation getters and query results expose live property objects. Label arrays are copied; use `addLabels` and `removeLabels` to change labels. Adding an entity or relation copies the top-level property object but retains nested references.

## Common Patterns

### Build an ontology with transitive hierarchy

```ts
const kg = new KnowledgeGraph();
kg.addEntity("Animal", "Class", {})
  .addEntity("Mammal", "Class", {})
  .addEntity("Dog", "Class", {})
  .addRelation("Dog", "IS_A", "Mammal")
  .addRelation("Mammal", "IS_A", "Animal");

kg.addTransitiveRule("IS_A");
const inferred = kg.inferTransitiveClosure("IS_A"); // 1 (Dog IS_A Animal)
```

### Query and filter entities

```ts
// By type
const people = kg.findEntities({ type: "Person" });

// By label + custom predicate
const seniors = kg.findEntities({
  type: "Person",
  labels: ["employee"],
  where: (e) => (e.properties.age as number) > 60,
});
```

### Serialize, persist, restore

```ts
const snapshot = kg.toJSON();
const json = JSON.stringify(snapshot);
// later...
const restored = KnowledgeGraph.fromJSON(JSON.parse(json));
```

## License

MIT © [QuokkaQuery](https://quokkaquery.com)

---

Part of the open-source tooling behind [QuokkaQuery](https://quokkaquery.com).
