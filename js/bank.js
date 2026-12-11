/* Question bank registry.
 *
 * Each question is registered with Q(category, prompt, tiers) where `tiers`
 * is an array of SIX comma-separated strings, from most common to rarest:
 *
 *   [0] Surface    (10 pts)  - the first thing everybody says
 *   [1] Shallows   (25 pts)  - very common
 *   [2] Reef       (45 pts)  - solid, plenty of people get here
 *   [3] Twilight   (65 pts)  - uncommon but recognisable
 *   [4] Abyss      (85 pts)  - properly obscure
 *   [5] The Trench (100 pts) - the gems
 *
 * Inside a tier, items are separated by commas. An item may list aliases
 * separated by "/" - the first one is the display name.
 *   e.g. "Ivory Coast/Cote d'Ivoire"
 */
globalThis.UK_BANK = globalThis.UK_BANK || [];
globalThis.Q = function Q(category, prompt, tiers) {
  globalThis.UK_BANK.push({ category: category, prompt: prompt, tiers: tiers });
};
