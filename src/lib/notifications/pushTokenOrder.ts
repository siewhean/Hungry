export interface PushTokenBinding {
  token: string;
  installationId: string;
  generation: number;
}

type PreviousBinding = Partial<PushTokenBinding>;

export function createPushTokenOrder(storage: {
  read: () => Promise<PreviousBinding | undefined>;
  write: (binding: PushTokenBinding) => Promise<void>;
  createInstallationId: () => string;
}) {
  let tail: Promise<unknown> = Promise.resolve();
  return (token: string | undefined, isCurrent: () => boolean) => {
    const pending = tail.then(async (): Promise<PushTokenBinding | undefined> => {
      const previous = await storage.read();
      const nextToken = token ?? previous?.token;
      if (!nextToken || !isCurrent()) return;
      const generation = previous?.generation ?? 0;
      if (
        !Number.isSafeInteger(generation) ||
        generation < 0 ||
        generation === Number.MAX_SAFE_INTEGER
      ) {
        throw new Error("Push token ordering state is invalid.");
      }
      const binding = {
        token: nextToken,
        generation: generation + 1,
        installationId: previous?.installationId ?? storage.createInstallationId(),
      };
      await storage.write(binding);
      return binding;
    });
    tail = pending.catch(() => undefined);
    return pending;
  };
}
