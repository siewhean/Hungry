/**
 * WheelSvg
 *
 * Renders an N-slice pie wheel using react-native-svg.
 * Wrapped in an Animated.View so the caller can spin it
 * by rotating the View — no internal animation state here.
 *
 * Orange, amber and navy slices in turn, with each name on up to two lines along its slice.
 * A static Hungry logo badge is overlaid at the centre.
 */

import { View } from "react-native";
import { G, Path, Svg, Text as SvgText } from "react-native-svg";

import { AccessibleImage } from "@/components/ui/AccessibleImage";
import { HUNGRY_LOGO_ICON } from "@/constants/brandAssets";
import { selectActiveWheelEntries } from "@/store/useWheelStore";
import { useHungryTheme } from "@/theme";
import type { HungryPalette } from "@/theme/tokens";
import type { WheelEntry } from "@/types/domain";

interface Props {
  entries: WheelEntry[];
  size?: number;
  /** The slice the wheel stopped on; the others step back. */
  winnerId?: string;
}

const OTHER_SLICES_OPACITY = 0.4;

function polarToCartesian(
  cx: number,
  cy: number,
  r: number,
  angleDeg: number,
): { x: number; y: number } {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

function slicePath(
  cx: number,
  cy: number,
  r: number,
  startAngle: number,
  endAngle: number,
): string {
  const start = polarToCartesian(cx, cy, r, endAngle);
  const end = polarToCartesian(cx, cy, r, startAngle);
  const large = endAngle - startAngle > 180 ? 1 : 0;
  return [
    `M ${cx} ${cy}`,
    `L ${start.x} ${start.y}`,
    `A ${r} ${r} 0 ${large} 0 ${end.x} ${end.y}`,
    "Z",
  ].join(" ");
}

/**
 * A slice's fill and the text colour that reads on it: brand orange, amber and navy in turn, so a
 * slice never looks like the ones beside it. One slice too many would end on the first one's
 * colour, so it takes the second colour instead.
 */
export function getWheelSliceColors(
  palette: Pick<HungryPalette, "orangeControl" | "textOnPrimary" | "amber" | "navy">,
  index: number,
  count: number,
): { fill: string; text: string } {
  const slices = [
    { fill: palette.orangeControl, text: palette.textOnPrimary },
    { fill: palette.amber, text: palette.navy },
    { fill: palette.navy, text: palette.textOnPrimary },
  ];
  const closesOnFirst = count > 1 && count % 3 === 1 && index === count - 1;
  return slices[closesOnFirst ? 1 : index % 3];
}

/**
 * Text along a slice's radius reads from the rim towards the centre on the right half and is
 * turned half a circle on the left half, so no label is ever upside down.
 */
export function wheelLabelRotation(midAngle: number): number {
  const along = midAngle - 90;
  return midAngle > 180 ? along + 180 : along;
}

function truncateLabel(label: string, maxChars: number): string {
  return label.length > maxChars ? `${label.slice(0, maxChars - 1).trimEnd()}…` : label;
}

/** A name on one line when it fits, else on two of about the same length. */
export function wrapWheelLabel(label: string, maxChars: number): string[] {
  const words = label.trim().split(/\s+/);
  if (label.length <= maxChars || words.length === 1) return [truncateLabel(label, maxChars)];
  let best = [label, ""];
  for (let cut = 1; cut < words.length; cut += 1) {
    const lines = [words.slice(0, cut).join(" "), words.slice(cut).join(" ")];
    const longest = Math.max(...lines.map((line) => line.length));
    if (longest < Math.max(...best.map((line) => line.length))) best = lines;
  }
  return best.map((line) => truncateLabel(line, maxChars));
}

export function WheelSvg({ entries, size = 300, winnerId }: Props) {
  const { palette, typography } = useHungryTheme();

  const active = selectActiveWheelEntries(entries);
  const cx = size / 2;
  const cy = size / 2;
  const r = size / 2 - 4; // 4px inset keeps the border from clipping
  const logoSize = size * 0.18;
  // Midway between the logo's edge and the rim.
  const labelRadius = (r + logoSize / 2) / 2 + size * 0.015;

  if (active.length === 0) {
    return (
      <View
        style={{
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: palette.bgSoft,
          borderWidth: 3,
          borderColor: palette.border,
        }}
      />
    );
  }

  const segmentAngle = 360 / active.length;
  const fontSize = (active.length <= 6 ? 15 : active.length <= 8 ? 13 : 11) * (size / 316);
  const lineHeight = fontSize * 1.15;
  // Radial text runs between the logo and the rim; about 0.56 em per letter in Nunito Bold.
  const maxLabelChars = Math.floor((r - logoSize / 2 - size * 0.05) / (fontSize * 0.56));

  return (
    <View
      accessible
      accessibilityLabel={`Hungry wheel with ${active.length} options: ${active
        .map((entry) => entry.label)
        .join(", ")}`}
      accessibilityRole="image"
      style={{ width: size, height: size }}
    >
      <Svg width={size} height={size}>
        <G>
          {active.map((entry, i) => {
            const startAngle = i * segmentAngle;
            const endAngle = startAngle + segmentAngle;
            const midAngle = startAngle + segmentAngle / 2;
            const { fill, text: textFill } = getWheelSliceColors(palette, i, active.length);

            const labelPt = polarToCartesian(cx, cy, labelRadius, midAngle);
            const labelAngle = wheelLabelRotation(midAngle);
            const lines = wrapWheelLabel(entry.label, maxLabelChars);

            return (
              <G
                key={entry.id}
                opacity={winnerId && winnerId !== entry.id ? OTHER_SLICES_OPACITY : 1}
              >
                <Path
                  d={slicePath(cx, cy, r, startAngle, endAngle)}
                  fill={fill}
                  stroke={palette.white}
                  strokeWidth={2}
                />
                {lines.map((line, row) => (
                  <SvgText
                    key={row}
                    x={labelPt.x}
                    y={labelPt.y + (row - (lines.length - 1) / 2) * lineHeight + fontSize * 0.34}
                    fill={textFill}
                    fontFamily={typography.bodySmallBold.fontFamily}
                    fontSize={fontSize}
                    textAnchor="middle"
                    rotation={labelAngle}
                    origin={`${labelPt.x}, ${labelPt.y}`}
                  >
                    {line}
                  </SvgText>
                ))}
              </G>
            );
          })}
        </G>
      </Svg>

      {/* Centre logo — positioned absolutely over the SVG */}
      <View
        style={{
          position: "absolute",
          top: cy - logoSize / 2,
          left: cx - logoSize / 2,
          width: logoSize,
          height: logoSize,
          borderRadius: logoSize * 0.22,
          overflow: "hidden",
          backgroundColor: palette.surface,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <AccessibleImage
          source={HUNGRY_LOGO_ICON}
          contentFit="contain"
          decorative
          style={{ width: logoSize, height: logoSize }}
        />
      </View>
    </View>
  );
}
