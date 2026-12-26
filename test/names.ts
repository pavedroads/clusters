/** One of the six apps from before: what was built under this older name of its repository still starts. */
type Before = 'before'
/** Only an app by one of the two forms of before. The words know it, and nothing of it starts here. */
type Bare = 'bare'
export type Name = [name: string, app: string | undefined, form?: Before | Bare]

const x = (letters: number) => 'x'.repeat(letters)
/** Some eighty names that a repository can have, or that somebody would like it to have, each with the app that lives there. A person wrote the answers down, and no program: so a mistake in our words is one here too. */
export const NAMES: Name[] = [
  ['product-api-payments', 'payments'], ['product-web-merchant-app', 'merchant-app'], ['product-api-practice-letters', 'practice-letters'], ['product-api-loyalty', 'loyalty'], ['product-worker-mailer', 'mailer'], ['product-job-nightly', 'nightly'], ['product-custom-legacy', 'legacy'],
  // The app is called like a type, begins like one, or looks like something of ours and is not.
  ['product-api-api', 'api'], ['product-api-web-x', 'web-x'], ['product-web-api-payments', 'api-payments'], ['product-web-app', 'app'], ['product-web-product', 'product'], ['product-api-apple', 'apple'], ['product-api-products', 'products'], ['product-api-a', 'a'], ['product-api-practice', 'practice'], ['product-api-payments-pr-12', 'payments-pr-12'], [`product-api-${x(20)}`, x(20)],
  // The two forms of before.
  ['app-api-payments', 'payments', 'before'], ['app-web-merchant-app', 'merchant-app', 'before'], ['app-api-practice-letters', 'practice-letters', 'before'], ['payments', 'payments', 'before'], ['practice-letters', 'practice-letters', 'before'],
  ['app-api-loyalty', 'loyalty', 'bare'], ['app-web-product', 'product', 'bare'], ['app-worker-mailer', 'mailer', 'bare'], ['loyalty', 'loyalty', 'bare'], ['product', 'product', 'bare'], ['products-api-pay', 'products-api-pay', 'bare'], ['practice-owen', 'practice-owen', 'bare'], ['payments-api', 'payments-api', 'bare'], ['my-app-api-payments', 'my-app-api-payments', 'bare'], ['my-product-api-pay', 'my-product-api-pay', 'bare'],
  // No type, or none of ours.
  ['product-foo-payments', undefined], ['product-apis-payments', undefined], ['product-payments', undefined], ['product--payments', undefined], ['product-practice-api-x', undefined], ['app-foo-payments', undefined], ['app-payments', undefined], ['app--payments', undefined],
  // Nothing behind the type.
  ['product-', undefined], ['product-api', undefined], ['product-api-', undefined], ['product-api-practice-', undefined], ['app-', undefined], ['app-api', undefined], ['app-api-', undefined],
  // Two of them in one name.
  ['product-api-product-web-payments', undefined], ['product-api-product-payments', undefined], ['product-product-api-payments', undefined], ['product-api-app-payments', undefined], ['product-app-api-payments', undefined], ['app-api-product-payments', undefined], ['app-app-api-payments', undefined], ['product-api-team-checkout', undefined], ['team-checkout', undefined], ['team-product', undefined],
  // Capital letters, and letters that only look like ours: a Cyrillic а and о, other hyphens, and one that nobody sees.
  ['Product-api-payments', undefined], ['product-API-payments', undefined], ['product-api-Payments', undefined], ['Payments', undefined], ['product-api-p\u0430yments', undefined], ['pr\u043educt-api-payments', undefined], ['product\u2010api\u2010payments', undefined], ['product-api-pay\u200bments', undefined],
  // More around it.
  ['product-api-payments\n', undefined], ['evil\nproduct-api-payments', undefined], [' product-api-payments', undefined], ['product-api-payments ', undefined], ['product-api-payments.x', undefined], ['product-api-payments-', undefined], ['product-api--payments', undefined], ['product_api_payments', undefined], ['product-api-9lives', undefined],
  // Too long.
  [`product-api-${x(21)}`, undefined], [x(21), undefined],
  // It begins like a repository of ours, and no app does.
  ['product-api-company-letters', undefined], ['product-api-platform-letters', undefined], ['product-api-security-letters', undefined], ['company-letters', undefined], ['company-org', undefined],
  // Ours, or a word that every map of JavaScript knows.
  ['product-api-pave', undefined], ['product-api-people', undefined], ['product-api-org', undefined], ['app-api-pave', undefined], ['pave', undefined], ['product-api-constructor', undefined],
]
