interface PinColors {
  orange: string;
  teal: string;
  navy: string;
  textMuted: string;
}

/** Pin colour by what the place is; the Place type menu shows the same colours. */
export function getBuildingPinColor(buildingType: string | undefined, palette: PinColors) {
  if (buildingType === "hawker_centre") return palette.orange;
  if (buildingType === "food_court") return palette.teal;
  return palette.textMuted;
}

/** Zoomed-out groups of places are drawn in navy so no pin colour is reused for them. */
export function getClusterPinColor(palette: PinColors) {
  return palette.navy;
}
