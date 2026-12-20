import type { WhatIfRequest } from '@graphforge/shared';
import {
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

/**
 * Database schema.
 *
 * A project owns a sequence of graph versions. A graph version is immutable:
 * its nodes and edges are written once, in one transaction, and never updated.
 * Editing a graph means creating the next version.
 *
 * Deleting a project cascades to its versions (foreign key). Nodes and edges
 * are removed explicitly by `deleteProject`, in the same transaction.
 *
 * `graph_nodes` and `graph_edges` deliberately have no foreign keys. A
 * version's nodes and edges are written once, in the transaction that creates
 * the version, and only ever deleted together with it. PostgreSQL checks a
 * foreign key with one trigger call per row: for a 25,000-node graph with
 * 75,000 edges that is 175,000 to 250,000 checks and made the import take
 * 20 s instead of about 4 s; the node-to-edge cascade also made deleting a
 * project scan the edge table once per node (7.6 s). Integrity comes from the
 * import instead: the version id is the row it has just inserted, and both
 * ends of an edge are ids of nodes it has just inserted (an end that does not
 * resolve is null, which NOT NULL rejects, rolling the version back).
 */

// Authentication is out of scope for the MVP; the table exists so ownership
// can be added later without restructuring.
export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: text('email').notNull().unique(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const projects = pgTable('projects', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const graphVersions = pgTable(
  'graph_versions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    /** 1, 2, 3, ... within a project. */
    version: integer('version').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    // Also serves lookups by project; guarantees version numbers are unique per project.
    uniqueIndex('graph_versions_project_version_uq').on(table.projectId, table.version),
  ],
);

export const graphNodes = pgTable(
  'graph_nodes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    graphVersionId: uuid('graph_version_id').notNull(),
    /** The user-facing node identifier, e.g. "AUTH". Unique within a graph version. */
    name: text('name').notNull(),
    duration: doublePrecision('duration').notNull(),
    metadata: jsonb('metadata').$type<Record<string, unknown>>(),
    /** Preserves the order nodes had in the imported document. */
    position: integer('position').notNull(),
  },
  (table) => [uniqueIndex('graph_nodes_version_name_uq').on(table.graphVersionId, table.name)],
);

export const graphEdges = pgTable(
  'graph_edges',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    graphVersionId: uuid('graph_version_id').notNull(),
    /** `graph_nodes.id` of the prerequisite (same version). */
    sourceId: uuid('source_id').notNull(),
    /** `graph_nodes.id` of the dependant (same version). */
    targetId: uuid('target_id').notNull(),
    /** Preserves the order edges had in the imported document. */
    position: integer('position').notNull(),
  },
  (table) => [
    uniqueIndex('graph_edges_version_source_target_uq').on(
      table.graphVersionId,
      table.sourceId,
      table.targetId,
    ),
  ],
);

/**
 * What-if configurations kept for a graph version (baseline and scenario
 * settings plus duration changes, as sent to `POST /api/graphs/:id/what-if`).
 * Few rows per version, so the foreign key and its cascade cost nothing.
 */
export const whatIfScenarios = pgTable(
  'what_if_scenarios',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    graphVersionId: uuid('graph_version_id')
      .notNull()
      .references(() => graphVersions.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    request: jsonb('request').$type<WhatIfRequest>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('what_if_scenarios_version_idx').on(table.graphVersionId)],
);
