const rules: Array<{ label: string; keywords: string[] }> = [
  { label: "Socializing", keywords: ["friend", "socialising", "socializing", "hangout", "hang out", "meetup", "meet up", "catch up", "catchup", "gathering", "party", "parties"] },
  { label: "Transport", keywords: ["bus", "train", "ferry", "uber", "taxi", "petrol", "parking", "fuel", "hop card", "top up", "topup", "car"] },
  { label: "Housing", keywords: ["rent", "mortgage", "landlord"] },
  { label: "Groceries", keywords: ["grocery", "groceries", "supermarket", "countdown", "woolworths", "paknsave", "new world"] },
  { label: "Utilities", keywords: ["electricity", "power bill", "water bill", "internet", "broadband", "utilities"] },
  { label: "Subscriptions", keywords: ["netflix", "spotify", "subscription", "streaming"] },
  { label: "Health", keywords: ["doctor", "pharmacy", "dentist", "hospital", "clinic", "medicine"] },
  { label: "Dining", keywords: ["snack", "coffee", "dinner", "lunch", "breakfast", "takeaway", "restaurant", "cafe", "brunch"] },
  { label: "Travel", keywords: ["flight", "airport", "hotel", "airbnb", "holiday"] },
  { label: "Entertainment", keywords: ["cinema", "movie", "concert", "theatre", "theater"] },
  { label: "Shopping", keywords: ["clothes", "clothing", "shopping", "mall"] },
  { label: "Gifts", keywords: ["gift", "present"] },
  { label: "Education", keywords: ["tuition", "school fee", "university", "course fee"] },
  { label: "Insurance", keywords: ["insurance"] },
  { label: "Household", keywords: ["furniture", "hardware", "cleaning"] },
];

function containsTerm(text: string, term: string) {
  const words = term.trim().toLowerCase().split(/\s+/).map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const pattern = words.map((word) => (word.endsWith("s") ? word : `${word}s?`)).join("\\s+");
  return new RegExp(`(?:^|[^a-z0-9])${pattern}(?:[^a-z0-9]|$)`, "i").test(text);
}

export function inferCategoryLabel(description: string, options?: { allowFallback?: boolean }) {
  const text = description.trim();
  if (!text) return null;
  const match = rules.find((rule) => rule.keywords.some((keyword) => containsTerm(text, keyword)));
  if (match) return match.label;
  if (options?.allowFallback && text.length >= 2) return "Other";
  return null;
}
