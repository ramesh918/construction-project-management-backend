import type { ProjectCostSummary } from '../../../../shared/types';

export function computeCostSummary(stored: ProjectCostSummary): ProjectCostSummary {
  const totalCost = stored.labourCost + stored.materialCost + stored.otherCost;

  return {
    ...stored,
    totalCost,
    remaining: stored.budget - totalCost,
    isOverBudget: totalCost > stored.budget,
  };
}
