const pairs = (source: string): ReadonlyMap<number, string> => {
  const out = new Map<number, string>();
  for (const entry of source.trim().split(/\s+/)) {
    const code = Number.parseInt(entry.slice(0, 2), 16);
    out.set(code, entry.slice(2));
  }
  return out;
};

const SYMBOL = pairs(`
  22∀ 24∃ 27∋ 2a∗ 2d− 40≅ 41Α 42Β 43Χ 44Δ 45Ε 46Φ 47Γ 48Η 49Ι 4aϑ 4bΚ 4cΛ 4dΜ 4eΝ 4fΟ
  50Π 51Θ 52Ρ 53Σ 54Τ 55Υ 56ς 57Ω 58Ξ 59Ψ 5aΖ 5c∴ 5e⊥ 61α 62β 63χ 64δ 65ε 66φ 67γ 68η
  69ι 6aϕ 6bκ 6cλ 6dμ 6eν 6fο 70π 71θ 72ρ 73σ 74τ 75υ 76ϖ 77ω 78ξ 79ψ 7aζ 7e∼ a0€ a1ϒ a2′
  a3≤ a4⁄ a5∞ a6ƒ a7♣ a8♦ a9♥ aa♠ ab↔ ac← ad↑ ae→ af↓ b0° b1± b2″ b3≥ b4× b5∝ b6∂ b7• b8÷
  b9≠ ba≡ bb≈ bc… bf↵ c5⊕ c6∅ c7∩ c8∪ ce∈ cf∉ d0∠ d1∇ d2® d3© d4™ d5∏ d6√ d7⋅ d8¬ d9∧
  da∨ db⇔ dc⇐ dd⇑ de⇒ df⇓ e0◊ e5∑ f2∫
`);

const WINGDINGS = pairs(`
  21✏ 22✂ 28☎ 29✆ 2a✉ 36⌛ 3e✇ 41✌ 46☞ 47☝ 48☟ 4a☺ 4c☹ 4e☠ 52☼ 54❄ 58✠ 5b☯ 6c● 6d❍ 6e■ 6f□
  70❐ 71❑ 72❒ 73⬧ 74⧫ 75◆ 76❖ 77⬥ 78⌧ 9e· 9f• a0▪ a1○ a4◉ a7▪ a8◻ aa✦ ab★ ac✶ ad✴ af✵
  d5⌫ d6⌦ d8➢ dc➲ df← e0→ e1↑ e2↓ e8➔ ef⇦ f0⇨ f1⇧ f2⇩ fb✗ fc✓ fd☒ fe☑
`);

const WINGDINGS_2 = pairs(`4f✗ 50✓ 51☒ 52☑ 97● 98● 99◉ a2■ a3□ ae◆`);

const WEBDINGS = pairs(`34▸ 61✓ 63□ 67■ 6e● 72✗`);

const TABLES: Readonly<Record<string, ReadonlyMap<number, string>>> = {
  symbol: SYMBOL,
  wingdings: WINGDINGS,
  'wingdings 2': WINGDINGS_2,
  webdings: WEBDINGS,
};

const PRIVATE_USE = 0xf000;

export const isSymbolFamily = (family: string): boolean => family.toLowerCase() in TABLES;

export const symbolText = (family: string, text: string): string | undefined => {
  const table = TABLES[family.toLowerCase()];
  if (table === undefined) return undefined;
  let out = '';
  let changed = false;
  for (const character of text) {
    const code = character.codePointAt(0) ?? 0;
    const local = code >= PRIVATE_USE && code <= PRIVATE_USE + 0xff ? code - PRIVATE_USE : code;
    const found = local <= 0xff ? table.get(local) : undefined;
    if (found !== undefined) changed = true;
    out += found ?? character;
  }
  return changed ? out : undefined;
};
