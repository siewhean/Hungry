import type { ReactNode } from "react";
import { Pressable, View } from "react-native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { BarChart3, Bookmark, ChevronRight, ListChecks } from "@/components/ui/appSymbolIcons";

import { AppText, Card } from "@/components/ui";
import { FEATURE_FLAGS } from "@/constants/featureFlags";
import { preloadRoute } from "@/features/navigation/prefetch";
import { useProfileStore } from "@/store/useProfileStore";
import { useHungryTheme } from "@/theme";
import { ProfileScreenShell } from "./ProfileScreenShell";
import type { ProfileStackParamList } from "./ProfileStack";
import { AppSymbol } from "@/components/ui/AppSymbol";

type Props = NativeStackScreenProps<ProfileStackParamList, "ListsHome">;

/**
 * One "Lists" area (decision 21): Saved, your lists (portfolios) and checklists
 * open from here instead of separate menu rows. Each row reuses the existing screen.
 */
export function ListsHomeScreen({ navigation }: Props) {
  const { palette } = useHungryTheme();
  const savedCount = useProfileStore((state) => state.profile.favouriteDishIds.length);

  return (
    <ProfileScreenShell title="Lists">
      <View style={{ gap: 12 }}>
        <ListsHubRow
          title="Saved"
          body={`${savedCount} saved ${savedCount === 1 ? "dish" : "dishes"}, plus stalls and lists`}
          icon={<AppSymbol name="bookmark" fallback={Bookmark} size={20} color={palette.orange} />}
          onPressIn={() => preloadRoute(navigation, "Favourites")}
          onPress={() => navigation.navigate("Favourites", undefined, { pop: true })}
        />
        {FEATURE_FLAGS.portfoliosEnabled ? (
          <ListsHubRow
            title="Your lists"
            body="Rankings, food trails and recommendations to share"
            icon={
              <AppSymbol name="chart.bar" fallback={BarChart3} size={20} color={palette.orange} />
            }
            onPressIn={() => preloadRoute(navigation, "PortfoliosHome")}
            onPress={() => navigation.navigate("PortfoliosHome")}
          />
        ) : null}
        {FEATURE_FLAGS.collectionsEnabled ? (
          <ListsHubRow
            title="Checklists"
            body="Places to try, ticked off as you go"
            icon={
              <AppSymbol name="checklist" fallback={ListChecks} size={20} color={palette.orange} />
            }
            onPressIn={() => preloadRoute(navigation, "ChecklistsHome")}
            onPress={() => navigation.navigate("ChecklistsHome")}
          />
        ) : null}
      </View>
    </ProfileScreenShell>
  );
}

function ListsHubRow({
  title,
  body,
  icon,
  onPress,
  onPressIn,
}: {
  title: string;
  body: string;
  icon: ReactNode;
  onPress: () => void;
  onPressIn?: () => void;
}) {
  const { palette, spacing } = useHungryTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${body}`}
      onPressIn={onPressIn}
      onPress={onPress}
      style={({ pressed }) => ({ opacity: pressed ? 0.85 : 1 })}
    >
      <Card
        style={{
          alignItems: "center",
          flexDirection: "row",
          gap: spacing[3],
          minHeight: 64,
        }}
      >
        {icon}
        <View style={{ flex: 1, gap: spacing[1] }}>
          <AppText variant="bodyBold">{title}</AppText>
          <AppText variant="bodySmall" tone="secondary">
            {body}
          </AppText>
        </View>
        <AppSymbol
          name="chevron.right"
          fallback={ChevronRight}
          size={18}
          color={palette.textMuted}
        />
      </Card>
    </Pressable>
  );
}
