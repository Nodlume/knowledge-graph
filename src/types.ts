import type { NodeId } from "@quokkaquery/graph";

/** An entity (node) in the knowledge graph. */
export interface Entity {
  /** Primary classification, e.g. "Person", "Company", "Concept". */
  type: string;
  /** Arbitrary key-value properties. */
  properties: Record<string, unknown>;
  /** Additional classification labels beyond the primary type. */
  labels: string[];
}

/** Metadata stored on a relation (edge) in the knowledge graph. */
export interface Relation {
  /** Relationship type, e.g. "WORKS_AT", "KNOWS", "IS_A". */
  type: string;
  /** Arbitrary key-value properties on the relation. */
  properties: Record<string, unknown>;
}

/** A subject–predicate–object triple. */
export interface Triple {
  subject: NodeId;
  predicate: string;
  object: NodeId;
  properties: Record<string, unknown>;
}

/** Pattern for matching triples — all fields optional. */
export interface TriplePattern {
  subject?: NodeId;
  predicate?: string;
  object?: NodeId;
}

/** Query filter for finding entities. */
export interface EntityQuery {
  /** Match entities of this type. */
  type?: string;
  /** Match entities that have ALL of these labels. */
  labels?: string[];
  /** Match entities where every specified property equals the given value. */
  properties?: Record<string, unknown>;
  /** Custom predicate for advanced filtering. */
  where?: (entity: Entity, id: NodeId) => boolean;
}

/** Query filter for finding relations. */
export interface RelationQuery {
  /** Match relations of this type. */
  type?: string;
  /** Match relations originating from this entity. */
  from?: NodeId;
  /** Match relations pointing to this entity. */
  to?: NodeId;
  /** Custom predicate for advanced filtering. */
  where?: (relation: Relation) => boolean;
}

/** Summary statistics for a knowledge graph. */
export interface GraphStats {
  entityCount: number;
  relationCount: number;
  entityTypes: Record<string, number>;
  relationTypes: Record<string, number>;
}

/** Serializable snapshot for import/export. */
export interface KnowledgeGraphData {
  entities: Array<{ id: NodeId; type: string; properties: Record<string, unknown>; labels: string[] }>;
  relations: Array<Triple>;
}

/** Re-export NodeId for convenience. */
export type { NodeId } from "@quokkaquery/graph";
