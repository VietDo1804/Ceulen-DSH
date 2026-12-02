---
name: ux-presets
description: >
  Ready design systems for a page or app that has no DESIGN.md yet. Each preset
  is a complete DESIGN.md (palette, type, layout, signature, motion) that passes
  ux_audit, plus an example page built with the motion kit. Pick one from the
  table by the words in the request, copy its DESIGN.md, and build inside it.
  Also covers reusing shadcn/MUI/Radix and adding tokens to an old stylesheet.
argument-hint: ""
license: MIT
---

# UX presets

Use this when the working directory has no `DESIGN.md` and no design system is
wired in. If a `DESIGN.md` exists, stop here and use it.

## 1. A system already installed? Reuse it

| Installed | Use it |
|---|---|
| shadcn/ui (`components.json`) | its theme variables are the tokens |
| MUI (`@mui/material`) | its theme is the tokens |
| Radix, Park UI, Ark UI | their tokens and focus handling |
| Tailwind config with colours | those colours are the tokens |

Write those real tokens into `DESIGN.md` before any markup. Do not pick a preset.

## 2. Otherwise pick a preset from these tables

`ux_kit` reads these same tables, so one call with the user's request gives the
same answer. By hand, ask three things in this order.

### What it is about

Read the request and go down the table. The **first row** whose words appear in
the request is the preset. Match whole words or phrases in English or
Vietnamese, any case: a word inside a longer word does not count ("bar" is not
in "sidebar", "kho" is not in "khoảng", "báo chí" is not in "thông báo"). Do not pick by taste and do not mix two presets.

| Preset | Words in the request |
|---|---|
| `explainer` | explain, explains, explained, explainer, explanation, giải thích, diễn giải, tutorial, hướng dẫn, how it works, walkthrough, deep dive, whitepaper, write-up, writeup |
| `care` | clinic, phòng khám, hospital, bệnh viện, doctor, bác sĩ, healthcare, y tế, dental, nha khoa, pharmacy, nhà thuốc, therapy, patient, bệnh nhân, đặt lịch khám |
| `bento` | usage, token, ai dashboard, insights, analytics, phân tích, overview, tổng quan, thống kê, metrics, kpi |
| `ledger` | invoice, hoá đơn, hóa đơn, billing, accounting, kế toán, finance, tài chính, payroll, bảng lương, bank, banking, ngân hàng, expense, chi phí, budget, ngân sách, legal, pháp lý, pháp lí |
| `instrument-panel` | monitoring, giám sát, server, máy chủ, infrastructure, hạ tầng, logs, incident, sự cố, devops, uptime, alert, cảnh báo |
| `pipeline-desk` | crm, pipeline, sales, deal, lead, inventory, stock, warehouse, kho, tồn kho, order management, quản lý đơn hàng, quản lí đơn hàng, admin, back office, quản lý, quản lí, quản trị, erp, hr, nhân sự, ticket, helpdesk, khách hàng |
| `luxury` | luxury, sang trọng, fashion, thời trang, jewellery, jewelry, trang sức, watch, đồng hồ, perfume, nước hoa, hotel, khách sạn, resort, real estate, bất động sản, wedding, cưới, gallery |
| `retro-film` | coffee, cà phê, café, cafe, quán ăn, quán nước, quán nhậu, quán phở, restaurant, nhà hàng, bakery, tiệm bánh, bar, menu, thực đơn, photography, nhiếp ảnh, vinyl, barber |
| `launch` | pricing, bảng giá |
| `storefront` | shop, store, cửa hàng, e-commerce, thương mại điện tử, catalog, cart, giỏ hàng, checkout, bán hàng online |
| `editorial` | blog, article, bài viết, magazine, tạp chí, news, tin tức, báo chí, tờ báo, essay, journal, newsletter, case study, story, câu chuyện |
| `memphis` | kids, children, trẻ em, thiếu nhi, camp, trại hè, toy, đồ chơi, party, tiệc, playful, vui nhộn, family, gia đình |
| `kinetic-type` | festival, concert, lineup, music, nhạc, âm nhạc, podcast, sport, thể thao, tournament, campaign, chiến dịch |
| `swiss` | conference, hội thảo, hội nghị, schedule, lịch trình, agenda, timetable, transit, architecture |
| `swiss` | docs, documentation, tài liệu |
| `bauhaus` | school, trường học, đại học, workshop, course, khoá học, khóa học, class, lớp học, museum, bảo tàng, studio, education, giáo dục |
| `nature` | farm, food, thực phẩm, rau, organic, wellness, spa, yoga, garden, vườn, eco, sustainability, community, cộng đồng |
| `neubrutalism` | developer, dev tool, api, sdk, cli, startup, launch, hackathon, indie, creator |
| `grove` | plugin, plugins, plug-in, toolkit, open source, open-source, mã nguồn mở, coding agent, ai agent, agent toolkit, harness, browser extension, vs code extension, framework, devtool, devtools |
| `civic` | government, chính phủ, public service, dịch vụ công, council, ủy ban, uỷ ban, city, thành phố, permit, giấy phép, licence, license, tax, thuế, application, hồ sơ, form, biểu mẫu, đăng ký, đăng kí |
| `launch` | landing page, landing, marketing, waitlist, saas, ra mắt, giới thiệu sản phẩm |
| `swiss` | homepage, trang chủ, portfolio |
| `explainer` | report, báo cáo, review, đánh giá, research, nghiên cứu, comparison, compare, so sánh, summary, tóm tắt, guide, findings, evaluation, study |
| `launch` | website, web site, trang web, introduce, introduces, introducing, giới thiệu |
| `pipeline-desk` | dashboard, app, tool, công cụ, ứng dụng, internal, nội bộ, settings, cài đặt, portal, account, tài khoản, screen, màn hình |
| `launch` | product, sản phẩm |
| `swiss` | anything else |

### What is being built

Go down this table too; the first row with a word in the request says what is
being built. The work-screen presets are `bento`, `care`, `civic`, `instrument-panel`, `ledger`, `pipeline-desk`. If
the request asks for a page and your preset is a work screen, or asks for a
screen and your preset is not one, go back to the first table and take the first
matching row of the right sort instead. "A landing page for a dental clinic"
matches `care` first, but it asks for a page, so it gets `launch`. No word
from this table in the request: keep the preset you have.

| Built | Words in the request |
|---|---|
| a page to read | explain, explains, explained, explainer, explanation, giải thích, diễn giải, tutorial, hướng dẫn, how it works, walkthrough, deep dive, whitepaper, write-up, writeup, docs, documentation |
| a page that presents | landing page, landing, pricing, bảng giá, marketing, waitlist, giới thiệu, introduce, introduces, introducing, homepage, trang chủ, portfolio, ra mắt |
| a screen people work in | dashboard, bảng điều khiển, admin, back office, quản lý, quản lí, quản trị, màn hình, screen, settings, cài đặt, portal, crm, erp |
| a page that presents | website, web site, trang web |

### Which colours

Some presets come in several palettes: the same names, layout and type in other
colours, each checked by `ux_audit`. `launch` has pine, tide, ember, petrol, plum; `pipeline-desk` has ember, petrol, plum; `swiss` has pine, tide, petrol, plum.
The first row with a word in the request names the palette, if the preset has
it. No row, or a preset with one palette: its own colours. Only `ux_kit`
applies a palette (it writes the values into `DESIGN.md` and `tokens.css`);
copying by hand gives the preset's own colours.

| Palette | Words in the request |
|---|---|
| pine | green, xanh lá, xanh lục |
| tide | blue, navy, xanh dương, xanh biển, xanh lam |
| ember | red, orange, terracotta, màu đỏ, màu cam |
| petrol | teal, turquoise, xanh ngọc, xanh cổ vịt |
| plum | pink, magenta, plum, burgundy, màu hồng |
| petrol | developer, developers, dev tool, devtool, api, sdk, cli, plugin, plugins, coding, code editor, open source, open-source, mã nguồn mở, lập trình, lập trình viên, terminal, devops, infrastructure, hạ tầng, database, cơ sở dữ liệu, cloud, security, bảo mật, cybersecurity, an ninh mạng, ai agent, coding agent, harness |
| pine | clinic, phòng khám, hospital, bệnh viện, doctor, bác sĩ, healthcare, y tế, dental, nha khoa, pharmacy, nhà thuốc, therapy, patient, bệnh nhân, wellness, spa, yoga, fitness, gym, thể hình, farm, nông trại, nông nghiệp, organic, hữu cơ, garden, vườn, eco, sustainability, môi trường, solar, năng lượng |
| ember | restaurant, nhà hàng, coffee, cà phê, café, cafe, bakery, tiệm bánh, food, thực phẩm, đồ ăn, kitchen, bếp, recipe, recipes, nấu ăn, pizza, quán ăn, craft, handmade, thủ công, ceramics, gốm, shop, cửa hàng, store, retail, bán lẻ, hospitality |
| tide | bank, banking, ngân hàng, finance, tài chính, fintech, insurance, bảo hiểm, accounting, kế toán, billing, invoice, hoá đơn, hóa đơn, payroll, bảng lương, tax, thuế, legal, law firm, luật, pháp lý, pháp lí, logistics, shipping, vận chuyển, giao hàng, freight, supply chain, airline, hàng không, travel, du lịch |
| plum | beauty, làm đẹp, salon, cosmetics, mỹ phẩm, fashion, thời trang, wedding, cưới, event, sự kiện, music, âm nhạc, art, nghệ thuật, design studio, creative, sáng tạo, education, giáo dục, school, trường học, course, khoá học, khóa học |
| plum | hr, nhân sự, tuyển dụng, recruiting, people team |
| tide | inventory, warehouse, kho, tồn kho, stock |

## 3. Copy it

Call `ux_kit` with the user's request. It reads these same tables, so it picks
the same preset and palette, and in one call it writes `DESIGN.md`, `tokens.css`
(the colours, fonts and motion values as CSS variables) and the kit files, then
returns the head to paste and the next steps:

```json
{ "request": "<the user's words, verbatim>", "dir": "<folder for the page>" }
```

Without the tool, copy by hand. `<base directory>` is this skill's folder, given
when the skill loads.

```bash
cp <base directory>/presets/<preset>/DESIGN.md DESIGN.md
cp <base directory>/../ux-design/kit/motion.js <base directory>/../ux-design/kit/motion.css <base directory>/../ux-design/kit/base.css .
```

Then read `<base directory>/presets/<preset>/example.html` once. It shows the
tokens in CSS, every state, the layout, the signature element and the motion
markup working together. Build your own page in that shape:

- Put the DESIGN.md colours in `:root` under the same names, and the `motion`
  values as `--m-rise`, `--m-arrive`, `--m-gap` and `--m-out` (plus `--m-side`
  and `--m-surface` where listed).
- Copy the example's fonts link, reduced-motion block, focus and disabled rules.
- Write your own content. The signature element comes from your subject, in the
  form the preset's Signature section describes.
- Add your `Direction:` line under the frontmatter of `DESIGN.md`.
- Keep the preset's fonts and their fallbacks. Each one has Vietnamese glyphs; a
  font from outside the preset may not, and then marks like ế break apart.
  Georgia, Futura, Didot and Rockwell have none, so never put them in a stack.
- Keep the preset's headline line height or raise it, never lower it. It is set
  so marks stacked on a capital (Ổ, Ấ) stay clear of the line above.

Keep the palette. `ux_audit` reports a colour that is not in `DESIGN.md` as
`off-palette`. To use a brand colour, the request must give it as a hex value:
replace the preset's accent with it in `DESIGN.md`, then check its pairs with
`ux_audit` before using it.

## 4. Mobile and native screens

The presets are web pages. For an iOS, Android, React Native or Flutter screen,
or a page used mostly on a phone, keep the preset's palette and type and add:

- every tap target at least 44×44pt (48dp on Android);
- `:active` pressed states instead of hover;
- body text at least 16px, or iOS zooms inputs on focus;
- `env(safe-area-inset-top)` and `env(safe-area-inset-bottom)` padding;
- primary actions in the bottom third, in a tab bar or bottom sheet.

## 5. Tokens for an existing stylesheet

When a project already has CSS and only lacks tokens, add this to its `:root`
instead of a preset, then record the values in `DESIGN.md`.

```css
:root {
  --accent: #0F6E6E;          /* swap for the brand accent; one accent only */
  --accent-hover: #0B5757;
  --text: #1B1B1F;
  --text-muted: #5A5A63;
  --bg: #FCFBF8;
  --surface: #F3F1EA;
  --border: #E2DED4;
  --danger: #A32B1F;
  --text-sm: 0.8rem; --text-base: 1rem; --text-lg: 1.25rem; --text-xl: 1.563rem; --text-2xl: 1.953rem;
  --space-1: 4px; --space-2: 8px; --space-3: 16px; --space-4: 24px; --space-5: 32px; --space-6: 48px;
  --radius-sm: 4px; --radius-md: 8px; --radius-lg: 12px;
  --elev-sm: 0 1px 2px rgba(0,0,0,0.05);
  --elev-md: 0 2px 8px rgba(0,0,0,0.08);
  --elev-lg: 0 8px 24px rgba(0,0,0,0.12);
  --dur-fast: 150ms; --dur-base: 240ms; --dur-slow: 420ms;
  --ease-out: cubic-bezier(0.22, 1, 0.36, 1);
  --ease-in-out: cubic-bezier(0.65, 0, 0.35, 1);
}
:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
:disabled { opacity: 0.5; cursor: not-allowed; }
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { animation: none !important; transition: none !important; }
}
```

## Audit-ready pairs

The pairs for the section 5 tokens. Each preset's `DESIGN.md` carries its own.

```jsonc
// weight/size enable the APCA thresholds; min is the WCAG compliance sidecar.
[
  { "fg": "#1B1B1F", "bg": "#FCFBF8", "label": "body",        "min": 4.5, "weight": 400, "size": 16 },
  { "fg": "#5A5A63", "bg": "#FCFBF8", "label": "muted",       "min": 4.5, "weight": 400, "size": 16 },
  { "fg": "#0F6E6E", "bg": "#FCFBF8", "label": "accent-link", "min": 4.5, "weight": 400, "size": 16 },
  { "fg": "#FCFBF8", "bg": "#0F6E6E", "label": "button",      "min": 4.5, "weight": 600, "size": 16 },
  { "fg": "#A32B1F", "bg": "#FCFBF8", "label": "danger",      "min": 4.5, "weight": 400, "size": 16 },
  { "fg": "#1B1B1F", "bg": "#F3F1EA", "label": "body on surface", "min": 4.5, "weight": 400, "size": 16 }
]
```

## Never

- glassmorphism (`backdrop-filter`), neumorphism, gradient orbs, neon glow,
  aurora backgrounds, or a glow that follows the cursor: `ux_audit` fails them;
- a second accent, or colours from outside `DESIGN.md`;
- a design style fetched from the web instead of this table.

The presets are derived from style rows of ui-ux-pro-max-skill (MIT); see
`presets/NOTICE`.
