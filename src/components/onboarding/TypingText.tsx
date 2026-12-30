import { useEffect, useRef, useState } from "react";
import { Pressable } from "react-native";

import { AppText } from "@/components/ui";
import { hasTypedLine, markTypedLine } from "@/features/onboarding/typedLines";
import { startTypewriter, type Typewriter } from "@/features/onboarding/typewriter";
import { useReduceMotion } from "@/hooks/useReduceMotion";
import { selectHaptic } from "@/lib/haptics";

type Props = {
  /** Names the line so it types in only the first time the screen is seen. */
  lineId: string;
  text: string;
  variant?: "displaySm" | "h1" | "h2" | "body";
  tone?: "secondary";
};

/**
 * The mascot's line: types in character by character on first visit, and finishes at once on tap,
 * revisit, or Reduce Motion. Never blocks buttons or input while typing.
 */
export function TypingText({ lineId, text, variant = "h2", tone }: Props) {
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

  return (
    <Pressable accessibilityRole="header" accessibilityLabel={text} onPress={finishNow} hitSlop={4}>
      <AppText variant={variant} tone={tone}>
        {visible}
      </AppText>
    </Pressable>
  );
}
