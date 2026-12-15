import type { MerchantPortalOverview } from "@/lib/supabase/websiteData";

export const PROFILE_DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
export const PROFILE_BUSINESS_TYPES = [
  ["hawker_stall", "Hawker Stall"],
  ["food_court_stall", "Food Court Stall"],
  ["home_based", "Home-based"],
  ["restaurant", "Restaurant"],
  ["cafe", "Café"],
  ["bakery", "Bakery"],
  ["food_truck", "Food Truck"],
] as const;

export type ProfileDay = (typeof PROFILE_DAYS)[number];
export type ProfileHours = Partial<Record<ProfileDay, { open: boolean; from: string; to: string }>>;
const timePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

export function readProfileHours(value?: string): ProfileHours | null {
  if (!value) return {};
  try {
    const parsed: unknown = JSON.parse(value);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;

    const hours: ProfileHours = {};
    for (const [day, entry] of Object.entries(parsed as Record<string, unknown>)) {
      if (!PROFILE_DAYS.some((item) => item === day)) return null;
      if (!entry || typeof entry !== "object" || !("open" in entry) || typeof entry.open !== "boolean") return null;
      if (entry.open) {
        if (!("from" in entry) || !("to" in entry) ||
            typeof entry.from !== "string" || typeof entry.to !== "string" ||
            !timePattern.test(entry.from) || !timePattern.test(entry.to) || entry.from === entry.to) return null;
        hours[day as ProfileDay] = { open: true, from: entry.from, to: entry.to };
      } else {
        hours[day as ProfileDay] = { open: false, from: "", to: "" };
      }
    }
    return hours;
  } catch {
    return null;
  }
}

export function profileFields(outlet: Pick<MerchantPortalOverview["outlet"], "name" | "description" | "businessType" | "contactEmail" | "contactPhone" | "operatingHours">) {
  return {
    name: outlet.name ?? "",
    description: outlet.description ?? "",
    businessType: outlet.businessType ?? "",
    email: outlet.contactEmail ?? "",
    phone: outlet.contactPhone ?? "",
    operatingHours: outlet.operatingHours ?? "",
  };
}

export type ProfileFields = ReturnType<typeof profileFields>;

export function editedProfileFields(original: ProfileFields, current: ProfileFields): Partial<ProfileFields> {
  return Object.fromEntries(
    (Object.keys(current) as (keyof ProfileFields)[])
      .filter((key) => original[key] !== current[key])
      .map((key) => [key, current[key]]),
  );
}
