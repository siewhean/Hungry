import { Input } from "@/components/ui";
import { isValidProfileHandle } from "@/lib/services/profileHandle";

export function SignupHandleField({
  value,
  onChangeText,
}: {
  value: string;
  onChangeText: (value: string) => void;
}) {
  const handleError =
    value && !isValidProfileHandle(value)
      ? "Use 3 to 24 letters, numbers or underscores."
      : undefined;
  return (
    <Input
      label="Public handle (optional)"
      placeholder="@your_name"
      value={value}
      onChangeText={onChangeText}
      autoCapitalize="none"
      autoCorrect={false}
      maxLength={25}
      error={Boolean(handleError)}
      errorText={handleError}
    />
  );
}
