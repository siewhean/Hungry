import { Input } from "@/components/ui";
import { isValidProfileHandle } from "@/lib/services/profileHandle";

export function SignupHandleField({
  value,
  onChangeText,
}: {
  value: string;
  onChangeText: (value: string) => void;
}) {
  return (
    <Input
      label="Public handle (optional)"
      placeholder="@your_name"
      value={value}
      onChangeText={onChangeText}
      autoCapitalize="none"
      autoCorrect={false}
      maxLength={25}
      errorText={
        value && !isValidProfileHandle(value)
          ? "Use 3 to 24 letters, numbers or underscores."
          : undefined
      }
    />
  );
}
