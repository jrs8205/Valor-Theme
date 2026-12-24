# Contributing to Valor Theme

## Before you start

Search existing issues and pull requests. For a larger change, describe
the problem in an issue first and wait for maintainer feedback. Keep each
pull request focused on one problem.

- For installation or setup, start with the [guide](https://valortheme.com/docs.html).
  If you moved from 2.x, check the [upgrade steps](https://valortheme.com/docs.html#upgrade).
- Use [Issues](https://github.com/jrs8205/Valor-Theme/issues) for reproducible
  bugs, accessibility findings, compatibility reports and feature requests.
  You can also post bugs and ideas on the [feedback board](https://valortheme.com/feedback).
- Report vulnerabilities privately as described in [SECURITY.md](SECURITY.md).
  Leave passwords, access tokens, API keys, customer data and private store
  details out of reports, screenshots, logs and examples.

## Reporting a problem

Give the Valor version, the page or editor panel, the shortest steps to
reproduce the problem and what you expected to happen. Include the browser,
device and screen width when layout matters. For an upgrade, say whether
you used the new templates and settings files or brought any over from 2.x.

For a translation issue, give the storefront and editor languages separately.
Identify the field and whether it was empty, showed sample content or had
a saved value. For a missing swatch, include a sample option name, the
values and which ones have a custom color, Shopify swatch or variant image.

## Development setup

Install dependencies and the default browser. Run the tests and checks
from the repository root.

```powershell
npm install
npx playwright install chromium
npm test
npm run format:check
npm run check:json
```

See [Development](README.md#development) for other browser engines and
the optional event module. Preview storefront and editor changes in your
own development store. Local tests cannot show how your products, apps
or saved templates will look there.

## Code standards

- Start with HTML and Liquid. Use JavaScript for progressive enhancement.
  Keep scripts from blocking the parser. Keep assets in the theme, serve
  them through Shopify and avoid external UI libraries.
- Start new theme classes with `valor-`. Use lowercase snake_case for
  setting IDs. Reuse existing snippets and remove unused settings, styles
  and debug code. Use Shopify image filters with explicit widths where needed.
- Keep existing saved values working where possible. Explain any field
  that moves, changes its default or needs a merchant to re-enter a value.
- For text sizes, check both sides of 750 px, independent heading and text
  alignment where available, long button labels, arrow visibility and
  dividers set to zero. Test the switch that reveals a conditional setting.

## Translations

Valor includes English and 30 storefront translations.
The editor is fully translated into 19 of them, with translated sample content in the other 11.
The EU legal guarantee notice uses official wording in 20 languages.

- Use the English storefront and editor files in `locales/` as the reference.
  Add translation keys for visible strings. Keep placeholders, markup
  and count forms consistent with each language.
- Update the matching storefront translations and full editor translations.
  In the 11 sample-only editor files, include translated samples only.
  Keep the official notice wording intact.
- Check empty fields and previously saved text separately. An empty field
  can use a translated default or hide the label. Follow the field help.
  See [Languages and translated defaults](https://valortheme.com/docs.html#languages).

## Pull request checklist

- [ ] Describe the issue, the fix and any effect on existing stores.
- [ ] Add regression coverage for changed behavior and list the checks run,
      including any failures, skipped checks and reasons.
- [ ] Check the relevant pages on desktop and phone. For editor changes,
      check labels, defaults, translations and conditional settings.
- [ ] Exclude private information, credentials and generated ZIP files.

## Licensing of Contributions

By contributing, you agree that your contribution may be included in Valor Theme
and distributed under the Valor Free License or a future Valor license published
by the project maintainer.
