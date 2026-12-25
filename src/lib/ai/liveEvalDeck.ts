import type { DishSummary } from "@/types/domain";
import rawDeck from "./liveEvalDeck.generated.json";

export interface LiveEvalDeckArtifact {
  version: number;
  generatedAt: string | null;
  sourceCatalog: string;
  dishes: DishSummary[];
}

export function getLiveEvalDeckArtifact(): LiveEvalDeckArtifact {
  const parsed = rawDeck as unknown as Partial<LiveEvalDeckArtifact>;
  return {
    version: typeof parsed.version === "number" ? parsed.version : 1,
    generatedAt: typeof parsed.generatedAt === "string" ? parsed.generatedAt : null,
    sourceCatalog:
      typeof parsed.sourceCatalog === "string"
        ? parsed.sourceCatalog
        : "src/lib/services/excel/excelCatalog.generated.json",
    dishes: Array.isArray(parsed.dishes) ? (parsed.dishes as DishSummary[]) : [],
  };
}

export function getLiveEvalDeck(): DishSummary[] {
  return getLiveEvalDeckArtifact().dishes;
}
