import { parseSmiles } from "./biogenesis.ts";
import { SOURCE_LIMITS, cloneSource, type LumenfoldSource } from "./source.ts";

export function largeFixtures(): [string, LumenfoldSource][] {
  const n = SOURCE_LIMITS.nodes;
  const chain = parseSmiles("C".repeat(n));
  const graph = cloneSource(chain);
  graph.edges = [];
  for (let i = 0; i < n; i++)
    for (const offset of [1, 17])
      graph.edges.push({ from: graph.nodes[i].id, to: graph.nodes[(i + offset) % n].id, order: 1 });
  const coordinates = cloneSource(graph);
  coordinates.nodes.forEach((node, i) => {
    node.position = { x: i % 64, y: Math.floor(i / 64), z: i % 7 };
  });
  const disconnected = cloneSource(chain);
  disconnected.edges = [];
  return [["chain", chain], ["two-neighbor-ring", graph],
    ["coordinates", coordinates], ["disconnected", disconnected]];
}
