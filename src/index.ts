/**
 * Package entry point for KnowledgeGraph and its associated type-only exports.
 */

/** Exposes KnowledgeGraph through the package entry point. */
export { KnowledgeGraph } from "./knowledge-graph.js";
/** Graph data, query, and identifier types; these exports add no runtime values. */
export type {
  /** Entity type from the shared graph definitions. */
  Entity,
  /** Relation type from the shared graph definitions. */
  Relation,
  /** Triple type from the shared graph definitions. */
  Triple,
  /** Triple pattern type from the shared graph definitions. */
  TriplePattern,
  /** Entity query type from the shared graph definitions. */
  EntityQuery,
  /** Relation query type from the shared graph definitions. */
  RelationQuery,
  /** Graph statistics type from the shared graph definitions. */
  GraphStats,
  /** Knowledge graph data type from the shared graph definitions. */
  KnowledgeGraphData,
  /** Node identifier type, passed through ./types.js from the @quokkaquery/graph dependency rather than defined in this package. */
  NodeId,
} from "./types.js";
