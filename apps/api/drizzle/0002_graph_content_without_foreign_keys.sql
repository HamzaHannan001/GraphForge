ALTER TABLE "graph_edges" DROP CONSTRAINT IF EXISTS "graph_edges_graph_version_id_graph_versions_id_fk";
--> statement-breakpoint
ALTER TABLE "graph_edges" DROP CONSTRAINT IF EXISTS "graph_edges_source_id_graph_nodes_id_fk";
--> statement-breakpoint
ALTER TABLE "graph_edges" DROP CONSTRAINT IF EXISTS "graph_edges_target_id_graph_nodes_id_fk";
--> statement-breakpoint
ALTER TABLE "graph_nodes" DROP CONSTRAINT IF EXISTS "graph_nodes_graph_version_id_graph_versions_id_fk";
--> statement-breakpoint
DROP INDEX IF EXISTS "graph_edges_target_idx";--> statement-breakpoint
DROP INDEX IF EXISTS "graph_edges_source_idx";