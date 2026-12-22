import type { Config } from "tailwindcss";
import plugin from "tailwindcss/plugin";

/**
 * 样式用 Tailwind 3，不用 4：4 靠 `@layer`、`@property` 等较新的浏览器特性，
 * 手机上常在 QQ 内置浏览器里打开后台，内核旧时整页会没有样式。
 *
 * 颜色、圆角、阴影都指向 CSS 变量，由 `<html data-look data-theme>` 换值（见 `src/styles.css`），
 * 所以模板里不写死颜色，两种外观 × 明暗共用一套类名。
 */
const token = (name: string): string => `var(--${name})`;

export default {
  content: ["./index.html", "./src/**/*.{vue,ts}"],
  theme: {
    // 与 `lib/media.ts` 的分界一致
    screens: { md: "861px", lg: "1081px" },
    extend: {
      colors: {
        ink: token("ink"),
        muted: token("muted"),
        line: token("line"),
        card: token("card"),
        sunken: token("sunken"),
        soft: token("soft"),
        brand: token("brand"),
        "brand-soft": token("brand-soft"),
        danger: token("danger"),
        warning: token("warning"),
        ok: token("ok"),
      },
      borderRadius: { card: token("radius"), control: token("radius-control") },
      boxShadow: { card: token("shadow-card"), pop: token("shadow-pop") },
    },
  },
  plugins: [
    plugin(({ addVariant }) => {
      addVariant("mono", ':root[data-look="mono"] &');
    }),
  ],
} satisfies Config;
