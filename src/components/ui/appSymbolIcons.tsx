import type { ComponentType } from "react";
import type { SFSymbol } from "expo-symbols";
import {
  AlertCircle as AlertCircleFallback,
  ArrowDown as ArrowDownFallback,
  ArrowDownRight as ArrowDownRightFallback,
  ArrowLeft as ArrowLeftFallback,
  ArrowLeftRight as ArrowLeftRightFallback,
  ArrowRight as ArrowRightFallback,
  ArrowUp as ArrowUpFallback,
  ArrowUpRight as ArrowUpRightFallback,
  Award as AwardFallback,
  BadgeCheck as BadgeCheckFallback,
  BarChart2 as BarChart2Fallback,
  BarChart3 as BarChart3Fallback,
  Beef as BeefFallback,
  Bell as BellFallback,
  BellPlus as BellPlusFallback,
  BellRing as BellRingFallback,
  BookOpenText as BookOpenTextFallback,
  Bookmark as BookmarkFallback,
  Building2 as Building2Fallback,
  CakeSlice as CakeSliceFallback,
  Calendar as CalendarFallback,
  CalendarDays as CalendarDaysFallback,
  Camera as CameraFallback,
  Check as CheckFallback,
  CheckCircle as CheckCircleFallback,
  CheckCircle2 as CheckCircle2Fallback,
  CheckSquare as CheckSquareFallback,
  ChevronDown as ChevronDownFallback,
  ChevronLeft as ChevronLeftFallback,
  ChevronRight as ChevronRightFallback,
  ChevronUp as ChevronUpFallback,
  Circle as CircleFallback,
  CircleAlert as CircleAlertFallback,
  CircleCheck as CircleCheckFallback,
  CircleDollarSign as CircleDollarSignFallback,
  CircleHelp as CircleHelpFallback,
  ClipboardList as ClipboardListFallback,
  Clock as ClockFallback,
  Clock3 as Clock3Fallback,
  Coffee as CoffeeFallback,
  Compass as CompassFallback,
  CookingPot as CookingPotFallback,
  Copy as CopyFallback,
  Dices as DicesFallback,
  Drumstick as DrumstickFallback,
  Edit2 as Edit2Fallback,
  ExternalLink as ExternalLinkFallback,
  Eye as EyeFallback,
  EyeOff as EyeOffFallback,
  FileText as FileTextFallback,
  Film as FilmFallback,
  Flag as FlagFallback,
  Flame as FlameFallback,
  FolderHeart as FolderHeartFallback,
  FolderPlus as FolderPlusFallback,
  Globe as GlobeFallback,
  GripVertical as GripVerticalFallback,
  Hash as HashFallback,
  Heart as HeartFallback,
  HelpCircle as HelpCircleFallback,
  Home as HomeFallback,
  House as HouseFallback,
  Image as ImageFallback,
  ImagePlus as ImagePlusFallback,
  Images as ImagesFallback,
  Info as InfoFallback,
  Layers as LayersFallback,
  LayoutDashboard as LayoutDashboardFallback,
  Leaf as LeafFallback,
  List as ListFallback,
  ListChecks as ListChecksFallback,
  ListPlus as ListPlusFallback,
  LocateFixed as LocateFixedFallback,
  LogOut as LogOutFallback,
  Mail as MailFallback,
  MapPin as MapPinFallback,
  Megaphone as MegaphoneFallback,
  MessageCircle as MessageCircleFallback,
  MessageCircleMore as MessageCircleMoreFallback,
  MessageSquare as MessageSquareFallback,
  Moon as MoonFallback,
  MoreHorizontal as MoreHorizontalFallback,
  MoreVertical as MoreVerticalFallback,
  Music as MusicFallback,
  Music2 as Music2Fallback,
  Navigation as NavigationFallback,
  PartyPopper as PartyPopperFallback,
  Pause as PauseFallback,
  PenLine as PenLineFallback,
  Pencil as PencilFallback,
  Phone as PhoneFallback,
  Pin as PinFallback,
  PinOff as PinOffFallback,
  Play as PlayFallback,
  PlayCircle as PlayCircleFallback,
  Plus as PlusFallback,
  RefreshCw as RefreshCwFallback,
  RotateCcw as RotateCcwFallback,
  Salad as SaladFallback,
  Save as SaveFallback,
  Search as SearchFallback,
  Send as SendFallback,
  Settings as SettingsFallback,
  Share as ShareFallback,
  Share2 as Share2Fallback,
  Shield as ShieldFallback,
  ShieldAlert as ShieldAlertFallback,
  ShieldCheck as ShieldCheckFallback,
  Shuffle as ShuffleFallback,
  SlidersHorizontal as SlidersHorizontalFallback,
  Soup as SoupFallback,
  Sparkles as SparklesFallback,
  Square as SquareFallback,
  SquareDashed as SquareDashedFallback,
  Stamp as StampFallback,
  Star as StarFallback,
  Store as StoreFallback,
  Sunrise as SunriseFallback,
  Tag as TagFallback,
  Target as TargetFallback,
  ThumbsDown as ThumbsDownFallback,
  ThumbsUp as ThumbsUpFallback,
  Trash2 as Trash2Fallback,
  TrendingDown as TrendingDownFallback,
  TrendingUp as TrendingUpFallback,
  TriangleAlert as TriangleAlertFallback,
  Trophy as TrophyFallback,
  User as UserFallback,
  UserPlus as UserPlusFallback,
  Users as UsersFallback,
  Utensils as UtensilsFallback,
  UtensilsCrossed as UtensilsCrossedFallback,
  Video as VideoFallback,
  Volume2 as Volume2Fallback,
  VolumeX as VolumeXFallback,
  Wheat as WheatFallback,
  Wifi as WifiFallback,
  WifiOff as WifiOffFallback,
  X as XFallback,
  Zap as ZapFallback,
  type LucideProps,
} from "lucide-react-native";

import { useHungryTheme } from "@/theme";
import { AppSymbol } from "./AppSymbol";

export type { LucideProps };
export type LucideIcon = ComponentType<LucideProps>;

/** AppSymbol views for icon-only slots and callers that pass the icon as a component. */
function createAppSymbolIcon(name: SFSymbol, symbolFallback: LucideIcon) {
  function SymbolIcon(props: LucideProps) {
    const { accessibilityLabel, color, fill, size, style, testID, ...glyphProps } = props;
    const { palette } = useHungryTheme();
    const dimension = typeof size === "number" ? size : Number(size ?? 24);
    const tint = typeof color === "string" ? color : palette.text;
    return (
      <AppSymbol
        name={name}
        fallback={symbolFallback}
        size={Number.isFinite(dimension) ? dimension : 24}
        color={tint}
        filled={fill !== undefined && fill !== "none"}
        accessibilityLabel={accessibilityLabel}
        testID={testID}
        glyphStyle={style}
        fallbackProps={{ ...glyphProps, ...(fill === undefined ? {} : { fill }) }}
      />
    );
  }
  return Object.assign(SymbolIcon, { symbolFallback });
}

export const AlertCircle = createAppSymbolIcon("exclamationmark.circle", AlertCircleFallback);
export const ArrowDown = createAppSymbolIcon("arrow.down", ArrowDownFallback);
export const ArrowDownRight = createAppSymbolIcon("arrow.down.right", ArrowDownRightFallback);
export const ArrowLeft = createAppSymbolIcon("arrow.left", ArrowLeftFallback);
export const ArrowLeftRight = createAppSymbolIcon("arrow.left.arrow.right", ArrowLeftRightFallback);
export const ArrowRight = createAppSymbolIcon("arrow.right", ArrowRightFallback);
export const ArrowUp = createAppSymbolIcon("arrow.up", ArrowUpFallback);
export const ArrowUpRight = createAppSymbolIcon("arrow.up.right", ArrowUpRightFallback);
export const Award = createAppSymbolIcon("rosette", AwardFallback);
export const BadgeCheck = createAppSymbolIcon("checkmark.seal", BadgeCheckFallback);
export const BarChart2 = createAppSymbolIcon("chart.bar", BarChart2Fallback);
export const BarChart3 = createAppSymbolIcon("chart.bar", BarChart3Fallback);
export const Beef = createAppSymbolIcon("fork.knife", BeefFallback);
export const Bell = createAppSymbolIcon("bell", BellFallback);
export const BellPlus = createAppSymbolIcon("bell.badge", BellPlusFallback);
export const BellRing = createAppSymbolIcon("bell.badge", BellRingFallback);
export const BookOpenText = createAppSymbolIcon("book", BookOpenTextFallback);
export const Bookmark = createAppSymbolIcon("bookmark", BookmarkFallback);
export const Building2 = createAppSymbolIcon("building.2", Building2Fallback);
export const CakeSlice = createAppSymbolIcon("birthday.cake", CakeSliceFallback);
export const Calendar = createAppSymbolIcon("calendar", CalendarFallback);
export const CalendarDays = createAppSymbolIcon("calendar", CalendarDaysFallback);
export const Camera = createAppSymbolIcon("camera", CameraFallback);
export const Check = createAppSymbolIcon("checkmark", CheckFallback);
export const CheckCircle = createAppSymbolIcon("checkmark.circle", CheckCircleFallback);
export const CheckCircle2 = createAppSymbolIcon("checkmark.circle", CheckCircle2Fallback);
export const CheckSquare = createAppSymbolIcon("checkmark.square", CheckSquareFallback);
export const ChevronDown = createAppSymbolIcon("chevron.down", ChevronDownFallback);
export const ChevronLeft = createAppSymbolIcon("chevron.left", ChevronLeftFallback);
export const ChevronRight = createAppSymbolIcon("chevron.right", ChevronRightFallback);
export const ChevronUp = createAppSymbolIcon("chevron.up", ChevronUpFallback);
export const Circle = createAppSymbolIcon("circle", CircleFallback);
export const CircleAlert = createAppSymbolIcon("exclamationmark.circle", CircleAlertFallback);
export const CircleCheck = createAppSymbolIcon("checkmark.circle", CircleCheckFallback);
export const CircleDollarSign = createAppSymbolIcon("dollarsign.circle", CircleDollarSignFallback);
export const CircleHelp = createAppSymbolIcon("questionmark.circle", CircleHelpFallback);
export const ClipboardList = createAppSymbolIcon("list.clipboard", ClipboardListFallback);
export const Clock = createAppSymbolIcon("clock", ClockFallback);
export const Clock3 = createAppSymbolIcon("clock", Clock3Fallback);
export const Coffee = createAppSymbolIcon("cup.and.saucer", CoffeeFallback);
export const Compass = createAppSymbolIcon("safari", CompassFallback);
export const CookingPot = createAppSymbolIcon("frying.pan", CookingPotFallback);
export const Copy = createAppSymbolIcon("doc.on.doc", CopyFallback);
export const Dices = createAppSymbolIcon("dice", DicesFallback);
export const Drumstick = createAppSymbolIcon("fork.knife", DrumstickFallback);
export const Edit2 = createAppSymbolIcon("pencil", Edit2Fallback);
export const ExternalLink = createAppSymbolIcon("arrow.up.right.square", ExternalLinkFallback);
export const Eye = createAppSymbolIcon("eye", EyeFallback);
export const EyeOff = createAppSymbolIcon("eye.slash", EyeOffFallback);
export const FileText = createAppSymbolIcon("doc.text", FileTextFallback);
export const Film = createAppSymbolIcon("film", FilmFallback);
export const Flag = createAppSymbolIcon("flag", FlagFallback);
export const Flame = createAppSymbolIcon("flame", FlameFallback);
export const FolderHeart = createAppSymbolIcon("folder", FolderHeartFallback);
export const FolderPlus = createAppSymbolIcon("folder.badge.plus", FolderPlusFallback);
export const Globe = createAppSymbolIcon("globe", GlobeFallback);
export const GripVertical = createAppSymbolIcon("line.3.horizontal", GripVerticalFallback);
export const Hash = createAppSymbolIcon("number", HashFallback);
export const Heart = createAppSymbolIcon("heart", HeartFallback);
export const HelpCircle = createAppSymbolIcon("questionmark.circle", HelpCircleFallback);
export const Home = createAppSymbolIcon("house", HomeFallback);
export const House = createAppSymbolIcon("house", HouseFallback);
export const Image = createAppSymbolIcon("photo", ImageFallback);
export const ImagePlus = createAppSymbolIcon("photo.badge.plus", ImagePlusFallback);
export const Images = createAppSymbolIcon("photo.on.rectangle", ImagesFallback);
export const Info = createAppSymbolIcon("info.circle", InfoFallback);
export const Layers = createAppSymbolIcon("square.3.layers.3d", LayersFallback);
export const LayoutDashboard = createAppSymbolIcon("rectangle.grid.2x2", LayoutDashboardFallback);
export const Leaf = createAppSymbolIcon("leaf", LeafFallback);
export const List = createAppSymbolIcon("list.bullet", ListFallback);
export const ListChecks = createAppSymbolIcon("checklist", ListChecksFallback);
export const ListPlus = createAppSymbolIcon("list.bullet", ListPlusFallback);
export const LocateFixed = createAppSymbolIcon("location.circle", LocateFixedFallback);
export const LogOut = createAppSymbolIcon("rectangle.portrait.and.arrow.right", LogOutFallback);
export const Mail = createAppSymbolIcon("envelope", MailFallback);
export const MapPin = createAppSymbolIcon("mappin.circle", MapPinFallback);
export const Megaphone = createAppSymbolIcon("megaphone", MegaphoneFallback);
export const MessageCircle = createAppSymbolIcon("bubble.left", MessageCircleFallback);
export const MessageCircleMore = createAppSymbolIcon("ellipsis.bubble", MessageCircleMoreFallback);
export const MessageSquare = createAppSymbolIcon("text.bubble", MessageSquareFallback);
export const Moon = createAppSymbolIcon("moon", MoonFallback);
export const MoreHorizontal = createAppSymbolIcon("ellipsis", MoreHorizontalFallback);
export const MoreVertical = createAppSymbolIcon("ellipsis", MoreVerticalFallback);
export const Music = createAppSymbolIcon("music.note", MusicFallback);
export const Music2 = createAppSymbolIcon("music.note", Music2Fallback);
export const Navigation = createAppSymbolIcon("location.north.line", NavigationFallback);
export const PartyPopper = createAppSymbolIcon("party.popper", PartyPopperFallback);
export const Pause = createAppSymbolIcon("pause", PauseFallback);
export const PenLine = createAppSymbolIcon("square.and.pencil", PenLineFallback);
export const Pencil = createAppSymbolIcon("pencil", PencilFallback);
export const Phone = createAppSymbolIcon("phone", PhoneFallback);
export const Pin = createAppSymbolIcon("pin", PinFallback);
export const PinOff = createAppSymbolIcon("pin.slash", PinOffFallback);
export const Play = createAppSymbolIcon("play", PlayFallback);
export const PlayCircle = createAppSymbolIcon("play.circle", PlayCircleFallback);
export const Plus = createAppSymbolIcon("plus", PlusFallback);
export const RefreshCw = createAppSymbolIcon("arrow.clockwise", RefreshCwFallback);
export const RotateCcw = createAppSymbolIcon("arrow.counterclockwise", RotateCcwFallback);
export const Salad = createAppSymbolIcon("leaf", SaladFallback);
export const Save = createAppSymbolIcon("tray.and.arrow.down", SaveFallback);
export const Search = createAppSymbolIcon("magnifyingglass", SearchFallback);
export const Send = createAppSymbolIcon("paperplane", SendFallback);
export const Settings = createAppSymbolIcon("gearshape", SettingsFallback);
export const Share = createAppSymbolIcon("square.and.arrow.up", ShareFallback);
export const Share2 = createAppSymbolIcon("square.and.arrow.up", Share2Fallback);
export const Shield = createAppSymbolIcon("shield", ShieldFallback);
export const ShieldAlert = createAppSymbolIcon("exclamationmark.shield", ShieldAlertFallback);
export const ShieldCheck = createAppSymbolIcon("checkmark.shield", ShieldCheckFallback);
export const Shuffle = createAppSymbolIcon("shuffle", ShuffleFallback);
export const SlidersHorizontal = createAppSymbolIcon(
  "slider.horizontal.3",
  SlidersHorizontalFallback,
);
export const Soup = createAppSymbolIcon("frying.pan", SoupFallback);
export const Sparkles = createAppSymbolIcon("sparkles", SparklesFallback);
export const Square = createAppSymbolIcon("square", SquareFallback);
export const SquareDashed = createAppSymbolIcon("square.dashed", SquareDashedFallback);
export const Stamp = createAppSymbolIcon("seal", StampFallback);
export const Star = createAppSymbolIcon("star", StarFallback);
export const Store = createAppSymbolIcon("storefront", StoreFallback);
export const Sunrise = createAppSymbolIcon("sunrise", SunriseFallback);
export const Tag = createAppSymbolIcon("tag", TagFallback);
export const Target = createAppSymbolIcon("target", TargetFallback);
export const ThumbsDown = createAppSymbolIcon("hand.thumbsdown", ThumbsDownFallback);
export const ThumbsUp = createAppSymbolIcon("hand.thumbsup", ThumbsUpFallback);
export const Trash2 = createAppSymbolIcon("trash", Trash2Fallback);
export const TrendingDown = createAppSymbolIcon(
  "chart.line.downtrend.xyaxis",
  TrendingDownFallback,
);
export const TrendingUp = createAppSymbolIcon("chart.line.uptrend.xyaxis", TrendingUpFallback);
export const TriangleAlert = createAppSymbolIcon("exclamationmark.triangle", TriangleAlertFallback);
export const Trophy = createAppSymbolIcon("trophy", TrophyFallback);
export const User = createAppSymbolIcon("person", UserFallback);
export const UserPlus = createAppSymbolIcon("person.badge.plus", UserPlusFallback);
export const Users = createAppSymbolIcon("person.2", UsersFallback);
export const Utensils = createAppSymbolIcon("fork.knife", UtensilsFallback);
export const UtensilsCrossed = createAppSymbolIcon("fork.knife", UtensilsCrossedFallback);
export const Video = createAppSymbolIcon("video", VideoFallback);
export const Volume2 = createAppSymbolIcon("speaker.wave.2", Volume2Fallback);
export const VolumeX = createAppSymbolIcon("speaker.slash", VolumeXFallback);
export const Wheat = createAppSymbolIcon("leaf", WheatFallback);
export const Wifi = createAppSymbolIcon("wifi", WifiFallback);
export const WifiOff = createAppSymbolIcon("wifi.slash", WifiOffFallback);
export const X = createAppSymbolIcon("xmark", XFallback);
export const Zap = createAppSymbolIcon("bolt", ZapFallback);
