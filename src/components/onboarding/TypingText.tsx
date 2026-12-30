import { useEffect, useRef, useState } from "react";
import { Pressable, Text, type StyleProp, type TextStyle } from "react-native";

import { AppText } from "@/components/ui";
import { hasTypedLine, markTypedLine } from "@/features/onboarding/typedLines";
import { startTypewriter, type Typewriter } from "@/features/onboarding/typewriter";
import { useReduceMotion } from "@/hooks/useReduceMotion";
import { selectHaptic } from "@/lib/haptics";

type Props = {
  /** Names the line so it types in only the first time the screen is seen. */
  lineId: string;
  text: string;
  variant?: "display" | "displaySm" | "h1" | "h2" | "body";
  tone?: "secondary";
  style?: StyleProp<TextStyle>;
};

/**
 * The mascot's line: types in character by character on first visit with same-frame subtle
 * haptic ticks and optical tracking, reserving exact final bounding geometry from frame 0
 * so multi-line headings never reflow while typing.
 */
export function TypingText({ lineId, text, variant = "h2", tone, style }: Props) {
  const reduceMotion = useReduceMotion();
  const instant = reduceMotion || hasTypedLine(lineId);
  const [visible, setVisible] = useState(() => (instant ? text : ""));
  const writerRef = useRef<Typewriter | null>(null);

  useEffect(() => {
    const shouldSkip = reduceMotion || hasTypedLine(lineId);
    const writer = startTypewriter({
      text,
      instant: shouldSkip,
      onProgress: (next, done) => {
        setVisible(next);
        if (done) markTypedLine(lineId);
      },
      onTick: selectHaptic,
    });
    writerRef.current = writer;
    return () => {
      writer.cancel();
      if (writerRef.current === writer) writerRef.current = null;
    };
  }, [lineId, text, reduceMotion]);

  const finishNow = () => {
    writerRef.current?.finish();
    setVisible(text);
    markTypedLine(lineId);
  };

  const opticalStyle: TextStyle | undefined =
    variant === "display"
      ? { letterSpacing: -0.4 }
      : variant === "displaySm"
        ? { letterSpacing: -0.3 }
        : undefined;
  const untyped = visible.length < text.length ? text.slice(visible.length) : "";

  return (
    <Pressable accessibilityRole="header" accessibilityLabel={text} onPress={finishNow} hitSlop={4}>
      <AppText variant={variant} tone={tone} style={[opticalStyle, style]}>
        {visible}
        {untyped ? <Text style={{ color: "transparent" }}>{untyped}</Text> : null}
      </AppText>
    </Pressable>
  );
}
