<script lang="ts">
import {
  Activity,
  Ban,
  Bell,
  Calendar,
  CalendarCheck,
  ChartNoAxesColumn,
  Check,
  ChevronRight,
  ClipboardList,
  CircleCheck,
  CircleQuestionMark,
  Ellipsis,
  Flag,
  Gavel,
  House,
  KeyRound,
  Link2,
  CircleUserRound,
  Megaphone,
  Menu,
  MessageCircleReply,
  MessageSquareWarning,
  MessagesSquare,
  Palette,
  RefreshCw,
  ScrollText,
  Search,
  Send,
  Settings,
  SlidersHorizontal,
  Tag,
  TriangleAlert,
  User,
  UserCheck,
  UserPlus,
  UserX,
  X,
} from "@lucide/vue";

/** 用到的图标都在这里起个业务名，页面不直接引图标库。 */
const ICONS = {
  logo: MessagesSquare,
  home: House,
  join: UserCheck,
  appeal: MessageSquareWarning,
  punish: Gavel,
  blacklist: UserX,
  activity: Calendar,
  forms: ClipboardList,
  feedback: Flag,
  announce: Megaphone,
  rules: SlidersHorizontal,
  reports: ChartNoAxesColumn,
  audit: ScrollText,
  people: Search,
  status: Activity,
  notify: Bell,
  deliveries: Send,
  private: MessageCircleReply,
  settings: Settings,
  permissions: KeyRound,
  identities: Link2,
  aliases: Tag,
  newcomer: UserPlus,
  enrolling: CalendarCheck,
  done: CircleCheck,
  person: User,
  denied: Ban,
  warning: TriangleAlert,
  help: CircleQuestionMark,
  look: Palette,
  account: CircleUserRound,
  refresh: RefreshCw,
  check: Check,
  menu: Menu,
  close: X,
  more: Ellipsis,
  chevron: ChevronRight,
} as const;

export type IconName = keyof typeof ICONS;
</script>

<script setup lang="ts">
withDefaults(defineProps<{ name: IconName; size?: number }>(), { size: 18 });
</script>

<template>
  <component :is="ICONS[name]" class="icon" :size="size" :stroke-width="1.9" aria-hidden="true" />
</template>
