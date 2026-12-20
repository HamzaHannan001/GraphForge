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
 * Deleting a project cascades to its versions, and deleting a version cascades
 * to its nodes and edges.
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
    graphVersionId: uuid('graph_version_id')
      .notNull()
      .references(() => graphVersions.id, { onDelete: 'cascade' }),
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
    graphVersionId: uuid('graph_version_id')
      .notNull()
      .references(() => graphVersions.id, { onDelete: 'cascade' }),
    sourceId: uuid('source_id')
      .notNull()
      .references(() => graphNodes.id, { onDelete: 'cascade' }),
    targetId: uuid('target_id')
      .notNull()
      .references(() => graphNodes.id, { onDelete: 'cascade' }),
    /** Preserves the order edges had in the imported document. */
    position: integer('position').notNull(),
  },
  (table) => [
    uniqueIndex('graph_edges_version_source_target_uq').on(
      table.graphVersionId,
      table.sourceId,
      table.targetId,
    ),
    index('graph_edges_target_idx').on(table.targetId),
    // Deleting a node cascades to the edges leaving it; without this index each
    // deleted node scans the whole edge table (slow project deletion).
    index('graph_edges_source_idx').on(table.sourceId),
  ],
);
