import type { RequestIntelligence } from "@/lib/ai/routing-types";

export type ContextLayer = {
  kind: "global_policy" | "agent_instruction" | "tenant_context" | "user_preference" | "conversation" | "memory" | "retrieved_context" | "tool_result" | "attachment";
  content: string;
  priority: number;
  sensitive?: boolean;
};

export type ContextPlan = {
  layers: ContextLayer[];
  totalCharacters: number;
  truncated: boolean;
};

export function planContext(input: {
  intelligence: RequestIntelligence;
  layers: ContextLayer[];
  maxCharacters?: number;
}): ContextPlan {
  const maxCharacters = input.maxCharacters ?? (input.intelligence.complexity === "high" ? 80000 : input.intelligence.complexity === "medium" ? 48000 : 24000);
  if (!Number.isSafeInteger(maxCharacters) || maxCharacters <= 0) throw new RangeError("INVALID_CONTEXT_BUDGET");
  const requiredKinds = new Set<ContextLayer["kind"]>(["global_policy", "agent_instruction", "tenant_context"]);
  const ordered = [...input.layers]
    .filter((layer) => layer.content.trim())
    .sort((a, b) => b.priority - a.priority);
  // Reserve trusted instructions and tenant state before allocating optional context.
  const selected = ordered.filter((layer) => requiredKinds.has(layer.kind));
  let used = selected.reduce((total, layer) => total + layer.content.length, 0);
  if (used > maxCharacters) throw new RangeError("REQUIRED_CONTEXT_EXCEEDS_BUDGET");
  let truncated = false;
  for (const layer of ordered.filter((item) => !requiredKinds.has(item.kind))) {
    const remaining = maxCharacters - used;
    if (remaining <= 0) { truncated = true; break; }
    if (layer.content.length <= remaining) {
      selected.push(layer);
      used += layer.content.length;
      continue;
    }
    if (remaining >= 1000) {
      const content = layer.kind === "conversation"
        ? layer.content.slice(-remaining)
        : layer.content.slice(0, remaining);
      selected.push({ ...layer, content });
      used += content.length;
    }
    truncated = true;
    break;
  }
  return { layers: selected, totalCharacters: used, truncated };
}

export function renderContextPlan(plan: ContextPlan) {
  return plan.layers.map((layer) => `[${layer.kind}]\n${layer.content}`).join("\n\n");
}
