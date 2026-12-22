import { findRegisteredModel, getModelForTier } from "@/lib/ai/model-registry";
import type { RuntimeConfig } from "@/lib/runtime-config";

export const voiceConnectionAllowance = 0.40;
export const voiceTextAllowance = 0.035;
export const voiceSpeechAllowance = 0.025;
export const voiceMinimumBudget = Math.round((voiceConnectionAllowance + voiceTextAllowance + voiceSpeechAllowance) * 100) / 100;
export const voiceSessionMinutes = 4.5;

const formatUsd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

export function usd(amount: number) {
  return formatUsd.format(amount);
}

export function estimateMeetingModes(config: RuntimeConfig, participants: number, rounds: number) {
  const model = (config.dryRunModel ? findRegisteredModel("openai", config.dryRunModel) : null) ?? getModelForTier("terra");
  const inputRate = config.inputCostPerMillionUsd || model?.inputCostPerMillionUsd;
  const outputRate = config.outputCostPerMillionUsd || model?.outputCostPerMillionUsd;
  const calls = participants * rounds + 1;
  const textEstimate = inputRate && outputRate
    ? calls * (3_000 * inputRate + 900 * outputRate) / 1_000_000
    : null;
  // Voice uses application budget reservations. Per-turn reservations include
  // reasoning and speech. The connection reservation includes transcription.
  return { calls, textEstimate, voiceEstimate: voiceConnectionAllowance + 3 * (voiceTextAllowance + voiceSpeechAllowance) };
}
