/** One of the six apps from before: its repository had only the name of the app, and its images from then still start. */
type Before = 'before'
/** Only an app by the form of before. The words know it until the last app has its new name, and nothing of it starts here. */
type Bare = 'bare'
export type Name = [name: string, app: string | undefined, form?: Before | Bare]

const x = (letters: number) => 'x'.repeat(letters)
/** Sixty names that a repository can have, or that somebody would like it to have, each with the app that lives there. A person wrote the answers down, and no program: so a mistake in our words is one here too. */
export const NAMES: Name[] = [
  ['app-api-payments', 'payments'], ['app-web-merchant-app', 'merchant-app'], ['app-api-practice-letters', 'practice-letters'], ['app-api-loyalty', 'loyalty'], ['app-worker-mailer', 'mailer'], ['app-job-nightly', 'nightly'], ['app-custom-legacy', 'legacy'],
  // The app is called like a type, begins like one, or looks like something of ours and is not.
  ['app-api-api', 'api'], ['app-api-web-x', 'web-x'], ['app-web-api-payments', 'api-payments'], ['app-web-app', 'app'], ['app-api-apple', 'apple'], ['app-api-a', 'a'], ['app-api-practice', 'practice'], ['app-api-payments-pr-12', 'payments-pr-12'], [`app-api-${x(20)}`, x(20)],
  // The form of before.
  ['payments', 'payments', 'before'], ['practice-letters', 'practice-letters', 'before'], ['loyalty', 'loyalty', 'bare'], ['practice-owen', 'practice-owen', 'bare'], ['payments-api', 'payments-api', 'bare'], ['my-app-api-payments', 'my-app-api-payments', 'bare'],
  // No type, or none of ours.
  ['app-foo-payments', undefined], ['app-apis-payments', undefined], ['app-payments', undefined], ['app--payments', undefined], ['app-practice-api-x', undefined],
  // Nothing behind the type.
  ['app-', undefined], ['app-api', undefined], ['app-api-', undefined], ['app-api-practice-', undefined],
  // Two of them in one name.
  ['app-api-app-web-payments', undefined], ['app-api-app-payments', undefined], ['app-app-api-payments', undefined], ['app-api-team-checkout', undefined], ['team-checkout', undefined],
  // Capital letters, and letters that only look like ours: a Cyrillic а twice, other hyphens, and one that nobody sees.
  ['App-api-payments', undefined], ['app-API-payments', undefined], ['app-api-Payments', undefined], ['Payments', undefined], ['app-api-p\u0430yments', undefined], ['\u0430pp-api-payments', undefined], ['app\u2010api\u2010payments', undefined], ['app-api-pay\u200bments', undefined],
  // More around it.
  ['app-api-payments\n', undefined], ['evil\napp-api-payments', undefined], [' app-api-payments', undefined], ['app-api-payments ', undefined], ['app-api-payments.x', undefined], ['app-api-payments-', undefined], ['app-api--payments', undefined], ['app_api_payments', undefined], ['app-api-9lives', undefined],
  // Too long.
  [`app-api-${x(21)}`, undefined], [x(21), undefined],
  // Ours, or a word that every map of JavaScript knows.
  ['app-api-pave', undefined], ['app-api-people', undefined], ['app-api-org', undefined], ['pave', undefined], ['app-api-constructor', undefined],
]
