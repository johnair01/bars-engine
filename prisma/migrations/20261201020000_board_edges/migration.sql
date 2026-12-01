-- Board edges (council pass mcp-graph-1, change 3). One new table, nothing else touched.

-- CreateTable
CREATE TABLE "board_edges" (
    "id" TEXT NOT NULL,
    "board" TEXT NOT NULL DEFAULT 'council',
    "from_node" TEXT NOT NULL,
    "to_node" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "retired_at" TIMESTAMP(3),

    CONSTRAINT "board_edges_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "board_edges_board_from_node_to_node_kind_key" ON "board_edges"("board", "from_node", "to_node", "kind");

-- CreateIndex
CREATE INDEX "board_edges_board_to_node_kind_idx" ON "board_edges"("board", "to_node", "kind");
