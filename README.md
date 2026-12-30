# Valor Theme

[![Latest release](https://img.shields.io/github/v/release/jrs8205/Valor-Theme?label=version)](https://github.com/jrs8205/Valor-Theme/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/jrs8205/Valor-Theme/total?label=downloads)](https://github.com/jrs8205/Valor-Theme/releases)
[![Instagram @jrs8205_developer](https://img.shields.io/badge/Instagram-%40jrs8205__developer-E4405F)](https://www.instagram.com/jrs8205_developer/)

Valor is a premium Shopify Online Store 2.0 theme for fashion, jewelry and
accessories. Give a collection its own opening image, choose how a long
product title wraps and set a smaller headline for phones.

[Website](https://valortheme.com) ·
[Live demo](https://valor-theme.myshopify.com) ·
[Setup guide](https://valortheme.com/docs.html) ·
[Wiki](https://github.com/jrs8205/Valor-Theme/wiki) ·
[Changelog](https://valortheme.com/changelog.html) ·
[Feedback](https://valortheme.com/feedback)

## Current Version

The current release is `3.2.0`. **Upgrading from 2.x?** Valor 3.0.0 was a
major update. [Check your settings](#upgrading-from-2x) before publishing.

### Install Valor

1. Download **`valor-v3.2.0.zip`** from [valortheme.com](https://valortheme.com)
   or choose that attachment under
   [Releases](https://github.com/jrs8205/Valor-Theme/releases/latest).
   Keep it zipped. The source archives include other files. The
   [changelog](https://valortheme.com/changelog.html) lists the SHA-256 checksum.
   Downloading and using Valor means accepting the [Valor Free License](LICENSE.md).
2. In Shopify admin, go to **Online Store → Themes → Add theme → Upload zip file**.
   Choose the downloaded ZIP. Open the new, unpublished theme in the editor.
3. Choose fonts, colors, a logo and menus. Replace the home page samples
   with your images, collections and products. Save.
4. Preview on a phone and a computer. Try a collection, a product with
   options and both the cart drawer and cart page. Check each language
   you sell in. Publish when ready.

### Upgrading from 3.1.0

If you’re upgrading from 3.1.0 and use **Promo grid**, both gaps start at 20 px,
the same as the former Medium. If you used Small or Large, set the gaps again.

If **Full width** was already on in **Promo grid**, the cards now reach the
window edges. Portrait cards can be a little narrower in a narrow window.
A single card now fills both columns on a phone. Preview your grids on a
computer and a phone before publishing.

### Upgrading from 2.x

Leave the live theme in place. Record your sizes, hidden lines, translations
and code changes before installing Valor alongside it. A new upload starts
with its own defaults. Keep the 3.0.0 settings files and templates.

- Set custom sizes again in pixels. The old percentages and Small, Medium
  and Large choices are gone. Check prices, card titles, button colors and
  the alignment of **Shop now** on phones. Set **Thickness** to 0 to hide
  a line in Announcement bar or Footer bar.
- If you copy in old templates or settings files, saved labels stay as
  entered. Read the field help. Clear **Size guide** to use the store
  language. Clearing **Pairs well with** or **Quick links** hides the
  heading. Keep those headings and translate them in your store’s
  translation tool.
- Open a blog post. Copying the empty 2.3.0 `templates/article.json` keeps
  posts empty. Use the 3.0.0 template or add **Featured image**, **Title**,
  **Content** and **Share**.

Follow the [upgrade checklist](https://valortheme.com/docs.html#upgrade)
for saved settings and custom code. Save and preview before publishing.

## License

Valor Theme is source-available under the Valor Free License. It is currently
free for one Shopify store per download, but it is not licensed under MIT,
Apache, GPL, or another open-source license.

In short:

- You may use Valor Theme in one Shopify store per download.
- You may customize it for that store.
- You may create backups for your own use.
- You may not resell, redistribute, repackage, or publish the theme as your own
  product.

See [LICENSE.md](LICENSE.md) and the canonical license page:
[valortheme.com/license.html](https://valortheme.com/license.html).

## Features

### Text, buttons and lines

- Choose fonts in **Theme settings → Typography**. Open a section or block
  to size its headings, body text and button labels in pixels. Where both
  fields are available, mobile applies below 750 px and desktop from 750 px.
  Some elements share a size. App content and payment controls do not
  have individual theme size settings.
- Align headings and text left, center or right where offered. Edit button
  and link labels, such as **Shop now** in Collection list. Use **Show arrow**
  to switch the arrow on or off. Choose one of six styles under
  **Theme settings → Buttons → Buttons and links → Arrow style**.
- Set divider thickness and color, and width where available. Zero thickness
  hides the line. Use **Separator** for a line between sections.
- Start with four color schemes. Local button colors take priority,
  followed by scheme colors, **Theme settings → Buttons** and
  automatic colors. **Page width** offers Compact, Standard, Wide and
  Full width. Some sections have a separate full-width choice.

### Languages and accessibility

Valor includes English and 30 storefront translations.
The editor is fully translated into 19 of them, with translated sample content in the other 11.
Translate your own product names, option values, pages and saved copy
separately. Arabic, Hebrew and Urdu have mirrored layouts and require
separate translations. [See the language lists](https://valortheme.com/docs.html#languages).

The demo store was checked against WCAG 2.2 AA, with accessibility scores
of 97 to 100 on the home, product and collection pages.

### Products and collections

- **Product cards.** Show one to four lines or the whole title. Set card
  text sizes under **Theme settings → Products** and choose **Use own text sizes**
  in individual grids where offered. Turn on **Show quick add on product cards**
  to edit the card’s button labels.
- **Swatches.** Turn on **Show color swatches on product cards**. Every value
  of an option needs a swatch. Cards prefer a complete set for a recognized
  color option, then the first complete set in product order. Valor checks
  **Custom swatch colors** first, then Shopify color or image swatches.
  A variant image can fill a gap only for a recognized color option.
  Choosing a swatch can update the picture and price or open a sibling product.
- **Option names.** Valor checks color and size names across all included
  languages at once. Compound names work too. **Filter gallery images by color**
  uses a recognized color option. **Minimal text** and **Boxed (segmented)**
  apply to recognized sizes. Choose the style in **Product information →
  Variant picker**. The supplied block saves **Pills** and **Default**.
  Select **Use theme default** for each choice you want to control under
  **Theme settings → Products**. See [Product cards and swatches](https://github.com/jrs8205/Valor-Theme/wiki/Product-Cards-and-Swatches).
- **Product media.** Use photos, video and 3D models in four desktop layouts
  and on phones. Zoom in on a photo and move from the last photo to the
  first or back from the first to the last. Choose **View in your space**
  for a model on supported devices.
- **Collection banners.** Choose separate images or videos for desktop and
  phones. A collection with its own banner files replaces the shared set.
  See [the four collection metafields](https://valortheme.com/docs.html#collection-banner-video).
- **Product information.** Arrange the variant picker, price, quantity,
  buy buttons, inventory, pickup, complementary products and app blocks.
  **Related products** and **Recently viewed products** belong on product pages.

### Navigation, pages and cart

- Arrange home page sections such as Image banner, Slideshow, Featured
  collection, Video and Shop the look. Pair each Lookbook image with a
  product or variant. Shoppers who need to choose options can open the product.
- **Promo grid.** Link a picture or a silently looping video to a collection,
  product or page. Set the gaps separately for desktop and mobile. A video
  can use your picture as its cover and has its own pause button by default.
- **Media grid.** Arrange pictures and videos in a grid with separate desktop
  and mobile row limits. Open a tile to see it full screen.
- **Video slider.** Let shoppers swipe through videos and open a product from
  the selected video. Only the enlarged video plays, muted and on repeat.
- Use a desktop menu or drawer, account sign-in, predictive search,
  collection filters and sorting. The country and language selectors also
  work without JavaScript. Arrange footer columns and place **Footer bar**
  blocks in up to three desktop rows.
- **About page.** Give a page its own template. Start with the page’s title
  and text, then add sections below them in the theme editor.
  In Shopify admin, you can assign the **about** template to a page only
  after you publish the theme.
- Add a **Custom Liquid** block to a blog post or the cart page. Adjust text
  sizes for policy pages and gift cards.
- The cart page and optional drawer support discount codes and order notes.
  To accept notes in the drawer, turn on **Show order note input** under
  **Theme settings → Cart**. Order discounts appear between subtotal and total.
  Checkout waits for pending quantity changes. The tax note follows store settings.
- Apps can use Shopify standard storefront events and cart actions to
  update the cart page, drawer and header count.

### EU notices and product information

The EU legal guarantee notice uses official wording in 20 languages.
Upload the official artwork under **Theme settings → EU legal guarantee**.
The text version follows the storefront language. The uploaded image stays
the same. Choose footer and product links separately. A product can also
show a producer’s GARAN durability label.

Add manufacturer details, an EU responsible person and warnings in
**Product safety**. The supplied product template includes **Product disclosures**
for notices that apply to the shopper’s location. A
**Compare-at price label** explains the price you supply.
[Read the setup guide](https://valortheme.com/docs.html#eu-legal-guarantee).

## Development

Use your own development store for previews. Keep private store settings
and credentials out of the repository.

Install the dependencies and browser, then run the test suite.

```powershell
npm install
npx playwright install chromium
npm test
```

Browser tests use Chromium by default. To use another engine, install it
with `npx playwright install webkit` or `npx playwright install firefox`
and set `VALOR_BROWSER` to `webkit` or `firefox` before running `npm test`.

The cart regression tests simulate cart responses. The event tests use
an offline substitute by default. To check a local copy of Shopify’s
`https://cdn.shopify.com/storefront/standard-events.js`, set
`VALOR_STANDARD_EVENTS` to its path. Preview changes with real products
and settings in a development store as a separate check.

Check formatting and theme files.

```powershell
npm run format:check
npm run check:json
```

To package a local copy, run the following command.

```powershell
npm run package
```

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for reporting reproducible bugs,
suggesting changes and submitting focused pull requests. Remove private
store and customer details from examples and screenshots.

## Security

Report vulnerabilities privately through the
[contact form](https://valortheme.com/#contact). See [SECURITY.md](SECURITY.md).

## Support

For setup questions, use the [contact form](https://valortheme.com/#contact).
We reply within a day or two. For public bug reports and ideas, visit the
[feedback board](https://valortheme.com/feedback).

## Sponsor

You can support the development of Valor through either of these links.

- [GitHub Sponsors](https://github.com/sponsors/jrs8205) — monthly or one-time
- [Buy Me a Coffee](https://buymeacoffee.com/jrs8205) — no sign-up needed
