// Unit tests run without the native modules: this records what would have been played.

export enum ImpactFeedbackStyle {
  Light = "light",
  Medium = "medium",
  Heavy = "heavy",
  Soft = "soft",
  Rigid = "rigid",
}

export enum NotificationFeedbackType {
  Success = "success",
  Warning = "warning",
  Error = "error",
}

/** Everything played since the last clear, in order. */
export const playedHaptics: string[] = [];

export async function impactAsync(style: ImpactFeedbackStyle): Promise<void> {
  playedHaptics.push(`impact:${style}`);
}

export async function notificationAsync(type: NotificationFeedbackType): Promise<void> {
  playedHaptics.push(`notification:${type}`);
}

export async function selectionAsync(): Promise<void> {
  playedHaptics.push("selection");
}
