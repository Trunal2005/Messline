export function mealLabel(meal: string): string {
  return meal.charAt(0).toUpperCase() + meal.slice(1).toLowerCase();
}

export function priceLabel(included: boolean, priceRupees: number | null): string {
  if (included) return "included";
  if (priceRupees == null) return "no price set";
  return `₹${priceRupees}`;
}
