---
name: canopy-branding
description: Make Canopy's hosted sign-in, sign-up and account pages look like a customer's own website or design, through the Canopy MCP server's branding tools: colors, fonts, corner radius, card style, layout, the logo, favicon and images, and custom CSS with the published --hp-* tokens and hp-* classes. Use when the user wants the Canopy login or hosted pages to match their site, brand, screenshots or a design file, or asks to brand, theme or restyle them.
license: MIT
---

# Matching the hosted pages to a design

Canopy draws the sign-in, sign-up, password, MFA and account pages itself (the **hosted pages**). Each Environment has one **branding** that styles them. You change it through the `canopy` MCP server: `ApiBrandingController_getBranding`, `ApiBrandingController_updateBranding`, `ApiBrandingController_uploadImage`, `ApiBrandingController_previewLink`, `ApiBrandingController_preview`, `ApiBrandingController_getPreviewPages` and `ApiBrandingController_getFonts`. Branding changes the look. The one exception is `signup_fields`, the questions the sign-up page asks and their order, which is part of the same branding but is not a matter of look: leave it as it is unless the user asks for different questions (the `canopy-admin` skill covers it).

## The flow

1. **Read the design.** A URL: fetch the page's HTML and its stylesheets (`curl -sL`, then the `<link rel="stylesheet">` files) and read the CSS, not only the text. Files the user gives (an HTML and CSS export, or screenshots): read them directly; Claude reads images. Look first at the site's own sign-in or sign-up form if it has one, then its buttons and inputs.
2. **Pick out the look.** The brand color (primary buttons and links), the page background, the text color, the card or panel color, the body and heading fonts, the corner radius of buttons and inputs, whether cards have a border or a shadow, and field and button heights. Prefer the site's CSS custom properties (`--brand`, `--color-primary`) over colors that appear once. Note the addresses of the logo (the header's `<img>`), the favicon (`<link rel="icon">`) and any picture beside a form, made absolute.
3. **Read the current branding** with `ApiBrandingController_getBranding`, so you change only what the design needs and can say what changes.
4. **Map to settings first**, then to tokens, then to class rules. Settings cover most of a design and stay editable in the Console; see the table below. Use `custom_css` only for what no setting reaches, and in it prefer a `--hp-*` token on `:root` over a rule on a class. [references/hosted-css.md](references/hosted-css.md) lists every token, class and page name.
5. **Upload the images** the design needs, before the preview: an image field takes only an address Canopy answered for an upload (see below). Uploading saves nothing, and an upload no branding names is removed after a day.
6. **Preview before saving.** Nothing here saves. Call `ApiBrandingController_previewLink` with your changes in `branding`, `page: "login"` and `state: "Password"` (and `page: "register"`, `state: "Empty"` when sign-up matters): it answers a `url` that opens the real page in the new look for two minutes. Open it for the user (`open <url>` on macOS, `xdg-open` on Linux, `start` on Windows); if you cannot run that, give them the link. Never copy a page's HTML into a file. To check a value yourself, `ApiBrandingController_preview` answers the same page as HTML to read. Compare with the design value by value, and adjust.
7. **Save on the user's word**, with `ApiBrandingController_updateBranding`, sending only the fields you change. When the request already says to save the result, that is their word: save once the preview matches, without waiting to be asked again. Otherwise show the link and the changes, setting by setting, and wait. Then say what changed and where it shows: every hosted page of this Environment, on its next load, and for a brand field (see below) the organization admin portal and the emails too.

## Mapping a design to settings

| In the design                               | Setting                                                                                                                     |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Brand color of buttons and links            | `primary_color` (six-digit hex; hover, focus and link shades are derived)                                                   |
| Page background behind the form             | `background_color`; a two-color fade is `background_style: "gradient"` with `gradient_start_color` and `gradient_end_color` |
| Text color                                  | `text_color` (secondary text, lines and field borders are derived)                                                          |
| The form's card or panel color              | `surface_color`                                                                                                             |
| Fonts                                       | `body_font`, `heading_font`: a font `id` from `ApiBrandingController_getFonts`, or the https URL of a WOFF2 file            |
| Button and input corner radius              | `corner_radius`: about 0 px `none`, 4 to 6 px `small`, 8 to 10 px `medium`, 12 px or more `large`                           |
| Card border                                 | `card_style`: `border` or `flat`                                                                                            |
| Card shadow                                 | `card_shadow`: `none`, `soft` or `strong`                                                                                   |
| A form beside a picture or marketing panel  | `layout: "split"`, with `panel_heading`, `panel_text`, `panel_image_url` (uploaded)                                         |
| A dark site                                 | `color_scheme: "dark"` with the `*_dark_color` fields, or `"system"` to follow the visitor                                  |
| Product name, logo, favicon                 | `product_name`, `logo_url` (with `logo_kind`), `favicon_url`: each an uploaded image's address                              |
| A sign-in card with no product name or logo | `hosted_product_name: "hide"`, `hosted_logo: "hide"`, with `product_name` and `logo_url` kept set                           |
| Exact field or button height, padding, size | A token in `custom_css`, such as `:root { --hp-field-height: 48px; --hp-button-height: 48px; }`                             |

## Where the branding shows

- **Hosted pages and emails** wear all of it, except what the `custom_css` and `page_template` bullet below says. Emails are always light.
- **The organization admin portal** wears the brand only: `product_name`, `logo_url` (and `logo_kind`), `favicon_url`, `primary_color`, `background_color`, `text_color`, `surface_color`, `color_scheme`, `logo_dark_url`, the `primary_dark_color`, `background_dark_color`, `text_dark_color` and `surface_dark_color` fields, and `support_url`. It draws the colors exactly as the hosted pages do.
- **`custom_css` and `page_template`** style the hosted pages only. Emails and the organization admin portal take none of them.
- **The preview** shows hosted pages. The organization admin portal is not in it.

**Hide, never clear.** To keep the product name or the logo off the hosted pages, set `hosted_product_name` or `hosted_logo` to `"hide"` (null returns to `"show"`). Never clear `product_name` or `logo_url` for that: clearing removes it from the organization admin portal and the emails too. With `hide` the product name still shows in the browser tab, the organization admin portal and the emails, and the logo in the organization admin portal and the emails.

## Images

`logo_url`, `logo_dark_url`, `favicon_url`, `background_image_url`, `background_image_dark_url`, `panel_image_url` and `panel_image_dark_url` take only the `url` that `ApiBrandingController_uploadImage` answers. Any other address, the site's own included, is refused with `branding.image_not_uploaded`, in the preview and the preview link as in a save.

Call it with the `slot` its field takes and the image, in `url` or in `image`; Canopy draws it again and stores it:

| Field                                               | `slot`       | The file                                                                  |
| --------------------------------------------------- | ------------ | ------------------------------------------------------------------------- |
| `logo_url`, `logo_dark_url`                         | `logo`       | at least 32 px, up to 1 MB; stored as a PNG within 1200 by 600            |
| `favicon_url`                                       | `favicon`    | at least 32 px, up to 1 MB; stored as a 64 px PNG square                  |
| `background_image_url`, `background_image_dark_url` | `background` | at least 600 px on each side, up to 3 MB; stored as a WebP within 2560 px |
| `panel_image_url`, `panel_image_dark_url`           | `panel`      | at least 600 px on each side, up to 3 MB; stored as a WebP within 2560 px |

PNG, JPEG, WebP and SVG are taken. An SVG is drawn into pixels and refused if it loads anything outside itself. Put the answered `url` in the field; a stored image fits only the fields of its own slot. A refusal names its rule (`branding.image_too_small`, `branding.image_too_large`, `branding.image_unreadable`, `branding.image_svg_external`, `branding.image_url_refused` for an address that is not public https, `branding.image_url_unreachable`): say it to the user and leave that field as it is. Uploads are limited to 30 a minute.

Choose how to send each image:

- **`url`**, for an image with a public https address, such as one on the user's site. Canopy fetches it once. It must answer `200` within 5 seconds, and Canopy follows no redirect.
- **`image`**, the file base64-encoded, for a logo or favicon with no public address: a file on the user's machine, or a logo drawn inline as `<svg>` in the page. The whole encoding travels in the tool call, so send only a small file this way. Take an SVG's `<metadata>` out before encoding it, because design tools add kilobytes there that Canopy drops anyway.
- **Neither**, for a photo with no public address (a background or panel picture on the user's machine, a screenshot). Its encoding runs to hundreds of kilobytes, too much for a tool call. Tell the user which image it is, and say they can upload it in the Console (**Tenant → Branding**, **Edit** on the Environment, the field's drop zone) or give you a public https address for it. Then carry on with the rest.

Pick the curated font that matches the design's font by name (`Inter` is `inter`, `DM Sans` is `dm-sans`). When the design's font is not in the list, use the closest curated font of the same kind and say so; use a WOFF2 URL only when the user gives one or the site serves one over https.

## Limits

- **No files from CSS.** `custom_css` is refused when it loads anything: `@import`, `@font-face`, `url()`, `src()`, `image()`, `image-set()`. Fonts go in `body_font` and `heading_font`; images are uploaded into the logo, favicon, background and panel image fields.
- **Only published names.** A `--hp-*` token or `hp-*` class not in [references/hosted-css.md](references/hosted-css.md) is Canopy's own and can change; never style it. Names starting with `--_hp-` are refused.
- **Layout is the settings'.** A card or a split page. CSS cannot move, add or hide a field: the sign-up page's fields and their order are `signup_fields`.
- **Plan.** Everything beyond the product name, logo, favicon, primary and background colors, links, and the `hosted_product_name` and `hosted_logo` switches needs the `hosted_page_customization` plan feature (Starter and above). A `403` with `plan_feature_unavailable` means the Account's plan lacks it: tell the user rather than retrying.
- **Page templates** (`page_template`) wrap the form in the customer's own HTML page, header and footer included, but apply only on a verified custom auth domain and can run scripts on the sign-in page. Suggest one only when the user wants their site's own header and footer around the form, and never write scripts into it.

## When the user only wants part of it

Change only what they asked for. "Use our colors" is the color fields; "match our fonts" is the font fields. Leave the rest as it is.
