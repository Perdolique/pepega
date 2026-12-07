# Technical debt

## TypeScript 7 and Vue tooling

Keep the TypeScript catalog at 6.0.3. TypeScript 7 uses a native compiler, while `vue-tsc` 3.4.1 still loads the JavaScript compiler entry point at `typescript/lib/tsc`. With TypeScript 7.0.2, that import fails before Vue can check the templates.

Update after Vue's compiler tooling supports TypeScript 7. Run all type checks, including Vue templates. See the [TypeScript 7 announcement](https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/#typescript-and-embedded-languages).

## Vue DevTools peer range

Nuxt DevTools 4.3 uses `@vitejs/devtools` 0.8, while `vite-plugin-vue-devtools` 9.0.0-rc.4 still declares a 0.7 peer range. Check the Vue and Nuxt panels after updates until the Vue plugin supports 0.8.

## Portable request type inference

Nuxt's portable `defineHandler` erases the callback's request input type. Its `defineEventHandler` alias shares that signature. `apps/pepega/shared/types/api-request.d.ts` extends `defineHandler` to preserve the callback and carries each validator's input through `ApiRequestEvent`. The `server:routes` hook registers these extractors alongside the Nitro 2 server builder.

Remove this bridge when Nuxt infers portable body and query contracts itself. Keep input types based on validation schemas, including input before a transform. Run `vp run test:typecheck`; the API contract tests must still check body and query shapes.

## Nitro 2 declarations and development imports

Nitro 2's declaration barrels use extensionless imports. The Nuxt Node context uses `module: 'preserve'` and `moduleResolution: 'bundler'` so Cloudflare configuration types resolve.

The Cloudflare development plugin also imports helpers from `#imports`. Keep `experimental.nitroAutoImports: true` until the installed plugin uses explicit imports. Application handlers already import from `nuxt/server`.

Remove each workaround after its upstream issue is fixed. Run type checks and start the development server; a successful production build alone does not check the development plugin.

## Nitro 2 Node compatibility detection

Keep `nodejs_compat` explicit in the application Wrangler configuration. The runtime enables it by date, but Nitro 2 still needs the flag to preserve native Node imports when `cloudflare.deployConfig` is false.

Remove the flag when Nitro detects date-enabled compatibility. Build the application and verify session creation and OAuth in a Workers runtime before deploying.

## Session migration

The application now uses Nuxt's sealed sessions with the existing `SESSION_SECRET`, cookie name, seven-day lifetime and cookie attributes. Existing H3 session cookies cannot be read in the new format. The first deployment of this change signs users out once; users can sign in again through Twitch.
